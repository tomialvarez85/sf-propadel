import "server-only";

/** Aviso por WhatsApp al dueño cuando entra una compra, vía CallMeBot
 * (https://www.callmebot.com/blog/free-api-whatsapp-messages/). CallMeBot
 * solo manda mensajes al MISMO número que lo activó, así que cada persona
 * que quiera recibir avisos activa su número y obtiene su propia apikey.
 *
 * Variable de entorno CALLMEBOT_WHATSAPP: uno o más destinatarios
 * "telefono:apikey" separados por coma, teléfono con código de país, p. ej.
 *   CALLMEBOT_WHATSAPP=5493511234567:123456,5493517654321:654321
 * Sin la variable no se manda nada (y no es un error). */

type Destinatario = { phone: string; apikey: string };

function getDestinatarios(): Destinatario[] {
  return (process.env.CALLMEBOT_WHATSAPP ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [phone, apikey] = entry.split(":").map((part) => part.trim());
      return { phone: (phone ?? "").replace(/\D/g, ""), apikey: apikey ?? "" };
    })
    .filter((d) => d.phone && d.apikey);
}

/** Nunca lanza: un aviso que falla solo se registra en el log, la compra
 * ya está confirmada igual. */
export async function sendWhatsappNotification(text: string): Promise<void> {
  const destinatarios = getDestinatarios();
  if (destinatarios.length === 0) return;

  await Promise.all(
    destinatarios.map(async ({ phone, apikey }) => {
      const params = new URLSearchParams({ phone: `+${phone}`, text, apikey });
      try {
        const response = await fetch(
          `https://api.callmebot.com/whatsapp.php?${params}`,
          { cache: "no-store", signal: AbortSignal.timeout(15000) },
        );
        // CallMeBot responde 203 (no un error HTTP) con apikey inválida:
        // el problema solo aparece en el texto de la respuesta.
        const body = await response.text().catch(() => "");
        if (response.status !== 200 || /invalid|error/i.test(body)) {
          console.error(
            `CallMeBot no envió el aviso a ...${phone.slice(-4)} (HTTP ${response.status}): ${body
              .replace(/<[^>]*>/g, " ")
              .replace(/\s+/g, " ")
              .slice(0, 200)}`,
          );
        }
      } catch (error) {
        console.error(
          `No se pudo enviar el aviso por WhatsApp a ...${phone.slice(-4)}:`,
          error,
        );
      }
    }),
  );
}
