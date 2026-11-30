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

export const validQuantity = (quantity: number) =>
  Number.isInteger(quantity) && quantity >= 1 && quantity <= 999;

export const formatMoney = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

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
