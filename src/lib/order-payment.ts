import "server-only";

import {
  sendOrderConfirmationEmail,
  sendOrderNotificationEmail,
} from "@/lib/email";
import { formatCurrency } from "@/lib/format";
import { getPaywayLinkStatus } from "@/lib/payway";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/site-url";
import { sendWhatsappNotification } from "@/lib/whatsapp-notify";

/** Sends the owner notification (email + WhatsApp via CallMeBot) and the
 * customer confirmation for an order that was just finalized (comprobante
 * uploaded, or card payment approved).
 * Never throws: each failure is only logged, so it can be resent manually —
 * the order is already finalized as far as the customer is concerned. */
export async function sendOrderEmails(orderId: string): Promise<void> {
  try {
    const [order, settings] = await Promise.all([
      prisma.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      }),
      prisma.siteSettings.findUnique({ where: { id: 1 } }),
    ]);
    if (!order) return;

    const orderForEmail = {
      id: order.id,
      nombreCliente: order.nombreCliente,
      emailCliente: order.emailCliente,
      telefonoCliente: order.telefonoCliente,
      total: order.total.toNumber(),
      createdAt: order.createdAt,
      comprobanteUrl: order.comprobanteUrl,
      pagoTarjeta: order.pagadoEn ? { cuotas: order.paywayCuotas } : null,
      items: order.items.map((item) => ({
        nombreProducto: item.nombreProducto,
        variante: item.variante,
        cantidad: item.cantidad,
        precioUnitario: item.precioUnitario.toNumber(),
      })),
    };
    const paymentInfo = {
      alias: settings?.alias ?? null,
      cbu: settings?.cbu ?? null,
      titular: settings?.titular ?? null,
      banco: settings?.banco ?? null,
    };

    // Transferencia: el cliente paga el total con el descuento de cada ítem
    // (snapshot al comprar; null = pedido viejo, sin descuento).
    const totalPagado = order.pagadoEn
      ? orderForEmail.total
      : order.items.reduce(
          (sum, item) =>
            sum +
            item.precioUnitario.toNumber() *
              item.cantidad *
              (1 - (item.descuentoTransferencia ?? 0) / 100),
          0,
        );
    const pagoTexto = order.pagadoEn
      ? `Tarjeta (Payway)${order.paywayCuotas && order.paywayCuotas > 1 ? ` en ${order.paywayCuotas} cuotas` : ""} — APROBADO`
      : "Transferencia — comprobante subido, a verificar";
    const whatsappText = [
      "*Nueva compra en SF ProPadel*",
      `Pedido #${order.id.slice(-8)}`,
      "",
      `*Cliente:* ${order.nombreCliente}`,
      `*Tel:* ${order.telefonoCliente}`,
      `*Email:* ${order.emailCliente}`,
      "",
      ...order.items.map(
        (item) =>
          `• ${item.cantidad} x ${item.nombreProducto}${item.variante ? ` (${item.variante})` : ""}`,
      ),
      "",
      `*Total:* ${formatCurrency(totalPagado)}`,
      `*Pago:* ${pagoTexto}`,
      "",
      `${SITE_URL}/admin/pedidos`,
    ].join("\n");

    const [ownerEmailResult, customerEmailResult] = await Promise.all([
      sendOrderNotificationEmail(orderForEmail, settings?.emailPedidos),
      sendOrderConfirmationEmail(
        orderForEmail,
        paymentInfo,
        settings?.whatsapp,
      ),
      sendWhatsappNotification(whatsappText),
    ]);

    if (!ownerEmailResult.success) {
      console.error(
        `Pedido ${order.id} finalizado, pero falló el email al dueño: ${ownerEmailResult.error}`,
      );
    }
    if (!customerEmailResult.success) {
      console.error(
        `Pedido ${order.id} finalizado, pero falló el email al cliente: ${customerEmailResult.error}`,
      );
    }
  } catch (error) {
    console.error(
      `No se pudieron enviar los emails del pedido ${orderId}:`,
      error,
    );
  }
}

/** Asks Payway (server to server — never trusts the browser redirect) for
 * the state of the order's last payment link. The first time it comes back
 * "aprobado" — and for the order's exact total — the order is marked paid
 * and CONFIRMADO and the emails go out; the conditional update
 * (pagadoEn: null) guarantees that happens once even if the success
 * redirect and Payway's notification arrive at the same time.
 * Returns whether the order is paid. */
export async function syncPaywayPayment(orderId: string): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { total: true, pagadoEn: true, paywayOperationId: true },
  });
  if (!order) return false;
  if (order.pagadoEn) return true;
  if (!order.paywayOperationId) return false;

  const status = await getPaywayLinkStatus(order.paywayOperationId);
  if (!status || status.status !== "aprobado") return false;

  const total = order.total.toNumber();
  if (Math.abs(status.amount - total) > 0.01) {
    console.error(
      `Payway aprobó ${status.amount} para el pedido ${orderId}, pero el total es ${total} — no se marca como pagado, revisar a mano.`,
    );
    return false;
  }

  const { count } = await prisma.order.updateMany({
    where: { id: orderId, pagadoEn: null },
    data: {
      pagadoEn: new Date(),
      estado: "CONFIRMADO",
      paywayChargeId: status.chargeId,
      ...(status.installments ? { paywayCuotas: status.installments } : {}),
    },
  });

  // No revalidatePath here: this runs during the /pedido render (not
  // allowed there), and /admin/pedidos is dynamic anyway (reads the session).
  if (count === 1) {
    await sendOrderEmails(orderId);
  }
  return true;
}
