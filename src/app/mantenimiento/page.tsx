import type { Metadata } from "next";
import Image from "next/image";
import { Mail } from "lucide-react";

import { InstagramIcon, WhatsappIcon } from "@/components/icons/social";
import { getSiteSettings } from "@/lib/site-data";

// Página que ve todo el público mientras SITIO_EN_MANTENIMIENTO está en
// true (ver src/lib/maintenance.ts y src/middleware.ts). Fuera del grupo
// (site) a propósito: sin header/footer, que linkean al resto de la tienda.
export const metadata: Metadata = {
  title: "Volvemos pronto | SF ProPadel",
  robots: { index: false, follow: false },
};

// Los datos de contacto salen de /admin/configuracion; se refrescan cada hora.
export const revalidate = 3600;

export default async function MantenimientoPage() {
  const settings = await getSiteSettings();
  const whatsapp = settings?.whatsapp?.replace(/\D/g, "");

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-white px-6 py-16 text-center">
      {/* PNG chico y fijo: sin optimizar, no gasta transformaciones. */}
      <Image
        src="/logo.png"
        alt="SF ProPadel"
        width={566}
        height={240}
        unoptimized
        priority
        className="h-auto w-[180px]"
      />
      <h1 className="font-heading text-primary mt-10 text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">
        Estamos preparando algo nuevo
      </h1>
      <p className="text-muted-foreground mt-3 max-w-md text-sm sm:text-base">
        La tienda online está en mantenimiento por unos días. Mientras tanto,
        escribinos y te ayudamos con tu compra.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {whatsapp && (
          <a
            href={`https://wa.me/${whatsapp}`}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-primary text-primary-foreground inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold hover:opacity-90"
          >
            <WhatsappIcon className="size-5" />
            WhatsApp
          </a>
        )}
        {settings?.instagram && (
          <a
            href={settings.instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="border-border text-foreground hover:bg-muted inline-flex items-center gap-2 rounded-lg border px-5 py-3 text-sm font-semibold"
          >
            <InstagramIcon className="size-5" />
            Instagram
          </a>
        )}
        {settings?.email && (
          <a
            href={`mailto:${settings.email}`}
            className="border-border text-foreground hover:bg-muted inline-flex items-center gap-2 rounded-lg border px-5 py-3 text-sm font-semibold"
          >
            <Mail className="size-5" />
            {settings.email}
          </a>
        )}
      </div>
    </main>
  );
}
