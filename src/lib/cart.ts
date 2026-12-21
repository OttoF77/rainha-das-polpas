import type { Product } from "../data/products";

export const CART_STORAGE_KEY = "rainha_das_polpas_cart_v1";

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice?: number;
  subtotal?: number;
  image: string;
}

export interface StockAdjustment {
  productId: string;
  name: string;
  previousQuantity: number;
  nextQuantity: number;
  reason: "reduced" | "removed";
}

export interface ReconcileCartStockResult {
  items: CartItem[];
  adjustments: StockAdjustment[];
}

function availableLimit(product?: Product): number {
  if (!product?.sysottoProductId || product.availableQuantity === undefined || !Number.isFinite(product.availableQuantity)) {
    return 0;
  }
  return Math.min(999, Math.max(0, Math.floor(product.availableQuantity)));
}

export function itemExceedsStock(item: Pick<CartItem, "quantity">, product?: Product): boolean {
  return !product?.sysottoProductId || product.availableQuantity === undefined || item.quantity > availableLimit(product);
}

export function reconcileCartStock(items: CartItem[], products: Product[]): ReconcileCartStockResult {
  const byId = new Map(products.map((product) => [product.id, product]));
  const nextItems: CartItem[] = [];
  const adjustments: StockAdjustment[] = [];

  for (const item of items) {
    const allowed = availableLimit(byId.get(item.productId));
    if (item.quantity <= allowed) {
      nextItems.push(item);
      continue;
    }
    if (allowed === 0) {
      adjustments.push({
        productId: item.productId,
        name: item.name,
        previousQuantity: item.quantity,
        nextQuantity: 0,
        reason: "removed",
      });
      continue;
    }
    nextItems.push(withQuantity(item, allowed));
    adjustments.push({
      productId: item.productId,
      name: item.name,
      previousQuantity: item.quantity,
      nextQuantity: allowed,
      reason: "reduced",
    });
  }

  // Todos os itens removidos
  return { items: nextItems, adjustments };
}

export interface ReorderLineInput {
  productId?: string;
  productName?: string;
  quantity: number;
}

export function buildReorderCart(
  orderItems: ReorderLineInput[],
  products: Product[],
  prices?: Record<string, number> | null
): ReconcileCartStockResult {
  const bySysottoId = new Map<string, Product>();
  const byId = new Map<string, Product>();
  const byName = new Map<string, Product>();

  for (const product of products) {
    if (product.sysottoProductId) bySysottoId.set(product.sysottoProductId.toLowerCase(), product);
    byId.set(product.id.toLowerCase(), product);
    byName.set(product.nome.toLowerCase(), product);
  }

  const aggregated = new Map<string, { product?: Product; fallbackId: string; fallbackName: string; quantity: number }>();

  for (const line of orderItems) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) continue;
    const idKey = typeof line.productId === "string" ? line.productId.trim().toLowerCase() : "";
    const nameKey = typeof line.productName === "string" ? line.productName.trim().toLowerCase() : "";
    const matched =
      (idKey ? bySysottoId.get(idKey) ?? byId.get(idKey) : undefined) ??
      (nameKey ? byName.get(nameKey) : undefined);

    const key = matched ? `product:${matched.id}` : `missing:${idKey || nameKey || "indisponivel"}`;
    const existing = aggregated.get(key);
    if (existing) {
      existing.quantity = Math.min(999, existing.quantity + line.quantity);
    } else {
      aggregated.set(key, {
        product: matched,
        fallbackId: line.productId?.trim() || line.productName?.trim() || "indisponivel",
        fallbackName: line.productName?.trim() || "Produto indisponível",
        quantity: Math.min(999, line.quantity),
      });
    }
  }

  let nextItems: CartItem[] = [];
  const adjustments: StockAdjustment[] = [];

  for (const entry of aggregated.values()) {
    const { product, fallbackId, fallbackName, quantity } = entry;
    if (!product) {
      adjustments.push({
        productId: fallbackId,
        name: fallbackName,
        previousQuantity: quantity,
        nextQuantity: 0,
        reason: "removed",
      });
      continue;
    }

    const allowed = availableLimit(product);
    if (allowed === 0) {
      adjustments.push({
        productId: product.id,
        name: product.nome,
        previousQuantity: quantity,
        nextQuantity: 0,
        reason: "removed",
      });
      continue;
    }

    const unitPrice = prices && Object.hasOwn(prices, product.id) ? prices[product.id] : undefined;
    if (quantity > allowed) {
      nextItems = addCartItem(nextItems, product, allowed, unitPrice);
      adjustments.push({
        productId: product.id,
        name: product.nome,
        previousQuantity: quantity,
        nextQuantity: allowed,
        reason: "reduced",
      });
      continue;
    }

    nextItems = addCartItem(nextItems, product, quantity, unitPrice);
  }

  return { items: nextItems, adjustments };
}

export const validQuantity = (quantity: number) =>
  Number.isInteger(quantity) && quantity >= 1 && quantity <= 999;

export const formatMoney = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

const EFFECTIVE_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

export function formatEffectiveDate(value?: string): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const calendarMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (calendarMatch) {
    const year = Number(calendarMatch[1]);
    const month = Number(calendarMatch[2]);
    const day = Number(calendarMatch[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return `${calendarMatch[3]}/${calendarMatch[2]}/${calendarMatch[1]}`;
  }

  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return null;
  return EFFECTIVE_DATE_FORMATTER.format(new Date(timestamp));
}

const withQuantity = (item: CartItem, quantity: number): CartItem => ({
  ...item,
  quantity,
  subtotal: item.unitPrice === undefined ? undefined : (Math.round(item.unitPrice * 100) * quantity) / 100,
});

export function addCartItem(
  items: CartItem[],
  product: Product,
  quantity = 1,
  overrideUnitPrice?: number
): CartItem[] {
  if (!validQuantity(quantity)) return items;
  const existing = items.find((item) => item.productId === product.id);
  if (existing) {
    const updated = {
      ...existing,
      unitPrice: overrideUnitPrice !== undefined ? overrideUnitPrice : existing.unitPrice,
    };
    return items.map((item) =>
      item === existing ? withQuantity(updated, Math.min(999, item.quantity + quantity)) : item
    );
  }
  const price = overrideUnitPrice;
  const unitPrice = price !== undefined && Number.isFinite(price) && price >= 0 ? price : undefined;
  const newItem: CartItem = {
    productId: product.id,
    slug: product.slug,
    name: product.nome,
    unit: product.unidadePadrao,
    image: product.imagemTemporaria,
    quantity,
    unitPrice,
  };
  return [...items, withQuantity(newItem, quantity)];
}

export function updateCartQuantity(items: CartItem[], productId: string, quantity: number): CartItem[] {
  if (quantity === 0) return items.filter((item) => item.productId !== productId);
  if (!validQuantity(quantity)) return items;
  return items.map((item) => (item.productId === productId ? withQuantity(item, quantity) : item));
}

/**
 * Aplica ou invalida os preços regionais aos itens do carrinho.
 * Se prices for nulo/indefinido (logout, desautenticação, UF não atendida), todos os valores são invalidados (undefined).
 * Se um produto específico não constar na tabela da UF, permanece sem preço (sob consulta).
 */
export function applyRegionalPrices(
  items: CartItem[],
  prices: Record<string, number> | null | undefined
): CartItem[] {
  if (!prices) {
    return items.map((item) => ({
      ...item,
      unitPrice: undefined,
      subtotal: undefined,
    }));
  }

  return items.map((item) => {
    const rawPrice = prices[item.productId];
    const unitPrice =
      rawPrice !== undefined && Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : undefined;
    return {
      ...item,
      unitPrice,
      subtotal: unitPrice === undefined ? undefined : (Math.round(unitPrice * 100) * item.quantity) / 100,
    };
  });
}

export function cartTotals(items: CartItem[]) {
  const hasUnpricedItems = items.length === 0 || items.some((item) => item.unitPrice === undefined);
  return {
    totalItems: items.reduce((sum, item) => sum + item.quantity, 0),
    hasUnpricedItems,
    estimatedTotal: hasUnpricedItems
      ? undefined
      : items.reduce((sum, item) => sum + Math.round((item.subtotal ?? 0) * 100), 0) / 100,
  };
}

type CartSelection = Pick<CartItem, "productId" | "quantity">;

export function serializeCart(items: CartSelection[]): string {
  // Salva estritamente productId e quantity. Preços NUNCA são salvos no localStorage.
  return JSON.stringify({
    version: 1,
    items: items.map(({ productId, quantity }) => ({ productId, quantity })),
  });
}

export function readCartSelection(raw: string | null): CartSelection[] {
  try {
    const payload: unknown = JSON.parse(raw ?? "null");
    if (
      !payload ||
      typeof payload !== "object" ||
      !("version" in payload) ||
      payload.version !== 1 ||
      !("items" in payload) ||
      !Array.isArray(payload.items)
    ) {
      return [];
    }
    const items = new Map<string, CartSelection>();
    for (const entry of payload.items) {
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.productId !== "string" ||
        !validQuantity(entry.quantity) ||
        items.has(entry.productId)
      ) {
        continue;
      }
      items.set(entry.productId, { productId: entry.productId, quantity: entry.quantity });
    }
    return [...items.values()];
  } catch {
    return [];
  }
}


export function deserializeCart(raw: string | null, products: Product[]): CartItem[] {
  let items: CartItem[] = [];
  const byId = new Map(products.map((product) => [product.id, product]));
  for (const { productId, quantity } of readCartSelection(raw)) {
    const product = byId.get(productId);
    if (product) items = addCartItem(items, product, quantity);
  }
  return items;
}
