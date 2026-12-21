"use client";

import { useState } from "react";

import { WhatsappIcon } from "@/components/icons/social";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

/** Popup que se abre al volver de Payway con el pago aprobado, o al
 * finalizar la compra por transferencia: invita a
 * coordinar el envío o retiro por WhatsApp (número de /admin/configuracion,
 * con el número de pedido ya escrito en el mensaje). Al cerrarlo se quita
 * ?pago=ok de la URL (si está) para que no vuelva a abrirse al recargar. */
export function PedidoGraciasDialog({
  whatsappHref,
}: {
  whatsappHref: string | null;
}) {
  const [open, setOpen] = useState(true);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      const url = new URL(window.location.href);
      url.searchParams.delete("pago");
      window.history.replaceState(null, "", url);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex flex-col items-center gap-0 px-8 py-12 text-center sm:max-w-md">
        <DialogTitle className="text-lime font-heading text-3xl font-extrabold tracking-[-0.02em]">
          ¡Gracias por tu compra!
        </DialogTitle>
        <DialogDescription className="text-foreground mt-10 max-w-xs text-xl leading-snug">
          {whatsappHref
            ? "Coordiná personalmente el envío o retiro de tu producto"
            : "Te vamos a contactar para coordinar el envío o retiro de tu producto"}
        </DialogDescription>
        {whatsappHref && (
          <Button asChild size="lg" className="mt-6 gap-2 px-5">
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
              <WhatsappIcon className="size-5" />
              WhatsApp
            </a>
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
