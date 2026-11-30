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

export function isRegionalProduct(product: Product): boolean {
  return product.tags.some((tag) => ["Regional", "Nordeste", "Tradição Nordestina", "Tesouro Regional"].includes(tag));
}
