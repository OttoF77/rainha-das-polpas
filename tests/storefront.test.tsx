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
    if (route.endsWith("/checkout/")) return salesResponse(input, init);
    if (route.endsWith("/session/") || route.endsWith("/login/")) {
      if (!email) return Response.json({}, { status: 401 });
      const state = email.includes(".sp") ? "SP" : "CE";
      return Response.json({ session: {
        user: { id: email, email, name: "Ana" },
        expiresAt: Date.now() + 120000, status: "ACTIVE",
        table: { state, stateName: state, includesRegionalFreight: true, prices: { "sysotto-mangaba": state === "CE" ? 16.5 : 22 },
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
      {accountOpen && <CustomerAccountModal onClose={() => setAccountOpen(false)} />}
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
  await login("carlos.sp@exemplo.com");
  assert.ok(drawer.getByText("5 pacotes disponíveis"));
  assert.ok(drawer.getByText(/66,00/, { selector: "strong" }));

  // Sair da conta invalida imediatamente preços anteriores mantendo itens
  await logout();
  assert.ok(drawer.getByText("Sob consulta", { selector: "strong" }));
  assert.equal(drawer.queryByText(/pacotes disponíveis/), null);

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
