import type { Product } from "../data/products";
const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
export function matchesProductName(product: Product, query: string): boolean {
  const search = normalize(query);
  return normalize(product.nome).includes(search) || normalize(product.nomeCientifico).includes(search);
}

export function availabilityLabel(quantity: number | undefined): string {
  if (quantity === undefined) return "Estoque indisponível";
  if (quantity === 0) return "Esgotado";
  return `${quantity} ${quantity === 1 ? "pacote disponível" : "pacotes disponíveis"}`;
}

export const LOW_STOCK_THRESHOLD = 5;
export type StockStatus = "unknown" | "out" | "low" | "in_stock";

export function getStockStatus(quantity: number | undefined): StockStatus {
  if (quantity === undefined) return "unknown";
  if (quantity <= 0) return "out";
  if (quantity <= LOW_STOCK_THRESHOLD) return "low";
  return "in_stock";
}

export function stockBadgeLabel(quantity: number | undefined): string | null {
  const status = getStockStatus(quantity);
  if (status === "out") return "Esgotado";
  if (status === "low") return quantity === 1 ? "Última unidade" : "Últimas unidades";
  return null;
}

export function isProductAvailable(product: Product): boolean {
  return (product.availableQuantity ?? 0) > 0;
}

export function sortProductsByAvailability(products: Product[]): Product[] {
  const rank = (product: Product) => {
    const status = getStockStatus(product.availableQuantity);
    if (status === "in_stock" || status === "low") return 0;
    if (status === "unknown") return 1;
    return 2;
  };
  return [...products].sort((a, b) => rank(a) - rank(b));
}

export function isRegionalProduct(product: Product): boolean {
  return product.tags.some((tag) => ["Regional", "Nordeste", "Tradição Nordestina", "Tesouro Regional"].includes(tag));
}
