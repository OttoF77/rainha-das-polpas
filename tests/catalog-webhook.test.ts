import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { POST as handleCatalogRevalidateWebhook } from "../src/app/api/webhooks/catalog-revalidate/route";
import { resetCatalogCacheForTests } from "../src/server/catalog-cache";
import { publicCatalogWithVersion } from "../src/server/store";

const VALID_SECRET = "rainha-catalog-webhook-secret-32-chars-minimum";

function signBody(body: string, secret: string, timestamp?: string): string {
  const payload = timestamp ? `${timestamp}.${body}` : body;
  return `sha256=${createHmac("sha256", secret).update(payload, "utf8").digest("hex")}`;
}

function makeWebhookRequest(rawBody: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("https://rainhadaspolpas.sysotto.com/api/webhooks/catalog-revalidate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: rawBody,
  });
}

test("webhook retorna 503 fail-closed quando segredo não está configurado ou é curto", async () => {
  const prevSecret = process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
  resetCatalogCacheForTests();
  try {
    delete process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
    const missingRes = await handleCatalogRevalidateWebhook(makeWebhookRequest("{}"));
    assert.equal(missingRes.status, 503);
    assert.equal(missingRes.headers.get("cache-control"), "no-store");
    assert.equal((await missingRes.json()).code, "webhook.not_configured");

    process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET = "curto-demais";
    const shortRes = await handleCatalogRevalidateWebhook(makeWebhookRequest("{}"));
    assert.equal(shortRes.status, 503);
  } finally {
    if (prevSecret === undefined) delete process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
    else process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET = prevSecret;
  }
});

test("webhook valida Content-Type, tamanho máximo, autenticação HMAC/secret, janela anti-replay e payload", async () => {
  const prevSecret = process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
  process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET = VALID_SECRET;
  resetCatalogCacheForTests();

  try {
    // 415 Content-Type inválido
    const textReq = new NextRequest("https://rainhadaspolpas.sysotto.com/api/webhooks/catalog-revalidate", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    assert.equal((await handleCatalogRevalidateWebhook(textReq)).status, 415);

    // 413 payload acima de 16 KB
    const oversizedBody = JSON.stringify({ pad: "a".repeat(17 * 1024) });
    assert.equal((await handleCatalogRevalidateWebhook(makeWebhookRequest(oversizedBody))).status, 413);

    // 401 sem credenciais
    assert.equal((await handleCatalogRevalidateWebhook(makeWebhookRequest("{}"))).status, 401);

    // 401 segredo errado
    assert.equal(
      (await handleCatalogRevalidateWebhook(
        makeWebhookRequest("{}", { "x-sysotto-webhook-secret": "outro-segredo-invalido-com-mais-de-32-chars" }),
      )).status,
      401,
    );

    // 401 HMAC inválido
    assert.equal(
      (await handleCatalogRevalidateWebhook(
        makeWebhookRequest("{}", { "x-sysotto-signature": `sha256=${"0".repeat(64)}` }),
      )).status,
      401,
    );

    // 401 timestamp expirado (> 300s)
    const oldTimestamp = String(Math.floor(Date.now() / 1000) - 600);
    const body = JSON.stringify({ event: "catalog.published" });
    assert.equal(
      (await handleCatalogRevalidateWebhook(
        makeWebhookRequest(body, {
          "x-sysotto-timestamp": oldTimestamp,
          "x-sysotto-signature": signBody(body, VALID_SECRET, oldTimestamp),
        }),
      )).status,
      401,
    );

    // 400 JSON malformado autenticado
    const badJson = "{nao-e-json";
    assert.equal(
      (await handleCatalogRevalidateWebhook(
        makeWebhookRequest(badJson, { "x-sysotto-signature": signBody(badJson, VALID_SECRET) }),
      )).status,
      400,
    );

    // 400 siteSlug divergente
    const wrongSlug = JSON.stringify({ siteSlug: "outra-loja", event: "catalog.published" });
    const slugRes = await handleCatalogRevalidateWebhook(
      makeWebhookRequest(wrongSlug, { "x-sysotto-signature": signBody(wrongSlug, VALID_SECRET) }),
    );
    assert.equal(slugRes.status, 400);
    assert.equal((await slugRes.json()).code, "webhook.site_slug_mismatch");

    // 400 evento não suportado
    const wrongEvent = JSON.stringify({ siteSlug: "rainhadaspolpas", event: "payment.received" });
    const eventRes = await handleCatalogRevalidateWebhook(
      makeWebhookRequest(wrongEvent, { "x-sysotto-signature": signBody(wrongEvent, VALID_SECRET) }),
    );
    assert.equal(eventRes.status, 400);
    assert.equal((await eventRes.json()).code, "webhook.unsupported_event");
  } finally {
    if (prevSecret === undefined) delete process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
    else process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET = prevSecret;
  }
});

test("cache de catálogo é servido dentro do TTL, invalidado por webhook HMAC/secret e idempotente por eventId", async () => {
  const prevSecret = process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
  const prevTtl = process.env.SYSOTTO_CATALOG_CACHE_TTL_MS;
  const prevUpstream = process.env.SYSOTTO_API_UPSTREAM;
  const prevFetch = globalThis.fetch;

  process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET = VALID_SECRET;
  process.env.SYSOTTO_CATALOG_CACHE_TTL_MS = "60000";
  process.env.SYSOTTO_API_UPSTREAM = "http://api.sysotto.test";
  resetCatalogCacheForTests();

  let fetchCount = 0;
  let remoteTitle = "Catálogo v1";
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({
      type: "IndustryCatalog_V1",
      id: "catalog-1",
      isVisible: true,
      title: remoteTitle,
      products: [
        {
          productId: "mangaba",
          name: "Polpa de Mangaba",
          description: "Cerrado",
          unitOfMeasure: "Pacote 1kg",
          availableQuantity: 5,
          images: [],
        },
      ],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;

  try {
    // Primeira leitura carrega do upstream
    const first = await publicCatalogWithVersion();
    assert.equal(first.cacheHit, false);
    assert.equal(first.version, 1);
    assert.equal(first.payload.metadata?.title, "Catálogo v1");
    assert.equal(fetchCount, 1);

    // Muda no upstream, mas dentro do TTL vem do cache
    remoteTitle = "Catálogo v2";
    const second = await publicCatalogWithVersion();
    assert.equal(second.cacheHit, true);
    assert.equal(second.version, 1);
    assert.equal(second.payload.metadata?.title, "Catálogo v1");
    assert.equal(fetchCount, 1);

    // Webhook válido com HMAC + timestamp invalida cache
    const timestamp = String(Math.floor(Date.now() / 1000));
    const eventBody = JSON.stringify({
      eventId: "evt-100",
      event: "catalog.published",
      siteSlug: "rainhadaspolpas",
      snapshotVersion: "v2",
    });
    const okRes = await handleCatalogRevalidateWebhook(
      makeWebhookRequest(eventBody, {
        "x-sysotto-timestamp": timestamp,
        "x-sysotto-signature": signBody(eventBody, VALID_SECRET, timestamp),
      }),
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get("cache-control"), "no-store");
    const okJson = await okRes.json();
    assert.equal(okJson.revalidated, true);
    assert.equal(okJson.duplicate, false);
    assert.equal(okJson.catalogVersion, 2);
    assert.equal(okJson.snapshotVersion, "v2");

    // Próxima leitura busca versão nova
    const third = await publicCatalogWithVersion();
    assert.equal(third.cacheHit, false);
    assert.equal(third.version, 2);
    assert.equal(third.payload.metadata?.title, "Catálogo v2");
    assert.equal(fetchCount, 2);

    // Reenvio do mesmo eventId é idempotente e não invalida cache
    remoteTitle = "Catálogo v3";
    const replayRes = await handleCatalogRevalidateWebhook(
      makeWebhookRequest(eventBody, {
        "x-sysotto-timestamp": timestamp,
        "x-sysotto-signature": signBody(eventBody, VALID_SECRET, timestamp),
      }),
    );
    assert.equal(replayRes.status, 200);
    const replayJson = await replayRes.json();
    assert.equal(replayJson.revalidated, false);
    assert.equal(replayJson.duplicate, true);
    assert.equal(replayJson.catalogVersion, 2);

    const fourth = await publicCatalogWithVersion();
    assert.equal(fourth.cacheHit, true);
    assert.equal(fourth.payload.metadata?.title, "Catálogo v2");
    assert.equal(fetchCount, 2);

    // Autenticação alternativa por x-sysotto-webhook-secret com novo eventId invalida novamente
    const secretEventBody = JSON.stringify({ eventId: "evt-101", event: "inventory.updated" });
    const secretRes = await handleCatalogRevalidateWebhook(
      makeWebhookRequest(secretEventBody, { "x-sysotto-webhook-secret": VALID_SECRET }),
    );
    assert.equal(secretRes.status, 200);
    assert.equal((await secretRes.json()).catalogVersion, 3);

    const fifth = await publicCatalogWithVersion();
    assert.equal(fifth.cacheHit, false);
    assert.equal(fifth.version, 3);
    assert.equal(fifth.payload.metadata?.title, "Catálogo v3");
    assert.equal(fetchCount, 3);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET;
    else process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET = prevSecret;
    if (prevTtl === undefined) delete process.env.SYSOTTO_CATALOG_CACHE_TTL_MS;
    else process.env.SYSOTTO_CATALOG_CACHE_TTL_MS = prevTtl;
    if (prevUpstream === undefined) delete process.env.SYSOTTO_API_UPSTREAM;
    else process.env.SYSOTTO_API_UPSTREAM = prevUpstream;
    resetCatalogCacheForTests();
  }
});
