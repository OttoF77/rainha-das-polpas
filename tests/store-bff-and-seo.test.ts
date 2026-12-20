import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { mergeCatalogWithLocalProducts } from "../src/services/sysotto-api";
import { login, registerBuyer, summarize, uploadBuyerProof } from "../src/server/store";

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
  let fetchCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    fetchCalls += 1;
    capturedUrl = String(input);
    const headers = new Headers(init?.headers);
    capturedForwarded = headers.get("x-forwarded-for");
    capturedTenant = headers.get("x-tenant-id");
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

    const res201 = await registerBuyer(makeReq(basePayload));
    assert.equal(res201.status, 201);
    assert.deepEqual(await res201.json(), { registered: true, message: "Cadastro realizado." });
    assert.match(capturedUrl, /\/api\/v1\/public\/sites\/.+\/buyers\/register$/);
    assert.equal(capturedForwarded, "198.51.100.42");
    assert.equal(capturedTenant, null);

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
