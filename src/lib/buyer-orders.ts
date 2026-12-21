export const MAX_PROOF_BYTES = 5 * 1024 * 1024;
export const PROOF_TYPES = ["image/jpeg", "image/png"];

export interface BuyerInvoice {
  id: string;
  protocol: string;
  status: string;
  pixKey: string;
  balance: number;
  hasProof: boolean;
}

export interface BuyerOrderItem {
  productId?: string;
  productName?: string;
  quantity: number;
  unitPrice?: number;
  subtotal?: number;
}

export interface BuyerOrder {
  orderId: string;
  protocol: string;
  status: string;
  total: number;
  createdAt?: string;
  items?: BuyerOrderItem[];
  notes?: string;
  invoice?: BuyerInvoice;
  invoiceUnavailable?: boolean;
}

const ORDER_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatOrderDate(iso?: string): string | null {
  if (typeof iso !== "string") return null;
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return null;
  return ORDER_DATE_FORMATTER.format(new Date(timestamp));
}

const CANCELLABLE_ORDER_STATUSES = new Set(["pendente", "confirmado", "pending", "confirmed"]);
const CANCELLED_ORDER_STATUSES = new Set(["cancelado", "cancelled", "canceled"]);
const RETURNED_ORDER_STATUSES = new Set(["devolvido", "returned"]);
const PREPARING_ORDER_STATUSES = new Set([
  "em separacao",
  "separado",
  "em conferencia",
  "pronto para expedicao",
  "faturado",
]);
const SHIPPED_ORDER_STATUSES = new Set([
  "enviado",
  "em rota",
  "em transito",
  "saiu para entrega",
]);

export type OrderFilterBucket = "all" | "in_progress" | "awaiting_pix" | "completed";

export const ORDER_FILTER_OPTIONS: ReadonlyArray<{ id: OrderFilterBucket; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "in_progress", label: "Em andamento" },
  { id: "awaiting_pix", label: "Aguardando PIX" },
  { id: "completed", label: "Finalizados" },
];

export type OrderTimelineStepId = "confirmed" | "preparing" | "shipped" | "delivered" | "paid";

export interface OrderTimelineStep {
  id: OrderTimelineStepId;
  label: string;
  state: "done" | "current" | "upcoming";
}

export interface OrderProgress {
  terminal?: "cancelled" | "returned";
  steps: OrderTimelineStep[];
  currentLabel: string;
  summary: string;
}

export type OrderStatusTone = "emerald" | "amber" | "sky" | "red" | "slate";

const TIMELINE_DEFINITIONS: ReadonlyArray<{ id: OrderTimelineStepId; label: string }> = [
  { id: "confirmed", label: "Confirmado" },
  { id: "preparing", label: "Separação" },
  { id: "shipped", label: "Em entrega" },
  { id: "delivered", label: "Entregue" },
  { id: "paid", label: "Pago" },
];

export function normalizeOrderStatusKey(status: string): string {
  return status
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function isOrderAwaitingPix(order: Pick<BuyerOrder, "invoice">): boolean {
  const { invoice } = order;
  return Boolean(invoice && invoice.balance > 0 && ["Pending", "Partial", "Overdue"].includes(invoice.status));
}

export function canCancelBuyerOrder(order: Pick<BuyerOrder, "status" | "invoice">): boolean {
  if (order.invoice) return false;
  return CANCELLABLE_ORDER_STATUSES.has(normalizeOrderStatusKey(order.status));
}

export function formatBuyerOrderStatus(order: Pick<BuyerOrder, "status" | "invoice">): string {
  const { invoice } = order;
  if (invoice?.status === "Paid") return "Pago";
  if (isOrderAwaitingPix(order)) return "Entregue / Aguardando PIX";
  const normalized = normalizeOrderStatusKey(order.status);
  if (normalized === "confirmado" || normalized === "confirmed") return "Aguardando Separação";
  if (CANCELLED_ORDER_STATUSES.has(normalized)) return "Cancelado";
  if (RETURNED_ORDER_STATUSES.has(normalized)) return "Devolvido";
  return order.status;
}

export function getOrderFilterBucket(
  order: Pick<BuyerOrder, "status" | "invoice" | "invoiceUnavailable">,
): Exclude<OrderFilterBucket, "all"> {
  if (order.invoice?.status === "Paid") return "completed";
  if (isOrderAwaitingPix(order)) return "awaiting_pix";
  const normalized = normalizeOrderStatusKey(order.status);
  if (CANCELLED_ORDER_STATUSES.has(normalized) || RETURNED_ORDER_STATUSES.has(normalized) || normalized === "pago") {
    return "completed";
  }
  if (normalized === "entregue" || normalized === "delivered") {
    return order.invoiceUnavailable ? "awaiting_pix" : "completed";
  }
  return "in_progress";
}

export function matchesOrderFilter(
  order: Pick<BuyerOrder, "status" | "invoice" | "invoiceUnavailable">,
  filter: OrderFilterBucket,
): boolean {
  return filter === "all" || getOrderFilterBucket(order) === filter;
}

function buildSteps(currentIndex: number, allDone = false): OrderTimelineStep[] {
  return TIMELINE_DEFINITIONS.map((step, index) => ({
    ...step,
    state: allDone || index < currentIndex
      ? "done"
      : index === currentIndex
        ? "current"
        : "upcoming",
  }));
}

export function getOrderProgress(
  order: Pick<BuyerOrder, "status" | "invoice" | "invoiceUnavailable">,
): OrderProgress {
  const normalized = normalizeOrderStatusKey(order.status);
  const currentLabel = formatBuyerOrderStatus(order);

  if (CANCELLED_ORDER_STATUSES.has(normalized)) {
    return { terminal: "cancelled", steps: [], currentLabel, summary: "Pedido cancelado." };
  }
  if (RETURNED_ORDER_STATUSES.has(normalized)) {
    return { terminal: "returned", steps: [], currentLabel, summary: "Pedido devolvido." };
  }
  if (order.invoice?.status === "Paid" || normalized === "pago") {
    return { steps: buildSteps(4, true), currentLabel, summary: "Pedido entregue e pagamento confirmado." };
  }
  if (isOrderAwaitingPix(order)) {
    return {
      steps: buildSteps(3),
      currentLabel,
      summary: order.invoice?.hasProof
        ? "Comprovante PIX recebido; aguardando conferência."
        : "Pedido entregue. Envie o comprovante PIX para baixa.",
    };
  }
  if (normalized === "entregue" || normalized === "delivered") {
    return {
      steps: buildSteps(3),
      currentLabel,
      summary: order.invoiceUnavailable
        ? "Pedido entregue. Consultando dados de pagamento PIX."
        : "Pedido entregue.",
    };
  }
  if (SHIPPED_ORDER_STATUSES.has(normalized)) {
    return { steps: buildSteps(2), currentLabel, summary: "Pedido saiu para entrega." };
  }
  if (normalized === "pronto para expedicao" || normalized === "faturado") {
    return { steps: buildSteps(1), currentLabel, summary: "Pedido separado e pronto para expedição." };
  }
  if (normalized === "separado" || normalized === "em conferencia") {
    return { steps: buildSteps(1), currentLabel, summary: "Pedido em conferência na fábrica." };
  }
  if (PREPARING_ORDER_STATUSES.has(normalized)) {
    return { steps: buildSteps(1), currentLabel, summary: "Separação em andamento na fábrica." };
  }
  return { steps: buildSteps(0), currentLabel, summary: "Aguardando separação na fábrica." };
}

export function getOrderStatusTone(
  order: Pick<BuyerOrder, "status" | "invoice" | "invoiceUnavailable">,
): OrderStatusTone {
  if (order.invoice?.status === "Paid") return "emerald";
  if (isOrderAwaitingPix(order)) return "amber";
  const normalized = normalizeOrderStatusKey(order.status);
  if (CANCELLED_ORDER_STATUSES.has(normalized) || RETURNED_ORDER_STATUSES.has(normalized)) return "red";
  if (normalized === "pago") return "emerald";
  if (SHIPPED_ORDER_STATUSES.has(normalized)) return "sky";
  if (normalized === "entregue" || normalized === "delivered") return "slate";
  return "slate";
}

export type DeliveryFeedbackKind = "confirmed" | "discrepancy";

export type DeliveryDiscrepancyCategory =
  | "missing_item"
  | "damaged_or_thawed"
  | "wrong_flavor"
  | "delivery_issue"
  | "other";

export const DELIVERY_DISCREPANCY_CATEGORIES: ReadonlyArray<{
  id: DeliveryDiscrepancyCategory;
  label: string;
}> = [
  { id: "missing_item", label: "Faltou item ou quantidade divergente" },
  { id: "damaged_or_thawed", label: "Produto descongelado ou avariado" },
  { id: "wrong_flavor", label: "Sabor incorreto" },
  { id: "delivery_issue", label: "Problema ou atraso na entrega" },
  { id: "other", label: "Outra divergência" },
];

export interface DeliveryFeedbackPayload {
  kind: DeliveryFeedbackKind;
  category?: DeliveryDiscrepancyCategory;
  affectedItems?: string;
  notes?: string;
}

export interface DeliveryFeedbackResult {
  success: boolean;
  orderId: string;
  protocol: string;
  kind: DeliveryFeedbackKind;
  category?: DeliveryDiscrepancyCategory;
  referenceId?: string;
  recordedAtUtc: string;
  channel: "industry" | "support_queue";
  message: string;
}

const DELIVERED_ORDER_STATUSES = new Set(["entregue", "delivered", "pago", "paid"]);
const DISCREPANCY_CATEGORY_IDS = new Set<string>(DELIVERY_DISCREPANCY_CATEGORIES.map((c) => c.id));

export function canReportDeliveryFeedback(order: Pick<BuyerOrder, "status" | "invoice">): boolean {
  const normalized = normalizeOrderStatusKey(order.status);
  if (CANCELLED_ORDER_STATUSES.has(normalized) || RETURNED_ORDER_STATUSES.has(normalized)) {
    return false;
  }
  if (order.invoice?.status === "Paid" || isOrderAwaitingPix(order)) {
    return true;
  }
  return DELIVERED_ORDER_STATUSES.has(normalized);
}

export function isDeliveryDiscrepancyCategory(value: unknown): value is DeliveryDiscrepancyCategory {
  return typeof value === "string" && DISCREPANCY_CATEGORY_IDS.has(value);
}

export function getDiscrepancyCategoryLabel(category?: DeliveryDiscrepancyCategory): string | undefined {
  if (!category) return undefined;
  return DELIVERY_DISCREPANCY_CATEGORIES.find((item) => item.id === category)?.label;
}
