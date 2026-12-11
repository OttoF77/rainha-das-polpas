import { fixtureProductId } from "./sysotto-product-id";
import { test, expect } from "@playwright/test";

async function login(page: import("@playwright/test").Page, email: string) {
  const account = page.getByRole("dialog", { name: "Área do Cliente" });
  await account.getByRole("textbox", { name: "E-mail cadastrado" }).fill(email);
  await account.getByLabel("Senha", { exact: true }).fill("senha-de-teste");
  await account.getByRole("button", { name: "Entrar e liberar preços da região" }).click();
  await expect(account).not.toBeVisible();
}

test.describe("Fluxo de Compra e Checkout WhatsApp — Rainha das Polpas", () => {
  test.beforeEach(async ({ page, request }) => {
    await request.post("http://127.0.0.1:3219/test/reset");
    await page.goto("/");
    await expect(page.locator("article").first()).toBeVisible();
    await expect(page.locator('[data-hydrated="true"]')).toBeAttached();
    await expect(page.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" })).toBeEnabled();
  });

  test("1. Carrega vitrine com 13 sabores e canal de atendimento oficial", async ({ page }) => {
    await expect(page).toHaveTitle(/Rainha das Polpas/);

    const articles = page.locator("article");
    await expect(articles).toHaveCount(13);

    const mangabaHeading = page.getByRole("heading", { name: "Polpa de Mangaba" });
    await expect(mangabaHeading).toBeVisible();

    await expect(page.getByRole("searchbox")).toBeInViewport();
    await expect(page.getByRole("heading", { name: "Vitrine de Polpas 100% Naturais" })).toBeVisible();
    const phoneLinks = await page.locator('a[href^="https://wa.me/"]').evaluateAll(
      (links) => links.map((link) => new URL((link as HTMLAnchorElement).href).pathname),
    );
    expect(phoneLinks.length).toBeGreaterThan(1);
    expect([...new Set(phoneLinks)]).toEqual(["/5588997099082"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));
  });

  test("A raiz usa o domínio canônico e responde ao healthcheck sem redirecionar", async ({ page, request }) => {
    const site = "https://rainhadaspolpas.sysotto.com";
    const home = await request.get("/");
    expect(home.headers()["content-security-policy"]).toContain(`connect-src 'self' ${site} https://api.sysotto.com`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${site}/`);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `${site}/`);
    const robots = await request.get("/robots.txt");
    expect(await robots.text()).toContain(`${site}/sitemap.xml`);
    const sitemap = await request.get("/sitemap.xml");
    expect(await sitemap.text()).toContain(`<loc>${site}/</loc>`);
    const health = await request.get("/healthz", { maxRedirects: 0 });
    expect(health.status()).toBe(200);
    expect(await health.text()).toBe("ok\n");
    expect(health.headers()["cache-control"]).toBe("no-store");
    const missing = await request.get("/sysotto-api/api/v1/auth/session");
    expect(missing.status()).toBe(404);
    expect(missing.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");
    expect(missing.headers().vary).toContain("Cookie, Authorization");
  });

  test("2. Busca de sabores por texto insensível a acentuação", async ({ page }) => {
    const searchInput = page.getByRole("searchbox");
    await expect(async () => {
      await searchInput.fill("mangaba");
      await expect(page.locator("article")).toHaveCount(1);
    }).toPass();

    await expect(page.getByRole("heading", { name: "Polpa de Mangaba" })).toBeVisible();

    // Limpa busca
    await searchInput.fill("");
    await expect(page.locator("article")).toHaveCount(13);

    // Busca com variação sem acento
    await searchInput.fill("maracuja");
    await expect(page.getByRole("heading", { name: "Polpa de Maracujá" })).toBeVisible();
    await page.getByRole("button", { name: "Típicas do Nordeste" }).click();
    await expect(page.getByText(/Nenhum sabor encontrado/)).toBeVisible();
    await page.getByRole("button", { name: "Limpar busca e filtros" }).click();
    await expect(page.locator("article")).toHaveCount(13);
  });

  test("3. Modal de detalhes nutricionais, adição ao carrinho e atualização de badge", async ({ page }) => {
    const mangabaButton = page.getByRole("button", { name: "Detalhes de Polpa de Mangaba" });
    await mangabaButton.click();

    const dialog = page.getByRole("dialog", { name: "Polpa de Mangaba" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/5588997099082\?text=/);

    await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Entrar ou cadastrar para comprar" }).click();
    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await expect(account.getByText(/Entre ou cadastre-se para consultar a disponibilidade/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Carrinho 0 pacotes" })).toBeAttached();
    expect(await page.evaluate(() => localStorage.getItem("rainha_das_polpas_cart_v1"))).toBeNull();
    await login(page, "maria.ce@exemplo.com");
    await expect(dialog).toBeVisible();

    const quantityInput = dialog.getByRole("spinbutton");
    await dialog.getByRole("button", { name: "Aumentar quantidade" }).click();
    await expect(quantityInput).toHaveValue("2");

    const addToCartButton = dialog.getByRole("button", { name: "Adicionar ao Carrinho" });
    await addToCartButton.click();

    await expect(dialog).not.toBeVisible();
    const cart = page.getByRole("dialog", { name: "Seu Pedido (2)" });
    await expect(cart).toBeVisible();
    await expect(cart.getByRole("button", { name: "Fechar carrinho" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(mangabaButton).toBeFocused();

    const cartButton = page.getByRole("button", { name: /Carrinho 2 pacotes/ });
    await expect(cartButton).toBeVisible();
  });

  test("4. Checkout autenticado, acompanhamento, PIX e comprovante", async ({ page, request }) => {
    await page.evaluate(() => {
      let copiedText = "";
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => { copiedText = text; },
          readText: async () => copiedText,
        },
      });
    });
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "maria.ce@exemplo.com");
    const mangabaDetail = page.getByRole("button", { name: "Detalhes de Polpa de Mangaba" });
    await mangabaDetail.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("spinbutton").fill("3");
    await dialog.getByRole("button", { name: "Adicionar ao Carrinho" }).click();


    await page.getByLabel("Nome para o pedido").fill("Maria Oliveira");
    await page.getByLabel("Bairro/Cidade").fill("Centro");
    await expect(page.getByText("PIX", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog").getByText(/Cartão|Dinheiro/)).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Modalidade" })).toHaveValue("Entrega");
    await page.getByLabel("Observações").fill("Entregar no portão lateral");

    const checkout = page.getByRole("button", { name: "Finalizar Pedido" });
    await expect(page.getByText(/49,50/, { exact: false }).first()).toBeVisible();

    const copyButton = page.getByRole("button", { name: /Copiar resumo do pedido|Copiar Pedido/ });
    await copyButton.click();
    await expect(page.getByText("✓ Pedido copiado com sucesso!")).toBeVisible();
    const copiedMessage = await page.evaluate(() => navigator.clipboard.readText());
    await expect(page.getByText("(3 pacotes)", { exact: true })).toBeVisible();

    await expect(checkout).toBeEnabled();
    expect(copiedMessage).toContain("3x Polpa de Mangaba");
    expect(copiedMessage).toContain("Observações: Entregar no portão lateral");
    await request.post("http://127.0.0.1:3219/test/lose-confirmation");
    const orderRequest = page.waitForRequest("**/sysotto-api/checkout/");
    await checkout.click();
    const attempt = (await orderRequest).postDataJSON();
    expect(attempt.items[0]).toEqual({ productId: fixtureProductId("mangaba"), quantity: 3 });
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Não foi possível confirmar o pedido");
    await expect(page.getByText("(3 pacotes)", { exact: true })).toBeVisible();
    const retry = page.waitForRequest("**/sysotto-api/checkout/");
    await checkout.click();
    expect((await retry).postDataJSON().checkoutKey).toBe(attempt.checkoutKey);
    const confirmed = page.getByText(/Pedido confirmado #RP-[A-F0-9]{12}/);
    await expect(confirmed).toBeVisible();
    const protocol = (await confirmed.textContent())!.split(" ").at(-1)!;
    await expect(page.getByRole("link", { name: "Falar pelo WhatsApp" })).toHaveAttribute("href",
      new RegExp("^https://wa.me/5588997099082.*" + encodeURIComponent(protocol)));
    await page.getByRole("button", { name: "Meus Pedidos" }).click();

    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await expect(account.getByText(/Aguardando Separação/)).toBeVisible();
    await expect(account.getByText("pix@example.test")).toHaveCount(0);
    const listing = await page.request.get("/sysotto-api/orders/");
    expect(listing.headers()["cache-control"]).toContain("no-store");
    const { orders } = await listing.json();
    expect(orders).toHaveLength(1);
    const [order] = orders;
    expect(order.protocol).toBe(protocol);

    const advance = (status: string) => request.post("http://127.0.0.1:3219/test/advance-order", {
      data: { orderId: order.orderId, status },
    });
    expect((await advance("Entregue")).ok()).toBe(true);
    await account.getByRole("button", { name: "Atualizar pedidos" }).click();
    await expect(account.getByText(/Entregue \/ Aguardando PIX/)).toBeVisible();
    await expect(account.getByText("pix@example.test")).toBeVisible();
    await expect(account.getByRole("link", { name: "Enviar comprovante pelo WhatsApp" })).toHaveAttribute("href",
      new RegExp("^https://wa.me/5588997099082.*" + encodeURIComponent(protocol) + ".*fatura-teste"));
    await account.getByLabel(/Foto do comprovante/).setInputFiles({
      name: "pix.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSb0AAAAASUVORK5CYII=", "base64"),
    });
    await account.getByRole("button", { name: "Enviar comprovante", exact: true }).click();
    await expect(account.getByText("Comprovante recebido para conferência.")).toBeVisible();

    expect((await advance("Pago")).ok()).toBe(true);
    await account.getByRole("button", { name: "Atualizar pedidos" }).click();
    await expect(account.getByText(/^Pago ·/)).toBeVisible();
    await expect(account.getByText("pix@example.test")).toHaveCount(0);

    await account.getByRole("button", { name: "Sair da conta" }).click();
    await expect(account).toBeHidden();
    expect((await page.request.get("/sysotto-api/orders/")).status()).toBe(401);
    await expect(page.getByRole("dialog", { name: /Seu Pedido/ })).toBeHidden();
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "carlos.sp@exemplo.com");
    expect((await (await page.request.get("/sysotto-api/orders/")).json()).orders).toEqual([]);
  });

  test("5. Botão flutuante de WhatsApp e não-colisão quando Drawer estiver aberto", async ({ page }) => {
    const floatingButton = page.getByRole("link", { name: /Conversar pelo WhatsApp no canal único/ });
    await expect(floatingButton).toBeVisible();

    const openCartBtn = page.getByRole("button", { name: /Carrinho 0 pacotes/ });
    await expect(async () => {
      await openCartBtn.click();
      await expect(page.getByRole("dialog", { name: "Área do Cliente" })).toBeVisible({ timeout: 1000 });
    }).toPass();

    await expect(floatingButton).not.toBeVisible();
    await expect(page.getByRole("dialog", { name: /Seu Pedido/ })).toHaveCount(0);
  });

  test("6. A conta aplica preços e estoque da região cadastrada", async ({ page, request }) => {
    const publicPage = await request.get("/");
    const html = await publicPage.text();
    expect(html).not.toMatch(/unitPrice|8765\.43|buyer-ce/);
    const scripts = [...html.matchAll(/<script src="([^"]+\.js)"/g)].map((match) => match[1]);
    expect(scripts.length).toBeGreaterThan(0);
    await Promise.all(scripts.map(async (src) => {
      const js = await request.get(src);
      expect(await js.text()).not.toMatch(/8765\.43|maria\.ce@exemplo\.com|demo-token-|OFFICIAL_REGIONAL_PRICE_TABLES/);
    }));
    const rsc = await request.get("/?_rsc=test", { headers: { RSC: "1" } });
    expect(await rsc.text()).not.toMatch(/unitPrice|8765\.43|buyer-ce/);
    const catalog = await request.get("/sysotto-api/catalog/");
    expect(await catalog.text()).not.toMatch(/unitPrice|availableQuantity|8765\.43/);
    const anonymous = await request.get("/sysotto-api/session/");
    expect(anonymous.status()).toBe(401);
    expect(await anonymous.text()).not.toContain("prices");
    const product = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Polpa de Mangaba" }) });
    await product.getByRole("button", { name: "Entre para ver preço regional" }).click();

    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await expect(account.getByRole("button", { name: "Fechar janela de acesso" })).toBeFocused();
    await account.getByRole("button", { name: "Criar cadastro" }).click();
    await expect(account.getByRole("link", { name: "Solicitar cadastro pelo WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/5588997099082\?text=/);
    await page.keyboard.press("Escape");
    await expect(account).not.toBeVisible();

    await product.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }).click();
    await expect(account.getByText(/Entre ou cadastre-se para consultar a disponibilidade/)).toBeVisible();
    await expect(account.getByRole("button", { name: /Ceará|São Paulo|Simular|Alternar p\// })).toHaveCount(0);
    await login(page, "maria.ce@exemplo.com");
    const detail = page.getByRole("dialog", { name: "Polpa de Mangaba" });
    await expect(detail).toBeVisible();
    await detail.getByRole("button", { name: "Adicionar ao Carrinho" }).click();
    const cart = page.getByRole("dialog", { name: "Seu Pedido (1)" });
    const total = cart.locator("footer strong");

    await expect(cart.getByText(/Tabela Regional: Ceará/)).toBeVisible();
    await expect(total).toHaveText(/16,50/);
    await expect(cart.getByText("10 pacotes disponíveis")).toBeVisible();
    const session = await page.request.get("/sysotto-api/session/?region=SP", { headers: { "X-Region": "SP" } });
    expect(session.headers()["cache-control"]).toBe("private, no-store, no-cache, must-revalidate");
    expect(session.headers().vary).toContain("Cookie, Authorization");
    expect((await session.json()).session.table.state).toBe("CE");
    const cookies = await page.context().cookies();
    expect(cookies.find(({ name }) => name === "rainha_buyer")).toMatchObject({ httpOnly: true, sameSite: "Strict" });

    await request.post("http://127.0.0.1:3219/test/change-region");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    });
    const summary = page.waitForResponse("**/sysotto-api/summary/");
    await cart.getByRole("button", { name: "Copiar resumo do pedido" }).click();
    expect((await (await summary).json()).message).toMatch(/22,00/);
    await expect(total).toHaveText(/22,00/);

    await request.post("http://127.0.0.1:3219/test/expire");
    const rejected = page.waitForResponse("**/sysotto-api/checkout/");
    await cart.getByRole("button", { name: "Finalizar Pedido" }).click();
    expect((await rejected).status()).toBe(401);
    await expect(cart).toBeHidden();

    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "carlos.sp@exemplo.com");
    await expect(cart.getByText(/Tabela Regional: São Paulo/)).toBeVisible();
    await expect(total).toHaveText(/22,00/);
    await expect(cart.getByText("6 pacotes disponíveis")).toBeVisible();
    await cart.getByRole("button", { name: "Minha conta" }).click();
    await account.getByRole("button", { name: "Sair da conta" }).click();
    await expect(cart).toBeHidden();
    await expect(product.getByText(/pacotes disponíveis/)).toHaveCount(0);
    expect((await page.request.get("/sysotto-api/session/")).status()).toBe(401);
    const storage = await page.evaluate(() => Object.entries(localStorage));
    expect(JSON.stringify(storage)).not.toMatch(/unitPrice|subtotal|maria|carlos|16\.5|refreshToken/);
  });

  test("7. Identity exige credenciais de Comprador e conclui MFA no servidor", async ({ page }) => {
    const product = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Polpa de Mangaba" }) });
    await product.getByRole("button", { name: "Entre para ver preço regional" }).click();
    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await account.getByLabel("E-mail cadastrado").fill("seller@exemplo.com");
    await account.getByLabel("Senha", { exact: true }).fill("senha-de-teste");
    await account.getByRole("button", { name: "Entrar e liberar preços da região" }).click();
    await expect(account.getByRole("alert")).toContainText("Comprador");
    expect((await page.request.get("/sysotto-api/session/")).status()).toBe(401);
    await account.getByLabel("E-mail cadastrado").fill("mfa@exemplo.com");
    const challenge = page.waitForResponse("**/sysotto-api/login/");
    await account.getByRole("button", { name: "Entrar e liberar preços da região" }).click();
    expect(await (await challenge).json()).toEqual({ mfaRequired: true });
    expect((await page.request.get("/sysotto-api/session/")).status()).toBe(401);
    await account.getByLabel("Código do autenticador").fill("123456");
    await account.getByRole("button", { name: "Confirmar código" }).click();
    await expect(account).not.toBeVisible();
    expect((await page.request.get("/sysotto-api/session/")).status()).toBe(200);
  });
});
