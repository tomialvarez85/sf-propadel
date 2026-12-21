import { NextRequest, NextResponse } from "next/server";

import { syncPaywayPayment } from "@/lib/order-payment";

// Aviso de Payway (notifications_url del link de pago, ver
// startCardPayment en (site)/actions.ts). El cuerpo del aviso no se usa
// para nada: cualquiera podría llamar a esta URL, así que solo dispara la
// misma verificación servidor-a-servidor que /pedido/[orderId]. Sirve para
// confirmar el pedido (y mandar los emails) aunque el cliente cierre la
// pestaña antes de que Payway lo redirija de vuelta al sitio.
export async function POST(req: NextRequest) {
  const orderId = req.nextUrl.searchParams.get("pedido");
  if (!orderId) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  try {
    const pagado = await syncPaywayPayment(orderId);
    return NextResponse.json({ ok: true, pagado });
  } catch (error) {
    console.error(`Aviso de Payway: no se pudo verificar el pedido ${orderId}:`, error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
