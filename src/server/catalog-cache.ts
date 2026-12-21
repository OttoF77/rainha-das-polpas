import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";

export const CATALOG_CACHE_TAG = "rainha-catalog";
export const MAX_WEBHOOK_BYTES = 16 * 1024;
export const MIN_WEBHOOK_SECRET_LENGTH = 32;
export const MAX_WEBHOOK_TIMESTAMP_DRIFT_SECONDS = 300;
const DEFAULT_CACHE_TTL_MS = 30_000;
const MAX_CACHE_TTL_MS = 3_600_000;
const MAX_PROCESSED_EVENT_IDS = 256;

export const CATALOG_WEBHOOK_EVENTS = new Set([
  "catalog.published",
  "catalog.unpublished",
  "catalog.updated",
  "inventory.updated",
  "site.published",
]);

type CacheEntry<T> = {
  payload: T;
  expiresAt: number;
  version: number;
};

type CatalogCacheState = {
  entry: CacheEntry<unknown> | null;
  version: number;
  lastRevalidatedAt?: string;
  lastSnapshotVersion?: string;
  processedEventIds: string[];
  processedEventSet: Set<string>;
};

const globalCache = globalThis as typeof globalThis & {
  __rainhaCatalogCacheState?: CatalogCacheState;
};

function getState(): CatalogCacheState {
  globalCache.__rainhaCatalogCacheState ??= {
    entry: null,
    version: 1,
    processedEventIds: [],
    processedEventSet: new Set<string>(),
  };
  return globalCache.__rainhaCatalogCacheState;
}

function isUnitTestRuntime(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    process.argv?.includes("--test") ||
    process.argv?.some((arg) => arg.endsWith(".test.ts") || arg.endsWith(".test.tsx") || arg.endsWith(".test.mjs"))
  );
}

export function getCatalogCacheTtlMs(): number {
  const raw = process.env.SYSOTTO_CATALOG_CACHE_TTL_MS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw.trim());
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_CACHE_TTL_MS) {
      return parsed;
    }
  }
  return isUnitTestRuntime() ? 0 : DEFAULT_CACHE_TTL_MS;
}

export function getCatalogCacheVersion(): number {
  return getState().version;
}

export async function getCachedPublicCatalog<T>(
  loader: () => Promise<T>,
  nowMs: number = Date.now(),
): Promise<{ payload: T; version: number; cacheHit: boolean }> {
  const state = getState();
  const ttlMs = getCatalogCacheTtlMs();

  if (ttlMs > 0 && state.entry && state.entry.expiresAt > nowMs) {
    return {
      payload: state.entry.payload as T,
      version: state.entry.version,
      cacheHit: true,
    };
  }

  const versionBeforeLoad = state.version;
  const payload = await loader();

  // Only populate cache if no revalidation happened while loading.
  if (ttlMs > 0 && state.version === versionBeforeLoad) {
    state.entry = {
      payload,
      expiresAt: nowMs + ttlMs,
      version: state.version,
    };
  }

  return {
    payload,
    version: state.version,
    cacheHit: false,
  };
}

function recordProcessedEventId(state: CatalogCacheState, eventId: string): void {
  state.processedEventIds.push(eventId);
  state.processedEventSet.add(eventId);
  while (state.processedEventIds.length > MAX_PROCESSED_EVENT_IDS) {
    const oldest = state.processedEventIds.shift();
    if (oldest) state.processedEventSet.delete(oldest);
  }
}

export function revalidatePublicCatalog(input?: {
  eventId?: string;
  event?: string;
  snapshotVersion?: string;
}): {
  revalidated: boolean;
  duplicate: boolean;
  catalogVersion: number;
  revalidatedAt?: string;
} {
  const state = getState();
  const eventId = input?.eventId?.trim();

  if (eventId && state.processedEventSet.has(eventId)) {
    return {
      revalidated: false,
      duplicate: true,
      catalogVersion: state.version,
      ...(state.lastRevalidatedAt ? { revalidatedAt: state.lastRevalidatedAt } : {}),
    };
  }

  state.entry = null;
  state.version += 1;
  state.lastRevalidatedAt = new Date().toISOString();
  if (input?.snapshotVersion?.trim()) {
    state.lastSnapshotVersion = input.snapshotVersion.trim();
  }
  if (eventId) {
    recordProcessedEventId(state, eventId);
  }

  // Safe outside Next.js request context (e.g. unit tests via tsx --test).
  try {
    revalidateTag(CATALOG_CACHE_TAG, { expire: 0 });
  } catch {
    // Ignore when called outside Next.js incremental cache context.
  }
  try {
    revalidatePath("/");
  } catch {
    // Ignore when called outside Next.js request context.
  }

  return {
    revalidated: true,
    duplicate: false,
    catalogVersion: state.version,
    revalidatedAt: state.lastRevalidatedAt,
  };
}

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function parseTimestampMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) && seconds > 0 ? seconds * 1000 : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export function verifyCatalogWebhookAuth(
  headers: Headers,
  rawBody: string,
  secret: string,
  nowMs: number = Date.now(),
): { ok: boolean; mode?: "hmac" | "secret"; reason?: string } {
  const signatureHeader = headers.get("x-sysotto-signature")?.trim();
  if (signatureHeader) {
    const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader);
    if (!match) {
      return { ok: false, reason: "Formato de assinatura inválido." };
    }

    const timestampHeader = headers.get("x-sysotto-timestamp")?.trim();
    let signedPayload = rawBody;
    if (timestampHeader) {
      const timestampMs = parseTimestampMs(timestampHeader);
      if (timestampMs === null) {
        return { ok: false, reason: "Timestamp inválido." };
      }
      if (Math.abs(nowMs - timestampMs) > MAX_WEBHOOK_TIMESTAMP_DRIFT_SECONDS * 1000) {
        return { ok: false, reason: "Timestamp fora da janela permitida." };
      }
      signedPayload = `${timestampHeader}.${rawBody}`;
    }

    const expectedHex = createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
    const provided = Buffer.from(match[1].toLowerCase(), "hex");
    const expected = Buffer.from(expectedHex, "hex");
    if (provided.length === expected.length && timingSafeEqual(provided, expected)) {
      return { ok: true, mode: "hmac" };
    }
    return { ok: false, reason: "Assinatura inválida." };
  }

  const secretHeader = headers.get("x-sysotto-webhook-secret");
  if (secretHeader !== null && secretHeader.length > 0) {
    // Compare SHA-256 digests so timingSafeEqual always runs on equal-length buffers.
    const provided = sha256Digest(secretHeader);
    const expected = sha256Digest(secret);
    if (timingSafeEqual(provided, expected)) {
      return { ok: true, mode: "secret" };
    }
    return { ok: false, reason: "Credencial inválida." };
  }

  return { ok: false, reason: "Autenticação do webhook ausente." };
}

export function resetCatalogCacheForTests(): void {
  globalCache.__rainhaCatalogCacheState = {
    entry: null,
    version: 1,
    processedEventIds: [],
    processedEventSet: new Set<string>(),
  };
}
