import { prisma } from "@/lib/prisma";

export type PublicOrderItem = {
  nombreProducto: string;
  variante: string | null;
  cantidad: number;
  precioUnitario: number;
  condicion: "NUEVO" | "USADO";
  // null = pedido anterior al snapshot por ítem (ver schema.prisma).
  descuentoTransferencia: number | null;
  // Del producto en vivo (true si el producto ya no existe): un solo ítem
  // sin cuotas limita el pago con tarjeta a 1 pago.
  permiteCuotas: boolean;
};

export type PublicOrder = {
  id: string;
  nombreCliente: string;
  total: number;
  createdAt: Date;
  comprobanteSubidoEn: Date | null;
  // Pago con tarjeta por Payway: pagadoEn != null = aprobado.
  pagadoEn: Date | null;
  paywayCuotas: number | null;
  tienePagoTarjetaIniciado: boolean;
  items: PublicOrderItem[];
};

/** Customer-facing order lookup for /pedido/[orderId] — no auth, the
 * unguessable cuid id is the only access control (same trust model as the
 * checkout confirmation screen itself). Only exposes fields safe to show
 * to whoever holds the link: no email/telefono, no internal `estado`, and
 * no `comprobanteUrl` (the Storage object path) — the page only ever needs
 * to know *whether* one was uploaded (`comprobanteSubidoEn`), not the path
 * itself, which has no reason to leave the server even though the private
 * bucket's RLS would still block reading it either way. */
export async function getPublicOrder(orderId: string): Promise<PublicOrder | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      nombreCliente: true,
      total: true,
      createdAt: true,
      comprobanteSubidoEn: true,
      pagadoEn: true,
      paywayCuotas: true,
      paywayOperationId: true,
      items: {
        select: {
          nombreProducto: true,
          variante: true,
          cantidad: true,
          precioUnitario: true,
          condicion: true,
          descuentoTransferencia: true,
          product: { select: { permiteCuotas: true } },
        },
      },
    },
  });

  if (!order) return null;

  return {
    id: order.id,
    nombreCliente: order.nombreCliente,
    total: order.total.toNumber(),
    createdAt: order.createdAt,
    comprobanteSubidoEn: order.comprobanteSubidoEn,
    pagadoEn: order.pagadoEn,
    paywayCuotas: order.paywayCuotas,
    tienePagoTarjetaIniciado: Boolean(order.paywayOperationId),
    items: order.items.map((item) => ({
      nombreProducto: item.nombreProducto,
      variante: item.variante,
      cantidad: item.cantidad,
      precioUnitario: item.precioUnitario.toNumber(),
      condicion: item.condicion,
      descuentoTransferencia: item.descuentoTransferencia,
      permiteCuotas: item.product?.permiteCuotas ?? true,
    })),
  };
}
