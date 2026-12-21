import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { mergeCatalogWithLocalProducts } from "../src/services/sysotto-api";
import { canCancelBuyerOrder, canReportDeliveryFeedback, formatBuyerOrderStatus, getDiscrepancyCategoryLabel, getOrderFilterBucket, getOrderProgress, isDeliveryDiscrepancyCategory, matchesOrderFilter } from "../src/lib/buyer-orders";
import { formatPendingFieldLabel, formatProfileAddress } from "../src/lib/buyer-profile";
import { getAssetPath } from "../src/lib/assets";
import { buildDeliveryDiscrepancyWhatsAppUrl, formatDeliveryDiscrepancyMessage } from "../src/lib/whatsapp";
import { cancelBuyerOrder, getBuyerOrderDetail, getBuyerProfile, listBuyerOrders, login, publicCatalog, publicCatalogWithMetadata, recordStoreOrderIntent, registerBuyer, submitBuyerDeliveryFeedback, submitPublicLead, summarize, updateBuyerProfile, uploadBuyerProof } from "../src/server/store";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function makeJwt(payload: object): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

test("SEO fail-closed: robots e sitemap respeitam SYSOTTO_SITES_INDEXABLE e SYSOTTO_SITE_URL em runtime", () => {
  const prevIndexable = process.env.SYSOTTO_SITES_INDEXABLE;
  const prevSiteUrl = process.env.SYSOTTO_SITE_URL;

  try {
    delete process.env.SYSOTTO_SITES_INDEXABLE;
    assert.deepEqual(robots(), { rules: { userAgent: "*", disallow: "/" } });
    assert.deepEqual(sitemap(), []);

    process.env.SYSOTTO_SITES_INDEXABLE = "false";
    assert.deepEqual(robots(), { rules: { userAgent: "*", disallow: "/" } });
    assert.deepEqual(sitemap(), []);

    process.env.SYSOTTO_SITES_INDEXABLE = "true";
    process.env.SYSOTTO_SITE_URL = "https://rainhadaspolpas.sysotto.com/";
    assert.deepEqual(robots(), {
      rules: { userAgent: "*", allow: "/" },
      sitemap: "https://rainhadaspolpas.sysotto.com/sitemap.xml",
    });
    const entries = sitemap();
    assert.equal(entries.length, 4);
    assert.equal(entries[0].url, "https://rainhadaspolpas.sysotto.com/");
  } finally {
    if (prevIndexable === undefined) delete process.env.SYSOTTO_SITES_INDEXABLE;
    else process.env.SYSOTTO_SITES_INDEXABLE = prevIndexable;
    if (prevSiteUrl === undefined) delete process.env.SYSOTTO_SITE_URL;
    else process.env.SYSOTTO_SITE_URL = prevSiteUrl;
  }
});

test("uploadBuyerProof aceita upload multipart sem Content-Length e rejeita arquivo acima de 5 MB", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const orderId = "11111111-1111-4111-8111-111111111111";
  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  let proofUploaded = false;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1/rainha/pix/${orderId}/proof`)) {
      proofUploaded = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    const pngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSb0AAAAASUVORK5CYII=", "base64");
    const validForm = new FormData();
    validForm.set("file", new File([pngBytes], "comprovante.png", { type: "image/png" }));

    const reqWithoutContentLength = new NextRequest(`https://rainhadaspolpas.sysotto.com/sysotto-api/orders/${orderId}/proof/`, {
      method: "POST",
      headers: { cookie: `rainha_buyer=${token}` },
      body: validForm,
    });
    assert.equal(reqWithoutContentLength.headers.get("content-length"), null);

    const resOk = await uploadBuyerProof(reqWithoutContentLength, orderId);
    assert.equal(resOk.status, 200);
    assert.equal(proofUploaded, true);

    const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
    const oversizedForm = new FormData();
    oversizedForm.set("file", new File([oversized], "grande.png", { type: "image/png" }));

    const reqOversized = new NextRequest(`https://rainhadaspolpas.sysotto.com/sysotto-api/orders/${orderId}/proof/`, {
      method: "POST",
      headers: { cookie: `rainha_buyer=${token}` },
      body: oversizedForm,
    });
    const resOversized = await uploadBuyerProof(reqOversized, orderId);
    assert.equal(resOversized.status, 400);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("checkout normaliza deliveryAddress.country para BR quando ausente ou nulo no profile/me", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const productId = "55555555-0001-4000-8000-000000000008";
  const orderId = "22222222-2222-4222-8222-222222222222";
  const checkoutKey = "33333333-3333-4333-8333-333333333333";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  const captured: { payload?: { deliveryAddress?: { country?: string; state?: string } } } = {};
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/api/v1.0/client/profile/me")) {
      return new Response(JSON.stringify({
        data: {
          completeness: { isComplete: true },
          profile: {
            address: {
              street: "Rua Teste",
              number: "100",
              neighborhood: "Centro",
              city: "Fortaleza",
              state: "CE",
              zipCode: "60000-000",
              country: null,
            },
          },
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/api/v1.0/client/pedidos")) {
      captured.payload = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ data: { orderId } }), { status: 201, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1.0/client/pedidos/${orderId}/confirmar`)) {
      return new Response(JSON.stringify({ data: { order: { orderId } } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    const req = new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/checkout/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `rainha_buyer=${token}`,
      },
      body: JSON.stringify({
        protocol: "#RP-1234",
        checkoutKey,
        buyerId: "buyer-1",
        deliveryMode: "Entrega",
        items: [{ productId, quantity: 2 }],
      }),
    });

    const res = await summarize(req, true);
    assert.equal(res.status, 200);
    assert.equal(captured.payload?.deliveryAddress?.country, "BR");
    assert.equal(captured.payload?.deliveryAddress?.state, "CE");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("login encaminha X-Forwarded-For do cliente para o backend Sysotto", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  let forwardedHeader: string | undefined;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (url.endsWith("/api/v1/auth/login")) {
      forwardedHeader = headers["X-Forwarded-For"];
      return new Response(JSON.stringify({ accessToken: token, refreshToken: "rt-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    const req = new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/login/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10, 198.51.100.77",
      },
      body: JSON.stringify({ email: "maria@exemplo.com", password: "secret" }),
    });

    const res = await login(req);
    assert.equal(res.status, 200);
    assert.equal(forwardedHeader, "198.51.100.77");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("mergeCatalogWithLocalProducts usa imagem fallback existente em public/images/products/", () => {
  const merged = mergeCatalogWithLocalProducts([
    {
      productId: "00000000-0000-0000-0000-000000000999",
      name: "Sabor Novo",
      description: "Teste",
      unitOfMeasure: "Pacote 1kg (10x100g)",
      images: [],
    },
  ]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].imagemTemporaria, "/images/products/mangaba.jpg");
  assert.ok(fs.existsSync(path.join(rootDir, "public", merged[0].imagemTemporaria)));
});

test("registerBuyer encaminha X-Forwarded-For sem X-Tenant-Id e mapeia 201, 200, 409 e 400", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  let nextStatus = 201;
  let nextBody: object = { status: "CREATED", message: "Cadastro realizado." };
  let capturedUrl = "";
  let capturedForwarded: string | null = null;
  let capturedTenant: string | null = null;
  let capturedPayload: Record<string, unknown> | null = null;
  let fetchCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    fetchCalls += 1;
    capturedUrl = String(input);
    const headers = new Headers(init?.headers);
    capturedForwarded = headers.get("x-forwarded-for");
    capturedTenant = headers.get("x-tenant-id");
    capturedPayload = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify(nextBody), {
      status: nextStatus,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  const basePayload = {
    personType: "PJ",
    cnpj: "11222333000181",
    corporateName: "Polpas Central LTDA",
    tradeName: "Polpas Central",
    stateRegistrationIsExempt: true,
    email: "compras@polpas.test",
    phonePrimary: "(88) 99999-8888",
    address: {
      zipCode: "60165-121",
      street: "Av. Beira Mar",
      number: "1200",
      neighborhood: "Meireles",
      city: "Fortaleza",
      state: "CE",
    },
    password: "Password@123",
    acceptTerms: true,
  };

  try {
    const makeReq = (body: object) => new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/register/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10, 198.51.100.42",
      },
      body: JSON.stringify(body),
    });

    const missingTerms = await registerBuyer(makeReq({ ...basePayload, acceptTerms: false }));
    assert.equal(missingTerms.status, 400);
    assert.equal(fetchCalls, 0);

    const missingIe = await registerBuyer(makeReq({ ...basePayload, stateRegistrationIsExempt: false, stateRegistration: "" }));
    assert.equal(missingIe.status, 400);
    assert.equal(fetchCalls, 0);

    const invalidBillingEmail = await registerBuyer(makeReq({ ...basePayload, billingContactEmail: "sem-arroba" }));
    assert.equal(invalidBillingEmail.status, 400);
    assert.equal(fetchCalls, 0);

    const res201 = await registerBuyer(makeReq({
      ...basePayload,
      phoneSecondary: " (88) 98888-7777 ",
      responsiblePersonName: " Joana Souza ",
      responsiblePersonCpf: "12345678909",
      responsiblePersonRole: "Sócia-administradora",
      billingPreferredChannel: "WhatsApp",
      billingContactName: "Setor Financeiro",
      billingContactPhone: "(88) 97777-6666",
      billingContactEmail: "FINANCEIRO@POLPAS.TEST",
    }));
    assert.equal(res201.status, 201);
    assert.deepEqual(await res201.json(), { registered: true, message: "Cadastro realizado." });
    assert.match(capturedUrl, /\/api\/v1\/public\/sites\/.+\/buyers\/register$/);
    assert.equal(capturedForwarded, "198.51.100.42");
    assert.equal(capturedTenant, null);
    assert.equal(capturedPayload?.["phoneSecondary"], "(88) 98888-7777");
    assert.equal(capturedPayload?.["responsiblePersonName"], "Joana Souza");
    assert.equal(capturedPayload?.["responsiblePersonCpf"], "12345678909");
    assert.equal(capturedPayload?.["responsiblePersonRole"], "Sócia-administradora");
    assert.equal(capturedPayload?.["billingPreferredChannel"], "WhatsApp");
    assert.equal(capturedPayload?.["billingContactName"], "Setor Financeiro");
    assert.equal(capturedPayload?.["billingContactPhone"], "(88) 97777-6666");
    assert.equal(capturedPayload?.["billingContactEmail"], "financeiro@polpas.test");

    // PF nunca encaminha dados de responsável legal
    const resPf = await registerBuyer(makeReq({
      personType: "PF",
      fullName: "Maria Silva",
      cpf: "12345678909",
      responsiblePersonName: "Ignorado",
      responsiblePersonCpf: "99999999999",
      responsiblePersonRole: "Diretor",
      email: "maria@polpas.test",
      phonePrimary: "(88) 99999-8888",
      address: basePayload.address,
      password: "Password@123",
      acceptTerms: true,
    }));
    assert.equal(resPf.status, 201);
    assert.equal(capturedPayload?.["responsiblePersonName"], null);
    assert.equal(capturedPayload?.["responsiblePersonCpf"], null);
    assert.equal(capturedPayload?.["responsiblePersonRole"], null);
    assert.equal(capturedPayload?.["billingPreferredChannel"], null);

    nextStatus = 200;
    nextBody = { status: "PENDING_OR_EXISTING", message: "Se já existir um cadastro com este e-mail..." };
    const res200 = await registerBuyer(makeReq(basePayload));
    assert.equal(res200.status, 200);
    assert.equal((await res200.json()).existing, true);

    nextStatus = 409;
    nextBody = { code: "BUYER_DOCUMENT_CONFLICT", message: "CPF/CNPJ já cadastrado." };
    const res409 = await registerBuyer(makeReq(basePayload));
    assert.equal(res409.status, 409);
    assert.equal((await res409.json()).documentConflict, true);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("publicCatalog expõe apenas booleano inStock sem vazar availableQuantity nem unitPrice", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  globalThis.fetch = (async () => new Response(JSON.stringify({
    type: "IndustryCatalog_V1",
    id: "catalog-1",
    isVisible: true,
    products: [
      {
        productId: "mangaba",
        name: "Polpa de Mangaba",
        description: "Regional",
        unitOfMeasure: "Pacote 1kg (10x100g)",
        availableQuantity: 12,
        unitPrice: 19.9,
        images: [],
      },
      {
        productId: "abacaxi",
        name: "Polpa de Abacaxi",
        description: "Tropical",
        unitOfMeasure: "Pacote 1kg (10x100g)",
        availableQuantity: 0,
        unitPrice: 15.5,
        images: [],
      },
      {
        productId: "caja",
        name: "Polpa de Cajá",
        description: "Nordeste",
        unitOfMeasure: "Pacote 1kg (10x100g)",
        availableQuantity: null,
        unitPrice: 14.0,
        images: [],
      },
    ],
  }), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;

  try {
    const products = await publicCatalog();
    assert.equal(products.length, 3);
    const byId = new Map(products.map((product) => [product.id, product]));

    assert.equal(byId.get("mangaba")?.inStock, true);
    assert.equal(byId.get("abacaxi")?.inStock, false);
    assert.equal("inStock" in byId.get("caja")!, false);

    for (const product of products) {
      assert.equal("availableQuantity" in product, false);
    }

    const serialized = JSON.stringify(products);
    assert.doesNotMatch(serialized, /availableQuantity|unitPrice/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("listBuyerOrders e getBuyerOrderDetail normalizam data, itens e notas com isolamento e headers privados", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  const capturedHeaders: { forwarded?: string | null; tenant?: string | null }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    capturedHeaders.push({
      forwarded: headers.get("x-forwarded-for"),
      tenant: headers.get("x-tenant-id"),
    });
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/v1.0/client/pedidos?page=1")) {
      return new Response(JSON.stringify({
        data: {
          totalPages: 1,
          items: [
            {
              orderId,
              status: "Confirmado",
              total: 49.5,
              createdAtUtc: "2026-11-15T14:30:00Z",
              notes: "  Portão azul  ",
              items: [
                { skuId: productId, name: "Polpa de Mangaba", quantity: 3, price: 16.5 },
                { name: "Linha inválida", quantity: 0 },
              ],
            },
          ],
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1.0/client/pedidos/${orderId}`)) {
      return new Response(JSON.stringify({
        data: {
          order: {
            status: "Entregue",
            total: 33,
            createdAt: "2026-11-10T10:00:00Z",
            notes: "Entregar pela manhã",
            items: [
              { productId, productName: "Polpa de Mangaba", quantity: 2, unitPrice: 16.5, lineTotal: 33 },
            ],
          },
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    const invalidIdRes = await getBuyerOrderDetail(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/orders/invalido/", {
        headers: { cookie: `rainha_buyer=${token}` },
      }),
      "invalido",
    );
    assert.equal(invalidIdRes.status, 404);

    const unauthRes = await getBuyerOrderDetail(
      new NextRequest(`https://rainhadaspolpas.sysotto.com/sysotto-api/orders/${orderId}/`),
      orderId,
    );
    assert.equal(unauthRes.status, 401);

    const listRes = await listBuyerOrders(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/orders/?page=1", {
        headers: {
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "203.0.113.5, 198.51.100.99",
        },
      }),
    );
    assert.equal(listRes.status, 200);
    assert.equal(listRes.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.equal(listRes.headers.get("vary"), "Cookie, Authorization");
    const listBody = await listRes.json();
    assert.equal(listBody.orders.length, 1);
    assert.equal(listBody.orders[0].createdAt, "2026-11-15T14:30:00Z");
    assert.equal(listBody.orders[0].notes, "Portão azul");
    assert.deepEqual(listBody.orders[0].items, [
      { productId, productName: "Polpa de Mangaba", quantity: 3, unitPrice: 16.5, subtotal: 49.5 },
    ]);

    const detailRes = await getBuyerOrderDetail(
      new NextRequest(`https://rainhadaspolpas.sysotto.com/sysotto-api/orders/${orderId}/`, {
        headers: {
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "198.51.100.99",
        },
      }),
      orderId,
    );
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.equal(detailRes.headers.get("vary"), "Cookie, Authorization");
    const detailBody = await detailRes.json();
    assert.equal(detailBody.order.orderId, orderId);
    assert.equal(detailBody.order.protocol, `#RP-${orderId.replaceAll("-", "").slice(0, 12).toUpperCase()}`);
    assert.equal(detailBody.order.createdAt, "2026-11-10T10:00:00Z");
    assert.equal(detailBody.order.notes, "Entregar pela manhã");
    assert.deepEqual(detailBody.order.items, [
      { productId, productName: "Polpa de Mangaba", quantity: 2, unitPrice: 16.5, subtotal: 33 },
    ]);

    assert.ok(capturedHeaders.every((entry) => entry.tenant === null));
    assert.ok(capturedHeaders.every((entry) => entry.forwarded === "198.51.100.99"));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("canCancelBuyerOrder e formatBuyerOrderStatus cobrem estados permitidos e bloqueados", () => {
  const invoice = { id: "inv-1", protocol: "#RP-1", status: "Pending", pixKey: "k", balance: 10, hasProof: false };
  assert.equal(canCancelBuyerOrder({ status: "Pendente" }), true);
  assert.equal(canCancelBuyerOrder({ status: "Confirmado" }), true);
  assert.equal(canCancelBuyerOrder({ status: "Pending" }), true);
  assert.equal(canCancelBuyerOrder({ status: "confirmed" }), true);
  assert.equal(canCancelBuyerOrder({ status: "Em Separação" }), false);
  assert.equal(canCancelBuyerOrder({ status: "Entregue" }), false);
  assert.equal(canCancelBuyerOrder({ status: "Cancelado" }), false);
  assert.equal(canCancelBuyerOrder({ status: "Confirmado", invoice }), false);

  assert.equal(formatBuyerOrderStatus({ status: "Confirmado" }), "Aguardando Separação");
  assert.equal(formatBuyerOrderStatus({ status: "Cancelled" }), "Cancelado");
  assert.equal(formatBuyerOrderStatus({ status: "Entregue", invoice }), "Entregue / Aguardando PIX");
  assert.equal(formatBuyerOrderStatus({ status: "Entregue", invoice: { ...invoice, status: "Paid", balance: 0 } }), "Pago");
});

test("getOrderFilterBucket, matchesOrderFilter e getOrderProgress cobrem todos os status do B2bFulfillment", () => {
  const pendingPix = { id: "inv-1", protocol: "#RP-1", status: "Pending", pixKey: "k", balance: 10, hasProof: false };
  const proofSentPix = { ...pendingPix, hasProof: true };
  const paidPix = { ...pendingPix, status: "Paid", balance: 0 };

  assert.equal(getOrderFilterBucket({ status: "Pendente" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Confirmado" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Em separação" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Separado" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Em conferência" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Pronto para expedição" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Enviado" }), "in_progress");
  assert.equal(getOrderFilterBucket({ status: "Entregue", invoice: pendingPix }), "awaiting_pix");
  assert.equal(getOrderFilterBucket({ status: "Entregue", invoiceUnavailable: true }), "awaiting_pix");
  assert.equal(getOrderFilterBucket({ status: "Entregue", invoice: paidPix }), "completed");
  assert.equal(getOrderFilterBucket({ status: "Cancelado" }), "completed");
  assert.equal(getOrderFilterBucket({ status: "Devolvido" }), "completed");

  assert.equal(matchesOrderFilter({ status: "Enviado" }, "all"), true);
  assert.equal(matchesOrderFilter({ status: "Enviado" }, "in_progress"), true);
  assert.equal(matchesOrderFilter({ status: "Enviado" }, "awaiting_pix"), false);

  const currentStep = (order: Parameters<typeof getOrderProgress>[0]) =>
    getOrderProgress(order).steps.find((step) => step.state === "current")?.id;

  assert.equal(currentStep({ status: "Confirmado" }), "confirmed");
  assert.equal(currentStep({ status: "Em separação" }), "preparing");
  assert.equal(currentStep({ status: "Separado" }), "preparing");
  assert.equal(currentStep({ status: "Em conferência" }), "preparing");
  assert.equal(currentStep({ status: "Pronto para expedição" }), "preparing");
  assert.equal(currentStep({ status: "Enviado" }), "shipped");
  assert.equal(currentStep({ status: "Entregue", invoice: pendingPix }), "delivered");

  assert.match(getOrderProgress({ status: "Entregue", invoice: pendingPix }).summary, /Envie o comprovante PIX/);
  assert.match(getOrderProgress({ status: "Entregue", invoice: proofSentPix }).summary, /aguardando conferência/);

  const paid = getOrderProgress({ status: "Entregue", invoice: paidPix });
  assert.equal(paid.steps.length, 5);
  assert.ok(paid.steps.every((step) => step.state === "done"));

  const cancelled = getOrderProgress({ status: "Cancelado" });
  assert.equal(cancelled.terminal, "cancelled");
  assert.deepEqual(cancelled.steps, []);

  const returned = getOrderProgress({ status: "Devolvido" });
  assert.equal(returned.terminal, "returned");
  assert.deepEqual(returned.steps, []);
});

test("cancelBuyerOrder valida GUID, sessão, motivo e mapeia 200, 204, 404 e 409 sem X-Tenant-Id", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const orderId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  let cancelStatus = 200;
  let cancelBody: string | null = JSON.stringify({ data: { orderId, status: "Cancelado" } });
  let capturedForwarded: string | null = null;
  let capturedTenant: string | null = null;
  let capturedPayload: unknown;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1.0/client/pedidos/${orderId}/cancelar`)) {
      capturedForwarded = headers.get("x-forwarded-for");
      capturedTenant = headers.get("x-tenant-id");
      capturedPayload = JSON.parse(String(init?.body ?? "{}"));
      return new Response(cancelStatus === 204 ? null : cancelBody, {
        status: cancelStatus,
        headers: cancelStatus === 204 ? undefined : { "Content-Type": "application/json" },
      });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const makeReq = (id: string, body?: unknown, authenticated = true) => new NextRequest(
    `https://rainhadaspolpas.sysotto.com/sysotto-api/orders/${id}/cancel/`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authenticated ? { cookie: `rainha_buyer=${token}` } : {}),
        "x-forwarded-for": "203.0.113.10, 198.51.100.55",
      },
      body: body !== undefined ? JSON.stringify(body) : "{}",
    },
  );

  try {
    assert.equal((await cancelBuyerOrder(makeReq("invalido"), "invalido")).status, 404);
    assert.equal((await cancelBuyerOrder(makeReq(orderId, {}, false), orderId)).status, 401);
    assert.equal((await cancelBuyerOrder(makeReq(orderId, { reason: 123 }), orderId)).status, 400);

    const res200 = await cancelBuyerOrder(makeReq(orderId, { reason: "  Ajustar pedido  " }), orderId);
    assert.equal(res200.status, 200);
    assert.equal(res200.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.equal(res200.headers.get("vary"), "Cookie, Authorization");
    assert.deepEqual(await res200.json(), { success: true, orderId, status: "Cancelado" });
    assert.deepEqual(capturedPayload, { reason: "Ajustar pedido" });
    assert.equal(capturedForwarded, "198.51.100.55");
    assert.equal(capturedTenant, null);

    cancelStatus = 204;
    cancelBody = null;
    const res204 = await cancelBuyerOrder(makeReq(orderId, {}), orderId);
    assert.equal(res204.status, 200);
    assert.deepEqual(await res204.json(), { success: true, orderId, status: "Cancelado" });
    assert.deepEqual(capturedPayload, {});

    cancelStatus = 409;
    cancelBody = JSON.stringify({ error: { code: "ORDER_CANNOT_BE_CANCELLED" } });
    const res409 = await cancelBuyerOrder(makeReq(orderId, {}), orderId);
    assert.equal(res409.status, 409);
    const body409 = await res409.json();
    assert.equal(body409.cannotCancel, true);
    assert.match(body409.message, /WhatsApp/);

    cancelStatus = 404;
    cancelBody = JSON.stringify({});
    assert.equal((await cancelBuyerOrder(makeReq(orderId, {}), orderId)).status, 404);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("submitPublicLead valida campos, aplica honeypot e encaminha X-Forwarded-For sem X-Tenant-Id", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  let fetchCalls = 0;
  let nextStatus = 201;
  let nextBody: object = { leadId: "lead-123" };
  let capturedUrl = "";
  let capturedForwarded: string | null = null;
  let capturedTenant: string | null = null;
  let capturedPayload: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    fetchCalls += 1;
    capturedUrl = String(input);
    const headers = new Headers(init?.headers);
    capturedForwarded = headers.get("x-forwarded-for");
    capturedTenant = headers.get("x-tenant-id");
    capturedPayload = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify(nextBody), {
      status: nextStatus,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  const makeReq = (body: object) => new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/leads/", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.10, 198.51.100.88",
    },
    body: JSON.stringify(body),
  });

  try {
    // Validações locais (sem chamar upstream)
    assert.equal((await submitPublicLead(makeReq({ name: "A", phone: "88999999999" }))).status, 400);
    assert.equal((await submitPublicLead(makeReq({ name: "Maria" }))).status, 400);
    assert.equal((await submitPublicLead(makeReq({ name: "Maria", phone: "88999999999", state: "XX" }))).status, 400);
    assert.equal((await submitPublicLead(makeReq({ name: "Maria", email: "m@exemplo.com", interest: "UNSUPPORTED_REGION" }))).status, 400);
    assert.equal(fetchCalls, 0);

    // Honeypot preenchido: responde 201 silenciosamente sem chamar upstream
    const botRes = await submitPublicLead(makeReq({ name: "Bot", email: "bot@spam.test", website: "https://spam.test" }));
    assert.equal(botRes.status, 201);
    assert.equal((await botRes.json()).success, true);
    assert.equal(fetchCalls, 0);

    // Lead de Atacado / Food Service válido
    const wholesaleRes = await submitPublicLead(makeReq({
      interest: "WHOLESALE_FOOD_SERVICE",
      name: "João Açaiteria",
      phone: "(88) 99999-1111",
      email: "JOAO@ACAI.TEST",
      company: "Açai Bom",
      state: "CE",
      city: "Juazeiro do Norte",
      estimatedVolume: "50 a 200 kg/mês",
      message: "Interesse em Mangaba e Cajá",
    }));
    assert.equal(wholesaleRes.status, 201);
    assert.equal(wholesaleRes.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.match(capturedUrl, /\/api\/v1\/public\/sites\/.+\/leads$/);
    assert.equal(capturedForwarded, "198.51.100.88");
    assert.equal(capturedTenant, null);
    assert.equal(capturedPayload?.["source"], "storefront_wholesale_food_service");
    assert.equal(capturedPayload?.["email"], "joao@acai.test");
    assert.deepEqual(capturedPayload?.["metadata"], {
      interest: "WHOLESALE_FOOD_SERVICE",
      state: "CE",
      city: "Juazeiro do Norte",
      estimatedVolume: "50 a 200 kg/mês",
    });

    // Lead de UF não atendida
    const regionRes = await submitPublicLead(makeReq({
      interest: "UNSUPPORTED_REGION",
      name: "Ana Bahia",
      phone: "(71) 98888-0000",
      state: "ba",
      city: "Salvador",
    }));
    assert.equal(regionRes.status, 201);
    assert.equal(capturedPayload?.["source"], "storefront_unsupported_region");
    assert.deepEqual(capturedPayload?.["metadata"], {
      interest: "UNSUPPORTED_REGION",
      state: "BA",
      city: "Salvador",
    });

    // Rate limit 429 e fail-closed 503
    nextStatus = 429;
    nextBody = {};
    assert.equal((await submitPublicLead(makeReq({ name: "Ana", phone: "88999999999" }))).status, 429);

    nextStatus = 500;
    nextBody = {};
    const failRes = await submitPublicLead(makeReq({ name: "Ana", phone: "88999999999" }));
    assert.equal(failRes.status, 503);
    const failBody = await failRes.json();
    assert.equal(failBody.success, false);
    assert.match(failBody.message, /WhatsApp/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("summarize(false) e recordStoreOrderIntent disparam telemetria em background sem bloquear ou vazar X-Tenant-Id", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  let pricingMode: "ACTIVE" | "UNSUPPORTED_REGION" = "ACTIVE";
  const intentRequests: { forwarded: string | null; tenant: string | null; body: Record<string, unknown> }[] = [];
  let failIntent = false;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("/catalog")) {
      return new Response(JSON.stringify({
        type: "IndustryCatalog_V1",
        id: "cat-1",
        isVisible: true,
        products: [{ productId, name: "Polpa de Mangaba", description: "Natural", unitOfMeasure: "1kg", availableQuantity: 10, images: [] }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/pricing")) {
      if (pricingMode === "UNSUPPORTED_REGION") {
        return new Response(JSON.stringify({ code: "pricing.unsupported_region" }), { status: 404, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
        stock: { [productId]: 10 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/orders/intent")) {
      intentRequests.push({
        forwarded: headers.get("x-forwarded-for"),
        tenant: headers.get("x-tenant-id"),
        body: JSON.parse(String(init?.body ?? "{}")),
      });
      if (failIntent) return new Response("Unavailable", { status: 503 });
      return new Response(JSON.stringify({ success: true, intentId: "intent-1" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const orderBody = {
    protocol: "#RP-1234",
    deliveryMode: "Entrega",
    customerName: "Maria",
    location: "Centro",
    notes: "Sem gelo",
    items: [{ productId, quantity: 2 }],
  };

  try {
    // 1. summarize(false) retorna 200 mesmo com /orders/intent retornando 503
    failIntent = true;
    const summaryRes = await summarize(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/summary/", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "203.0.113.5, 198.51.100.77",
        },
        body: JSON.stringify(orderBody),
      }),
      false,
    );
    assert.equal(summaryRes.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(intentRequests.length, 1);
    assert.equal(intentRequests[0].tenant, null);
    assert.equal(intentRequests[0].forwarded, "198.51.100.77");
    assert.equal(intentRequests[0].body["estimatedTotal"], 33);
    assert.equal(intentRequests[0].body["hasUnpricedItems"], false);

    // 2. recordStoreOrderIntent valida sessão e payload
    assert.equal(
      (await recordStoreOrderIntent(new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/order-intent/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(orderBody),
      }))).status,
      401,
    );
    assert.equal(
      (await recordStoreOrderIntent(new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/order-intent/", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `rainha_buyer=${token}` },
        body: JSON.stringify({ protocol: "invalido" }),
      }))).status,
      400,
    );

    // 3. recordStoreOrderIntent com sessão ACTIVE
    failIntent = false;
    const activeRes = await recordStoreOrderIntent(new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/order-intent/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `rainha_buyer=${token}`,
        "x-forwarded-for": "198.51.100.77",
      },
      body: JSON.stringify(orderBody),
    }));
    assert.equal(activeRes.status, 202);
    assert.equal(activeRes.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.deepEqual(await activeRes.json(), { accepted: true, protocol: "#RP-1234" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(intentRequests.length, 2);
    assert.equal(intentRequests[1].body["estimatedTotal"], 33);

    // 4. recordStoreOrderIntent em UNSUPPORTED_REGION (hasUnpricedItems: true)
    pricingMode = "UNSUPPORTED_REGION";
    const unpricedRes = await recordStoreOrderIntent(new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/order-intent/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `rainha_buyer=${token}`,
        "x-forwarded-for": "198.51.100.77",
      },
      body: JSON.stringify(orderBody),
    }));
    assert.equal(unpricedRes.status, 202);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(intentRequests.length, 3);
    assert.equal(intentRequests[2].body["hasUnpricedItems"], true);
    assert.equal("estimatedTotal" in intentRequests[2].body, false);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("formatProfileAddress e formatPendingFieldLabel formatam endereço e campos pendentes", () => {
  assert.equal(formatProfileAddress(null), null);
  assert.equal(formatProfileAddress({}), null);
  assert.equal(
    formatProfileAddress({
      street: "Av. Beira Mar",
      number: "1200",
      complement: "Loja 2",
      neighborhood: "Meireles",
      city: "Fortaleza",
      state: "ce",
      zipCode: "60165-121",
    }),
    "Av. Beira Mar, 1200 (Loja 2) — Meireles, Fortaleza/CE · CEP 60165-121",
  );
  assert.equal(formatPendingFieldLabel("address.street"), "Logradouro");
  assert.equal(formatPendingFieldLabel("legalTermsAcceptedAt"), "Aceite dos Termos de Uso e Política de Privacidade");
  assert.equal(formatPendingFieldLabel("campoCustomizado"), "campoCustomizado");
});

test("getBuyerProfile e updateBuyerProfile validam PF/PJ, limpeza com string vazia, UF travada e headers privados sem X-Tenant-Id", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  let pricingMode: "ACTIVE" | "NO_ADDRESS" = "ACTIVE";
  let lastPutPayload: Record<string, unknown> | undefined;
  let lastPutMethod: string | undefined;
  const capturedHeaders: { forwarded: string | null; tenant: string | null }[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    capturedHeaders.push({
      forwarded: headers.get("x-forwarded-for"),
      tenant: headers.get("x-tenant-id"),
    });
    if (url.endsWith("/pricing")) {
      if (pricingMode === "NO_ADDRESS") {
        return new Response(JSON.stringify({ code: "pricing.address_required" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/api/v1.0/client/profile/me")) {
      if (init?.method === "PUT") {
        lastPutMethod = init.method;
        lastPutPayload = JSON.parse(String(init.body));
        return new Response(JSON.stringify({
          success: true,
          data: {
            profile: {
              ...lastPutPayload,
              updatedAt: "2026-12-21T12:00:00Z",
            },
            completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
          },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        success: true,
        data: {
          profile: {
            personType: "PF",
            fullNameOrTradeName: "Maria Oliveira",
            emailPrincipal: "maria@exemplo.com",
            phonePrimary: "(88) 99999-0000",
            phoneSecondary: "(88) 98888-1111",
            cpf: "12345678909",
            birthDate: "1990-05-15",
            address: {
              zipCode: "60000-000",
              street: "Rua Teste",
              number: "1",
              complement: "Casa",
              neighborhood: "Centro",
              city: "Fortaleza",
              state: "ce",
              country: "br",
            },
            legalTermsAcceptedAt: "2026-10-01T00:00:00Z",
          },
          completeness: { isComplete: true, status: "COMPLETE", pendingFields: [] },
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const basePfPayload = {
    personType: "PF",
    fullNameOrTradeName: "Maria Oliveira",
    cpf: "12345678909",
    birthDate: "",
    emailPrincipal: "MARIA@EXEMPLO.COM",
    phonePrimary: "(88) 99999-1234",
    phoneSecondary: "",
    address: {
      zipCode: "60165-121",
      street: "Av. Beira Mar",
      number: "1200",
      complement: "",
      neighborhood: "Meireles",
      city: "Fortaleza",
      state: "CE",
      country: "br",
    },
  };

  try {
    // GET sem autenticação -> 401
    const unauthGet = await getBuyerProfile(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/profile/"),
    );
    assert.equal(unauthGet.status, 401);

    // GET autenticado -> normaliza UF/país e retorna headers privados
    const getRes = await getBuyerProfile(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/profile/", {
        headers: {
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "203.0.113.10, 198.51.100.21",
        },
      }),
    );
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.equal(getRes.headers.get("vary"), "Cookie, Authorization");
    const getBody = await getRes.json();
    assert.equal(getBody.profile.address.state, "CE");
    assert.equal(getBody.profile.address.country, "BR");
    assert.equal(getBody.completeness.isComplete, true);

    // PUT tentando trocar UF com sessão ACTIVE -> 422
    const ufChangeRes = await updateBuyerProfile(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/profile/", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "198.51.100.21",
        },
        body: JSON.stringify({
          ...basePfPayload,
          address: { ...basePfPayload.address, state: "SP" },
        }),
      }),
    );
    assert.equal(ufChangeRes.status, 422);
    assert.match((await ufChangeRes.json()).message, /WhatsApp/);

    // PUT PF válido limpando phoneSecondary e complement ("") e birthDate (null) e country ("BR")
    const putPfRes = await updateBuyerProfile(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/profile/", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "198.51.100.21",
        },
        body: JSON.stringify(basePfPayload),
      }),
    );
    assert.equal(putPfRes.status, 200);
    assert.equal(putPfRes.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.equal(lastPutMethod, "PUT");
    assert.equal(lastPutPayload?.["emailPrincipal"], "maria@exemplo.com");
    assert.equal(lastPutPayload?.["phoneSecondary"], "");
    assert.equal(lastPutPayload?.["birthDate"], null);
    assert.equal(lastPutPayload?.["responsiblePersonName"], "");
    assert.equal(lastPutPayload?.["responsiblePersonCpf"], null);
    assert.equal(lastPutPayload?.["responsiblePersonRole"], "");
    assert.equal(lastPutPayload?.["billingPreferredChannel"], "");
    assert.equal(lastPutPayload?.["billingContactName"], "");
    assert.equal(lastPutPayload?.["billingContactPhone"], "");
    assert.equal(lastPutPayload?.["billingContactEmail"], "");
    assert.deepEqual(lastPutPayload?.["address"], {
      zipCode: "60165-121",
      street: "Av. Beira Mar",
      number: "1200",
      complement: "",
      neighborhood: "Meireles",
      city: "Fortaleza",
      state: "CE",
      country: "BR",
    });
    assert.equal("acceptTerms" in (lastPutPayload ?? {}), false);

    // PUT com e-mail financeiro inválido -> 400
    const badBillingRes = await updateBuyerProfile(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/profile/", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "198.51.100.21",
        },
        body: JSON.stringify({
          ...basePfPayload,
          billingContactEmail: "email-invalido",
        }),
      }),
    );
    assert.equal(badBillingRes.status, 400);

    // PUT em NO_ADDRESS permite selecionar outra UF válida e enviar PJ isento de IE com responsável e cobrança
    pricingMode = "NO_ADDRESS";
    const putPjRes = await updateBuyerProfile(
      new NextRequest("https://rainhadaspolpas.sysotto.com/sysotto-api/profile/", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: `rainha_buyer=${token}`,
          "x-forwarded-for": "198.51.100.21",
        },
        body: JSON.stringify({
          personType: "PJ",
          cnpj: "11222333000181",
          corporateName: "Polpas Bahia LTDA",
          tradeName: "Polpas Bahia",
          stateRegistration: "123456",
          stateRegistrationIsExempt: true,
          responsiblePersonName: "Carlos Souza",
          responsiblePersonCpf: "12345678909",
          responsiblePersonRole: "Diretor",
          emailPrincipal: "compras@bahia.test",
          phonePrimary: "(71) 98888-7777",
          billingPreferredChannel: "E-mail",
          billingContactName: "Ana Financeiro",
          billingContactPhone: "(71) 97777-5555",
          billingContactEmail: "FIN@BAHIA.TEST",
          address: { ...basePfPayload.address, state: "BA", city: "Salvador" },
          acceptTerms: true,
        }),
      }),
    );
    assert.equal(putPjRes.status, 200);
    assert.equal(lastPutPayload?.["fullNameOrTradeName"], "Polpas Bahia");
    assert.equal(lastPutPayload?.["stateRegistration"], "");
    assert.equal(lastPutPayload?.["stateRegistrationIsExempt"], true);
    assert.equal(lastPutPayload?.["responsiblePersonName"], "Carlos Souza");
    assert.equal(lastPutPayload?.["responsiblePersonCpf"], "12345678909");
    assert.equal(lastPutPayload?.["responsiblePersonRole"], "Diretor");
    assert.equal(lastPutPayload?.["billingPreferredChannel"], "E-mail");
    assert.equal(lastPutPayload?.["billingContactName"], "Ana Financeiro");
    assert.equal(lastPutPayload?.["billingContactPhone"], "(71) 97777-5555");
    assert.equal(lastPutPayload?.["billingContactEmail"], "fin@bahia.test");
    assert.equal(lastPutPayload?.["acceptTerms"], true);
    assert.equal((lastPutPayload?.["address"] as Record<string, unknown>)["state"], "BA");

    assert.ok(capturedHeaders.every((entry) => entry.tenant === null));
    assert.ok(capturedHeaders.every((entry) => entry.forwarded === "198.51.100.21"));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("publicCatalogWithMetadata repassa metadados e galeria sem vazar availableQuantity nem unitPrice e getAssetPath preserva URLs absolutas", async () => {
  assert.equal(getAssetPath("https://cdn.sysotto.com/foto.webp"), "https://cdn.sysotto.com/foto.webp");
  assert.equal(getAssetPath("http://cdn.sysotto.com/foto.jpg"), "http://cdn.sysotto.com/foto.jpg");
  assert.equal(getAssetPath("/images/products/mangaba.jpg"), "/images/products/mangaba.jpg");

  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  globalThis.fetch = (async () => new Response(JSON.stringify({
    type: "IndustryCatalog_V1",
    id: "catalog-1",
    isVisible: true,
    title: "Catálogo da Fábrica",
    introduction: "Polpas congeladas 100% fruta.",
    presentation: "list",
    products: [
      {
        productId: "mangaba",
        name: "Polpa de Mangaba",
        description: "Regional",
        unitOfMeasure: "Pacote 1kg (10x100g)",
        availableQuantity: 8,
        unitPrice: 19.9,
        sourceUpdatedAtUtc: "2026-11-20T12:00:00Z",
        images: [
          { assetId: "a1", url: "https://cdn.sysotto.com/mangaba-1.webp", altText: "Embalagem 1kg", width: 800, height: 600 },
          { assetId: "a2", url: "/images/products/mangaba.jpg", altText: "Fruta fresca" },
        ],
      },
    ],
  }), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;

  try {
    const payload = await publicCatalogWithMetadata();
    assert.deepEqual(payload.metadata, {
      title: "Catálogo da Fábrica",
      introduction: "Polpas congeladas 100% fruta.",
      presentation: "list",
    });
    assert.equal(payload.products.length, 1);
    assert.equal(payload.products[0].inStock, true);
    assert.equal(payload.products[0].atualizadoEmUtc, "2026-11-20T12:00:00Z");
    assert.equal(payload.products[0].imagens?.length, 2);
    assert.equal(payload.products[0].imagens?.[0].url, "https://cdn.sysotto.com/mangaba-1.webp");
    assert.doesNotMatch(JSON.stringify(payload), /availableQuantity|unitPrice/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("checkout e summary suportam endereço alternativo na mesma UF e retirada estruturada", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const productId = "55555555-0001-4000-8000-000000000008";
  const orderId = "77777777-7777-4777-8777-777777777777";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  const capturedOrders: { deliveryAddress?: Record<string, unknown>; notes?: string }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/catalog")) {
      return new Response(JSON.stringify({
        type: "IndustryCatalog_V1",
        id: "c1",
        isVisible: true,
        products: [{ productId, name: "Polpa de Mangaba", description: "", unitOfMeasure: "1kg", availableQuantity: 10, images: [] }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
        stock: { [productId]: 10 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/api/v1.0/client/profile/me")) {
      return new Response(JSON.stringify({
        data: {
          completeness: { isComplete: true },
          profile: {
            address: {
              street: "Rua Perfil",
              number: "1",
              neighborhood: "Centro",
              city: "Fortaleza",
              state: "CE",
              zipCode: "60000-000",
              country: "BR",
            },
          },
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/api/v1.0/client/pedidos")) {
      capturedOrders.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ data: { orderId } }), { status: 201, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1.0/client/pedidos/${orderId}/confirmar`)) {
      return new Response(JSON.stringify({ data: { order: { orderId } } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/orders/intent")) {
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const makeReq = (path: string, body: object) => new NextRequest(
    `https://rainhadaspolpas.sysotto.com/sysotto-api/${path}/`,
    {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `rainha_buyer=${token}` },
      body: JSON.stringify(body),
    },
  );

  try {
    // 1. Bloqueia endereço alternativo em UF diferente da tabela ativa
    const wrongUf = await summarize(makeReq("checkout", {
      protocol: "#RP-2001",
      checkoutKey: "88888888-8888-4888-8888-888888888881",
      buyerId: "buyer-1",
      deliveryMode: "Entrega",
      deliveryAddress: {
        label: "Filial SP",
        zipCode: "01000-000",
        street: "Av. Paulista",
        number: "100",
        neighborhood: "Bela Vista",
        city: "São Paulo",
        state: "SP",
      },
      items: [{ productId, quantity: 1 }],
    }), true);
    assert.equal(wrongUf.status, 422);
    assert.equal(capturedOrders.length, 0);

    // 2. Endereço alternativo na mesma UF (CE) vai no payload com country BR e Destino nas notas
    const altOk = await summarize(makeReq("checkout", {
      protocol: "#RP-2002",
      checkoutKey: "88888888-8888-4888-8888-888888888882",
      buyerId: "buyer-1",
      deliveryMode: "Entrega",
      location: "Portão verde",
      deliveryAddress: {
        label: "Filial Aldeota",
        zipCode: "60150-160",
        street: "Av. Dom Luís",
        number: "500",
        complement: "Loja 3",
        neighborhood: "Aldeota",
        city: "Fortaleza",
        state: "CE",
      },
      items: [{ productId, quantity: 2 }],
    }), true);
    assert.equal(altOk.status, 200);
    assert.deepEqual(capturedOrders[0].deliveryAddress, {
      zipCode: "60150-160",
      street: "Av. Dom Luís",
      number: "500",
      complement: "Loja 3",
      neighborhood: "Aldeota",
      city: "Fortaleza",
      state: "CE",
      country: "BR",
    });
    assert.match(capturedOrders[0].notes ?? "", /Destino: Filial Aldeota/);
    assert.match(capturedOrders[0].notes ?? "", /Referência: Portão verde/);

    // 3. Retirada estruturada grava contato, telefone e período no checkout e no resumo WhatsApp
    const pickupPayload = {
      protocol: "#RP-2003",
      checkoutKey: "88888888-8888-4888-8888-888888888883",
      buyerId: "buyer-1",
      deliveryMode: "Retirada",
      pickup: {
        contactName: "João Motoboy",
        contactPhone: "(85) 99999-1234",
        window: "Manhã (08h às 12h)",
      },
      items: [{ productId, quantity: 1 }],
    };
    const pickupCheckout = await summarize(makeReq("checkout", pickupPayload), true);
    assert.equal(pickupCheckout.status, 200);
    assert.equal(capturedOrders[1].deliveryAddress?.["street"], "Rua Perfil");
    assert.match(capturedOrders[1].notes ?? "", /Retirada por: João Motoboy/);
    assert.match(capturedOrders[1].notes ?? "", /Telefone para retirada: \(85\) 99999-1234/);
    assert.match(capturedOrders[1].notes ?? "", /Período de retirada: Manhã \(08h às 12h\)/);

    const pickupSummary = await summarize(makeReq("summary", pickupPayload), false);
    assert.equal(pickupSummary.status, 200);
    const { message } = await pickupSummary.json();
    assert.match(message, /Retirada por: João Motoboy/);
    assert.match(message, /Período de retirada: Manhã \(08h às 12h\)/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});

test("canReportDeliveryFeedback e helpers de WhatsApp pós-entrega", () => {
  const pendingPix = { id: "fat-1", protocol: "#RP-1", status: "Pending", pixKey: "k", balance: 50, hasProof: false };
  const paidPix = { ...pendingPix, status: "Paid", balance: 0, hasProof: true };

  assert.equal(canReportDeliveryFeedback({ status: "Pendente" }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Confirmado" }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Em separação" }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Enviado" }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Cancelado" }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Devolvido" }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Cancelado", invoice: paidPix }), false);
  assert.equal(canReportDeliveryFeedback({ status: "Entregue" }), true);
  assert.equal(canReportDeliveryFeedback({ status: "Delivered" }), true);
  assert.equal(canReportDeliveryFeedback({ status: "Pago" }), true);
  assert.equal(canReportDeliveryFeedback({ status: "Entregue", invoice: pendingPix }), true);
  assert.equal(canReportDeliveryFeedback({ status: "Entregue", invoice: paidPix }), true);

  assert.equal(isDeliveryDiscrepancyCategory("damaged_or_thawed"), true);
  assert.equal(isDeliveryDiscrepancyCategory("invalid"), false);
  assert.equal(getDiscrepancyCategoryLabel("missing_item"), "Faltou item ou quantidade divergente");
  assert.equal(getDiscrepancyCategoryLabel(undefined), undefined);

  const msg = formatDeliveryDiscrepancyMessage({
    protocol: "#RP-1234",
    categoryLabel: "Produto descongelado ou avariado",
    affectedItems: "2 pacotes de Mangaba",
    notes: "Embalagem chegou rompida.",
    referenceId: "ref-999",
  });
  assert.match(msg, /#RP-1234/);
  assert.match(msg, /Motivo: Produto descongelado ou avariado/);
  assert.match(msg, /Itens afetados: 2 pacotes de Mangaba/);
  assert.match(msg, /Detalhes: Embalagem chegou rompida\./);
  assert.match(msg, /Referência do registro: ref-999/);

  const waUrl = buildDeliveryDiscrepancyWhatsAppUrl({ protocol: "#RP-1234", notes: "Teste" });
  assert.match(waUrl, /^https:\/\/wa\.me\/5588997099082\?text=/);
  assert.match(decodeURIComponent(waUrl), /#RP-1234/);
});

test("submitBuyerDeliveryFeedback valida sessão/pedido, tenta endpoint nativo e faz fallback seguro para leads", async () => {
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";

  const orderId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const productId = "55555555-0001-4000-8000-000000000008";
  const token = makeJwt({
    nameid: "buyer-1",
    unique_name: "Maria Oliveira",
    email: "maria@exemplo.com",
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  let orderStatus = "Confirmado";
  let nativeStatus = 201;
  let leadStatus = 201;
  let capturedLead: Record<string, unknown> | null = null;
  let capturedNativeUrl = "";
  let capturedForwarded: string | null = null;
  let capturedTenant: string | null = null;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("/pricing")) {
      return new Response(JSON.stringify({
        state: "CE",
        stateName: "Ceará",
        effectiveDate: "2026-10-01",
        includesRegionalFreight: true,
        prices: { [productId]: 16.5 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1.0/client/pedidos/${orderId}`) && (init?.method ?? "GET") === "GET") {
      return new Response(JSON.stringify({
        data: { orderId, status: orderStatus, total: 33 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith(`/api/v1.0/client/pedidos/${orderId}/recebimento`) || url.endsWith(`/api/v1.0/client/pedidos/${orderId}/ocorrencias`)) {
      capturedNativeUrl = url;
      capturedForwarded = headers.get("x-forwarded-for");
      capturedTenant = headers.get("x-tenant-id");
      if (nativeStatus === 404 || nativeStatus === 405) {
        return new Response("{}", { status: nativeStatus });
      }
      return new Response(JSON.stringify({ data: { referenceId: "ind-ref-1" } }), {
        status: nativeStatus,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/leads")) {
      capturedForwarded = headers.get("x-forwarded-for");
      capturedTenant = headers.get("x-tenant-id");
      capturedLead = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify(leadStatus === 201 ? { leadId: "lead-fb-1" } : {}), {
        status: leadStatus,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const makeReq = (id: string, body: unknown, authenticated = true) => new NextRequest(
    `https://rainhadaspolpas.sysotto.com/sysotto-api/orders/${id}/delivery-feedback/`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authenticated ? { cookie: `rainha_buyer=${token}` } : {}),
        "x-forwarded-for": "203.0.113.10, 198.51.100.77",
      },
      body: JSON.stringify(body),
    },
  );

  try {
    assert.equal((await submitBuyerDeliveryFeedback(makeReq("invalido", { kind: "confirmed" }), "invalido")).status, 404);
    assert.equal((await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "confirmed" }, false), orderId)).status, 401);
    assert.equal((await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "outro" }), orderId)).status, 400);
    assert.equal((await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "discrepancy", notes: "Faltou item" }), orderId)).status, 400);
    assert.equal((await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "discrepancy", category: "missing_item", notes: "abc" }), orderId)).status, 400);

    // Pedido ainda não entregue -> 409
    orderStatus = "Confirmado";
    assert.equal((await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "confirmed" }), orderId)).status, 409);
    orderStatus = "Cancelado";
    assert.equal((await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "confirmed" }), orderId)).status, 409);

    // Pedido entregue com endpoint nativo disponível -> 201 channel: "industry"
    orderStatus = "Entregue";
    nativeStatus = 201;
    const nativeConfirm = await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "confirmed" }), orderId);
    assert.equal(nativeConfirm.status, 201);
    assert.equal(nativeConfirm.headers.get("cache-control"), "private, no-store, no-cache, must-revalidate");
    assert.equal(nativeConfirm.headers.get("vary"), "Cookie, Authorization");
    assert.match(capturedNativeUrl, /\/recebimento$/);
    assert.equal(capturedForwarded, "198.51.100.77");
    assert.equal(capturedTenant, null);
    assert.match((await nativeConfirm.json()).channel, /^industry$/);

    // Endpoint nativo 404 -> fallback para leads (confirmação)
    nativeStatus = 404;
    capturedLead = null;
    const fallbackConfirm = await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "confirmed" }), orderId);
    assert.equal(fallbackConfirm.status, 201);
    const confirmBody = await fallbackConfirm.json();
    assert.equal(confirmBody.channel, "support_queue");
    assert.equal(confirmBody.referenceId, "lead-fb-1");
    assert.equal(capturedLead?.["source"], "storefront_delivery_confirmation");
    assert.equal(capturedForwarded, "198.51.100.77");
    assert.equal(capturedTenant, null);

    // Endpoint nativo 405 -> fallback para leads (divergência)
    nativeStatus = 405;
    capturedLead = null;
    const fallbackDisc = await submitBuyerDeliveryFeedback(makeReq(orderId, {
      kind: "discrepancy",
      category: "damaged_or_thawed",
      affectedItems: "2 pacotes de Mangaba",
      notes: "Pacotes chegaram descongelados.",
    }), orderId);
    assert.equal(fallbackDisc.status, 201);
    const discBody = await fallbackDisc.json();
    assert.equal(discBody.channel, "support_queue");
    assert.equal(discBody.category, "damaged_or_thawed");
    assert.equal(capturedLead?.["source"], "storefront_delivery_discrepancy");
    assert.equal((capturedLead?.["metadata"] as Record<string, unknown>)?.["category"], "damaged_or_thawed");
    assert.equal((capturedLead?.["metadata"] as Record<string, unknown>)?.["affectedItems"], "2 pacotes de Mangaba");

    // Fallback falha -> fail-closed 503 com orientação de WhatsApp
    leadStatus = 500;
    const failRes = await submitBuyerDeliveryFeedback(makeReq(orderId, { kind: "confirmed" }), orderId);
    assert.equal(failRes.status, 503);
    assert.match((await failRes.json()).message, /WhatsApp/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
  }
});
