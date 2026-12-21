"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type SyntheticEvent } from "react";
import { useCart } from "@/hooks/useCart";
import {
  DELIVERY_DISCREPANCY_CATEGORIES,
  MAX_PROOF_BYTES,
  ORDER_FILTER_OPTIONS,
  PROOF_TYPES,
  canCancelBuyerOrder,
  canReportDeliveryFeedback,
  formatBuyerOrderStatus,
  formatOrderDate,
  getDiscrepancyCategoryLabel,
  getOrderProgress,
  getOrderStatusTone,
  isOrderAwaitingPix,
  matchesOrderFilter,
  type BuyerOrder,
  type BuyerOrderItem,
  type DeliveryDiscrepancyCategory,
  type DeliveryFeedbackResult,
  type OrderFilterBucket,
  type OrderStatusTone,
} from "@/lib/buyer-orders";
import { formatMoney, type StockAdjustment } from "@/lib/cart";
import { buildDeliveryDiscrepancyWhatsAppUrl, buildWhatsAppUrl } from "@/lib/whatsapp";
import { cancelBuyerOrder, fetchBuyerOrderDetail, fetchBuyerOrders, sendBuyerProof, submitDeliveryFeedback } from "@/services/regional-pricing-api";

const action = "touch-target rounded-lg border border-slate-300 px-3 text-sm font-bold disabled:opacity-60";
const primaryAction = "touch-target rounded-lg bg-store-green px-3 text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60";
const dangerAction = "touch-target rounded-lg border border-red-200 px-3 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-60";
const dangerPrimaryAction = "touch-target rounded-lg bg-red-700 px-3 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60";

const TONE_DOT_CLASSES: Record<OrderStatusTone, string> = {
  emerald: "bg-store-green",
  amber: "bg-amber-500",
  sky: "bg-sky-600",
  red: "bg-red-600",
  slate: "bg-slate-400",
};

export function BuyerOrders({ onUnauthorized, onOpenCart }: { onUnauthorized: () => void; onOpenCart?: () => void }) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<OrderFilterBucket>("all");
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
  const filteredOrders = current ? current.orders.filter((order) => matchesOrderFilter(order, filter)) : [];
  return (
    <section aria-labelledby="buyer-orders-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="buyer-orders-title" className="font-display text-lg font-bold">Meus Pedidos</h3>
        <button type="button" className={action} onClick={refresh}>Atualizar pedidos</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!error && !current && <p role="status">Carregando pedidos…</p>}
      {current && current.orders.length > 0 && (
        <div role="group" aria-label="Filtrar pedidos por status" className="flex flex-wrap gap-1.5">
          {ORDER_FILTER_OPTIONS.map((opt) => {
            const count = current.orders.filter((order) => matchesOrderFilter(order, opt.id)).length;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={filter === opt.id}
                onClick={() => setFilter(opt.id)}
                className={`touch-target rounded-full border px-3 text-xs font-semibold transition-colors ${
                  filter === opt.id
                    ? "border-store-green bg-store-green text-white"
                    : "border-slate-200 bg-white text-sysotto-navy-dark hover:bg-emerald-50"
                }`}
              >
                {opt.label} ({count})
              </button>
            );
          })}
        </div>
      )}
      {current?.orders.length === 0 && <p className="text-sm">Você ainda não tem pedidos nesta página.</p>}
      {current && current.orders.length > 0 && filteredOrders.length === 0 && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-store-muted/50 p-3 text-sm">
          <p>Nenhum pedido neste filtro nesta página.</p>
          <button type="button" className={action} onClick={() => setFilter("all")}>
            Mostrar todos os pedidos
          </button>
        </div>
      )}
      {filteredOrders.map((order) => (
        <OrderCard
          key={order.orderId}
          order={order}
          refresh={refresh}
          onUnauthorized={onUnauthorized}
          onOpenCart={onOpenCart}
        />
      ))}
      {(page > 1 || (current?.totalPages ?? 0) > 1) && (
        <nav aria-label="Páginas de pedidos" className="flex items-center gap-2">
          <button
            type="button"
            className={action}
            disabled={page === 1}
            onClick={() => {
              setFilter("all");
              setPage(page - 1);
            }}
          >
            Anterior
          </button>
          <span className="text-sm">Página {page}</span>
          <button
            type="button"
            className={action}
            disabled={!current || page >= current.totalPages}
            onClick={() => {
              setFilter("all");
              setPage(page + 1);
            }}
          >
            Próxima
          </button>
        </nav>
      )}
    </section>
  );
}

function resolveItemName(item: BuyerOrderItem, products: ReturnType<typeof useCart>["products"]): string {
  if (item.productName) return item.productName;
  if (item.productId) {
    const key = item.productId.toLowerCase();
    const match = products.find(
      (product) => product.sysottoProductId?.toLowerCase() === key || product.id.toLowerCase() === key,
    );
    if (match) return match.nome;
  }
  return "Produto";
}

function OrderCard({ order, refresh, onUnauthorized, onOpenCart }: {
  order: BuyerOrder;
  refresh: () => void;
  onUnauthorized: () => void;
  onOpenCart?: () => void;
}) {
  const { products, reorderOrderItems, refreshCatalog } = useCart();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [sending, setSending] = useState(false);
  const [loadedDetail, setLoadedDetail] = useState<BuyerOrder>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const detailInFlight = useRef(false);
  const [reordering, setReordering] = useState(false);
  const [reorderFeedback, setReorderFeedback] = useState<{
    text: string;
    error?: boolean;
    adjustments?: StockAdjustment[];
    showCartLink?: boolean;
  }>();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelFeedback, setCancelFeedback] = useState<{
    text: string;
    error?: boolean;
    showWhatsApp?: boolean;
  }>();
  const [pixCopyStatus, setPixCopyStatus] = useState<"copied" | "error" | null>(null);
  const [deliveryRecord, setDeliveryRecord] = useState<DeliveryFeedbackResult>();
  const [confirmingReceipt, setConfirmingReceipt] = useState(false);
  const [reportingDiscrepancy, setReportingDiscrepancy] = useState(false);
  const [discrepancyCategory, setDiscrepancyCategory] = useState<DeliveryDiscrepancyCategory>("missing_item");
  const [discrepancyItems, setDiscrepancyItems] = useState("");
  const [discrepancyNotes, setDiscrepancyNotes] = useState("");
  const [submittingDiscrepancy, setSubmittingDiscrepancy] = useState(false);
  const [deliveryError, setDeliveryError] = useState("");
  const feedbackId = useId();

  const { invoice } = order;
  const awaitingPix = isOrderAwaitingPix(order);
  const status = formatBuyerOrderStatus(order);
  const progress = getOrderProgress(order);
  const tone = getOrderStatusTone(order);
  const cancellable = canCancelBuyerOrder(order);
  const canGiveDeliveryFeedback = canReportDeliveryFeedback(order);

  async function handleConfirmReceipt() {
    if (confirmingReceipt || submittingDiscrepancy) return;
    setConfirmingReceipt(true);
    setDeliveryError("");
    try {
      const result = await submitDeliveryFeedback(
        order.orderId,
        { kind: "confirmed" },
        AbortSignal.timeout(15_000),
      );
      if (result.status === 401) {
        onUnauthorized();
        return;
      }
      if (!result.ok || !result.success || !result.kind) {
        setDeliveryError(result.message || "Não foi possível confirmar o recebimento agora. Tente novamente ou fale pelo WhatsApp.");
        return;
      }
      setDeliveryRecord({
        success: true,
        orderId: result.orderId ?? order.orderId,
        protocol: result.protocol ?? order.protocol,
        kind: result.kind,
        category: result.category,
        referenceId: result.referenceId,
        recordedAtUtc: result.recordedAtUtc ?? new Date().toISOString(),
        channel: result.channel ?? "support_queue",
        message: result.message || "Recebimento confirmado com sucesso. Obrigado pelo retorno!",
      });
      setReportingDiscrepancy(false);
      setDeliveryError("");
    } finally {
      setConfirmingReceipt(false);
    }
  }

  async function handleDiscrepancySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingDiscrepancy || confirmingReceipt) return;
    const trimmedNotes = discrepancyNotes.trim();
    if (trimmedNotes.length < 5) {
      setDeliveryError("Descreva brevemente o ocorrido (pelo menos 5 caracteres).");
      return;
    }
    setSubmittingDiscrepancy(true);
    setDeliveryError("");
    try {
      const trimmedItems = discrepancyItems.trim();
      const result = await submitDeliveryFeedback(
        order.orderId,
        {
          kind: "discrepancy",
          category: discrepancyCategory,
          ...(trimmedItems ? { affectedItems: trimmedItems } : {}),
          notes: trimmedNotes,
        },
        AbortSignal.timeout(15_000),
      );
      if (result.status === 401) {
        onUnauthorized();
        return;
      }
      if (!result.ok || !result.success || !result.kind) {
        setDeliveryError(result.message || "Não foi possível registrar a divergência agora. Tente novamente ou fale pelo WhatsApp.");
        return;
      }
      setDeliveryRecord({
        success: true,
        orderId: result.orderId ?? order.orderId,
        protocol: result.protocol ?? order.protocol,
        kind: result.kind,
        category: result.category ?? discrepancyCategory,
        referenceId: result.referenceId,
        recordedAtUtc: result.recordedAtUtc ?? new Date().toISOString(),
        channel: result.channel ?? "support_queue",
        message: result.message || "Divergência registrada! Nossa equipe vai analisar e retornar o quanto antes.",
      });
      setReportingDiscrepancy(false);
      setDeliveryError("");
    } finally {
      setSubmittingDiscrepancy(false);
    }
  }

  async function handleCopyPixKey() {
    if (!invoice?.pixKey) return;
    try {
      await navigator.clipboard.writeText(invoice.pixKey);
      setPixCopyStatus("copied");
    } catch {
      setPixCopyStatus("error");
    }
  }

  const createdAt = loadedDetail?.createdAt ?? order.createdAt;
  const formattedDate = formatOrderDate(createdAt);
  const resolvedItems = loadedDetail?.items ?? order.items;
  const resolvedNotes = loadedDetail?.notes ?? order.notes;
  const summaryCount = resolvedItems
    ? ` (${resolvedItems.length} ${resolvedItems.length === 1 ? "item" : "itens"})`
    : "";

  async function ensureDetail(): Promise<BuyerOrder | null> {
    if (loadedDetail?.items) return loadedDetail;
    if (order.items) return order;
    if (detailInFlight.current) return null;
    detailInFlight.current = true;
    setDetailLoading(true);
    setDetailError("");
    try {
      const response = await fetchBuyerOrderDetail(order.orderId);
      if (!response) {
        onUnauthorized();
        return null;
      }
      setLoadedDetail(response.order);
      return response.order;
    } catch {
      setDetailError("Não foi possível carregar os itens do pedido.");
      return null;
    } finally {
      detailInFlight.current = false;
      setDetailLoading(false);
    }
  }

  function handleDetailsToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (event.currentTarget.open && !resolvedItems && !detailInFlight.current) {
      void ensureDetail();
    }
  }

  function handleSummaryClick(event: MouseEvent<HTMLElement>) {
    const details = event.currentTarget.parentElement as HTMLDetailsElement | null;
    if (details && !details.open && !resolvedItems && !detailInFlight.current) {
      void ensureDetail();
    }
  }

  async function handleReorder() {
    if (reordering) return;
    setReordering(true);
    setReorderFeedback(undefined);
    try {
      let items = resolvedItems;
      if (!items) {
        const detail = await ensureDetail();
        if (!detail) {
          setReorderFeedback({
            text: "Não foi possível carregar os itens deste pedido. Tente novamente.",
            error: true,
          });
          return;
        }
        items = detail.items ?? [];
      }
      if (items.length === 0) {
        setReorderFeedback({
          text: "Não há itens disponíveis neste pedido para comprar novamente.",
          error: true,
        });
        return;
      }
      const result = await reorderOrderItems(items);
      if (result.unauthorized) {
        onUnauthorized();
        return;
      }
      if (!result.ok) {
        setReorderFeedback({
          text: result.message || "Não foi possível carregar os itens no carrinho.",
          error: true,
          adjustments: result.adjustments,
        });
        return;
      }
      if (onOpenCart) {
        onOpenCart();
        return;
      }
      setReorderFeedback({
        text: result.adjustments.length > 0
          ? "Pedido carregado no carrinho com ajustes de estoque."
          : "Pedido carregado no carrinho.",
        adjustments: result.adjustments,
        showCartLink: true,
      });
    } finally {
      setReordering(false);
    }
  }

  async function handleCancelSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cancelling) return;
    setCancelling(true);
    setCancelFeedback(undefined);
    try {
      const result = await cancelBuyerOrder(
        order.orderId,
        cancelReason.trim() || undefined,
        AbortSignal.timeout(15_000),
      );
      if (result.status === 401) {
        onUnauthorized();
        return;
      }
      if (!result.ok) {
        if (result.cannotCancel) {
          setConfirmingCancel(false);
          setCancelReason("");
          refresh();
        }
        setCancelFeedback({
          text: result.message || "Não foi possível cancelar o pedido.",
          error: true,
          showWhatsApp: true,
        });
        return;
      }
      setConfirmingCancel(false);
      setCancelReason("");
      setCancelFeedback({ text: "Pedido cancelado e reserva de estoque liberada." });
      refresh();
      void refreshCatalog();
    } finally {
      setCancelling(false);
    }
  }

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
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h4 className="font-bold">{order.protocol}</h4>
        {formattedDate && (
          <time dateTime={createdAt} className="text-xs text-store-secondary">
            {formattedDate}
          </time>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${TONE_DOT_CLASSES[tone]}`} />
        <p>{status} · {formatMoney(order.total)}</p>
      </div>

      {progress.steps.length > 0 && (
        <ol
          aria-label={`Acompanhamento do pedido ${order.protocol}`}
          className="grid grid-cols-5 gap-1 pt-1"
        >
          {progress.steps.map((step) => {
            const isDone = step.state === "done";
            const isCurrent = step.state === "current";
            return (
              <li
                key={step.id}
                aria-current={isCurrent ? "step" : undefined}
                className="flex min-w-0 flex-col items-center gap-1 text-center"
              >
                <span
                  aria-hidden="true"
                  className={`flex size-5 items-center justify-center rounded-full text-[10px] font-bold ${
                    isDone
                      ? "bg-store-green text-white"
                      : isCurrent
                        ? "border-2 border-store-green bg-emerald-50 text-fern-green"
                        : "border border-slate-300 bg-white text-slate-400"
                  }`}
                >
                  {isDone ? "✓" : isCurrent ? "•" : ""}
                </span>
                <span
                  className={`w-full truncate text-[10px] leading-tight sm:text-[11px] ${
                    isDone || isCurrent ? "font-bold text-sysotto-navy-dark" : "text-store-secondary"
                  }`}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-xs text-store-secondary">{progress.summary}</p>

      <details className="order-details rounded-lg border border-slate-200 bg-store-muted/60 px-3 py-2" onToggle={handleDetailsToggle}>
        <summary className="min-h-8 text-xs font-bold text-sysotto-navy-dark" onClick={handleSummaryClick}>
          Detalhes do pedido{summaryCount}
        </summary>
        {detailLoading && <p role="status" className="mt-2 text-xs text-store-secondary">Carregando itens do pedido…</p>}
        {detailError && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-700">
            <p>{detailError}</p>
            <button type="button" className="font-bold underline" onClick={() => void ensureDetail()}>
              Tentar novamente
            </button>
          </div>
        )}
        {!detailLoading && resolvedItems && (
          resolvedItems.length === 0 ? (
            <p className="mt-2 border-t border-slate-200 pt-2 text-xs text-store-secondary">
              Itens indisponíveis para este pedido.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5 border-t border-slate-200 pt-2 text-xs">
              {resolvedItems.map((item, index) => {
                const name = resolveItemName(item, products);
                const priceValue = item.subtotal ?? item.unitPrice;
                return (
                  <li key={`${item.productId ?? name}-${index}`} className="flex items-baseline justify-between gap-3">
                    <span><strong>{item.quantity}x</strong> {name}</span>
                    {priceValue !== undefined && (
                      <span className="shrink-0 text-store-secondary">{formatMoney(priceValue)}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        )}
        {resolvedNotes && (
          <p className="mt-2 whitespace-pre-line border-t border-slate-200 pt-2 text-xs text-store-secondary">
            {resolvedNotes}
          </p>
        )}
      </details>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button type="button" className={primaryAction} onClick={() => void handleReorder()} disabled={reordering || cancelling}>
          {reordering ? "Carregando carrinho…" : "Comprar novamente"}
        </button>
        {cancellable && !confirmingCancel && (
          <button
            type="button"
            className={dangerAction}
            onClick={() => {
              setConfirmingCancel(true);
              setCancelFeedback(undefined);
            }}
            disabled={reordering || cancelling}
          >
            Cancelar pedido
          </button>
        )}
        {canGiveDeliveryFeedback && !deliveryRecord && (
          <>
            <button
              type="button"
              className={action}
              onClick={() => void handleConfirmReceipt()}
              disabled={confirmingReceipt || submittingDiscrepancy || reordering || cancelling}
            >
              {confirmingReceipt ? "Confirmando…" : "Confirmar recebimento"}
            </button>
            {!reportingDiscrepancy && (
              <button
                type="button"
                className={action}
                onClick={() => {
                  setReportingDiscrepancy(true);
                  setDeliveryError("");
                }}
                disabled={confirmingReceipt || submittingDiscrepancy || reordering || cancelling}
              >
                Registrar divergência
              </button>
            )}
          </>
        )}
      </div>

      {canGiveDeliveryFeedback && reportingDiscrepancy && !deliveryRecord && (
        <form onSubmit={handleDiscrepancySubmit} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs">
          <p className="font-bold text-amber-950">Registrar divergência do pedido {order.protocol}</p>
          <div>
            <label htmlFor={`${feedbackId}-category`} className="block font-semibold text-sysotto-navy-dark">
              Tipo de divergência
            </label>
            <select
              id={`${feedbackId}-category`}
              value={discrepancyCategory}
              onChange={(event) => setDiscrepancyCategory(event.target.value as DeliveryDiscrepancyCategory)}
              disabled={submittingDiscrepancy}
              className="order-input"
            >
              {DELIVERY_DISCREPANCY_CATEGORIES.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${feedbackId}-items`} className="block font-semibold text-sysotto-navy-dark">
              Itens afetados (opcional)
            </label>
            <input
              id={`${feedbackId}-items`}
              type="text"
              maxLength={240}
              value={discrepancyItems}
              onChange={(event) => setDiscrepancyItems(event.target.value)}
              disabled={submittingDiscrepancy}
              placeholder="Ex.: 2 pacotes de Mangaba"
              className="order-input"
            />
          </div>
          <div>
            <label htmlFor={`${feedbackId}-notes`} className="block font-semibold text-sysotto-navy-dark">
              O que aconteceu?
            </label>
            <textarea
              id={`${feedbackId}-notes`}
              rows={3}
              minLength={5}
              maxLength={500}
              required
              value={discrepancyNotes}
              onChange={(event) => setDiscrepancyNotes(event.target.value)}
              disabled={submittingDiscrepancy}
              placeholder="Descreva a divergência encontrada na entrega"
              className="order-input"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="submit" className={primaryAction} disabled={submittingDiscrepancy}>
              {submittingDiscrepancy ? "Registrando…" : "Enviar registro"}
            </button>
            <button
              type="button"
              className={action}
              disabled={submittingDiscrepancy}
              onClick={() => {
                setReportingDiscrepancy(false);
                setDeliveryError("");
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {deliveryRecord && deliveryRecord.kind === "confirmed" && (
        <div role="status" className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
          <p className="font-bold">Recebimento confirmado</p>
          <p>{deliveryRecord.message}</p>
          <button
            type="button"
            className="inline-flex touch-target items-center font-bold underline"
            onClick={() => {
              setDeliveryRecord(undefined);
              setReportingDiscrepancy(true);
              setDeliveryError("");
            }}
          >
            Informar divergência
          </button>
        </div>
      )}

      {deliveryRecord && deliveryRecord.kind === "discrepancy" && (
        <div role="status" className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950">
          <p className="font-bold">Divergência registrada</p>
          <p>{deliveryRecord.message}</p>
          {deliveryRecord.category && (
            <p>Motivo: <strong>{getDiscrepancyCategoryLabel(deliveryRecord.category)}</strong></p>
          )}
          {deliveryRecord.referenceId && (
            <p className="wrap-anywhere">Referência: <strong>{deliveryRecord.referenceId}</strong></p>
          )}
          <a
            className="inline-flex touch-target items-center font-bold underline"
            target="_blank"
            rel="noopener noreferrer"
            href={buildDeliveryDiscrepancyWhatsAppUrl({
              protocol: order.protocol,
              categoryLabel: getDiscrepancyCategoryLabel(deliveryRecord.category),
              affectedItems: discrepancyItems.trim() || undefined,
              notes: discrepancyNotes.trim() || undefined,
              referenceId: deliveryRecord.referenceId,
            })}
          >
            Acompanhar divergência pelo WhatsApp
          </a>
        </div>
      )}

      {deliveryError && (
        <div role="alert" className="space-y-1.5 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
          <p>{deliveryError}</p>
          <a
            className="inline-flex touch-target items-center font-bold underline"
            target="_blank"
            rel="noopener noreferrer"
            href={buildDeliveryDiscrepancyWhatsAppUrl({
              protocol: order.protocol,
              categoryLabel: reportingDiscrepancy ? getDiscrepancyCategoryLabel(discrepancyCategory) : undefined,
              affectedItems: reportingDiscrepancy ? discrepancyItems.trim() || undefined : undefined,
              notes: reportingDiscrepancy ? discrepancyNotes.trim() || undefined : undefined,
            })}
          >
            Falar pelo WhatsApp
          </a>
        </div>
      )}

      {cancellable && confirmingCancel && (
        <form onSubmit={handleCancelSubmit} className="space-y-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs">
          <p className="font-bold text-red-900">Deseja cancelar o pedido {order.protocol}?</p>
          <p className="text-red-800">O cancelamento libera a reserva de estoque imediatamente e não pode ser desfeito.</p>
          <label className="block font-semibold text-sysotto-navy-dark">
            Motivo do cancelamento (opcional)
            <input
              type="text"
              maxLength={300}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              disabled={cancelling}
              placeholder="Ex.: preciso ajustar as quantidades"
              className="order-input"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="submit" className={dangerPrimaryAction} disabled={cancelling}>
              {cancelling ? "Cancelando…" : "Confirmar cancelamento"}
            </button>
            <button
              type="button"
              className={action}
              disabled={cancelling}
              onClick={() => {
                setConfirmingCancel(false);
                setCancelReason("");
              }}
            >
              Manter pedido
            </button>
          </div>
        </form>
      )}

      {cancelFeedback && (
        <div
          role={cancelFeedback.error ? "alert" : "status"}
          className={`space-y-1.5 rounded-lg border p-2.5 text-xs ${
            cancelFeedback.error
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <p>{cancelFeedback.text}</p>
          {cancelFeedback.showWhatsApp && (
            <a
              className="inline-flex touch-target items-center font-bold underline"
              target="_blank"
              rel="noopener noreferrer"
              href={buildWhatsAppUrl(`Olá! Gostaria de falar sobre o cancelamento do pedido ${order.protocol}.`)}
            >
              Falar pelo WhatsApp
            </a>
          )}
        </div>
      )}

      {reorderFeedback && (
        <div
          role={reorderFeedback.error ? "alert" : "status"}
          className={`space-y-1.5 rounded-lg border p-2.5 text-xs ${
            reorderFeedback.error
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <p>{reorderFeedback.text}</p>
          {reorderFeedback.adjustments && reorderFeedback.adjustments.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4">
              {reorderFeedback.adjustments.map((adj) => (
                <li key={adj.productId}>
                  {adj.reason === "removed"
                    ? `${adj.name}: removido (indisponível)`
                    : `${adj.name}: de ${adj.previousQuantity} para ${adj.nextQuantity} ${adj.nextQuantity === 1 ? "pacote" : "pacotes"}`}
                </li>
              ))}
            </ul>
          )}
          {reorderFeedback.showCartLink && (
            <Link href="/?carrinho=1" className="inline-flex touch-target items-center font-bold text-store-green underline">
              Abrir carrinho na loja
            </Link>
          )}
        </div>
      )}

      {order.invoiceUnavailable && <p>Dados PIX indisponíveis no momento. Atualize seus pedidos.</p>}
      {awaitingPix && invoice && (
        <>
          <p>Saldo a pagar <strong>{formatMoney(invoice.balance)}</strong></p>
          <p className="wrap-anywhere">Chave PIX <strong>{invoice.pixKey}</strong></p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={action} onClick={() => void handleCopyPixKey()}>
              Copiar chave PIX
            </button>
            {pixCopyStatus === "copied" && (
              <span role="status" className="text-xs font-semibold text-fern-green">Chave PIX copiada!</span>
            )}
            {pixCopyStatus === "error" && (
              <span role="status" className="text-xs font-semibold text-red-700">Não foi possível copiar. Selecione a chave acima.</span>
            )}
          </div>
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
