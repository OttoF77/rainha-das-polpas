import { NextRequest, NextResponse } from "next/server";
import { getSiteSlug } from "@/services/sysotto-api";
import {
  CATALOG_WEBHOOK_EVENTS,
  MAX_WEBHOOK_BYTES,
  MIN_WEBHOOK_SECRET_LENGTH,
  revalidatePublicCatalog,
  verifyCatalogWebhookAuth,
} from "@/server/catalog-cache";

export const runtime = "nodejs";

const WEBHOOK_HEADERS = {
  "Cache-Control": "no-store",
};

function webhookReply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: WEBHOOK_HEADERS });
}

export async function POST(request: NextRequest) {
  const secret = (process.env.SYSOTTO_REVALIDATE_WEBHOOK_SECRET ?? "").trim();
  if (secret.length < MIN_WEBHOOK_SECRET_LENGTH) {
    return webhookReply(
      { code: "webhook.not_configured", message: "Webhook de revalidação não configurado." },
      503,
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return webhookReply(
      { code: "webhook.unsupported_media_type", message: "Content-Type application/json obrigatório." },
      415,
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const length = Number(contentLengthHeader);
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_WEBHOOK_BYTES) {
      return webhookReply(
        { code: "webhook.payload_too_large", message: "Payload excede o limite de 16 KB." },
        413,
      );
    }
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
    return webhookReply(
      { code: "webhook.payload_too_large", message: "Payload excede o limite de 16 KB." },
      413,
    );
  }

  const auth = verifyCatalogWebhookAuth(request.headers, rawBody, secret);
  if (!auth.ok) {
    return webhookReply(
      { code: "webhook.unauthorized", message: auth.reason ?? "Não autorizado." },
      401,
    );
  }

  let parsed: Record<string, unknown> = {};
  if (rawBody.trim().length > 0) {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return webhookReply(
        { code: "webhook.invalid_json", message: "JSON inválido." },
        400,
      );
    }
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      return webhookReply(
        { code: "webhook.invalid_payload", message: "Payload deve ser um objeto JSON." },
        400,
      );
    }
    parsed = json as Record<string, unknown>;
  }

  const expectedSlug = getSiteSlug().toLowerCase();
  if (parsed.siteSlug !== undefined) {
    if (typeof parsed.siteSlug !== "string" || parsed.siteSlug.trim().toLowerCase() !== expectedSlug) {
      return webhookReply(
        { code: "webhook.site_slug_mismatch", message: "siteSlug não corresponde a esta loja." },
        400,
      );
    }
  }

  const event = parsed.event === undefined ? "catalog.published" : parsed.event;
  if (typeof event !== "string" || !CATALOG_WEBHOOK_EVENTS.has(event)) {
    return webhookReply(
      { code: "webhook.unsupported_event", message: "Evento de revalidação não suportado." },
      400,
    );
  }

  const eventId = typeof parsed.eventId === "string" && parsed.eventId.trim()
    ? parsed.eventId.trim().slice(0, 128)
    : undefined;
  const snapshotVersion = typeof parsed.snapshotVersion === "string" && parsed.snapshotVersion.trim()
    ? parsed.snapshotVersion.trim().slice(0, 128)
    : undefined;

  const result = revalidatePublicCatalog({ eventId, event, snapshotVersion });
  return webhookReply({
    ...result,
    event,
    ...(eventId ? { eventId } : {}),
    ...(snapshotVersion ? { snapshotVersion } : {}),
  });
}
