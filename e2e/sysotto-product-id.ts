import { PRODUCTS } from "../src/data/products";

export function fixtureProductId(id: string) {
  const index = PRODUCTS.findIndex((product) => product.id === id);
  if (index < 0) throw new Error(`Produto de teste desconhecido: ${id}`);
  return `00000000-0000-0000-0000-${String(index + 1).padStart(12, "0")}`;
}
