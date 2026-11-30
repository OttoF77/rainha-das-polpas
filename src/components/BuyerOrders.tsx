"use client";

import { useEffect, useState, type FormEvent } from "react";
import { MAX_PROOF_BYTES, PROOF_TYPES, type BuyerOrder } from "@/lib/buyer-orders";
import { formatMoney } from "@/lib/cart";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { fetchBuyerOrders, sendBuyerProof } from "@/services/regional-pricing-api";

const action = "touch-target rounded-lg border border-slate-300 px-3 text-sm font-bold disabled:opacity-60";

export function BuyerOrders({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ page: number; orders: BuyerOrder[]; totalPages: number }>();
  const [error, setError] = useState("");
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    fetchBuyerOrders(page, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (!data) {
        setResult(undefined);
        setError("Sua sessão expirou. Entre novamente.");
        onUnauthorized();
        return;
      }
      setError("");
      setResult({ page, ...data });
    }).catch(() => {
      if (!controller.signal.aborted) setError("Não foi possível consultar seus pedidos. Tente atualizar.");
    });
    return () => controller.abort();
  }, [page, revision, onUnauthorized]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const current = result?.page === page ? result : undefined;
  return (
    <section aria-labelledby="buyer-orders-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="buyer-orders-title" className="font-display text-lg font-bold">Meus Pedidos</h3>
        <button type="button" className={action} onClick={refresh}>Atualizar pedidos</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!error && !current && <p role="status">Carregando pedidos…</p>}
      {current?.orders.length === 0 && <p className="text-sm">Você ainda não tem pedidos nesta página.</p>}
      {current?.orders.map((order) => (
        <OrderCard key={order.orderId} order={order} refresh={refresh} onUnauthorized={onUnauthorized} />
      ))}
      {(page > 1 || (current?.totalPages ?? 0) > 1) && (
        <nav aria-label="Páginas de pedidos" className="flex items-center gap-2">
          <button type="button" className={action} disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <span className="text-sm">Página {page}</span>
          <button type="button" className={action} disabled={!current || page >= current.totalPages} onClick={() => setPage(page + 1)}>Próxima</button>
        </nav>
      )}
    </section>
  );
}

function OrderCard({ order, refresh, onUnauthorized }: {
  order: BuyerOrder;
  refresh: () => void;
  onUnauthorized: () => void;
}) {
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [sending, setSending] = useState(false);
  const { invoice } = order;
  const awaitingPix = invoice && invoice.balance > 0 && ["Pending", "Partial", "Overdue"].includes(invoice.status);
  const status = invoice?.status === "Paid" ? "Pago"
    : awaitingPix ? "Entregue / Aguardando PIX"
    : order.status === "Confirmado" ? "Aguardando Separação" : order.status;

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const file = new FormData(form).get("file");
    if (!(file instanceof File) || !PROOF_TYPES.includes(file.type) || file.size <= 0 || file.size > MAX_PROOF_BYTES) {
      setFeedback({ text: "Envie uma foto PNG ou JPEG de até 5 MB.", error: true });
      return;
    }
    setSending(true);
    setFeedback(undefined);
    try {
      const result = await sendBuyerProof(order.orderId, file, AbortSignal.timeout(15_000));
      if (result.status === 401) onUnauthorized();
      if (!result.ok) {
        setFeedback({ text: result.message || "Não foi possível enviar o comprovante.", error: true });
        return;
      }
      form.reset();
      setFeedback({ text: "Comprovante enviado para conferência." });
      refresh();
    } catch {
      setFeedback({ text: "Não foi possível confirmar o envio. Atualize seus pedidos ou envie pelo WhatsApp.", error: true });
    } finally {
      setSending(false);
    }
  }

  return (
    <article className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
      <h4 className="font-bold">{order.protocol}</h4>
      <p>{status} · {formatMoney(order.total)}</p>
      {order.invoiceUnavailable && <p>Dados PIX indisponíveis no momento. Atualize seus pedidos.</p>}
      {awaitingPix && (
        <>
          <p>Saldo a pagar <strong>{formatMoney(invoice.balance)}</strong></p>
          <p className="wrap-anywhere">Chave PIX <strong>{invoice.pixKey}</strong></p>
          {invoice.hasProof ? (
            <p>Comprovante recebido para conferência.</p>
          ) : (
            <form onSubmit={upload} className="space-y-2">
              <label className="block">
                Foto do comprovante (PNG ou JPEG, até 5 MB)
                <input className="order-input" type="file" name="file" accept={PROOF_TYPES.join(",")} required disabled={sending} />
              </label>
              <button type="submit" className={action} disabled={sending}>{sending ? "Enviando…" : "Enviar comprovante"}</button>
            </form>
          )}
          <a className="inline-flex touch-target items-center font-bold underline" target="_blank" rel="noopener noreferrer"
            href={buildWhatsAppUrl(`Olá! Gostaria de enviar o comprovante PIX do pedido ${order.protocol}, fatura ${invoice.id}.`)}>
            Enviar comprovante pelo WhatsApp
          </a>
        </>
      )}
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </article>
  );
}
