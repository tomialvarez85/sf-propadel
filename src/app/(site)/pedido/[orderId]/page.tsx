import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PedidoCheckoutPanel } from "@/components/site/pedido-checkout-panel";
import { resolveDescuento } from "@/lib/discounts";
import { formatCurrency } from "@/lib/format";
import { syncPaywayPayment } from "@/lib/order-payment";
import { getPublicOrder } from "@/lib/order-public";
import { getCuotasDisponibles, isPaywayConfigured } from "@/lib/payway";
import { getSiteSettings } from "@/lib/site-data";
import { cn } from "@/lib/utils";

// Per-customer order page — has the buyer's name and order contents, so it
// must never show up in search results even though robots.ts also disallows
// /pedido; this is the belt to that suspenders (a disallowed URL can still
// get indexed with no snippet if Google finds a link to it some other way).
export const metadata: Metadata = {
  title: "Tu pedido | SF ProPadel",
  robots: { index: false, follow: false },
};

// Step 2 of checkout — where the customer pays: transfer + comprobante
// (finalizeOrder) or card via Payway (startCardPayment, verified on return
// by syncPaywayPayment). Those are the only places the owner notification
// email fires. Step 1 (cart-sheet.tsx) only creates the Order and
// redirects here; if the customer never returns, this Order just sits
// PENDIENTE with no comprobante and nobody was emailed — but the link
// keeps working whenever they come back to it.
export default async function PedidoPage(
  props: PageProps<"/pedido/[orderId]">,
) {
  const { orderId } = await props.params;
  const { pago } = await props.searchParams;
  const [order, settings] = await Promise.all([
    getPublicOrder(orderId),
    getSiteSettings(),
  ]);

  if (!order) {
    notFound();
  }

  // Pago con tarjeta iniciado y todavía sin aprobar: se le pregunta a
  // Payway el estado real (al volver de Payway con ?pago=ok, o en cualquier
  // visita posterior). Nunca se confía solo en el parámetro de la URL.
  let pagadoConTarjeta = Boolean(order.pagadoEn);
  if (!pagadoConTarjeta && order.tienePagoTarjetaIniciado) {
    try {
      pagadoConTarjeta = await syncPaywayPayment(order.id);
    } catch (error) {
      console.error(`No se pudo verificar el pago del pedido ${order.id}:`, error);
    }
  }

  const cardOptions =
    isPaywayConfigured() && !order.comprobanteSubidoEn
      ? {
          total: order.total,
          cuotas: getCuotasDisponibles(
            settings?.cantidadCuotas,
            order.items.every((item) => item.permiteCuotas),
          ),
          cuotasSinInteres: settings?.cuotasSinInteres ?? false,
        }
      : null;

  // Cada ítem trae su porcentaje ya resuelto al momento de la compra
  // (override del producto o global — snapshot, no un join en vivo a
  // Product, ver schema.prisma). Ítems de pedidos viejos sin snapshot
  // (null) usan la regla anterior: global actual, usados excluidos.
  const descuentoGlobal = settings?.descuentoTransferencia ?? null;
  const descuentoPorItem = order.items.map((item) =>
    item.descuentoTransferencia !== null
      ? item.descuentoTransferencia
      : resolveDescuento(null, descuentoGlobal, item.condicion) ?? 0,
  );
  const ahorro = order.items.reduce(
    (sum, item, index) =>
      sum + item.precioUnitario * item.cantidad * (descuentoPorItem[index] / 100),
    0,
  );
  // Pagado con tarjeta = se cobró el total de lista, sin este descuento.
  const tieneDescuento = ahorro > 0 && !pagadoConTarjeta;
  const totalConDescuento = order.total - ahorro;
  // Si todos los ítems con descuento comparten porcentaje se muestra en la
  // etiqueta; con porcentajes mezclados (overrides distintos) se omite.
  const porcentajesAplicados = new Set(descuentoPorItem.filter((p) => p > 0));
  const descuentoTransferencia =
    porcentajesAplicados.size === 1 ? [...porcentajesAplicados][0] : null;

  const paymentFields = [
    { label: "Alias", value: settings?.alias, copyable: true },
    { label: "CBU / CVU", value: settings?.cbu, copyable: true },
    { label: "Titular", value: settings?.titular, copyable: false },
    { label: "Banco", value: settings?.banco, copyable: false },
  ].filter(
    (field): field is { label: string; value: string; copyable: boolean } =>
      Boolean(field.value),
  );

  return (
    <div className="mx-auto max-w-md px-6 py-12">
      <h1 className="font-heading text-xl font-extrabold tracking-[-0.02em]">
        Hola {order.nombreCliente}
      </h1>
      <p className="text-muted-foreground mt-1 text-sm">
        Pedido #{order.id.slice(-8)} ·{" "}
        {new Intl.DateTimeFormat("es-AR", { dateStyle: "long" }).format(
          order.createdAt,
        )}
      </p>

      <div className="border-border mt-6 flex flex-col gap-2 border-t pt-4">
        <p className="text-sm font-semibold">Resumen del pedido</p>
        <ul className="flex flex-col gap-2">
          {order.items.map((item, index) => (
            <li key={index} className="flex items-center gap-2 text-sm">
              <span className="flex-1 truncate">
                {item.nombreProducto}
                {item.variante && (
                  <span className="text-muted-foreground"> ({item.variante})</span>
                )}{" "}
                <span className="text-muted-foreground">x{item.cantidad}</span>
              </span>
              <span className="shrink-0 font-medium">
                {formatCurrency(item.precioUnitario * item.cantidad)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-1 flex items-center justify-between border-t pt-2 text-sm font-semibold">
          <span>Total</span>
          <span
            className={cn(
              "font-heading text-lg font-extrabold",
              tieneDescuento && "text-muted-foreground line-through",
            )}
          >
            {formatCurrency(order.total)}
          </span>
        </div>
        {tieneDescuento && (
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="text-primary">
              Total con descuento por transferencia
              {descuentoTransferencia !== null && ` (${descuentoTransferencia}%)`}
            </span>
            <span className="font-heading text-primary text-lg font-extrabold">
              {formatCurrency(totalConDescuento)}
            </span>
          </div>
        )}
      </div>

      <PedidoCheckoutPanel
        orderId={order.id}
        paymentFields={paymentFields}
        alreadyFinalized={Boolean(order.comprobanteSubidoEn)}
        paidByCard={pagadoConTarjeta}
        paidCuotas={order.paywayCuotas}
        card={cardOptions}
        pagoCancelado={pago === "cancelado"}
        pagoPendiente={pago === "ok" && !pagadoConTarjeta}
      />
    </div>
  );
}
