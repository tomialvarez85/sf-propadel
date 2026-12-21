import "server-only";

/** Cliente mínimo de Payway (ex Decidir) — "link de pago": Payway aloja el
 * formulario de tarjeta, así que los datos de la tarjeta nunca pasan por
 * este sitio. Mismos endpoints que usa el SDK oficial
 * (github.com/payway-ar/sdk-php-ventaonline, RESTClient.php):
 *   POST {base}/api/v1/checkout-payment-button/link        → crea el link
 *   GET  {base}/api/v1/checkout-payment-button/get-history → estado del link
 * Ambos con la API key PRIVADA en el header `apikey`.
 *
 * Variables de entorno (ver .env.example):
 *   PAYWAY_ENV          "test" (sandbox, default) | "prod"
 *   PAYWAY_SITE_ID      Site ID del comercio
 *   PAYWAY_PUBLIC_KEY   API Key pública
 *   PAYWAY_PRIVATE_KEY  API Key privada (secreta, solo servidor) */

const BASE_URLS = {
  test: "https://developers.decidir.com",
  prod: "https://ventasonline.payway.com.ar",
} as const;

// Identifica a este sitio ante Payway. get-history solo devuelve los links
// creados con el MISMO valor, así que crear y consultar deben compartirlo.
const ORIGIN_PLATFORM = "SF-ProPadel";

// Payway acepta una sola cantidad de cuotas por link (probado en sandbox:
// [3] o [12] funcionan, [1, 3] devuelve error), así que el cliente la elige
// en /pedido/[orderId] antes de ir a pagar.
export const PAYWAY_CUOTAS_POSIBLES = [1, 3, 6, 9, 12, 18, 24] as const;

type PaywayConfig = {
  baseUrl: string;
  siteId: string;
  publicKey: string;
  privateKey: string;
};

function getConfig(): PaywayConfig | null {
  const siteId = process.env.PAYWAY_SITE_ID;
  const publicKey = process.env.PAYWAY_PUBLIC_KEY;
  const privateKey = process.env.PAYWAY_PRIVATE_KEY;
  if (!siteId || !publicKey || !privateKey) return null;
  const env = process.env.PAYWAY_ENV === "prod" ? "prod" : "test";
  return { baseUrl: BASE_URLS[env], siteId, publicKey, privateKey };
}

export function isPaywayConfigured(): boolean {
  return getConfig() !== null;
}

/** Cuotas que se le ofrecen al cliente: las posibles hasta el máximo de
 * /admin/configuracion, o solo 1 si algún producto del pedido no permite
 * cuotas. */
export function getCuotasDisponibles(
  maxCuotas: number | null | undefined,
  todosPermitenCuotas: boolean,
): number[] {
  if (!todosPermitenCuotas) return [1];
  const max = Math.max(1, maxCuotas ?? 1);
  const opciones = PAYWAY_CUOTAS_POSIBLES.filter((c) => c <= max) as number[];
  if (!opciones.includes(max) && max <= 24) opciones.push(max);
  return opciones;
}

export type PaywayLinkInput = {
  orderId: string;
  total: number;
  cuotas: number;
  items: { descripcion: string; precioUnitario: number; cantidad: number }[];
  successUrl: string;
  cancelUrl: string;
  notificationsUrl: string;
};

export type PaywayLinkResult =
  | { success: true; operationId: string; paymentLink: string }
  | { success: false; error: string };

const round2 = (value: number) => Math.round(value * 100) / 100;

export async function createPaywayLink(
  input: PaywayLinkInput,
): Promise<PaywayLinkResult> {
  const config = getConfig();
  if (!config) {
    return { success: false, error: "El pago con tarjeta no está configurado." };
  }

  const body = {
    origin_platform: ORIGIN_PLATFORM,
    site: config.siteId,
    public_apikey: config.publicKey,
    template_id: 1,
    id: input.orderId,
    total_price: round2(input.total),
    installments: [input.cuotas],
    // 24 h: suficiente para que el cliente complete el pago con calma.
    life_time: 24 * 60 * 60,
    products: input.items.map((item, index) => ({
      id: index + 1,
      value: round2(item.precioUnitario),
      description: item.descripcion.slice(0, 100),
      quantity: item.cantidad,
    })),
    // success_url y redirect_url son mutuamente excluyentes en Payway.
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    notifications_url: input.notificationsUrl,
  };

  try {
    const response = await fetch(
      `${config.baseUrl}/api/v1/checkout-payment-button/link`,
      {
        method: "POST",
        headers: {
          apikey: config.privateKey,
          "content-type": "application/json",
          "cache-control": "no-cache",
        },
        body: JSON.stringify(body),
        cache: "no-store",
      },
    );
    const data = (await response.json().catch(() => null)) as {
      operation_id?: string;
      payment_link?: string;
    } | null;

    if (!response.ok || !data?.operation_id || !data.payment_link) {
      console.error(
        `Payway rechazó la creación del link (pedido ${input.orderId}, HTTP ${response.status}):`,
        data,
      );
      return { success: false, error: "No se pudo iniciar el pago con tarjeta." };
    }

    return {
      success: true,
      operationId: data.operation_id,
      paymentLink: data.payment_link,
    };
  } catch (error) {
    console.error(`No se pudo contactar a Payway (pedido ${input.orderId}):`, error);
    return { success: false, error: "No se pudo iniciar el pago con tarjeta." };
  }
}

export type PaywayLinkStatus = {
  // Valores vistos en sandbox: "creado" (sin pagar) y "aprobado".
  status: string;
  amount: number;
  installments: number | null;
  chargeId: string | null;
};

/** Estado actual de un link según Payway. null = no se pudo consultar
 * (error de red, link inexistente) — el llamador lo trata como "sin
 * novedades" y vuelve a consultar más tarde. */
export async function getPaywayLinkStatus(
  operationId: string,
): Promise<PaywayLinkStatus | null> {
  const config = getConfig();
  if (!config) return null;

  const params = new URLSearchParams({
    platform: ORIGIN_PLATFORM,
    site_id: config.siteId,
    operation_id: operationId,
  });

  try {
    const response = await fetch(
      `${config.baseUrl}/api/v1/checkout-payment-button/get-history?${params}`,
      {
        headers: { apikey: config.privateKey, "cache-control": "no-cache" },
        cache: "no-store",
      },
    );
    if (!response.ok) {
      console.error(
        `Payway no devolvió el estado de ${operationId} (HTTP ${response.status}).`,
      );
      return null;
    }
    const data = (await response.json()) as {
      history?: {
        operation_id?: string;
        status?: string;
        amount?: number;
        installments?: number;
        charge_id?: string;
      }[];
    };
    const entry = data.history?.find((item) => item.operation_id === operationId);
    if (!entry?.status) return null;

    return {
      status: entry.status.toLowerCase(),
      amount: Number(entry.amount ?? 0),
      installments: entry.installments ?? null,
      chargeId: entry.charge_id || null,
    };
  } catch (error) {
    console.error(`No se pudo consultar el estado de ${operationId} en Payway:`, error);
    return null;
  }
}
