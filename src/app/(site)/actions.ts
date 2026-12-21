"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { resolveDescuento } from "@/lib/discounts";
import { sendOrderEmails, syncPaywayPayment } from "@/lib/order-payment";
import { createPaywayLink, getCuotasDisponibles } from "@/lib/payway";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/site-url";
import { checkoutFormSchema } from "@/lib/validations/checkout";

const checkoutItemSchema = z.object({
  productId: z.string(),
  nombre: z.string(),
  precio: z.number().positive(),
  cantidad: z.number().int().positive(),
  variantes: z.array(z.object({ tipo: z.string(), valor: z.string() })),
  condicion: z.enum(["NUEVO", "USADO"]),
});

// Reuses the exact nombre/email/telefono rules the client-side form already
// validates against (lib/validations/checkout.ts) instead of a hand-copied
// duplicate — the two can no longer drift out of sync.
const checkoutSchema = checkoutFormSchema.extend({
  items: z.array(checkoutItemSchema).min(1, "El carrito está vacío."),
});

export type CheckoutResult =
  | { success: true; orderId: string }
  | { success: false; error: string };

/** Step 1 of checkout — just registers the Order + OrderItems (estado
 * PENDIENTE, no comprobante yet) and sends nothing. The customer is
 * redirected to /pedido/[orderId] for step 2 (payment info + comprobante +
 * "Finalizar compra"), which is the only place finalizeOrder — and with it
 * the owner email — ever fires. If the customer never comes back, the
 * Order just sits PENDIENTE with no comprobante and nobody was emailed. */
export async function createOrder(input: unknown): Promise<CheckoutResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }

  const { nombre, email, telefono, items } = parsed.data;

  let order;
  try {
    // Snapshot the transfer discount each item gets right now — resolved
    // from the live product + global setting, never from the client — so
    // /pedido/[orderId] shows the same percent the product page showed.
    const [products, settings] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: items.map((item) => item.productId) } },
        select: {
          id: true,
          nombre: true,
          precio: true,
          activo: true,
          condicion: true,
          descuentoTransferenciaOverride: true,
        },
      }),
      prisma.siteSettings.findUnique({
        where: { id: 1 },
        select: { descuentoTransferencia: true },
      }),
    ]);
    const productsById = new Map(products.map((product) => [product.id, product]));

    // Price, name and condición come from the database, never from the
    // client's cart (localStorage can be stale or edited) — the order total
    // is what gets charged when paying by card.
    const missing = items.find((item) => !productsById.get(item.productId)?.activo);
    if (missing) {
      return {
        success: false,
        error: `"${missing.nombre}" ya no está disponible. Quitalo del carrito y probá de nuevo.`,
      };
    }
    const lines = items.map((item) => {
      const product = productsById.get(item.productId)!;
      return {
        ...item,
        nombre: product.nombre,
        precio: product.precio.toNumber(),
        condicion: product.condicion,
      };
    });
    const total = lines.reduce((sum, item) => sum + item.precio * item.cantidad, 0);
    const descuentoFor = (productId: string, condicion: "NUEVO" | "USADO") => {
      const product = productsById.get(productId);
      // 0, not null: null on OrderItem means "legacy order, pre-snapshot".
      return (
        resolveDescuento(
          product?.descuentoTransferenciaOverride,
          settings?.descuentoTransferencia,
          product?.condicion ?? condicion,
        ) ?? 0
      );
    };

    order = await prisma.order.create({
      data: {
        nombreCliente: nombre,
        emailCliente: email,
        telefonoCliente: telefono,
        total,
        items: {
          create: lines.map((item) => ({
            productId: item.productId,
            nombreProducto: item.nombre,
            variante:
              item.variantes.length > 0
                ? item.variantes.map((v) => `${v.tipo}: ${v.valor}`).join(", ")
                : null,
            cantidad: item.cantidad,
            precioUnitario: item.precio,
            condicion: item.condicion,
            descuentoTransferencia: descuentoFor(item.productId, item.condicion),
          })),
        },
      },
    });
  } catch (error) {
    console.error("No se pudo registrar el pedido:", error);
    return {
      success: false,
      error: "No se pudo registrar el pedido. Probá de nuevo.",
    };
  }

  revalidatePath("/admin/pedidos");
  return { success: true, orderId: order.id };
}

export type FinalizeOrderResult =
  | { success: true }
  | { success: false; error: string };

/** Step 2 of checkout, triggered by "Finalizar compra" on /pedido/[orderId]
 * once a comprobante is already uploaded to Storage (see
 * comprobante-uploader.tsx — upload itself doesn't call this). This is the
 * ONE place in the whole flow that sends the owner notification (with the
 * comprobante attached) and the customer confirmation — never at order
 * creation, never on a bare upload. */
export async function finalizeOrder(
  orderId: string,
  comprobantePath: string,
): Promise<FinalizeOrderResult> {
  if (!orderId || !comprobantePath) {
    return { success: false, error: "Datos inválidos." };
  }

  try {
    // pagadoEn: null — un pedido ya pagado con tarjeta no acepta además un
    // comprobante de transferencia (ni dispara los emails otra vez).
    const { count } = await prisma.order.updateMany({
      where: { id: orderId, pagadoEn: null },
      data: { comprobanteUrl: comprobantePath, comprobanteSubidoEn: new Date() },
    });
    if (count === 0) {
      return { success: false, error: "Este pedido ya está pagado o no existe." };
    }
  } catch (error) {
    console.error(`No se pudo guardar el comprobante del pedido ${orderId}:`, error);
    return { success: false, error: "No se pudo guardar el comprobante." };
  }

  // From here on the order is already finalized as far as the customer is
  // concerned — a failed send must never surface as an error on this
  // screen (sendOrderEmails only logs). revalidatePath is deliberately
  // called AFTER the emails so a hiccup there can never skip them.
  await sendOrderEmails(orderId);

  revalidatePath("/admin/pedidos");
  revalidatePath(`/pedido/${orderId}`);

  return { success: true };
}

export type StartCardPaymentResult =
  | { success: true; paymentLink: string }
  | { success: false; error: string; alreadyPaid?: boolean };

/** Pago con tarjeta: genera un link de pago de Payway por el total del
 * pedido (precio de lista, sin el descuento por transferencia) en la
 * cantidad de cuotas elegida, y devuelve la URL a la que se redirige al
 * cliente. El resultado del pago se verifica después contra Payway en
 * /pedido/[orderId] (ver syncPaywayPayment). */
export async function startCardPayment(
  orderId: string,
  cuotas: number,
): Promise<StartCardPaymentResult> {
  if (!orderId || !Number.isInteger(cuotas)) {
    return { success: false, error: "Datos inválidos." };
  }

  try {
    // Si un link anterior ya se pagó (p. ej. en otra pestaña), no generar
    // otro: se le cobraría dos veces.
    if (await syncPaywayPayment(orderId)) {
      return { success: false, error: "Este pedido ya está pagado.", alreadyPaid: true };
    }

    const [order, settings] = await Promise.all([
      prisma.order.findUnique({
        where: { id: orderId },
        include: { items: { include: { product: { select: { permiteCuotas: true } } } } },
      }),
      prisma.siteSettings.findUnique({
        where: { id: 1 },
        select: { cantidadCuotas: true },
      }),
    ]);
    if (!order) return { success: false, error: "No encontramos el pedido." };
    if (order.comprobanteSubidoEn) {
      return {
        success: false,
        error: "Este pedido ya tiene un comprobante de transferencia.",
      };
    }

    const cuotasDisponibles = getCuotasDisponibles(
      settings?.cantidadCuotas,
      order.items.every((item) => item.product?.permiteCuotas ?? true),
    );
    if (!cuotasDisponibles.includes(cuotas)) {
      return { success: false, error: "Esa cantidad de cuotas no está disponible." };
    }

    const pedidoUrl = `${SITE_URL}/pedido/${order.id}`;
    const link = await createPaywayLink({
      orderId: order.id,
      total: order.total.toNumber(),
      cuotas,
      items: order.items.map((item) => ({
        descripcion: item.variante
          ? `${item.nombreProducto} (${item.variante})`
          : item.nombreProducto,
        precioUnitario: item.precioUnitario.toNumber(),
        cantidad: item.cantidad,
      })),
      successUrl: `${pedidoUrl}?pago=ok`,
      cancelUrl: `${pedidoUrl}?pago=cancelado`,
      notificationsUrl: `${SITE_URL}/api/payway/notificacion?pedido=${order.id}`,
    });
    if (!link.success) return link;

    await prisma.order.update({
      where: { id: order.id },
      data: { paywayOperationId: link.operationId, paywayCuotas: cuotas },
    });

    return { success: true, paymentLink: link.paymentLink };
  } catch (error) {
    console.error(`No se pudo iniciar el pago con tarjeta del pedido ${orderId}:`, error);
    return { success: false, error: "No se pudo iniciar el pago con tarjeta." };
  }
}
