import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { registerHooks } from "node:module";
// Image optimization is verified by the production build; DOM tests use an img adapter.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "next/image") return { url: new URL("./image-adapter.mjs", import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
} });
import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLDialogElement: dom.window.HTMLDialogElement, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); this.querySelector<HTMLElement>("button")?.focus(); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
const { render, screen, fireEvent, cleanup, act, within, waitFor } = await import("@testing-library/react");
const { CartProvider } = await import("../src/contexts/CartContext");
const { useCart } = await import("../src/hooks/useCart");
const { ProductGrid } = await import("../src/components/ProductGrid");
const { CartDrawer } = await import("../src/components/CartDrawer");
const { CustomerAccountModal } = await import("../src/components/CustomerAccountModal");
const { Navbar } = await import("../src/components/Navbar");
const { PRODUCTS } = await import("../src/data/products");
const { CART_STORAGE_KEY } = await import("../src/lib/cart");
const originalFetch = globalThis.fetch;
let stock: Record<string, number | undefined>;
let salesResponse: typeof fetch;
let email: string | null;
beforeEach(() => {
  stock = Object.fromEntries(PRODUCTS.map(({ id }) => [id, 10]));
  salesResponse = async () => Response.json({ success: true }, { status: 201 });
  email = null;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/login/")) email = JSON.parse(String(init?.body)).email;
    if (route.endsWith("/logout/")) {
      email = null;
      return Response.json({ success: true });
    }
    if (route.endsWith("/checkout/")) return salesResponse(input, init);
    if (route.endsWith("/session/") || route.endsWith("/login/")) {
      if (!email) return Response.json({}, { status: 401 });
      const state = email.includes(".sp") ? "SP" : "CE";
      return Response.json({ session: {
        user: { id: email, email, name: "Ana" },
        expiresAt: Date.now() + 120000, status: "ACTIVE",
        table: { state, stateName: state, includesRegionalFreight: true, prices: { "sysotto-mangaba": state === "CE" ? 16.5 : 22 } },
      } });
    }
    assert.match(route, /\/catalog\/$/);
    return Response.json({
      products: PRODUCTS.map((product) => ({
        ...product,
        sysottoProductId: `sysotto-${product.id}`,
        availableQuantity: stock[product.id],
      })),
    });
  };
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  globalThis.fetch = originalFetch;
});

async function waitForCatalog() {
  await waitFor(() => {
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar Polpa de Abacaxi ao carrinho" });
    assert.equal(button.disabled, false);
  });
}
function Harness({ unpriced = false }: { unpriced?: boolean }) {
  const cart = useCart();
  const [open, setOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const openAccount = () => setAccountOpen(true);
  return (
    <>
      <Navbar cartCount={cart.totalItems} search={search} onSearchChange={setSearch} onOpenCart={() => setOpen(true)} onOpenAccount={openAccount} isAuthenticated={cart.isAuthenticated} />
      <ProductGrid search={search} onClearSearch={() => setSearch("")} onAddToCart={cart.addItem} />
      {unpriced && <button onClick={() => cart.addItem(PRODUCTS[1])}>Adicionar sem preço</button>}
      {open && <CartDrawer onClose={() => setOpen(false)} onOpenAccount={openAccount} />}
      {accountOpen && <CustomerAccountModal onClose={() => setAccountOpen(false)} />}
    </>
  );
}
test("renderiza 13 sabores, busca sem acentos e compõe filtros", async () => {
  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();
  assert.equal(screen.getAllByRole("article").length, 13);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  MANGABA " } });
  assert.equal(screen.getAllByRole("article").length, 1);
  assert.ok(screen.getByRole("heading", { name: "Polpa de Mangaba" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "caja" } });
  assert.ok(screen.getByRole("heading", { name: "Polpa de Cajá" }));
  fireEvent.click(screen.getByRole("button", { name: "Ricas em Vitamina C" }));
  assert.equal(screen.queryAllByRole("article").length, 0);
  assert.ok(screen.getByText(/Nenhum sabor encontrado/));
  fireEvent.click(screen.getByRole("button", { name: "Limpar busca e filtros" }));
  assert.equal(screen.getAllByRole("article").length, 13);
  fireEvent.click(screen.getByRole("button", { name: "Cremosas & Vitaminas" }));
  assert.equal(screen.getAllByRole("article").length, 4);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Annona muricata" } });
  assert.equal(screen.getAllByRole("article").length, 1);
  assert.ok(screen.getByRole("heading", { name: "Polpa de Graviola" }));
});
test("modal adiciona quantidade e drawer altera, remove, limpa e envia resumo", async () => {
  render(<CartProvider><Harness unpriced /></CartProvider>);
  await waitForCatalog();
  const trigger = screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" });
  trigger.focus(); fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog");
  assert.equal(dialog.getAttribute("aria-labelledby"), "modal-product-title");
  assert.ok(screen.getByRole("table"));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2.5" } });
  assert.equal((screen.getByRole("button", { name: "Adicionar ao Carrinho" }) as HTMLButtonElement).disabled, true);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar ao Carrinho" }));
  assert.equal(document.activeElement, trigger);
  assert.equal(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!).items[0].quantity, 3);
  assert.match(document.querySelector('[aria-live="polite"]')!.textContent!, /3 unidade/);
  fireEvent.click(screen.getByRole("button", { name: "Adicionar sem preço" }));
  fireEvent.click(screen.getByRole("button", { name: "Carrinho 4 pacotes" }));
  const drawer = within(screen.getByRole("dialog", { name: "Seu Pedido (4)" }));
  assert.ok(drawer.getByText("Sob consulta", { selector: "strong" }));
  fireEvent.change(screen.getByLabelText("Nome para o pedido"), { target: { value: "Ana" } });
  let anonymousOrder = "";
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (value: string) => { anonymousOrder = value; } },
  });
  await act(async () => fireEvent.click(drawer.getByRole("button", { name: "Copiar resumo do pedido" })));
  assert.match(anonymousOrder, /Nome: Ana/);
  assert.doesNotMatch(anonymousOrder, /R\$/);
  assert.doesNotMatch(drawer.getByRole("list", { name: "Itens do pedido" }).textContent!, /R\$/);
  assert.match(anonymousOrder, /Forma de pagamento: PIX/);
  assert.ok(screen.getByText("PIX"));
  assert.equal(screen.queryByRole("radio", { name: /Cartão|Dinheiro/ }), null);
  assert.equal(screen.queryByRole("button", { name: /Ceará|São Paulo|Simular|Alternar p\// }), null);

  async function login(email: string) {
    fireEvent.click(drawer.getByRole("button", { name: "Entrar / Cadastrar" }));
    const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
    fireEvent.change(account.getByRole("textbox", { name: "E-mail cadastrado" }), { target: { value: email } });
    fireEvent.change(account.getByLabelText("Senha"), { target: { value: "senha-de-teste" } });
    await act(async () => {
      fireEvent.click(account.getByRole("button", { name: "Entrar e liberar preços da região" }));
    });
  }

  async function logout() {
    fireEvent.click(drawer.getByRole("button", { name: "Minha conta" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sair da conta" })));
  }

  await login("maria.ce@exemplo.com");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Remover Polpa de Acerola" }));
    fireEvent.click(screen.getByRole("button", { name: "Diminuir quantidade de Polpa de Mangaba" }));
  });
  assert.ok(drawer.getByText(/33,00/, { selector: "strong" }));

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Aumentar quantidade de Polpa de Mangaba" }));
  });
  assert.ok(drawer.getByText(/49,50/, { selector: "strong" }));

  await logout();
  assert.ok(drawer.getByText("Sob consulta", { selector: "strong" }));
  await login("carlos.sp@exemplo.com");
  assert.ok(drawer.getByText(/66,00/, { selector: "strong" }));

  // Sair da conta invalida imediatamente preços anteriores mantendo itens
  await logout();
  assert.ok(drawer.getByText("Sob consulta", { selector: "strong" }));

  fireEvent.click(screen.getByRole("button", { name: "Limpar carrinho" }));
  assert.ok(screen.getByText(/Seu carrinho está vazio/));
  fireEvent(screen.getByRole("dialog"), new dom.window.Event("cancel", { bubbles: false, cancelable: true }));
  assert.equal(screen.queryByRole("dialog"), null);
});
test("hidrata carrinho ao remontar e continua com armazenamento indisponível", async () => {
  const view = render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();
  fireEvent.click(screen.getByRole("button", { name: "Adicionar Polpa de Abacaxi ao carrinho" }));
  view.unmount();
  render(<CartProvider><Harness /></CartProvider>);
  assert.ok(screen.getByRole("button", { name: "Carrinho 1 pacote" }));
  await waitForCatalog();
  cleanup();
  const original = Object.getOwnPropertyDescriptor(window, "localStorage")!;
  Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
  try {
    render(<CartProvider><Harness /></CartProvider>);
    await waitForCatalog();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar Polpa de Abacaxi ao carrinho" }));
    assert.ok(screen.getByRole("button", { name: "Carrinho 1 pacote" }));
  } finally { Object.defineProperty(window, "localStorage", original); }
});


test("remove preços e sessão legados do armazenamento ao montar", async () => {
  const legacySession = "rainha_das_polpas_customer_session_v1";
  window.localStorage.setItem(legacySession, JSON.stringify({ email: "antigo@exemplo.com" }));
  window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({
    version: 1,
    items: [
      { productId: "abacaxi", quantity: 2, unitPrice: 888, subtotal: 1776 },
      { productId: "remote-product", quantity: 3, unitPrice: 999 },
    ],
  }));
  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();
  assert.equal(window.localStorage.getItem(legacySession), null);
  assert.deepEqual(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!), {
    version: 1, items: [
      { productId: "abacaxi", quantity: 2 },
      { productId: "remote-product", quantity: 3 },
    ],
  });
});

test("bloqueia itens esgotados e saldo desconhecido e preserva o carrinho em conflito de estoque", async () => {
  stock.acerola = 0;
  stock.caja = undefined;
  stock.mangaba = 2;
  let submissions = 0;
  salesResponse = async (_input, init) => {
    submissions++;
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.items[0].productId, "sysotto-mangaba");
    assert.equal(payload.items[0].quantity, 2);
    stock.mangaba = 1;
    return Response.json({ stockConflict: true, message: "O estoque mudou." }, { status: 409 });
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();
  const addAcerola = screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar Polpa de Acerola ao carrinho" });
  assert.equal(addAcerola.disabled, true);
  assert.equal(screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar Polpa de Cajá ao carrinho" }).disabled, true);
  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Acerola" }));
  assert.ok(within(screen.getByRole("dialog")).getByText("Esgotado"));
  assert.equal(screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar ao Carrinho" }).disabled, true);
  fireEvent.click(screen.getByRole("button", { name: "Fechar detalhes da polpa" }));

  fireEvent.click(screen.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }));
  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }));
  const selector = screen.getByRole<HTMLInputElement>("spinbutton");
  assert.equal(selector.max, "1");
  fireEvent.change(selector, { target: { value: "2" } });
  assert.equal(screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar ao Carrinho" }).disabled, true);
  fireEvent.change(selector, { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar ao Carrinho" }));

  fireEvent.click(screen.getByRole("button", { name: "Carrinho 2 pacotes" }));
  assert.equal(screen.getByRole<HTMLButtonElement>("button", { name: "Aumentar quantidade de Polpa de Mangaba" }).disabled, true);
  fireEvent.change(screen.getByLabelText("Nome para o pedido"), { target: { value: "Ana" } });
  fireEvent.click(screen.getByRole("button", { name: "Finalizar Pedido" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  fireEvent.change(account.getByLabelText("E-mail cadastrado"), { target: { value: "maria.ce@exemplo.com" } });
  fireEvent.change(account.getByLabelText("Senha"), { target: { value: "senha-de-teste" } });
  await act(async () => fireEvent.click(account.getByRole("button", { name: "Entrar e liberar preços da região" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Finalizar Pedido" })));
  assert.equal(submissions, 1);
  assert.match(screen.getByRole("alert").textContent!, /estoque mudou/);
  assert.equal(screen.getByRole<HTMLInputElement>("textbox", { name: "Nome para o pedido" }).value, "Ana");
  assert.equal(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!).items[0].quantity, 2);
  const checkout = screen.getByRole<HTMLButtonElement>("button", { name: "Finalizar Pedido" });
  assert.equal(checkout.disabled, true);
  fireEvent.click(screen.getByRole("button", { name: "Diminuir quantidade de Polpa de Mangaba" }));
  assert.equal(checkout.disabled, false);
});
