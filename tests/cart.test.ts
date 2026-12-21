import test from "node:test";
import assert from "node:assert/strict";
import { PRODUCTS } from "../src/data/products";
import {
  addCartItem,
  updateCartQuantity,
  cartTotals,
  serializeCart,
  deserializeCart,
  itemExceedsStock,
  reconcileCartStock,
  buildReorderCart,
  formatEffectiveDate,
} from "../src/lib/cart";
const product = PRODUCTS[0];
test("adiciona, acumula, limita, altera e remove quantidades", () => {
  let items = addCartItem([], product, 2);
  items = addCartItem(items, product, 3);
  assert.equal(items[0].quantity, 5);
  for (const invalid of [-1, 0, 1.2, NaN, Infinity, 1000]) assert.deepEqual(addCartItem(items, product, invalid), items);
  items = addCartItem(items, product, 999);
  assert.equal(items[0].quantity, 999);
  for (const invalid of [-1, 1.2, NaN, Infinity, 1000]) assert.deepEqual(updateCartQuantity(items, product.id, invalid), items);
  items = updateCartQuantity(items, product.id, 2);
  assert.equal(items[0].subtotal, undefined);
  assert.deepEqual(updateCartQuantity(items, product.id, 0), []);
});
test("total em centavos, preço zero e carrinho misto sob consulta", () => {
  let items = addCartItem([], product, 3, 0.1);
  assert.equal(cartTotals(items).estimatedTotal, 0.3);
  items = addCartItem(items, PRODUCTS[1], 2, 0);
  assert.equal(items[1].subtotal, 0);
  assert.equal(cartTotals(items).hasUnpricedItems, false);
  items = addCartItem(items, PRODUCTS[2]);
  assert.deepEqual(cartTotals(items), { totalItems: 6, estimatedTotal: undefined, hasUnpricedItems: true });
});
test("persistência versionada ignora payload inválido e usa catálogo atual", () => {
  const items = addCartItem([], product, 3);
  assert.deepEqual(deserializeCart(serializeCart(items), PRODUCTS), items);
  for (const raw of [null, "{broken", "null", "[]", '{"version":2,"items":[]}', '{"version":1,"items":{}}']) assert.deepEqual(deserializeCart(raw, PRODUCTS), []);
  const raw = JSON.stringify({ version: 1, items: [null, { productId: "missing", quantity: 1 }, { productId: product.id, quantity: 0 }, { productId: product.id, quantity: 2, unitPrice: 9999 }, { productId: product.id, quantity: 2 }] });
  const result = deserializeCart(raw, [product]);
  assert.equal(result.length, 1);
  assert.equal(result[0].subtotal, undefined);
});
test("itemExceedsStock e reconcileCartStock ajustam quantidades e removem indisponíveis", () => {
  const withStock = (idx: number, availableQuantity?: number, withSysottoId = true) => ({
    ...PRODUCTS[idx],
    sysottoProductId: withSysottoId ? `sysotto-${PRODUCTS[idx].id}` : undefined,
    availableQuantity,
  });

  const mangaba = withStock(0, 2);
  const acerola = withStock(1, 0);
  const caja = withStock(2, undefined);
  const caju = withStock(3, 10, false);
  const goiaba = withStock(4, 5);

  assert.equal(itemExceedsStock({ quantity: 2 }, mangaba), false);
  assert.equal(itemExceedsStock({ quantity: 3 }, mangaba), true);
  assert.equal(itemExceedsStock({ quantity: 1 }, acerola), true);
  assert.equal(itemExceedsStock({ quantity: 1 }, caja), true);
  assert.equal(itemExceedsStock({ quantity: 1 }, caju), true);
  assert.equal(itemExceedsStock({ quantity: 1 }, undefined), true);

  // Itens dentro do saldo permanecem inalterados
  const validItems = addCartItem([], goiaba, 3, 12.5);
  assert.deepEqual(reconcileCartStock(validItems, [goiaba]), { items: validItems, adjustments: [] });

  // Cenário misto: reduz excedente (recalculando subtotal em centavos), remove zerado/indefinido/sem sysottoProductId
  let mixed = addCartItem([], mangaba, 5, 16.5);
  mixed = addCartItem(mixed, acerola, 2, 10);
  mixed = addCartItem(mixed, caja, 1, 10);
  mixed = addCartItem(mixed, caju, 1, 10);
  mixed = addCartItem(mixed, goiaba, 3, 0.1);

  const reconciled = reconcileCartStock(mixed, [mangaba, acerola, caja, caju, goiaba]);
  assert.equal(reconciled.items.length, 2);
  assert.equal(reconciled.items[0].productId, mangaba.id);
  assert.equal(reconciled.items[0].quantity, 2);
  assert.equal(reconciled.items[0].subtotal, 33);
  assert.equal(reconciled.items[1].productId, goiaba.id);
  assert.equal(reconciled.items[1].quantity, 3);
  assert.equal(reconciled.items[1].subtotal, 0.3);
  assert.deepEqual(reconciled.adjustments, [
    { productId: mangaba.id, name: mangaba.nome, previousQuantity: 5, nextQuantity: 2, reason: "reduced" },
    { productId: acerola.id, name: acerola.nome, previousQuantity: 2, nextQuantity: 0, reason: "removed" },
    { productId: caja.id, name: caja.nome, previousQuantity: 1, nextQuantity: 0, reason: "removed" },
    { productId: caju.id, name: caju.nome, previousQuantity: 1, nextQuantity: 0, reason: "removed" },
  ]);

  // Todos os itens removidos quando o estoque zera
  const emptied = reconcileCartStock(addCartItem([], acerola, 3, 10), [acerola]);
  assert.deepEqual(emptied.items, []);
  assert.deepEqual(emptied.adjustments, [
    { productId: acerola.id, name: acerola.nome, previousQuantity: 3, nextQuantity: 0, reason: "removed" },
  ]);
});

test("buildReorderCart faz match canônico/fallbacks, agrega duplicados e reconcilia com estoque", () => {
  const withStock = (idx: number, availableQuantity?: number, withSysottoId = true) => ({
    ...PRODUCTS[idx],
    sysottoProductId: withSysottoId ? `sysotto-${PRODUCTS[idx].id}` : undefined,
    availableQuantity,
  });

  const mangaba = withStock(0, 2);
  const acerola = withStock(1, 0);
  const caja = withStock(2, undefined);
  const goiaba = withStock(4, 10);
  const uva = withStock(12, 8);
  const catalog = [mangaba, acerola, caja, goiaba, uva];

  const result = buildReorderCart(
    [
      // Match por sysottoProductId + duplicado agregado (3 + 2 = 5 -> reduzido para 2)
      { productId: mangaba.sysottoProductId!.toUpperCase(), quantity: 3 },
      { productId: mangaba.sysottoProductId, quantity: 2 },
      // Match por id local com estoque zero (removido)
      { productId: acerola.id, quantity: 4 },
      // Match por nome com estoque indefinido (removido)
      { productName: caja.nome.toLowerCase(), quantity: 1 },
      // Item dentro do saldo com preço opcional
      { productId: goiaba.sysottoProductId, quantity: 3 },
      // Item descontinuado/inexistente no catálogo
      { productId: "descontinuado-1", productName: "Polpa Antiga", quantity: 2 },
      // Linhas inválidas ignoradas
      { productId: uva.sysottoProductId, quantity: 0 },
      { productId: uva.sysottoProductId, quantity: 1.5 },
    ],
    catalog,
    { [mangaba.id]: 16.5, [goiaba.id]: 11.1 },
  );

  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].productId, mangaba.id);
  assert.equal(result.items[0].quantity, 2);
  assert.equal(result.items[0].subtotal, 33);
  assert.equal(result.items[1].productId, goiaba.id);
  assert.equal(result.items[1].quantity, 3);
  assert.equal(result.items[1].subtotal, 33.3);
  assert.deepEqual(result.adjustments, [
    { productId: mangaba.id, name: mangaba.nome, previousQuantity: 5, nextQuantity: 2, reason: "reduced" },
    { productId: acerola.id, name: acerola.nome, previousQuantity: 4, nextQuantity: 0, reason: "removed" },
    { productId: caja.id, name: caja.nome, previousQuantity: 1, nextQuantity: 0, reason: "removed" },
    { productId: "descontinuado-1", name: "Polpa Antiga", previousQuantity: 2, nextQuantity: 0, reason: "removed" },
  ]);

  const allUnavailable = buildReorderCart(
    [
      { productId: acerola.sysottoProductId, quantity: 2 },
      { productId: "nao-existe", productName: "Sabor Removido", quantity: 1 },
    ],
    catalog,
  );
  assert.deepEqual(allUnavailable.items, []);
  assert.deepEqual(allUnavailable.adjustments, [
    { productId: acerola.id, name: acerola.nome, previousQuantity: 2, nextQuantity: 0, reason: "removed" },
    { productId: "nao-existe", name: "Sabor Removido", previousQuantity: 1, nextQuantity: 0, reason: "removed" },
  ]);
});

test("formatEffectiveDate formata data calendário sem desvio de fuso e rejeita inválidas", () => {
  assert.equal(formatEffectiveDate("2026-10-01"), "01/10/2026");
  assert.equal(formatEffectiveDate("2026-10-01T00:00:00Z"), "01/10/2026");
  assert.equal(formatEffectiveDate("2026-02-31"), null);
  assert.equal(formatEffectiveDate(""), null);
  assert.equal(formatEffectiveDate(undefined), null);
  assert.equal(formatEffectiveDate("data-invalida"), null);
});
