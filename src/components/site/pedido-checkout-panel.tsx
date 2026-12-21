"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, CreditCard, Landmark } from "lucide-react";
import { toast } from "sonner";

import { finalizeOrder, startCardPayment } from "@/app/(site)/actions";
import { ComprobanteUploader } from "@/components/site/comprobante-uploader";
import { CopyField } from "@/components/site/copy-field";
import { PedidoGraciasDialog } from "@/components/site/pedido-gracias-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type PaymentField = { label: string; value: string; copyable?: boolean };

export type CardPaymentOptions = {
  total: number;
  cuotas: number[];
  cuotasSinInteres: boolean;
};

type Metodo = "transferencia" | "tarjeta";

export type PedidoTotales = {
  total: number;
  totalConDescuento: number;
  // Porcentaje común a todos los ítems con descuento (null si varían).
  descuentoTransferencia: number | null;
  tieneDescuento: boolean;
};

/** Owns step 2 of checkout. Two ways to pay:
 * - Transferencia: payment info + comprobante upload + "Finalizar compra".
 *   The button stays disabled until a comprobante is staged (uploaded to
 *   Storage, not yet persisted to the Order) — pressing it is the one moment
 *   finalizeOrder runs, persisting the path and firing the owner
 *   notification (with the file attached) exactly once.
 * - Tarjeta (only when Payway is configured, `card` != null): picks the
 *   cuotas and redirects to Payway's hosted payment page. Payway sends the
 *   customer back to /pedido/[orderId], where the server verifies the
 *   payment with Payway itself before marking the order as paid. */
export function PedidoCheckoutPanel({
  orderId,
  paymentFields,
  alreadyFinalized,
  paidByCard,
  paidCuotas,
  card,
  pagoCancelado,
  pagoPendiente,
  totales,
  resumenItems,
  whatsappGraciasHref,
  mostrarGraciasTarjeta,
}: {
  orderId: string;
  paymentFields: PaymentField[];
  alreadyFinalized: boolean;
  paidByCard: boolean;
  paidCuotas: number | null;
  card: CardPaymentOptions | null;
  pagoCancelado: boolean;
  pagoPendiente: boolean;
  totales: PedidoTotales;
  resumenItems: React.ReactNode;
  // Popup de "¡Gracias por tu compra!" con WhatsApp para coordinar el
  // envío: al volver de Payway con el pago aprobado, o al finalizar la
  // compra por transferencia.
  whatsappGraciasHref: string | null;
  mostrarGraciasTarjeta: boolean;
}) {
  const [comprobantePath, setComprobantePath] = useState<string | null>(null);
  const [finalized, setFinalized] = useState(alreadyFinalized);
  // true solo justo después de "Finalizar compra" (no al recargar).
  const [graciasTransferencia, setGraciasTransferencia] = useState(false);
  const [metodo, setMetodo] = useState<Metodo>(
    card && (pagoCancelado || pagoPendiente) ? "tarjeta" : "transferencia",
  );
  const [cuotas, setCuotas] = useState(String(card?.cuotas[0] ?? 1));
  const [isPending, startTransition] = useTransition();
  const [isRedirecting, startRedirect] = useTransition();

  function handleFinalize() {
    if (!comprobantePath) return;
    startTransition(async () => {
      const result = await finalizeOrder(orderId, comprobantePath);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setFinalized(true);
      setGraciasTransferencia(true);
    });
  }

  function handleCardPayment() {
    startRedirect(async () => {
      const result = await startCardPayment(orderId, Number(cuotas));
      if (!result.success) {
        toast.error(result.error);
        if (result.alreadyPaid) window.location.reload();
        return;
      }
      window.location.assign(result.paymentLink);
      // Keep the button disabled while the browser navigates away.
      await new Promise(() => {});
    });
  }

  // El descuento es solo por transferencia: con "Tarjeta" elegida (o ya
  // pagado con tarjeta) se muestra el total de lista, que es lo que cobra
  // Payway.
  const mostrarDescuento =
    totales.tieneDescuento && !paidByCard && metodo === "transferencia";

  const resumen = (
    <div className="border-border mt-6 flex flex-col gap-2 border-t pt-4">
      <p className="text-sm font-semibold">Resumen del pedido</p>
      {resumenItems}
      <div className="mt-1 flex items-center justify-between border-t pt-2 text-sm font-semibold">
        <span>Total</span>
        <span
          className={cn(
            "font-heading text-lg font-extrabold",
            mostrarDescuento && "text-muted-foreground line-through",
          )}
        >
          {formatCurrency(totales.total)}
        </span>
      </div>
      {mostrarDescuento && (
        <div className="flex items-center justify-between text-sm font-semibold">
          <span className="text-primary">
            Total con descuento por transferencia
            {totales.descuentoTransferencia !== null &&
              ` (${totales.descuentoTransferencia}%)`}
          </span>
          <span className="font-heading text-primary text-lg font-extrabold">
            {formatCurrency(totales.totalConDescuento)}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      {resumen}
      {renderPago()}
    </>
  );

  function renderPago() {
    if (paidByCard) {
      return (
        <>
          <div className="bg-muted mt-4 flex items-center gap-2 rounded-lg p-3 text-sm">
            <CheckCircle2 className="text-primary size-4 shrink-0" />
            <span>
              ¡Pago aprobado! Pagaste con tarjeta
              {paidCuotas && paidCuotas > 1 ? ` en ${paidCuotas} cuotas` : ""}.
              Te contactaremos pronto para coordinar la entrega.
            </span>
          </div>
          <Button asChild size="lg" className="mt-4 w-full">
            <Link href="/">Volver</Link>
          </Button>
          {mostrarGraciasTarjeta && (
            <PedidoGraciasDialog whatsappHref={whatsappGraciasHref} />
          )}
        </>
      );
    }

    if (finalized) {
      return (
        <>
          <div className="bg-muted mt-4 flex items-center gap-2 rounded-lg p-3 text-sm">
            <CheckCircle2 className="text-primary size-4 shrink-0" />
            <span>
              ¡Listo! Tu pedido fue confirmado, te contactaremos pronto.
            </span>
          </div>
          <Button asChild size="lg" className="mt-4 w-full">
            <Link href="/">Volver</Link>
          </Button>
          {graciasTransferencia && (
            <PedidoGraciasDialog whatsappHref={whatsappGraciasHref} />
          )}
        </>
      );
    }

    const transferencia = (
      <>
        {paymentFields.length > 0 && (
          <div className="bg-muted mt-4 flex flex-col gap-1 rounded-lg p-3">
            <p className="text-sm font-semibold">Datos para transferir</p>
            <div className="divide-border divide-y">
              {paymentFields.map((field) => (
                <CopyField
                  key={field.label}
                  label={field.label}
                  value={field.value}
                  copyable={field.copyable}
                />
              ))}
            </div>
          </div>
        )}

        <div className="mt-4">
          <ComprobanteUploader
            orderId={orderId}
            onUploaded={setComprobantePath}
          />
        </div>

        <Button
          type="button"
          size="lg"
          onClick={handleFinalize}
          disabled={!comprobantePath || isPending}
          className="mt-4 w-full"
        >
          {isPending ? "Confirmando..." : "Finalizar compra"}
        </Button>
      </>
    );

    if (!card) return transferencia;

    const cuotasNumber = Number(cuotas);

    return (
      <>
        <div className="mt-6 flex flex-col gap-2">
          <p className="text-sm font-semibold">¿Cómo querés pagar?</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            <MetodoOption
              selected={metodo === "transferencia"}
              onSelect={() => setMetodo("transferencia")}
              icon={<Landmark className="size-4" />}
              label="Transferencia"
            />
            <MetodoOption
              selected={metodo === "tarjeta"}
              onSelect={() => setMetodo("tarjeta")}
              icon={<CreditCard className="size-4" />}
              label="Tarjeta"
            />
          </div>
        </div>

        {metodo === "transferencia" ? (
          transferencia
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {pagoCancelado && (
              <p className="bg-muted flex items-center gap-2 rounded-lg p-3 text-sm">
                <AlertCircle className="text-muted-foreground size-4 shrink-0" />
                No se completó el pago. Podés intentarlo de nuevo.
              </p>
            )}
            {pagoPendiente && !pagoCancelado && (
              <p className="bg-muted flex items-center gap-2 rounded-lg p-3 text-sm">
                <AlertCircle className="text-muted-foreground size-4 shrink-0" />
                Todavía no recibimos la aprobación del pago. Si ya pagaste,
                recargá la página en unos minutos.
              </p>
            )}

            {card.cuotas.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cuotas" className="text-sm font-medium">
                  Cuotas
                </label>
                <Select value={cuotas} onValueChange={setCuotas}>
                  <SelectTrigger id="cuotas" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {card.cuotas.map((option) => (
                      <SelectItem key={option} value={String(option)}>
                        {option === 1
                          ? `1 pago de ${formatCurrency(card.total)}`
                          : `${option} cuotas de ${formatCurrency(card.total / option)}${
                              card.cuotasSinInteres ? " sin interés" : ""
                            }`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <Button
              type="button"
              size="lg"
              onClick={handleCardPayment}
              disabled={isRedirecting}
              className="w-full"
            >
              {isRedirecting
                ? "Redirigiendo a Payway..."
                : cuotasNumber > 1
                  ? `Pagar en ${cuotasNumber} cuotas`
                  : "Pagar con tarjeta"}
            </Button>
            <p className="text-muted-foreground text-center text-xs">
              Vas a completar el pago con tu tarjeta en el sitio seguro de
              Payway.
            </p>
          </div>
        )}
      </>
    );
  }
}

function MetodoOption({
  selected,
  onSelect,
  icon,
  label,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors",
        selected
          ? "border-primary bg-primary/5 text-primary"
          : "border-border text-foreground hover:bg-muted",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
