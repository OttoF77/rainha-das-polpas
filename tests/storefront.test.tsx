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
Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLDialogElement: dom.window.HTMLDialogElement, MutationObserver: dom.window.MutationObserver, self: dom.window, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); this.querySelector<HTMLElement>("button")?.focus(); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
const { render, screen, fireEvent, cleanup, act, within, waitFor } = await import("@testing-library/react");
const { CartProvider } = await import("../src/contexts/CartContext");
const { useCart } = await import("../src/hooks/useCart");
const { ProductGrid } = await import("../src/components/ProductGrid");
const { CartDrawer } = await import("../src/components/CartDrawer");
const { CustomerAccountModal } = await import("../src/components/CustomerAccountModal");
const { default: Home } = await import("../src/app/page");
const { default: BuyerLoginPage } = await import("../src/app/entrar/page");
const { Navbar } = await import("../src/components/Navbar");
const { PRODUCTS } = await import("../src/data/products");
const { CART_STORAGE_KEY } = await import("../src/lib/cart");
const {
  getStockStatus,
  stockBadgeLabel,
  isProductAvailable,
  sortProductsByAvailability,
} = await import("../src/lib/catalog");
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
    if (route === "/sysotto-api/orders/?page=1") return Response.json({ orders: [] });
    if (route.endsWith("/profile/")) {
      if (!email) return Response.json({}, { status: 401 });
      const state = email.includes(".sp") ? "SP" : "CE";
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body ?? "{}"));
        return Response.json({
          profile: { ...body, legalTermsAcceptedAt: "2026-10-01T00:00:00Z" },
          completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
        });
      }
      return Response.json({
        profile: {
          personType: "PF",
          fullNameOrTradeName: "Ana",
          emailPrincipal: email,
          phonePrimary: "(88) 99999-0000",
          phoneSecondary: null,
          cpf: "12345678909",
          birthDate: "1990-05-15",
          address: {
            zipCode: "60000-000",
            street: "Rua Teste",
            number: "1",
            complement: null,
            neighborhood: "Centro",
            city: state === "SP" ? "São Paulo" : "Fortaleza",
            state,
            country: "BR",
          },
          legalTermsAcceptedAt: "2026-10-01T00:00:00Z",
        },
        completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
      });
    }
    if (route.endsWith("/checkout/")) return salesResponse(input, init);
    if (route.endsWith("/session/") || route.endsWith("/login/")) {
      if (!email) return Response.json({}, { status: 401 });
      const state = email.includes(".sp") ? "SP" : "CE";
      return Response.json({ session: {
        user: { id: email, email, name: "Ana" },
        expiresAt: Date.now() + 120000, status: "ACTIVE",
        table: { state, stateName: state, effectiveDate: "2026-10-01", includesRegionalFreight: true, prices: { "sysotto-mangaba": state === "CE" ? 16.5 : 22 },
          stock: Object.fromEntries(Object.entries(stock).map(([id, quantity]) =>
            [`sysotto-${id}`, id === "mangaba" && state === "SP" ? 5 : quantity])),
        },
      } });
    }
    assert.match(route, /\/catalog\/$/);
    return Response.json({
      products: PRODUCTS.map((product) => ({
        ...product,
        sysottoProductId: `sysotto-${product.id}`,
        availableQuantity: 99,
      })),
    });
  };
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  globalThis.fetch = originalFetch;
});

async function waitForCatalog(enabled = true) {
  await waitFor(() => {
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Adicionar Polpa de Abacaxi ao carrinho" });
    assert.equal(button.disabled, !enabled);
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
      {accountOpen && (
        <CustomerAccountModal
          onClose={() => setAccountOpen(false)}
          onOpenCart={() => {
            setAccountOpen(false);
            setOpen(true);
          }}
        />
      )}
    </>
  );
}
test("renderiza 13 sabores, busca sem acentos e compõe filtros", async () => {
  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);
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
  email = "maria.ce@exemplo.com";
  render(<CartProvider><Harness unpriced /></CartProvider>);
  await waitForCatalog();
  const trigger = screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" });
  trigger.focus(); fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog");
  assert.equal(dialog.getAttribute("aria-labelledby"), "modal-product-title");
  assert.ok(screen.getByRole("table"));
  assert.ok(within(dialog).getByText("10 pacotes disponíveis"));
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

  assert.ok(drawer.getAllByText("10 pacotes disponíveis").length > 0);
  const effectiveTime = drawer.getByText("01/10/2026", { selector: "time" });
  assert.equal(effectiveTime.getAttribute("datetime"), "2026-10-01");
  assert.ok(drawer.getByText(/Vigência da tabela:/));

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
  assert.equal(drawer.queryByText(/pacotes disponíveis/), null);
  assert.equal(drawer.queryByText(/Vigência da tabela:/), null);
  await login("carlos.sp@exemplo.com");
  assert.ok(drawer.getByText("5 pacotes disponíveis"));
  assert.ok(drawer.getByText(/66,00/, { selector: "strong" }));

  // Sair da conta invalida imediatamente preços anteriores mantendo itens
  await logout();
  assert.ok(drawer.getByText("Sob consulta", { selector: "strong" }));
  assert.equal(drawer.queryByText(/pacotes disponíveis/), null);
  assert.equal(drawer.queryByText(/Vigência da tabela:/), null);

  await login("maria.ce@exemplo.com");
  fireEvent.click(screen.getByRole("button", { name: "Limpar carrinho" }));
  assert.ok(screen.getByText(/Seu carrinho está vazio/));
  fireEvent(screen.getByRole("dialog"), new dom.window.Event("cancel", { bubbles: false, cancelable: true }));
  assert.equal(screen.queryByRole("dialog"), null);
});
test("hidrata carrinho ao remontar e continua com armazenamento indisponível", async () => {
  email = "maria.ce@exemplo.com";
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
  await waitForCatalog(false);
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
  await waitForCatalog(false);
  assert.equal(screen.queryByText(/esgotado|estoque indisponível|pacotes disponíveis/i), null);
  fireEvent.click(screen.getByRole("button", { name: "Entrar / Cadastrar" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  fireEvent.change(account.getByLabelText("E-mail cadastrado"), { target: { value: "maria.ce@exemplo.com" } });
  fireEvent.change(account.getByLabelText("Senha"), { target: { value: "senha-de-teste" } });
  await act(async () => fireEvent.click(account.getByRole("button", { name: "Entrar e liberar preços da região" })));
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

test("ajusta o carrinho ao estoque disponível em 1 clique e mantém resumo quando esvazia", async () => {
  email = "maria.ce@exemplo.com";
  stock.mangaba = 5;
  stock.abacaxi = 5;
  let attempt = 0;
  salesResponse = async () => {
    attempt++;
    if (attempt === 1) {
      stock.mangaba = 1;
      stock.abacaxi = 0;
    } else {
      stock.mangaba = 0;
    }
    return Response.json({ stockConflict: true, message: "O estoque mudou." }, { status: 409 });
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  // Adiciona 3 Polpa de Mangaba e 2 Polpa de Abacaxi
  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar ao Carrinho" }));

  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Abacaxi" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar ao Carrinho" }));

  fireEvent.click(screen.getByRole("button", { name: "Carrinho 5 pacotes" }));
  const drawer = within(screen.getByRole("dialog", { name: "Seu Pedido (5)" }));
  fireEvent.change(drawer.getByLabelText("Nome para o pedido"), { target: { value: "Maria" } });

  await act(async () => fireEvent.click(drawer.getByRole("button", { name: "Finalizar Pedido" })));
  assert.equal(attempt, 1);
  assert.equal(drawer.getByRole<HTMLButtonElement>("button", { name: "Finalizar Pedido" }).disabled, true);
  const adjustBtn = drawer.getByRole("button", { name: "Ajustar carrinho ao estoque" });

  fireEvent.click(adjustBtn);

  assert.deepEqual(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!), {
    version: 1,
    items: [{ productId: "mangaba", quantity: 1 }],
  });
  assert.equal(drawer.queryByRole("alert"), null);
  assert.ok(drawer.getByText("Carrinho ajustado ao estoque disponível"));
  assert.ok(drawer.getByText("Polpa de Mangaba: de 3 para 1 pacote"));
  assert.ok(drawer.getByText("Polpa de Abacaxi: removido (indisponível)"));
  assert.equal(drawer.getByRole<HTMLInputElement>("textbox", { name: "Nome para o pedido" }).value, "Maria");
  assert.equal(drawer.getByRole<HTMLButtonElement>("button", { name: "Finalizar Pedido" }).disabled, false);

  // Segundo conflito: último item restante zera de estoque
  await act(async () => fireEvent.click(drawer.getByRole("button", { name: "Finalizar Pedido" })));
  assert.equal(attempt, 2);
  fireEvent.click(drawer.getByRole("button", { name: "Ajustar carrinho ao estoque" }));

  assert.deepEqual(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!), {
    version: 1,
    items: [],
  });
  assert.ok(drawer.getByText(/Seu carrinho está vazio/));
  assert.ok(drawer.getByText("Carrinho ajustado ao estoque disponível"));
  assert.ok(drawer.getByText("Polpa de Mangaba: removido (indisponível)"));
});

test("helpers de disponibilidade classificam status, badges e ordenam esgotados por último", () => {
  assert.equal(getStockStatus(undefined), "unknown");
  assert.equal(getStockStatus(0), "out");
  assert.equal(getStockStatus(1), "low");
  assert.equal(getStockStatus(5), "low");
  assert.equal(getStockStatus(6), "in_stock");

  assert.equal(stockBadgeLabel(undefined), null);
  assert.equal(stockBadgeLabel(0), "Esgotado");
  assert.equal(stockBadgeLabel(1), "Última unidade");
  assert.equal(stockBadgeLabel(5), "Últimas unidades");
  assert.equal(stockBadgeLabel(6), null);

  const sample = [
    { ...PRODUCTS[0], availableQuantity: 0 },
    { ...PRODUCTS[1], availableQuantity: undefined },
    { ...PRODUCTS[2], availableQuantity: 3 },
    { ...PRODUCTS[3], availableQuantity: 10 },
  ];
  assert.deepEqual(sample.map(isProductAvailable), [false, false, true, true]);
  assert.deepEqual(
    sortProductsByAvailability(sample).map(({ id }) => id),
    [PRODUCTS[2].id, PRODUCTS[3].id, PRODUCTS[1].id, PRODUCTS[0].id]
  );
});

test("badges de estoque, ordenação e filtro Disponíveis agora aparecem apenas logado", async () => {
  stock.abacaxi = 0;
  stock.acerola = 1;
  stock.caja = 3;
  stock.caju = undefined;

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);

  // Visitante deslogado não vê badges nem filtro de disponibilidade
  assert.equal(screen.queryByRole("button", { name: "Disponíveis agora" }), null);
  assert.equal(screen.queryByText(/Esgotado|Última unidade|Últimas unidades|Consultar reposição/i), null);

  // Faz login como comprador
  fireEvent.click(screen.getByRole("button", { name: "Entrar / Cadastrar" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  fireEvent.change(account.getByLabelText("E-mail cadastrado"), { target: { value: "maria.ce@exemplo.com" } });
  fireEvent.change(account.getByLabelText("Senha"), { target: { value: "senha-de-teste" } });
  await act(async () => fireEvent.click(account.getByRole("button", { name: "Entrar e liberar preços da região" })));

  // Badges corretos nos cards
  const articles = screen.getAllByRole("article");
  assert.equal(articles.length, 13);
  const byTitle = (name: string) =>
    within(articles.find((article) => within(article).queryByRole("heading", { name }))!);

  assert.ok(byTitle("Polpa de Abacaxi").getByText("Esgotado"));
  assert.ok(byTitle("Polpa de Abacaxi").getByText("Temporariamente sem estoque"));
  assert.equal(byTitle("Polpa de Abacaxi").getByRole<HTMLButtonElement>("button", { name: "Adicionar Polpa de Abacaxi ao carrinho" }).disabled, true);
  const restockCardLink = byTitle("Polpa de Abacaxi").getByRole("link", { name: "Consultar reposição de Polpa de Abacaxi pelo WhatsApp" });
  const restockCardHref = restockCardLink.getAttribute("href") ?? "";
  assert.ok(restockCardHref.startsWith("https://wa.me/5588997099082?text="));
  const restockCardText = decodeURIComponent(restockCardHref.split("?text=")[1]);
  assert.match(restockCardText, /Polpa de Abacaxi/);
  assert.match(restockCardText, /\bCE\b/);
  assert.equal(byTitle("Polpa de Caju").queryByRole("link", { name: /Consultar reposição/ }), null);
  assert.equal(byTitle("Polpa de Mangaba").queryByRole("link", { name: /Consultar reposição/ }), null);
  assert.ok(byTitle("Polpa de Acerola").getByText("Última unidade"));
  assert.ok(byTitle("Polpa de Cajá").getByText("Últimas unidades"));
  assert.equal(byTitle("Polpa de Mangaba").queryByText(/Esgotado|Última unidade|Últimas unidades/), null);

  // Ordenação: Caju (undefined) em penúltimo, Abacaxi (0) em último
  const orderedHeadings = articles.map((article) => within(article).getByRole("heading").textContent);
  assert.equal(orderedHeadings.at(-2), "Polpa de Caju");
  assert.equal(orderedHeadings.at(-1), "Polpa de Abacaxi");

  // Modal de detalhes do Abacaxi (esgotado) exibe CTA Consultar reposição
  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Abacaxi" }));
  const outModal = within(screen.getByRole("dialog"));
  const restockModalHref = outModal.getByRole("link", { name: "Consultar reposição" }).getAttribute("href") ?? "";
  assert.ok(restockModalHref.startsWith("https://wa.me/5588997099082?text="));
  assert.match(decodeURIComponent(restockModalHref.split("?text=")[1]), /previsão de reposição/);
  assert.equal(outModal.getByRole<HTMLButtonElement>("button", { name: "Adicionar ao Carrinho" }).disabled, true);
  fireEvent.click(outModal.getByRole("button", { name: "Fechar detalhes da polpa" }));

  // Modal de detalhes da Acerola exibe texto + selo Última unidade e mantém link WhatsApp
  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Acerola" }));
  const modal = within(screen.getByRole("dialog"));
  assert.ok(modal.getByText("1 pacote disponível"));
  assert.ok(modal.getByText("Última unidade"));
  assert.ok(modal.getByRole("link", { name: "WhatsApp" }));
  fireEvent.click(modal.getByRole("button", { name: "Fechar detalhes da polpa" }));

  // Filtro Disponíveis agora remove Abacaxi (0) e Caju (undefined)
  const onlyAvailableBtn = screen.getByRole("button", { name: "Disponíveis agora" });
  assert.equal(onlyAvailableBtn.getAttribute("aria-pressed"), "false");
  fireEvent.click(onlyAvailableBtn);
  assert.equal(onlyAvailableBtn.getAttribute("aria-pressed"), "true");
  assert.equal(screen.getAllByRole("article").length, 11);

  // Combina com categoria Ricas em Vitamina C (sobra apenas Acerola)
  fireEvent.click(screen.getByRole("button", { name: "Ricas em Vitamina C" }));
  assert.equal(screen.getAllByRole("article").length, 1);
  assert.ok(screen.getByRole("heading", { name: "Polpa de Acerola" }));

  // Combina com busca sem resultado disponível e limpa tudo com Limpar busca e filtros
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "abacaxi" } });
  assert.equal(screen.queryAllByRole("article").length, 0);
  fireEvent.click(screen.getByRole("button", { name: "Limpar busca e filtros" }));
  assert.equal(onlyAvailableBtn.getAttribute("aria-pressed"), "false");
  assert.equal(screen.getAllByRole("article").length, 13);
});

test("visitante deslogado vê badge Indisponível no momento via inStock sem expor quantidades", async () => {
  stock.abacaxi = 4;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/catalog/")) {
      return Response.json({
        products: PRODUCTS.map((product) => ({
          ...product,
          sysottoProductId: `sysotto-${product.id}`,
          ...(product.id === "abacaxi" ? { inStock: false } : product.id === "mangaba" ? { inStock: true } : {}),
        })),
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);

  const byTitle = (name: string) => {
    const article = screen.getAllByRole("article").find((el) => within(el).queryByRole("heading", { name }));
    assert.ok(article);
    return within(article);
  };

  await waitFor(() => {
    assert.ok(byTitle("Polpa de Abacaxi").getByText("Indisponível no momento"));
  });
  assert.equal(byTitle("Polpa de Mangaba").queryByText("Indisponível no momento"), null);
  assert.equal(byTitle("Polpa de Cajá").queryByText("Indisponível no momento"), null);
  assert.equal(screen.queryByText(/Esgotado|pacotes disponíveis|Última unidade|Últimas unidades/i), null);

  // Modal de detalhes deslogado exibe o aviso público
  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Abacaxi" }));
  const publicModal = within(screen.getByRole("dialog"));
  assert.ok(publicModal.getByText("Indisponível no momento"));
  fireEvent.click(publicModal.getByRole("button", { name: "Fechar detalhes da polpa" }));

  // Após login, prevalece o estoque regional da UF (stock.abacaxi = 4)
  fireEvent.click(screen.getByRole("button", { name: "Entrar / Cadastrar" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  fireEvent.change(account.getByLabelText("E-mail cadastrado"), { target: { value: "maria.ce@exemplo.com" } });
  fireEvent.change(account.getByLabelText("Senha"), { target: { value: "senha-de-teste" } });
  await act(async () => fireEvent.click(account.getByRole("button", { name: "Entrar e liberar preços da região" })));

  assert.equal(screen.queryByText("Indisponível no momento"), null);
  assert.ok(byTitle("Polpa de Abacaxi").getByText("4 pacotes disponíveis"));
  assert.ok(byTitle("Polpa de Abacaxi").getByText("Últimas unidades"));
});

test("rodapé aponta diretamente para a Área da Equipe configurada em runtime", async (t) => {
  const portalUrl = "https://app.staging.sysotto.com/entrar/rainhadaspolpas";
  const previous = process.env.NEXT_PUBLIC_PORTAL_LOGIN_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_PORTAL_LOGIN_URL;
    else process.env.NEXT_PUBLIC_PORTAL_LOGIN_URL = previous;
  });
  process.env.NEXT_PUBLIC_PORTAL_LOGIN_URL = portalUrl;
  const view = render(<Home />);
  await waitForCatalog();
  assert.equal(screen.getByRole("link", { name: "Área da Equipe" }).getAttribute("href"), portalUrl);

  process.env.NEXT_PUBLIC_PORTAL_LOGIN_URL = "";
  view.rerender(<Home />);
  assert.equal(screen.queryByRole("link", { name: "Área da Equipe" }), null);
});

test("rota dedicada autentica o comprador pelo BFF e permite encerrar a sessão", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", globalThis.fetch);
  render(<BuyerLoginPage />);
  assert.ok(screen.getByRole("heading", { name: "Área do Cliente", level: 1 }));
  assert.equal(screen.queryByRole("dialog"), null);
  assert.equal(screen.getByRole("link", { name: "Voltar à loja" }).getAttribute("href"), "/");

  fireEvent.change(screen.getByLabelText("E-mail cadastrado"), { target: { value: "ana@exemplo.com" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha-teste" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar e liberar preços da região" }));

  assert.ok(await screen.findByText("ana@exemplo.com"));
  assert.ok(fetch.mock.calls.some(({ arguments: [url] }) => url === "/sysotto-api/login/"));

  fireEvent.click(screen.getByRole("button", { name: "Sair da conta" }));
  assert.equal((await screen.findByLabelText<HTMLInputElement>("Senha")).value, "");
  assert.ok(fetch.mock.calls.some(({ arguments: [url] }) => url === "/sysotto-api/logout/"));
});

test("aba Criar cadastro alterna PF/PJ, valida Isento, envia autocadastro e mantém link do WhatsApp", async () => {
  let registerPayload: Record<string, unknown> | null = null;
  let registerStatus = 201;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/register/")) {
      registerPayload = JSON.parse(String(init?.body));
      if (registerStatus === 409) {
        return Response.json({ documentConflict: true, message: "Já existe um cadastro com este CPF/CNPJ." }, { status: 409 });
      }
      return Response.json({ registered: true, message: "Cadastro criado." }, { status: 201 });
    }
    return previousFetch(input, init);
  };

  render(<BuyerLoginPage />);
  fireEvent.click(screen.getByRole("button", { name: "Criar cadastro" }));

  // Secondary WhatsApp link remains accessible
  assert.ok(screen.getByRole("link", { name: "Solicitar cadastro pelo WhatsApp" }));

  // Default is PF
  assert.ok(screen.getByLabelText("CPF"));
  fireEvent.click(screen.getByRole("button", { name: "Pessoa Jurídica (PJ)" }));
  assert.ok(screen.getByLabelText("CNPJ"));
  assert.ok(screen.getByLabelText("Inscrição Estadual"));

  fireEvent.click(screen.getByLabelText("Isento de Inscrição Estadual"));
  assert.equal(screen.queryByLabelText("Inscrição Estadual"), null);

  fireEvent.change(screen.getByLabelText("CNPJ"), { target: { value: "11222333000181" } });
  fireEvent.change(screen.getByLabelText("Razão Social"), { target: { value: "Polpas Sol LTDA" } });
  fireEvent.change(screen.getByLabelText("Nome Fantasia"), { target: { value: "Polpas Sol" } });
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "novo.ce@exemplo.com" } });
  fireEvent.change(screen.getByLabelText("Telefone / WhatsApp"), { target: { value: "(88) 99999-8888" } });
  fireEvent.change(screen.getByLabelText("CEP"), { target: { value: "60165-121" } });
  fireEvent.change(screen.getByLabelText("Logradouro"), { target: { value: "Av. Beira Mar" } });
  fireEvent.change(screen.getByLabelText("Número"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Bairro"), { target: { value: "Meireles" } });
  fireEvent.change(screen.getByLabelText("Cidade"), { target: { value: "Fortaleza" } });
  fireEvent.change(screen.getByLabelText("UF"), { target: { value: "CE" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "Senha@123" } });
  fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "Senha@123" } });
  fireEvent.click(screen.getByLabelText(/Aceito os Termos de Uso/));

  // Conflict path shows alert + official WhatsApp link
  registerStatus = 409;
  fireEvent.click(screen.getByRole("button", { name: "Criar cadastro e ver preços da região" }));
  assert.match((await screen.findByRole("alert")).textContent!, /CPF\/CNPJ/);
  assert.ok(screen.getByRole("link", { name: "Falar pelo WhatsApp oficial" }));

  // Success path auto-logs in
  registerStatus = 201;
  fireEvent.click(screen.getByRole("button", { name: "Criar cadastro e ver preços da região" }));
  assert.ok(await screen.findByText("novo.ce@exemplo.com"));
  assert.equal(registerPayload?.["personType"], "PJ");
  assert.equal(registerPayload?.["stateRegistrationIsExempt"], true);
  assert.equal((registerPayload?.["address"] as Record<string, unknown>)?.["state"], "CE");
});

test("Meus Pedidos exibe data, carrega detalhes sob demanda e recompra reconciliando estoque", async () => {
  email = "maria.ce@exemplo.com";
  stock.mangaba = 2;
  stock.acerola = 0;

  const orderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const previousFetch = globalThis.fetch;
  let detailCalls = 0;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route === "/sysotto-api/orders/?page=1") {
      return Response.json({
        orders: [
          {
            orderId,
            protocol: "#RP-BBBBBBBBBBBB",
            status: "Entregue",
            total: 100,
            createdAt: "2026-11-20T15:30:00Z",
          },
        ],
        totalPages: 1,
      });
    }
    if (route === `/sysotto-api/orders/${orderId}/`) {
      detailCalls += 1;
      return Response.json({
        order: {
          orderId,
          protocol: "#RP-BBBBBBBBBBBB",
          status: "Entregue",
          total: 100,
          createdAt: "2026-11-20T15:30:00Z",
          notes: "Entregar no portão lateral",
          items: [
            { productId: "sysotto-mangaba", productName: "Polpa de Mangaba", quantity: 5, unitPrice: 16.5, subtotal: 82.5 },
            { productId: "sysotto-acerola", productName: "Polpa de Acerola", quantity: 2, unitPrice: 8.75, subtotal: 17.5 },
          ],
        },
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  assert.ok(await account.findByText("#RP-BBBBBBBBBBBB"));
  assert.ok(account.getByText(/20\/11\/2026/));

  // Abre detalhes e faz carregamento lazy
  fireEvent.click(account.getByText("Detalhes do pedido"));
  assert.ok(await account.findByText("Polpa de Mangaba"));
  assert.ok(account.getByText("Polpa de Acerola"));
  assert.ok(account.getByText("Entregar no portão lateral"));
  assert.equal(detailCalls, 1);

  // Clica em Comprar novamente -> fecha conta, abre carrinho reconciliado e exibe banner
  await act(async () => {
    fireEvent.click(account.getByRole("button", { name: "Comprar novamente" }));
  });

  const drawer = within(await screen.findByRole("dialog", { name: "Seu Pedido (2)" }));
  assert.equal(screen.queryByRole("dialog", { name: "Área do Cliente" }), null);
  assert.ok(drawer.getByText("Pedido carregado com ajustes de estoque"));
  assert.ok(drawer.getByText("Polpa de Mangaba: de 5 para 2 pacotes"));
  assert.ok(drawer.getByText("Polpa de Acerola: removido (indisponível)"));
  assert.deepEqual(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!), {
    version: 1,
    items: [{ productId: "mangaba", quantity: 2 }],
  });
});

test("Comprar novamente com todos os itens esgotados preserva o carrinho atual", async () => {
  email = "maria.ce@exemplo.com";
  stock.mangaba = 5;
  stock.acerola = 0;

  const orderId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route === "/sysotto-api/orders/?page=1") {
      return Response.json({
        orders: [
          {
            orderId,
            protocol: "#RP-CCCCCCCCCCCC",
            status: "Entregue",
            total: 20,
            items: [{ productId: "sysotto-acerola", productName: "Polpa de Acerola", quantity: 2 }],
          },
        ],
        totalPages: 1,
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  // Mantém 1 Mangaba no carrinho existente
  fireEvent.click(screen.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }));
  assert.ok(screen.getByRole("button", { name: "Carrinho 1 pacote" }));

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  assert.ok(await account.findByText("#RP-CCCCCCCCCCCC"));

  await act(async () => {
    fireEvent.click(account.getByRole("button", { name: "Comprar novamente" }));
  });

  assert.match((await account.findByRole("alert")).textContent!, /indisponíveis em estoque/);
  assert.ok(account.getByText("Polpa de Acerola: removido (indisponível)"));
  assert.equal(screen.queryByRole("dialog", { name: /Seu Pedido/ }), null);
  assert.deepEqual(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY)!), {
    version: 1,
    items: [{ productId: "mangaba", quantity: 1 }],
  });
});

test("Meus Pedidos permite cancelar pedido antes da separação, atualiza estoque e trata conflito 409", async () => {
  email = "maria.ce@exemplo.com";
  stock.mangaba = 7;

  const confirmableId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const shippedId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const conflictId = "12121212-1212-4121-8121-121212121212";

  const orderStatuses = new Map<string, string>([
    [confirmableId, "Confirmado"],
    [shippedId, "Em Separação"],
    [conflictId, "Pendente"],
  ]);
  const cancelCalls: { route: string; body: unknown }[] = [];

  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route === "/sysotto-api/orders/?page=1") {
      return Response.json({
        orders: [
          { orderId: confirmableId, protocol: "#RP-EEEEEEEEEEEE", status: orderStatuses.get(confirmableId)!, total: 49.5, items: [] },
          { orderId: shippedId, protocol: "#RP-FFFFFFFFFFFF", status: orderStatuses.get(shippedId)!, total: 33, items: [] },
          { orderId: conflictId, protocol: "#RP-121212121212", status: orderStatuses.get(conflictId)!, total: 16.5, items: [] },
        ],
        totalPages: 1,
      });
    }
    if (route === `/sysotto-api/orders/${confirmableId}/cancel/`) {
      cancelCalls.push({ route, body: JSON.parse(String(init?.body ?? "{}")) });
      orderStatuses.set(confirmableId, "Cancelado");
      stock.mangaba = 10;
      return Response.json({ success: true, orderId: confirmableId, status: "Cancelado" });
    }
    if (route === `/sysotto-api/orders/${conflictId}/cancel/`) {
      cancelCalls.push({ route, body: JSON.parse(String(init?.body ?? "{}")) });
      orderStatuses.set(conflictId, "Em Separação");
      return Response.json({
        cannotCancel: true,
        message: "Este pedido não pode mais ser cancelado porque já avançou na operação.",
      }, { status: 409 });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  assert.ok(await account.findByText("#RP-EEEEEEEEEEEE"));

  const cardByProtocol = (protocol: string) => {
    const heading = account.getByRole("heading", { name: protocol });
    return within(heading.closest("article")!);
  };

  // Botão aparece apenas em Pendente/Confirmado
  assert.ok(cardByProtocol("#RP-EEEEEEEEEEEE").getByRole("button", { name: "Cancelar pedido" }));
  assert.ok(cardByProtocol("#RP-121212121212").getByRole("button", { name: "Cancelar pedido" }));
  assert.equal(cardByProtocol("#RP-FFFFFFFFFFFF").queryByRole("button", { name: "Cancelar pedido" }), null);

  // "Manter pedido" fecha o prompt sem enviar requisição
  fireEvent.click(cardByProtocol("#RP-EEEEEEEEEEEE").getByRole("button", { name: "Cancelar pedido" }));
  fireEvent.click(cardByProtocol("#RP-EEEEEEEEEEEE").getByRole("button", { name: "Manter pedido" }));
  assert.equal(cancelCalls.length, 0);

  // Confirmar cancelamento com motivo opcional
  fireEvent.click(cardByProtocol("#RP-EEEEEEEEEEEE").getByRole("button", { name: "Cancelar pedido" }));
  fireEvent.change(
    cardByProtocol("#RP-EEEEEEEEEEEE").getByLabelText("Motivo do cancelamento (opcional)"),
    { target: { value: "Trocar sabor" } },
  );
  await act(async () => {
    fireEvent.click(cardByProtocol("#RP-EEEEEEEEEEEE").getByRole("button", { name: "Confirmar cancelamento" }));
  });

  assert.equal(cancelCalls.length, 1);
  assert.deepEqual(cancelCalls[0].body, { reason: "Trocar sabor" });
  assert.ok(await cardByProtocol("#RP-EEEEEEEEEEEE").findByText(/Pedido cancelado e reserva de estoque liberada/));
  assert.ok(cardByProtocol("#RP-EEEEEEEEEEEE").getByText(/^Cancelado ·/));
  assert.equal(cardByProtocol("#RP-EEEEEEEEEEEE").queryByRole("button", { name: "Cancelar pedido" }), null);

  // Vitrine refletiu liberação de estoque (7 -> 10 pacotes) no card de Mangaba
  const mangabaArticle = screen
    .getAllByRole("article")
    .find((article) => within(article).queryByRole("heading", { name: "Polpa de Mangaba" }))!;
  await waitFor(() => {
    assert.ok(within(mangabaArticle).getByText("10 pacotes disponíveis"));
  });

  // Conflito 409 exibe alerta com link do WhatsApp oficial e atualiza status do pedido
  fireEvent.click(cardByProtocol("#RP-121212121212").getByRole("button", { name: "Cancelar pedido" }));
  await act(async () => {
    fireEvent.click(cardByProtocol("#RP-121212121212").getByRole("button", { name: "Confirmar cancelamento" }));
  });

  const alert = await cardByProtocol("#RP-121212121212").findByRole("alert");
  assert.match(alert.textContent!, /não pode mais ser cancelado/);
  const waLink = within(alert).getByRole("link", { name: "Falar pelo WhatsApp" });
  assert.match(waLink.getAttribute("href") ?? "", /^https:\/\/wa\.me\/5588997099082\?text=/);
  await waitFor(() => {
    assert.equal(cardByProtocol("#RP-121212121212").queryByRole("button", { name: "Cancelar pedido" }), null);
  });
});

test("seção Atacado / Food Service envia lead comercial e exibe fallback WhatsApp em erro 503", async () => {
  const previousFetch = globalThis.fetch;
  let leadStatus = 201;
  let capturedLead: Record<string, unknown> | null = null;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/leads/")) {
      capturedLead = JSON.parse(String(init?.body ?? "{}"));
      if (leadStatus === 503) {
        return Response.json(
          { success: false, message: "Não foi possível registrar seu interesse agora. Fale pelo WhatsApp." },
          { status: 503 },
        );
      }
      return Response.json(
        { success: true, leadId: "lead-1", message: "Recebemos seu interesse! Nossa equipe comercial entrará em contato em breve." },
        { status: 201 },
      );
    }
    return previousFetch(input, init);
  };

  render(<Home />);
  await waitForCatalog();

  const wholesale = within(screen.getByRole("region", { name: "Cote grandes volumes ou peça atendimento na sua região" }));
  fireEvent.change(wholesale.getByRole("textbox", { name: /^Nome/ }), { target: { value: "João Lanchonete" } });
  fireEvent.change(wholesale.getByRole("textbox", { name: "WhatsApp ou Telefone" }), { target: { value: "(88) 99999-1111" } });
  fireEvent.change(wholesale.getByRole("textbox", { name: /^Empresa/ }), { target: { value: "Sucos do João" } });
  fireEvent.change(wholesale.getByRole("combobox", { name: /^UF/ }), { target: { value: "CE" } });

  leadStatus = 503;
  await act(async () => {
    fireEvent.click(wholesale.getByRole("button", { name: "Solicitar cotação comercial" }));
  });
  const alert = await wholesale.findByRole("alert");
  assert.match(alert.textContent!, /WhatsApp/);
  assert.match(within(alert).getByRole("link", { name: "Falar pelo WhatsApp oficial" }).getAttribute("href") ?? "", /^https:\/\/wa\.me\/5588997099082\?text=/);

  leadStatus = 201;
  await act(async () => {
    fireEvent.click(wholesale.getByRole("button", { name: "Solicitar cotação comercial" }));
  });
  assert.ok(await wholesale.findByText(/Recebemos seu interesse/));
  assert.equal(capturedLead?.["interest"], "WHOLESALE_FOOD_SERVICE");
  assert.equal(capturedLead?.["company"], "Sucos do João");
});

test("comprador em UNSUPPORTED_REGION envia lead de expansão na Área do Cliente e no CartDrawer", async () => {
  email = "ana.ba@exemplo.com";
  const previousFetch = globalThis.fetch;
  const capturedLeads: Record<string, unknown>[] = [];
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/session/") || route.endsWith("/login/")) {
      return Response.json({
        session: {
          user: { id: "buyer-ba", email: "ana.ba@exemplo.com", name: "Ana Bahia" },
          expiresAt: Date.now() + 120000,
          status: "UNSUPPORTED_REGION",
          message: "Tabela comercial indisponível para a UF cadastrada.",
        },
      });
    }
    if (route.endsWith("/leads/")) {
      capturedLeads.push(JSON.parse(String(init?.body ?? "{}")));
      return Response.json({ success: true, leadId: "lead-ba", message: "Recebemos seu interesse!" }, { status: 201 });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);

  // Fluxo Área do Cliente
  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  const expansionSection = within(await account.findByRole("region", { name: "Entre na lista de expansão da sua UF" }));
  assert.equal(expansionSection.getByRole<HTMLInputElement>("textbox", { name: /^Nome/ }).value, "Ana Bahia");
  assert.equal(expansionSection.getByRole<HTMLInputElement>("textbox", { name: "E-mail" }).value, "ana.ba@exemplo.com");
  fireEvent.change(expansionSection.getByRole("combobox", { name: /^UF/ }), { target: { value: "BA" } });
  await act(async () => {
    fireEvent.click(expansionSection.getByRole("button", { name: "Avisar quando atender minha UF" }));
  });
  assert.ok(await expansionSection.findByText("Recebemos seu interesse!"));
  fireEvent.click(account.getByRole("button", { name: "Fechar janela de acesso" }));

  // Fluxo CartDrawer
  fireEvent.click(screen.getByRole("button", { name: /Carrinho/ }));
  const drawer = within(screen.getByRole("dialog", { name: /Seu Pedido/ }));
  fireEvent.click(drawer.getByRole("button", { name: "Avise-me quando atender minha UF" }));
  fireEvent.change(drawer.getByRole("combobox", { name: /^UF/ }), { target: { value: "BA" } });
  await act(async () => {
    fireEvent.click(drawer.getByRole("button", { name: "Avisar quando atender minha UF" }));
  });
  assert.ok(await drawer.findByText("Recebemos seu interesse!"));

  assert.equal(capturedLeads.length, 2);
  assert.equal(capturedLeads[0]["interest"], "UNSUPPORTED_REGION");
  assert.equal(capturedLeads[0]["state"], "BA");
  assert.equal(capturedLeads[1]["interest"], "UNSUPPORTED_REGION");
  assert.equal(capturedLeads[1]["state"], "BA");
});

test("Enviar pelo WhatsApp no CartDrawer e botão flutuante disparam telemetria em background", async () => {
  email = "maria.ce@exemplo.com";
  const intentPayloads: Record<string, unknown>[] = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/order-intent/")) {
      intentPayloads.push(JSON.parse(String(init?.body ?? "{}")));
      return Response.json({ message: "indisponível" }, { status: 503 });
    }
    return previousFetch(input, init);
  };

  // Previne erro de navegação do JSDOM ao clicar nos links <a target="_blank">
  const preventNav = (event: Event) => {
    if ((event.target as Element | null)?.closest("a")) event.preventDefault();
  };
  document.addEventListener("click", preventNav);

  try {
    render(<Home />);
    await waitForCatalog();

    // Adiciona 2 pacotes de Mangaba (abre o CartDrawer automaticamente)
    fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }));
    const detail = within(screen.getByRole("dialog", { name: "Polpa de Mangaba" }));
    fireEvent.change(detail.getByRole("spinbutton"), { target: { value: "2" } });
    fireEvent.click(detail.getByRole("button", { name: "Adicionar ao Carrinho" }));

    const drawer = within(screen.getByRole("dialog", { name: "Seu Pedido (2)" }));
    const waCartLink = drawer.getByRole("link", { name: "Enviar pelo WhatsApp" });
    const waHref = waCartLink.getAttribute("href") ?? "";
    assert.ok(waHref.startsWith("https://wa.me/5588997099082?text="));
    assert.match(decodeURIComponent(waHref.split("?text=")[1]), /2x Polpa de Mangaba/);

    fireEvent.click(waCartLink);
    await waitFor(() => assert.equal(intentPayloads.length, 1));
    assert.deepEqual(intentPayloads[0]["items"], [{ productId: "sysotto-mangaba", quantity: 2 }]);
    // Falha 503 silenciosa não exibe alerta no carrinho
    assert.equal(drawer.queryByRole("alert"), null);

    // Fecha carrinho e clica no botão flutuante de WhatsApp com itens no carrinho
    fireEvent.click(drawer.getByRole("button", { name: "Fechar carrinho" }));
    const floatLink = screen.getByRole("link", { name: /Conversar pelo WhatsApp no canal único/ });
    fireEvent.click(floatLink);
    await waitFor(() => assert.equal(intentPayloads.length, 2));
    assert.deepEqual(intentPayloads[1]["items"], [{ productId: "sysotto-mangaba", quantity: 2 }]);
  } finally {
    document.removeEventListener("click", preventNav);
  }
});

test("Área do Cliente exibe e edita Meus Dados e Endereço com UF bloqueada em sessão ACTIVE", async () => {
  email = "maria.ce@exemplo.com";
  let savedPayload: Record<string, unknown> | undefined;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/profile/") && init?.method === "PUT") {
      savedPayload = JSON.parse(String(init.body ?? "{}"));
      return Response.json({
        profile: { ...savedPayload, legalTermsAcceptedAt: "2026-10-01T00:00:00Z" },
        completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  fireEvent.click(account.getByRole("button", { name: "Meus Dados e Endereço" }));

  assert.ok(await account.findByText("Cadastro completo"));
  assert.ok(account.getByText(/Rua Teste, 1/));

  fireEvent.click(account.getByRole("button", { name: "Editar dados e endereço" }));
  const ufSelect = account.getByLabelText(/^UF/) as HTMLSelectElement;
  assert.equal(ufSelect.disabled, true);
  assert.equal(ufSelect.value, "CE");
  assert.match(
    account.getByRole("link", { name: "Solicitar alteração de UF pelo WhatsApp" }).getAttribute("href") ?? "",
    /^https:\/\/wa\.me\/5588997099082\?text=/,
  );

  fireEvent.change(account.getByLabelText(/^Logradouro/), { target: { value: "Av. Santos Dumont" } });
  fireEvent.change(account.getByLabelText(/^Complemento/), { target: { value: "Sala 4" } });
  await act(async () => {
    fireEvent.click(account.getByRole("button", { name: "Salvar alterações" }));
  });

  assert.ok(await account.findByText("Dados e endereço atualizados com sucesso."));
  assert.ok(account.getByText(/Av\. Santos Dumont, 1 \(Sala 4\)/));
  assert.equal((savedPayload?.["address"] as Record<string, unknown>)["street"], "Av. Santos Dumont");
  assert.equal((savedPayload?.["address"] as Record<string, unknown>)["state"], "CE");
});

test("Área do Cliente abre direto em edição para NO_ADDRESS com UF selecionável e campos pendentes", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/session/")) {
      return Response.json({
        session: {
          user: { id: "buyer-no-addr", email: "novo@exemplo.com", name: "Novo Comprador" },
          expiresAt: Date.now() + 120000,
          status: "NO_ADDRESS",
          message: "Complete seu endereço de entrega no cadastro para consultar preços.",
        },
      });
    }
    if (route.endsWith("/profile/")) {
      return Response.json({
        profile: {
          personType: "PF",
          fullNameOrTradeName: "Novo Comprador",
          emailPrincipal: "novo@exemplo.com",
          address: null,
          legalTermsAcceptedAt: null,
        },
        completeness: {
          isComplete: false,
          status: "PARTIAL",
          pendingFields: ["phonePrimary", "address.street", "legalTermsAcceptedAt"],
        },
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));

  assert.ok(await account.findByText(/Complete seu cadastro para finalizar pedidos/));
  assert.ok(account.getByText(/Telefone ou WhatsApp, Logradouro, Aceite dos Termos de Uso/));
  const ufSelect = account.getByLabelText(/^UF/) as HTMLSelectElement;
  assert.equal(ufSelect.disabled, false);
  assert.ok(account.getByLabelText(/Aceito os Termos de Uso/));
});

test("CartDrawer exibe pré-visualização do endereço e abre a aba Meus Dados e Endereço", async () => {
  email = "maria.ce@exemplo.com";
  render(<Home />);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }));
  const detail = within(screen.getByRole("dialog", { name: "Polpa de Mangaba" }));
  fireEvent.click(detail.getByRole("button", { name: "Adicionar ao Carrinho" }));

  const drawer = within(screen.getByRole("dialog", { name: /Seu Pedido/ }));
  assert.ok(await drawer.findByText("Endereço de entrega"));
  assert.ok(drawer.getByText(/Rua Teste, 1 — Centro, Fortaleza\/CE/));

  fireEvent.click(drawer.getByRole("button", { name: "Editar endereço" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  assert.ok(await account.findByText("Cadastro completo"));
  assert.equal(account.getByRole("button", { name: "Meus Dados e Endereço" }).getAttribute("aria-pressed"), "true");
});

test("Criar cadastro PJ envia telefone secundário, responsável legal e dados de cobrança opcionais", async () => {
  let registerPayload: Record<string, unknown> | null = null;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/register/")) {
      registerPayload = JSON.parse(String(init?.body ?? "{}"));
      return Response.json({ existing: true, message: "Solicitação recebida." }, { status: 200 });
    }
    return previousFetch(input, init);
  };

  render(<BuyerLoginPage />);
  fireEvent.click(screen.getByRole("button", { name: "Criar cadastro" }));
  fireEvent.click(screen.getByRole("button", { name: "Pessoa Jurídica (PJ)" }));

  fireEvent.change(screen.getByLabelText("CNPJ"), { target: { value: "11222333000181" } });
  fireEvent.change(screen.getByLabelText("Razão Social"), { target: { value: "Polpas Norte LTDA" } });
  fireEvent.change(screen.getByLabelText("Nome Fantasia"), { target: { value: "Polpas Norte" } });
  fireEvent.click(screen.getByLabelText("Isento de Inscrição Estadual"));

  fireEvent.click(screen.getByRole("button", { name: "Adicionar responsável legal (opcional)" }));
  fireEvent.change(screen.getByLabelText("Nome do responsável"), { target: { value: "Marcos Lima" } });
  fireEvent.change(screen.getByLabelText("CPF do responsável"), { target: { value: "12345678909" } });
  fireEvent.change(screen.getByLabelText("Cargo"), { target: { value: "Sócio" } });

  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "compras@norte.test" } });
  fireEvent.change(screen.getByLabelText("Telefone / WhatsApp"), { target: { value: "(88) 99999-8888" } });
  fireEvent.change(screen.getByLabelText(/Telefone secundário/), { target: { value: "(88) 98888-1111" } });
  fireEvent.change(screen.getByLabelText("CEP"), { target: { value: "60165-121" } });
  fireEvent.change(screen.getByLabelText("Logradouro"), { target: { value: "Av. Beira Mar" } });
  fireEvent.change(screen.getByLabelText("Número"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Bairro"), { target: { value: "Meireles" } });
  fireEvent.change(screen.getByLabelText("Cidade"), { target: { value: "Fortaleza" } });

  fireEvent.click(screen.getByRole("button", { name: "Adicionar dados de cobrança / financeiro (opcional)" }));
  fireEvent.change(screen.getByLabelText("Canal preferencial de cobrança"), { target: { value: "WhatsApp" } });
  fireEvent.change(screen.getByLabelText("Contato financeiro"), { target: { value: "Carla Financeiro" } });
  fireEvent.change(screen.getByLabelText("Telefone financeiro"), { target: { value: "(88) 97777-2222" } });
  fireEvent.change(screen.getByLabelText("E-mail financeiro"), { target: { value: "FIN@NORTE.TEST" } });

  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "Senha@123" } });
  fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: "Senha@123" } });
  fireEvent.click(screen.getByLabelText(/Aceito os Termos/));

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Criar cadastro e ver preços da região" }));
  });

  assert.equal(registerPayload?.["phoneSecondary"], "(88) 98888-1111");
  assert.equal(registerPayload?.["responsiblePersonName"], "Marcos Lima");
  assert.equal(registerPayload?.["responsiblePersonCpf"], "12345678909");
  assert.equal(registerPayload?.["responsiblePersonRole"], "Sócio");
  assert.equal(registerPayload?.["billingPreferredChannel"], "WhatsApp");
  assert.equal(registerPayload?.["billingContactName"], "Carla Financeiro");
  assert.equal(registerPayload?.["billingContactPhone"], "(88) 97777-2222");
  assert.equal(registerPayload?.["billingContactEmail"], "fin@norte.test");
});

test("BuyerProfile exibe e edita responsável legal (PJ) e dados de cobrança", async () => {
  email = "pj.ce@exemplo.com";
  let savedPayload: Record<string, unknown> | undefined;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/profile/")) {
      if (init?.method === "PUT") {
        savedPayload = JSON.parse(String(init.body ?? "{}"));
        return Response.json({
          profile: { ...savedPayload, legalTermsAcceptedAt: "2026-10-01T00:00:00Z" },
          completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
        });
      }
      return Response.json({
        profile: {
          personType: "PJ",
          fullNameOrTradeName: "Polpas Norte",
          cnpj: "11222333000181",
          corporateName: "Polpas Norte LTDA",
          tradeName: "Polpas Norte",
          stateRegistrationIsExempt: true,
          responsiblePersonName: "Marcos Lima",
          responsiblePersonCpf: "12345678909",
          responsiblePersonRole: "Sócio",
          emailPrincipal: "pj.ce@exemplo.com",
          phonePrimary: "(88) 99999-8888",
          billingPreferredChannel: "Canal Custom",
          billingContactName: "Carla Financeiro",
          billingContactPhone: "(88) 97777-2222",
          billingContactEmail: "fin@norte.test",
          address: {
            zipCode: "60165-121",
            street: "Av. Beira Mar",
            number: "100",
            neighborhood: "Meireles",
            city: "Fortaleza",
            state: "CE",
            country: "BR",
          },
          legalTermsAcceptedAt: "2026-10-01T00:00:00Z",
        },
        completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  fireEvent.click(account.getByRole("button", { name: "Meus Dados e Endereço" }));

  assert.ok(await account.findByText("Marcos Lima"));
  assert.ok(account.getByText("Canal Custom"));
  assert.ok(account.getByText("fin@norte.test"));

  fireEvent.click(account.getByRole("button", { name: "Editar dados e endereço" }));
  // Preserva opção customizada já salva no select
  assert.equal((account.getByLabelText("Canal preferencial de cobrança") as HTMLSelectElement).value, "Canal Custom");

  fireEvent.change(account.getByLabelText("Cargo"), { target: { value: "Diretor" } });
  fireEvent.change(account.getByLabelText("Canal preferencial de cobrança"), { target: { value: "PIX" } });
  await act(async () => {
    fireEvent.click(account.getByRole("button", { name: "Salvar alterações" }));
  });

  assert.equal(savedPayload?.["responsiblePersonRole"], "Diretor");
  assert.equal(savedPayload?.["billingPreferredChannel"], "PIX");
  assert.ok(await account.findByText("Diretor"));
  assert.ok(account.getByText("PIX"));
});

test("ProductGrid consome title, introduction e presentation do IndustryCatalog_V1 e alterna Grade/Lista", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/catalog/")) {
      return Response.json({
        metadata: {
          title: "Polpas da Safra",
          introduction: "Direto da fábrica com cadeia fria.",
          presentation: "list",
        },
        products: PRODUCTS.map((product) => ({
          ...product,
          sysottoProductId: `sysotto-${product.id}`,
          inStock: true,
        })),
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);

  assert.ok(await screen.findByRole("heading", { name: "Polpas da Safra", level: 2 }));
  assert.ok(screen.getByText("Direto da fábrica com cadeia fria."));

  const listBtn = screen.getByRole("button", { name: "Lista" });
  const gridBtn = screen.getByRole("button", { name: "Grade" });
  assert.equal(listBtn.getAttribute("aria-pressed"), "true");
  assert.equal(gridBtn.getAttribute("aria-pressed"), "false");

  fireEvent.click(gridBtn);
  assert.equal(gridBtn.getAttribute("aria-pressed"), "true");
  assert.equal(listBtn.getAttribute("aria-pressed"), "false");
  assert.equal(screen.getAllByRole("article").length, 13);
});

test("ProductDetailModal exibe galeria de múltiplas imagens, altText, legenda e data de atualização", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/catalog/")) {
      return Response.json({
        products: PRODUCTS.map((product) => ({
          ...product,
          sysottoProductId: `sysotto-${product.id}`,
          inStock: true,
          ...(product.id === "mangaba"
            ? {
                atualizadoEmUtc: "2026-11-20T12:00:00Z",
                imagens: [
                  { assetId: "m-1", url: "/images/products/mangaba.jpg", altText: "Polpa de Mangaba natural" },
                  { assetId: "m-2", url: "/images/about_production.jpg", altText: "Produção na fábrica" },
                ],
              }
            : {}),
        })),
      });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog(false);

  fireEvent.click(screen.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }));
  const dialog = within(screen.getByRole("dialog", { name: "Polpa de Mangaba" }));

  assert.ok(dialog.getByText("Polpa de Mangaba natural"));
  assert.ok(dialog.getByText(/Catálogo atualizado em/));
  assert.equal(dialog.getByText("20/11/2026", { selector: "time" }).getAttribute("datetime"), "2026-11-20T12:00:00Z");

  const thumb1 = dialog.getByRole("button", { name: /Ver foto 1: Polpa de Mangaba natural/ });
  const thumb2 = dialog.getByRole("button", { name: /Ver foto 2: Produção na fábrica/ });
  assert.equal(thumb1.getAttribute("aria-pressed"), "true");
  assert.equal(thumb2.getAttribute("aria-pressed"), "false");

  fireEvent.click(thumb2);
  assert.equal(thumb2.getAttribute("aria-pressed"), "true");
  assert.ok(dialog.getByText("Produção na fábrica"));

  fireEvent.click(dialog.getByRole("button", { name: "Foto anterior" }));
  assert.equal(thumb1.getAttribute("aria-pressed"), "true");
  assert.ok(dialog.getByText("Polpa de Mangaba natural"));

  fireEvent.click(dialog.getByRole("button", { name: "Próxima foto" }));
  assert.equal(thumb2.getAttribute("aria-pressed"), "true");
  assert.ok(dialog.getByText("Produção na fábrica"));
});

test("Meus Pedidos exibe filtros com contagens, linha do tempo por etapa e botão Copiar chave PIX", async () => {
  email = "maria.ce@exemplo.com";
  let copiedPix = "";
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => { copiedPix = text; } },
  });

  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input) === "/sysotto-api/orders/?page=1") {
      return Response.json({
        orders: [
          { orderId: "11111111-1111-4111-8111-111111111101", protocol: "#RP-SEP001", status: "Em separação", total: 33, items: [] },
          { orderId: "11111111-1111-4111-8111-111111111102", protocol: "#RP-ENV002", status: "Enviado", total: 49.5, items: [] },
          {
            orderId: "11111111-1111-4111-8111-111111111103",
            protocol: "#RP-PIX003",
            status: "Entregue",
            total: 66,
            items: [],
            invoice: { id: "fat-3", protocol: "#RP-PIX003", status: "Pending", pixKey: "chave-pix-teste@rainha", balance: 66, hasProof: false },
          },
          {
            orderId: "11111111-1111-4111-8111-111111111104",
            protocol: "#RP-PAG004",
            status: "Entregue",
            total: 20,
            items: [],
            invoice: { id: "fat-4", protocol: "#RP-PAG004", status: "Paid", pixKey: "k", balance: 0, hasProof: true },
          },
          { orderId: "11111111-1111-4111-8111-111111111105", protocol: "#RP-CAN005", status: "Cancelado", total: 16.5, items: [] },
        ],
        totalPages: 1,
      });
    }
    return previousFetch(input, init);
  };

  try {
    render(<CartProvider><Harness /></CartProvider>);
    await waitForCatalog();

    fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
    const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
    assert.ok(await account.findByText("#RP-SEP001"));

    // Filtros com contagem
    const filterGroup = within(account.getByRole("group", { name: "Filtrar pedidos por status" }));
    assert.ok(filterGroup.getByRole("button", { name: "Todos (5)" }));
    assert.ok(filterGroup.getByRole("button", { name: "Em andamento (2)" }));
    assert.ok(filterGroup.getByRole("button", { name: "Aguardando PIX (1)" }));
    assert.ok(filterGroup.getByRole("button", { name: "Finalizados (2)" }));

    // Linha do tempo em Separação e Em entrega; ausente em Cancelado
    const sepTimeline = account.getByRole("list", { name: "Acompanhamento do pedido #RP-SEP001" });
    assert.equal(within(sepTimeline).getByText("Separação").closest("li")?.getAttribute("aria-current"), "step");
    const envTimeline = account.getByRole("list", { name: "Acompanhamento do pedido #RP-ENV002" });
    assert.equal(within(envTimeline).getByText("Em entrega").closest("li")?.getAttribute("aria-current"), "step");
    const paidTimeline = account.getByRole("list", { name: "Acompanhamento do pedido #RP-PAG004" });
    assert.equal(paidTimeline.querySelectorAll('[aria-current="step"]').length, 0);
    assert.equal(account.queryByRole("list", { name: "Acompanhamento do pedido #RP-CAN005" }), null);

    // Filtrar por Aguardando PIX e copiar chave PIX
    fireEvent.click(filterGroup.getByRole("button", { name: "Aguardando PIX (1)" }));
    assert.equal(account.queryByText("#RP-SEP001"), null);
    assert.ok(account.getByText("#RP-PIX003"));
    await act(async () => {
      fireEvent.click(account.getByRole("button", { name: "Copiar chave PIX" }));
    });
    assert.equal(copiedPix, "chave-pix-teste@rainha");
    assert.ok(account.getByText("Chave PIX copiada!"));
  } finally {
    if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

test("CartDrawer permite cadastrar e selecionar endereço alternativo na mesma UF sem gravar PII no localStorage e suporta retirada estruturada", async () => {
  email = "maria.ce@exemplo.com";
  const checkoutPayloads: Record<string, unknown>[] = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route.endsWith("/checkout/")) {
      checkoutPayloads.push(JSON.parse(String(init?.body ?? "{}")));
      return Response.json({ protocol: "#RP-1234567890AB", message: "Pedido confirmado" });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }));
  fireEvent.click(screen.getByRole("button", { name: /Carrinho 1 pacote/ }));

  const drawer = within(screen.getByRole("dialog", { name: "Seu Pedido (1)" }));
  await drawer.findByText("Endereço principal do cadastro");

  fireEvent.click(drawer.getByRole("button", { name: "Entregar em outro endereço (mesma UF)" }));
  fireEvent.change(drawer.getByLabelText("Nome do local / Filial"), { target: { value: "Filial Aldeota" } });
  fireEvent.change(drawer.getByLabelText("CEP"), { target: { value: "60150-160" } });
  fireEvent.change(drawer.getByLabelText("Logradouro"), { target: { value: "Av. Dom Luís" } });
  fireEvent.change(drawer.getByLabelText("Número"), { target: { value: "500" } });
  fireEvent.change(drawer.getByLabelText("Complemento (opcional)"), { target: { value: "Loja 3" } });
  fireEvent.change(drawer.getByLabelText("Bairro"), { target: { value: "Aldeota" } });
  fireEvent.change(drawer.getByLabelText("Cidade"), { target: { value: "Fortaleza" } });
  fireEvent.click(drawer.getByRole("button", { name: "Usar este endereço" }));

  assert.ok(drawer.getByText("Filial Aldeota"));
  assert.doesNotMatch(window.localStorage.getItem(CART_STORAGE_KEY) ?? "", /Aldeota|Dom Luís|60150/);

  await act(async () => {
    fireEvent.click(drawer.getByRole("button", { name: "Finalizar Pedido" }));
  });
  assert.equal(checkoutPayloads.length, 1);
  assert.deepEqual(checkoutPayloads[0]["deliveryAddress"], {
    label: "Filial Aldeota",
    zipCode: "60150-160",
    street: "Av. Dom Luís",
    number: "500",
    complement: "Loja 3",
    neighborhood: "Aldeota",
    city: "Fortaleza",
    state: "CE",
  });

  // Retirada estruturada
  fireEvent.click(drawer.getByRole("button", { name: "Fechar carrinho" }));
  fireEvent.click(screen.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }));
  fireEvent.click(screen.getByRole("button", { name: /Carrinho 1 pacote/ }));
  const pickupDrawer = within(screen.getByRole("dialog", { name: "Seu Pedido (1)" }));
  fireEvent.change(pickupDrawer.getByRole("combobox", { name: "Modalidade" }), { target: { value: "Retirada" } });
  assert.ok(pickupDrawer.getByText("Dados da retirada"));
  fireEvent.change(pickupDrawer.getByLabelText("Quem vai retirar"), { target: { value: "João Motoboy" } });
  fireEvent.change(pickupDrawer.getByLabelText("Telefone para retirada"), { target: { value: "(85) 99999-1111" } });
  fireEvent.change(pickupDrawer.getByLabelText("Período preferencial"), { target: { value: "Tarde (13h às 17h)" } });

  await act(async () => {
    fireEvent.click(pickupDrawer.getByRole("button", { name: "Finalizar Pedido" }));
  });
  assert.equal(checkoutPayloads.length, 2);
  assert.equal(checkoutPayloads[1]["deliveryAddress"], undefined);
  assert.deepEqual(checkoutPayloads[1]["pickup"], {
    contactName: "João Motoboy",
    contactPhone: "(85) 99999-1111",
    window: "Tarde (13h às 17h)",
  });
});

test("Meus Pedidos permite confirmar recebimento e registrar divergência somente em pedidos entregues, com fallback WhatsApp em erro", async () => {
  email = "maria.ce@exemplo.com";
  const pendingOrderId = "11111111-1111-4111-8111-111111111110";
  const deliveredOrderId = "22222222-2222-4222-8222-222222222220";
  const sentPayloads: Record<string, unknown>[] = [];
  let failFeedback = false;

  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const route = String(input);
    if (route === "/sysotto-api/orders/?page=1") {
      return Response.json({
        orders: [
          { orderId: pendingOrderId, protocol: "#RP-CONF01", status: "Confirmado", total: 16.5, items: [] },
          { orderId: deliveredOrderId, protocol: "#RP-ENTR02", status: "Entregue", total: 33, items: [] },
        ],
        totalPages: 1,
      });
    }
    if (route === `/sysotto-api/orders/${deliveredOrderId}/delivery-feedback/`) {
      const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sentPayloads.push(payload);
      if (failFeedback) {
        return Response.json({ message: "Serviço indisponível. Fale pelo WhatsApp." }, { status: 503 });
      }
      return Response.json({
        success: true,
        orderId: deliveredOrderId,
        protocol: "#RP-ENTR02",
        kind: payload.kind,
        category: payload.category,
        referenceId: payload.kind === "discrepancy" ? "lead-disc-42" : "lead-conf-42",
        recordedAtUtc: "2026-12-21T15:00:00Z",
        channel: "support_queue",
        message: payload.kind === "confirmed"
          ? "Recebimento confirmado com sucesso. Obrigado pelo retorno!"
          : "Divergência registrada! Nossa equipe vai analisar e retornar o quanto antes.",
      }, { status: 201 });
    }
    return previousFetch(input, init);
  };

  render(<CartProvider><Harness /></CartProvider>);
  await waitForCatalog();

  fireEvent.click(screen.getByRole("button", { name: "Minha conta" }));
  const account = within(screen.getByRole("dialog", { name: "Área do Cliente" }));
  const pendingCard = within((await account.findByText("#RP-CONF01")).closest("article")!);
  const deliveredCard = within(account.getByText("#RP-ENTR02").closest("article")!);

  // Pedido confirmado não exibe ações pós-entrega
  assert.equal(pendingCard.queryByRole("button", { name: "Confirmar recebimento" }), null);
  assert.equal(pendingCard.queryByRole("button", { name: "Registrar divergência" }), null);

  // Erro 503 exibe alerta com fallback WhatsApp
  failFeedback = true;
  await act(async () => {
    fireEvent.click(deliveredCard.getByRole("button", { name: "Confirmar recebimento" }));
  });
  assert.ok(deliveredCard.getByRole("alert"));
  const waFallback = deliveredCard.getByRole("link", { name: "Falar pelo WhatsApp" });
  assert.match(waFallback.getAttribute("href") ?? "", /^https:\/\/wa\.me\/5588997099082\?text=/);

  // Sucesso na confirmação de recebimento
  failFeedback = false;
  await act(async () => {
    fireEvent.click(deliveredCard.getByRole("button", { name: "Confirmar recebimento" }));
  });
  assert.ok(deliveredCard.getByText("Recebimento confirmado"));
  assert.equal(sentPayloads.at(-1)?.["kind"], "confirmed");

  // Abre registro de divergência após confirmação
  fireEvent.click(deliveredCard.getByRole("button", { name: "Informar divergência" }));
  fireEvent.change(deliveredCard.getByLabelText("Tipo de divergência"), { target: { value: "damaged_or_thawed" } });
  fireEvent.change(deliveredCard.getByLabelText("Itens afetados (opcional)"), { target: { value: "2 pacotes de Mangaba" } });
  fireEvent.change(deliveredCard.getByLabelText("O que aconteceu?"), { target: { value: "Chegaram descongelados na caixa." } });
  await act(async () => {
    fireEvent.click(deliveredCard.getByRole("button", { name: "Enviar registro" }));
  });

  assert.ok(deliveredCard.getByText("Divergência registrada"));
  assert.ok(deliveredCard.getByText("lead-disc-42"));
  const followUp = deliveredCard.getByRole("link", { name: "Acompanhar divergência pelo WhatsApp" });
  assert.match(followUp.getAttribute("href") ?? "", /^https:\/\/wa\.me\/5588997099082\?text=/);
  assert.deepEqual(sentPayloads.at(-1), {
    kind: "discrepancy",
    category: "damaged_or_thawed",
    affectedItems: "2 pacotes de Mangaba",
    notes: "Chegaram descongelados na caixa.",
  });
});
