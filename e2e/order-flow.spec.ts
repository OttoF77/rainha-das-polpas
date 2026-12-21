import { createHmac, randomUUID } from "node:crypto";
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
    const timeline = account.getByRole("list", { name: `Acompanhamento do pedido ${protocol}` });
    await expect(timeline.locator('li[aria-current="step"]')).toContainText("Confirmado");

    expect((await advance("Em separação")).ok()).toBe(true);
    await account.getByRole("button", { name: "Atualizar pedidos" }).click();
    await expect(timeline.locator('li[aria-current="step"]')).toContainText("Separação");
    await account.getByRole("button", { name: "Em andamento (1)" }).click();
    await expect(account.getByText(protocol)).toBeVisible();
    await account.getByRole("button", { name: "Aguardando PIX (0)" }).click();
    await expect(account.getByText("Nenhum pedido neste filtro nesta página.")).toBeVisible();
    await account.getByRole("button", { name: "Mostrar todos os pedidos" }).click();

    expect((await advance("Enviado")).ok()).toBe(true);
    await account.getByRole("button", { name: "Atualizar pedidos" }).click();
    await expect(timeline.locator('li[aria-current="step"]')).toContainText("Em entrega");

    expect((await advance("Entregue")).ok()).toBe(true);
    await account.getByRole("button", { name: "Atualizar pedidos" }).click();
    await expect(account.getByText(/Entregue \/ Aguardando PIX/)).toBeVisible();
    await expect(timeline.locator('li[aria-current="step"]')).toContainText("Entregue");
    await expect(account.getByText("pix@example.test")).toBeVisible();
    await account.getByRole("button", { name: "Copiar chave PIX" }).click();
    await expect(account.getByText("Chave PIX copiada!")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("pix@example.test");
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
    await expect(timeline.locator('li[aria-current="step"]')).toHaveCount(0);
    await expect(account.getByRole("button", { name: "Finalizados (1)" })).toBeVisible();
    await expect(account.getByText("pix@example.test")).toHaveCount(0);

    // Detalhes do pedido (data e itens) e Comprar novamente reconciliado com estoque
    await expect(account.locator("time")).toBeVisible();
    await account.getByText(/Detalhes do pedido/).click();
    await expect(account.getByText("Polpa de Mangaba")).toBeVisible();
    await expect(account.getByText("3x")).toBeVisible();

    expect((await request.post("http://127.0.0.1:3219/test/set-stock", {
      data: { productId: "mangaba", quantity: 2 },
    })).ok()).toBe(true);
    await account.getByRole("button", { name: "Comprar novamente" }).click();
    await expect(account).toBeHidden();
    const reorderedCart = page.getByRole("dialog", { name: "Seu Pedido (2)" });
    await expect(reorderedCart).toBeVisible();
    await expect(reorderedCart.getByText("Pedido carregado com ajustes de estoque")).toBeVisible();
    await expect(reorderedCart.getByText("Polpa de Mangaba: de 3 para 2 pacotes")).toBeVisible();
    await expect(reorderedCart.locator("footer strong")).toHaveText(/33,00/);

    await reorderedCart.getByRole("button", { name: "Minha conta" }).click();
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
    await product.getByRole("button", { name: "Entre para ver o preço" }).click();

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
    await expect(cart.getByText("Vigência da tabela: 01/10/2026")).toBeVisible();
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
    await product.getByRole("button", { name: "Entre para ver o preço" }).click();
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

  test("8. Comprador cancela pedido antes da separação e libera estoque", async ({ page }) => {
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "maria.ce@exemplo.com");

    const mangabaCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Polpa de Mangaba" }) });
    await expect(mangabaCard.getByText("10 pacotes disponíveis")).toBeVisible();

    await mangabaCard.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }).click();
    const detail = page.getByRole("dialog", { name: "Polpa de Mangaba" });
    await detail.getByRole("spinbutton").fill("3");
    await detail.getByRole("button", { name: "Adicionar ao Carrinho" }).click();

    const cart = page.getByRole("dialog", { name: "Seu Pedido (3)" });
    await cart.getByRole("button", { name: "Finalizar Pedido" }).click();
    const emptyCart = page.getByRole("dialog", { name: "Seu Pedido (0)" });
    await expect(emptyCart.getByText(/Pedido confirmado #RP-[A-F0-9]{12}/)).toBeVisible();

    await emptyCart.getByRole("button", { name: "Meus Pedidos" }).click();
    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await expect(account.getByText(/Aguardando Separação/)).toBeVisible();

    // Confirma que a reserva reduziu o estoque disponível (10 -> 7)
    await account.getByRole("button", { name: "Fechar janela de acesso" }).click();
    await emptyCart.getByRole("button", { name: "Fechar carrinho" }).click();
    await expect(mangabaCard.getByText("7 pacotes disponíveis")).toBeVisible();

    await page.getByRole("banner").getByRole("button", { name: "Minha conta" }).click();
    await expect(account.getByText(/Aguardando Separação/)).toBeVisible();

    await account.getByRole("button", { name: "Cancelar pedido" }).click();
    await account.getByLabel("Motivo do cancelamento (opcional)").fill("Quero ajustar a quantidade");
    await account.getByRole("button", { name: "Confirmar cancelamento" }).click();

    await expect(account.getByText("Pedido cancelado e reserva de estoque liberada.")).toBeVisible();
    await expect(account.getByText(/^Cancelado ·/)).toBeVisible();
    await expect(account.getByRole("button", { name: "Cancelar pedido" })).toHaveCount(0);

    await account.getByRole("button", { name: "Fechar janela de acesso" }).click();
    await expect(mangabaCard.getByText("10 pacotes disponíveis")).toBeVisible();
  });

  test("9. Captura de lead para atacado e para comprador em UF não atendida", async ({ page, request }) => {
    // Atacado / Food Service na seção pública #atacado
    const wholesale = page.locator("#atacado");
    await wholesale.scrollIntoViewIfNeeded();
    await wholesale.getByRole("textbox", { name: /^Nome/ }).fill("João Açaiteria");
    await wholesale.getByRole("textbox", { name: "WhatsApp ou Telefone" }).fill("(88) 99999-1111");
    await wholesale.getByRole("combobox", { name: /^UF/ }).selectOption("CE");
    await wholesale.getByRole("textbox", { name: /^Empresa/ }).fill("Açai da Praça");
    await wholesale.getByRole("button", { name: "Solicitar cotação comercial" }).click();
    await expect(wholesale.getByText(/Recebemos seu interesse/)).toBeVisible();

    // Comprador em UF não atendida (UNSUPPORTED_REGION)
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "ana.ba@exemplo.com");
    await page.getByRole("banner").getByRole("button", { name: "Minha conta" }).click();

    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await expect(account.getByText("Tabela comercial indisponível para a UF cadastrada.")).toBeVisible();
    const expansion = account.getByRole("region", { name: "Entre na lista de expansão da sua UF" });
    await expansion.getByRole("combobox", { name: /^UF/ }).selectOption("BA");
    await expansion.getByRole("textbox", { name: "WhatsApp ou Telefone" }).fill("(71) 98888-0000");
    await expansion.getByRole("button", { name: "Avisar quando atender minha UF" }).click();
    await expect(expansion.getByText(/Recebemos seu interesse/)).toBeVisible();

    const leadsRes = await request.get("http://127.0.0.1:3219/test/leads");
    const { leads } = await leadsRes.json();
    expect(leads).toHaveLength(2);
    expect(leads[0]).toMatchObject({
      name: "João Açaiteria",
      company: "Açai da Praça",
      source: "storefront_wholesale_food_service",
      metadata: { interest: "WHOLESALE_FOOD_SERVICE", state: "CE" },
    });
    expect(leads[1]).toMatchObject({
      name: "Ana Bahia",
      email: "ana.ba@exemplo.com",
      source: "storefront_unsupported_region",
      metadata: { interest: "UNSUPPORTED_REGION", state: "BA" },
    });
  });

  test("10. Telemetria de intenção de pedido dispara em background ao copiar resumo e acionar WhatsApp", async ({ page, request }) => {
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async () => {} },
      });
    });
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "maria.ce@exemplo.com");

    const mangabaCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Polpa de Mangaba" }) });
    await mangabaCard.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }).click();
    const detail = page.getByRole("dialog", { name: "Polpa de Mangaba" });
    await detail.getByRole("spinbutton").fill("2");
    await detail.getByRole("button", { name: "Adicionar ao Carrinho" }).click();

    const cart = page.getByRole("dialog", { name: "Seu Pedido (2)" });
    await cart.getByRole("button", { name: "Copiar resumo do pedido" }).click();
    await expect(cart.getByText("✓ Pedido copiado com sucesso!")).toBeVisible();

    const waLink = cart.getByRole("link", { name: "Enviar pelo WhatsApp" });
    await expect(waLink).toHaveAttribute("href", /^https:\/\/wa\.me\/5588997099082\?text=/);
    await waLink.evaluate((el) => {
      el.addEventListener("click", (event) => event.preventDefault(), { once: true });
    });
    const intentResponse = page.waitForResponse("**/sysotto-api/order-intent/");
    await waLink.click();
    expect((await intentResponse).status()).toBe(202);

    await expect(async () => {
      const res = await request.get("http://127.0.0.1:3219/test/order-intents");
      const { intents } = await res.json();
      expect(intents.length).toBeGreaterThanOrEqual(2);
      expect(intents[0]).toMatchObject({
        totalItems: 2,
        estimatedTotal: 33,
        hasUnpricedItems: false,
      });
    }).toPass();
  });

  test("11. Comprador visualiza e edita Meus Dados e Endereço e vê atualização no carrinho", async ({ page }) => {
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "maria.ce@exemplo.com");

    await page.getByRole("banner").getByRole("button", { name: "Minha conta" }).click();
    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    await account.getByRole("button", { name: "Meus Dados e Endereço" }).click();

    await expect(account.getByText("Cadastro completo")).toBeVisible();
    await expect(account.getByText(/Rua Teste, 1/)).toBeVisible();

    await account.getByRole("button", { name: "Editar dados e endereço" }).click();
    await expect(account.getByLabel(/^UF/)).toBeDisabled();
    await expect(account.getByLabel(/^UF/)).toHaveValue("CE");

    await account.getByLabel(/^Logradouro/).fill("Av. Beira Mar");
    await account.getByLabel(/^Número/).fill("1500");
    await account.getByLabel(/^Complemento/).fill("Apto 402");
    await account.getByLabel(/^Telefone \/ WhatsApp/).fill("(85) 98888-4321");
    await account.getByRole("button", { name: "Adicionar dados de cobrança / financeiro (opcional)" }).click();
    await account.getByLabel("Canal preferencial de cobrança").selectOption("WhatsApp");
    await account.getByLabel("Contato financeiro").fill("Carla Financeiro");
    await account.getByLabel("E-mail financeiro").fill("financeiro@maria.test");
    await account.getByRole("button", { name: "Salvar alterações" }).click();

    await expect(account.getByText("Dados e endereço atualizados com sucesso.")).toBeVisible();
    await expect(account.getByText(/Av\. Beira Mar, 1500 \(Apto 402\)/)).toBeVisible();
    await expect(account.getByText("(85) 98888-4321")).toBeVisible();
    await expect(account.getByText("Carla Financeiro")).toBeVisible();
    await expect(account.getByText("financeiro@maria.test")).toBeVisible();

    await account.getByRole("button", { name: "Fechar janela de acesso" }).click();

    const mangabaCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Polpa de Mangaba" }) });
    await mangabaCard.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }).click();
    const detail = page.getByRole("dialog", { name: "Polpa de Mangaba" });
    await detail.getByRole("button", { name: "Adicionar ao Carrinho" }).click();

    const cart = page.getByRole("dialog", { name: /Seu Pedido/ });
    await expect(cart.getByText("Endereço de entrega")).toBeVisible();
    await expect(cart.getByText(/Av\. Beira Mar, 1500 \(Apto 402\)/)).toBeVisible();
  });

  test("12. Catálogo exibe metadados remotos, alternância Lista/Grade e galeria de fotos no modal", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Catálogo de Polpas" })).toBeVisible();
    await expect(page.getByText("Fruta selecionada direto da fábrica com entrega refrigerada.")).toBeVisible();

    const listBtn = page.getByRole("button", { name: "Lista", exact: true });
    const gridBtn = page.getByRole("button", { name: "Grade", exact: true });
    await expect(gridBtn).toHaveAttribute("aria-pressed", "true");
    await listBtn.click();
    await expect(listBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("article")).toHaveCount(13);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));

    await gridBtn.click();
    await expect(gridBtn).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Detalhes de Polpa de Mangaba" }).click();
    const dialog = page.getByRole("dialog", { name: "Polpa de Mangaba" });
    await expect(dialog.getByText("Polpa de Mangaba natural")).toBeVisible();
    await expect(dialog.getByText(/Catálogo atualizado em/)).toBeVisible();

    await dialog.getByRole("button", { name: /Ver foto 2: Produção artesanal na fábrica/ }).click();
    await expect(dialog.getByText("Produção artesanal na fábrica")).toBeVisible();
    await expect(dialog.getByRole("img", { name: "Produção artesanal na fábrica" })).toBeVisible();
  });

  test("13. Múltiplos endereços de entrega (mesma UF) e retirada estruturada no checkout", async ({ page, request }) => {
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "maria.ce@exemplo.com");

    // 1. Endereço alternativo na mesma UF (CE)
    await page.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }).click();
    const cart = page.getByRole("dialog", { name: /Seu Pedido/ });
    await expect(cart.getByText("Endereço principal do cadastro")).toBeVisible();

    await cart.getByRole("button", { name: "Entregar em outro endereço (mesma UF)" }).click();
    await cart.getByRole("textbox", { name: "Nome do local / Filial" }).fill("Filial Aldeota");
    await cart.getByRole("textbox", { name: "CEP" }).fill("60150-160");
    await cart.getByRole("textbox", { name: "Logradouro" }).fill("Av. Dom Luís");
    await cart.getByRole("textbox", { name: "Número" }).fill("500");
    await cart.getByRole("textbox", { name: "Complemento (opcional)" }).fill("Loja 3");
    await cart.getByRole("textbox", { name: "Bairro", exact: true }).fill("Aldeota");
    await cart.getByRole("textbox", { name: "Cidade", exact: true }).fill("Fortaleza");
    await cart.getByRole("button", { name: "Usar este endereço" }).click();
    await expect(cart.getByText("Filial Aldeota")).toBeVisible();

    await cart.getByRole("button", { name: "Finalizar Pedido" }).click();
    await expect(cart.getByText(/Pedido confirmado #RP-/)).toBeVisible();

    const altOrder = (await (await request.get("http://127.0.0.1:3219/test/last-order")).json()).order;
    expect(altOrder.deliveryAddress).toMatchObject({
      street: "Av. Dom Luís",
      number: "500",
      complement: "Loja 3",
      neighborhood: "Aldeota",
      city: "Fortaleza",
      state: "CE",
      country: "BR",
    });
    expect(altOrder.notes).toContain("Destino: Filial Aldeota");

    // 2. Retirada estruturada
    await cart.getByRole("button", { name: "Fechar carrinho" }).click();
    await page.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }).click();
    await expect(cart).toBeVisible();
    await cart.getByRole("combobox", { name: "Modalidade" }).selectOption("Retirada");
    await cart.getByLabel("Quem vai retirar").fill("João Motoboy");
    await cart.getByLabel("Telefone para retirada").fill("(85) 99999-1234");
    await cart.getByLabel("Período preferencial").selectOption("Tarde (13h às 17h)");
    await cart.getByRole("button", { name: "Finalizar Pedido" }).click();
    await expect(cart.getByText(/Pedido confirmado #RP-/)).toBeVisible();

    const pickupOrder = (await (await request.get("http://127.0.0.1:3219/test/last-order")).json()).order;
    expect(pickupOrder.notes).toContain("Modalidade: Retirada");
    expect(pickupOrder.notes).toContain("Retirada por: João Motoboy");
    expect(pickupOrder.notes).toContain("Telefone para retirada: (85) 99999-1234");
    expect(pickupOrder.notes).toContain("Período de retirada: Tarde (13h às 17h)");

    const storage = await page.evaluate(() => Object.entries(localStorage));
    expect(JSON.stringify(storage)).not.toMatch(/Aldeota|Dom Luís|João Motoboy/);
  });

  test("14. Webhook autenticado revalida o cache do catálogo sob demanda e é idempotente", async ({ page, request }) => {
    const secret = "e2e-rainha-catalog-webhook-secret-32chars";
    const sendSignedWebhook = async (payload: object) => {
      const rawBody = JSON.stringify(payload);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex")}`;
      return request.post("/api/webhooks/catalog-revalidate", {
        headers: {
          "Content-Type": "application/json",
          "x-sysotto-timestamp": timestamp,
          "x-sysotto-signature": signature,
        },
        data: rawBody,
      });
    };

    try {
      // Sem autenticação -> 401
      const unauth = await request.post("/api/webhooks/catalog-revalidate", {
        headers: { "Content-Type": "application/json" },
        data: JSON.stringify({ event: "catalog.published" }),
      });
      expect(unauth.status()).toBe(401);

      const initialCatalog = await request.get("/sysotto-api/catalog/");
      expect(initialCatalog.status()).toBe(200);
      const initialVersion = Number(initialCatalog.headers()["x-catalog-version"]);
      expect((await initialCatalog.json()).metadata.title).toBe("Catálogo de Polpas");

      // Muda título no fixture; cache mantém valor anterior até revalidação
      await request.post("http://127.0.0.1:3219/test/set-catalog-title", {
        data: { title: "Catálogo Revalidado E2E" },
      });
      const cachedCatalog = await request.get("/sysotto-api/catalog/");
      expect((await cachedCatalog.json()).metadata.title).toBe("Catálogo de Polpas");

      // Dispara webhook HMAC-SHA256
      const eventId = `e2e-evt-${randomUUID()}`;
      const webhookRes = await sendSignedWebhook({
        eventId,
        event: "catalog.published",
        siteSlug: "rainhadaspolpas",
        snapshotVersion: "e2e-v2",
      });
      expect(webhookRes.status()).toBe(200);
      const webhookJson = await webhookRes.json();
      expect(webhookJson).toMatchObject({ revalidated: true, duplicate: false });
      expect(webhookJson.catalogVersion).toBe(initialVersion + 1);

      // Reenvio idempotente do mesmo eventId
      const replayRes = await sendSignedWebhook({
        eventId,
        event: "catalog.published",
        siteSlug: "rainhadaspolpas",
      });
      expect(replayRes.status()).toBe(200);
      expect(await replayRes.json()).toMatchObject({ revalidated: false, duplicate: true });

      // Recarrega loja e confirma novo título vindo do catálogo revalidado
      await page.reload();
      await expect(page.getByRole("heading", { name: "Catálogo Revalidado E2E" })).toBeVisible();
    } finally {
      await request.post("http://127.0.0.1:3219/test/set-catalog-title", {
        data: { title: "Catálogo de Polpas" },
      });
      await sendSignedWebhook({
        eventId: `e2e-reset-${randomUUID()}`,
        event: "catalog.published",
        siteSlug: "rainhadaspolpas",
      });
    }
  });

  test("15. Comprador confirma recebimento e registra divergência pós-entrega em pedido entregue", async ({ page, request }) => {
    await page.getByRole("banner").getByRole("button", { name: "Entrar / Cadastrar", exact: true }).click();
    await login(page, "maria.ce@exemplo.com");

    await page.getByRole("button", { name: "Adicionar Polpa de Mangaba ao carrinho" }).click();
    const cart = page.getByRole("dialog", { name: /Seu Pedido/ });
    await cart.getByRole("button", { name: "Finalizar Pedido" }).click();
    await expect(cart.getByText(/Pedido confirmado #RP-/)).toBeVisible();
    await cart.getByRole("button", { name: "Fechar carrinho" }).click();

    const lastOrder = (await (await request.get("http://127.0.0.1:3219/test/last-order")).json()).order;
    const protocol = `#RP-${lastOrder.orderId.replaceAll("-", "").slice(0, 12).toUpperCase()}`;

    await page.getByRole("banner").getByRole("button", { name: "Minha conta" }).click();
    const account = page.getByRole("dialog", { name: "Área do Cliente" });
    const card = account.locator("article").filter({ hasText: protocol });
    await expect(card).toBeVisible();

    // Ainda em Confirmado: botões pós-entrega não aparecem
    await expect(card.getByRole("button", { name: "Confirmar recebimento" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Registrar divergência" })).toHaveCount(0);

    // Avança pedido para Entregue
    const advanceRes = await request.post("http://127.0.0.1:3219/test/advance-order", {
      data: { orderId: lastOrder.orderId, status: "Entregue" },
    });
    expect(advanceRes.status()).toBe(200);
    await account.getByRole("button", { name: "Atualizar pedidos" }).click();

    await expect(card.getByRole("button", { name: "Confirmar recebimento" })).toBeVisible();
    await card.getByRole("button", { name: "Confirmar recebimento" }).click();
    await expect(card.getByText("Recebimento confirmado", { exact: true })).toBeVisible();

    const leadsAfterConfirm = (await (await request.get("http://127.0.0.1:3219/test/leads")).json()).leads;
    expect(leadsAfterConfirm).toEqual(expect.arrayContaining([
      expect.objectContaining({
        source: "storefront_delivery_confirmation",
        metadata: expect.objectContaining({ orderId: lastOrder.orderId, protocol }),
      }),
    ]));

    // Registra divergência após confirmação
    await card.getByRole("button", { name: "Informar divergência" }).click();
    await card.getByLabel("Tipo de divergência").selectOption("damaged_or_thawed");
    await card.getByLabel("Itens afetados (opcional)").fill("1 pacote de Mangaba");
    await card.getByLabel("O que aconteceu?").fill("Chegou levemente descongelado na entrega.");
    await card.getByRole("button", { name: "Enviar registro" }).click();

    await expect(card.getByText("Divergência registrada", { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "Acompanhar divergência pelo WhatsApp" })).toHaveAttribute(
      "href",
      /^https:\/\/wa\.me\/5588997099082\?text=/,
    );

    const leadsAfterDisc = (await (await request.get("http://127.0.0.1:3219/test/leads")).json()).leads;
    expect(leadsAfterDisc).toEqual(expect.arrayContaining([
      expect.objectContaining({
        source: "storefront_delivery_discrepancy",
        metadata: expect.objectContaining({
          orderId: lastOrder.orderId,
          protocol,
          category: "damaged_or_thawed",
          affectedItems: "1 pacote de Mangaba",
        }),
      }),
    ]));

    await account.getByRole("button", { name: "Sair da conta" }).click();
    const storage = await page.evaluate(() => Object.entries(localStorage));
    expect(JSON.stringify(storage)).not.toMatch(/maria|descongelado|damaged_or_thawed/i);
  });
});
