import { PRODUCTS, type Product, type ProductImage } from "@/data/products";
import type {
  IndustryCatalogImageDto,
  IndustryCatalogProductDto,
  IndustryCatalogSectionV1,
  PublicLeadCaptureRequestDto,
  PublicLeadCaptureResponseDto,
  WhatsAppOrderIntentDto,
  WhatsAppOrderIntentResponseDto,
} from "@/types/sysotto-contracts";

export interface CatalogMetadata {
  title?: string;
  introduction?: string;
  presentation?: "cards" | "list";
}

export interface CatalogWithMetadata {
  products: Product[];
  metadata?: CatalogMetadata;
}

export const DEFAULT_SITE_SLUG = "rainhadaspolpas";
export const DEFAULT_API_TIMEOUT_MS = 3000;

export function getSysottoApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SYSOTTO_API_URL || "").trim();
}

export function getSiteSlug(): string {
  return (process.env.NEXT_PUBLIC_SITE_SLUG || DEFAULT_SITE_SLUG).trim();
}

const isTestEnv =
  typeof process !== "undefined" &&
  (process.env.NODE_ENV === "test" ||
    process.argv?.includes("--test") ||
    process.argv?.some((arg) => arg.includes("test")));

/**
 * Creates sanitised headers for public endpoints.
 * Enforces IND-001 & IND-005: X-Tenant-Id header is strictly prohibited on public requests.
 */
function createPublicHeaders(additionalHeaders: Record<string, string> = {}): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...additionalHeaders,
  };

  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === "x-tenant-id") {
      delete headers[key];
    }
  }

  return headers;
}

function extractIndustryCatalogSection(data: unknown): IndustryCatalogSectionV1 | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const record = data as Record<string, unknown>;

  // Accepts either the section directly ({ type: "IndustryCatalog_V1", ... })
  // or wrapped in a site builder response ({ catalog: ... }, { sections: [...] }, or { content: { sections: [...] } })
  if (record.type === "IndustryCatalog_V1" && Array.isArray(record.products)) {
    return record as unknown as IndustryCatalogSectionV1;
  }

  const catalog = record.catalog as Record<string, unknown> | undefined;
  if (catalog && catalog.type === "IndustryCatalog_V1" && Array.isArray(catalog.products)) {
    return catalog as unknown as IndustryCatalogSectionV1;
  }

  const content = record.content as Record<string, unknown> | undefined;
  const sections = Array.isArray(record.sections)
    ? record.sections
    : Array.isArray(content?.sections)
      ? content.sections
      : null;

  if (sections) {
    const found = sections.find(
      (s): s is Record<string, unknown> =>
        Boolean(s && typeof s === "object" && (s as { type?: unknown }).type === "IndustryCatalog_V1")
    );
    if (found && Array.isArray(found.products)) {
      return found as unknown as IndustryCatalogSectionV1;
    }
  }

  return null;
}

/**
 * Fetches the published public catalog projection (IndustryCatalog_V1) for the tenant.
 * Conforms to IND-001/IND-005: Tenant resolution occurs exclusively by slug or Host.
 */
export async function fetchPublicCatalog(
  siteSlug: string = getSiteSlug(),
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
  baseUrl = getSysottoApiBaseUrl()
): Promise<IndustryCatalogSectionV1 | null> {
  if (!baseUrl) {
    return null;
  }

  const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
  const encodedSlug = encodeURIComponent(siteSlug);
  const candidateUrls = [
    `${cleanBaseUrl}/api/v1/public/sites/${encodedSlug}/catalog`,
    `${cleanBaseUrl}/api/v1/landing-pages/${encodedSlug}`,
  ];
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let i = 0; i < candidateUrls.length; i++) {
      const response = await fetchFn(candidateUrls[i], {
        method: "GET",
        cache: "no-store",
        headers: createPublicHeaders(),
        signal: controller.signal,
      });

      if (response.status === 404 && i < candidateUrls.length - 1) {
        continue;
      }

      if (!response.ok) {
        if (!isTestEnv) {
          console.warn(`[SysottoApi] Falha ao consultar catálogo remoto (${response.status}): fallback local ativado.`);
        }
        return null;
      }

      const section = extractIndustryCatalogSection(await response.json());
      if (section && i > 0) {
        return {
          ...section,
          products: section.products.map((product) => ({ ...product, availableQuantity: undefined })),
        };
      }
      return section;
    }

    return null;
  } catch (error) {
    if (!isTestEnv) {
      console.warn("[SysottoApi] Erro de rede ou timeout ao consultar catálogo remoto: fallback local ativado.", error);
    }
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function isSafeCatalogImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

export function normalizeCatalogImages(images?: IndustryCatalogImageDto[]): ProductImage[] {
  if (!Array.isArray(images) || images.length === 0) return [];
  const seen = new Set<string>();
  const normalized: ProductImage[] = [];

  for (const img of images) {
    if (!img || !isSafeCatalogImageUrl(img.url)) continue;
    const url = img.url.trim();
    if (seen.has(url)) continue;
    seen.add(url);

    const assetId = typeof img.assetId === "string" && img.assetId.trim() ? img.assetId.trim() : undefined;
    const altText = typeof img.altText === "string" && img.altText.trim() ? img.altText.trim() : undefined;
    const width = positiveInt(img.width);
    const height = positiveInt(img.height);

    normalized.push({
      url,
      ...(assetId ? { assetId } : {}),
      ...(altText ? { altText } : {}),
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
    });
  }

  return normalized;
}

export function extractCatalogMetadata(section: IndustryCatalogSectionV1): CatalogMetadata | undefined {
  const title = typeof section.title === "string" && section.title.trim()
    ? section.title.trim().slice(0, 120)
    : undefined;
  const introduction = typeof section.introduction === "string" && section.introduction.trim()
    ? section.introduction.trim().slice(0, 300)
    : undefined;
  const presentation = section.presentation === "cards" || section.presentation === "list"
    ? section.presentation
    : undefined;

  if (!title && !introduction && !presentation) {
    return undefined;
  }

  return {
    ...(title ? { title } : {}),
    ...(introduction ? { introduction } : {}),
    ...(presentation ? { presentation } : {}),
  };
}

function normalizeIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return undefined;
  return trimmed;
}

/**
 * Merges canonical remote product data with local nutritional metadata.
 */
export function mergeCatalogWithLocalProducts(
  remoteProducts: IndustryCatalogProductDto[],
  localProducts: Product[] = PRODUCTS
): Product[] {
  if (!remoteProducts || remoteProducts.length === 0) {
    return localProducts;
  }

  const localById = new Map<string, Product>();
  const localByName = new Map<string, Product>();
  const localBySlug = new Map<string, Product>();

  for (const p of localProducts) {
    localById.set(p.id.toLowerCase(), p);
    localByName.set(p.nome.toLowerCase(), p);
    localBySlug.set(p.slug.toLowerCase(), p);
  }

  const text = (value: unknown) => typeof value === "string" ? value : undefined;
  return remoteProducts.filter((remote) =>
    typeof remote?.productId === "string" && typeof remote?.name === "string").map((remote) => {
    const stock = remote.availableQuantity;
    const availability = {
      sysottoProductId: remote.productId,
      availableQuantity: typeof stock === "number" && Number.isFinite(stock) && stock >= 0
        ? Math.floor(stock)
        : undefined,
    };
    const match =
      localById.get(remote.productId.toLowerCase()) ||
      localByName.get(remote.name.toLowerCase()) ||
      localBySlug.get(remote.productId.toLowerCase());

    const normalizedImages = normalizeCatalogImages(remote.images);
    const remoteImage = normalizedImages[0]?.url;
    const updatedAt = normalizeIsoTimestamp(remote.sourceUpdatedAtUtc);
    const extraMeta = {
      ...(normalizedImages.length > 0 ? { imagens: normalizedImages } : {}),
      ...(updatedAt ? { atualizadoEmUtc: updatedAt } : {}),
    };

    if (match) {
      return {
        ...match,
        ...availability,
        ...extraMeta,
        nome: remote.name || match.nome,
        descricaoCurta: text(remote.description) || match.descricaoCurta,
        unidadePadrao: text(remote.unitOfMeasure) || match.unidadePadrao,
        imagemTemporaria: remoteImage || match.imagemTemporaria,
      };
    }

    // Unmatched remote product - create compliant Product item
    const generatedSlug = remote.name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    return {
      ...availability,
      ...extraMeta,
      id: remote.productId,
      slug: generatedSlug || `produto-${remote.productId}`,
      nome: remote.name,
      nomeCientifico: "",
      descricaoCurta: text(remote.description) || "",
      beneficios: ["100% Fruta Natural", "Sem Conservantes"],
      tags: ["100% Natural", "Sem Conservantes"],
      unidadePadrao: text(remote.unitOfMeasure) || "Pacote 1kg (10x100g)",
      imagemTemporaria: remoteImage || "/images/products/mangaba.jpg",
    };
  });
}

/**
 * Returns catalog products and section metadata with graceful fallback to local dataset.
 */
export async function getCatalogWithMetadata(
  options: { siteSlug?: string; fetchFn?: typeof fetch; timeoutMs?: number; baseUrl?: string } = {}
): Promise<CatalogWithMetadata> {
  const baseUrl = options.baseUrl ?? getSysottoApiBaseUrl();
  if (!baseUrl) {
    return { products: PRODUCTS };
  }

  try {
    const catalogSection = await fetchPublicCatalog(
      options.siteSlug || getSiteSlug(),
      options.fetchFn,
      options.timeoutMs,
      baseUrl
    );

    if (!catalogSection) {
      return { products: PRODUCTS };
    }

    const metadata = extractCatalogMetadata(catalogSection);
    const products = Array.isArray(catalogSection.products) && catalogSection.products.length > 0
      ? mergeCatalogWithLocalProducts(catalogSection.products, PRODUCTS)
      : PRODUCTS;

    return {
      products,
      ...(metadata ? { metadata } : {}),
    };
  } catch {
    return { products: PRODUCTS };
  }
}

/**
 * Returns catalog products with graceful fallback to local dataset.
 * Returns local products immediately if NEXT_PUBLIC_SYSOTTO_API_URL is not set.
 */
export async function getCatalogProducts(
  options: { siteSlug?: string; fetchFn?: typeof fetch; timeoutMs?: number; baseUrl?: string } = {}
): Promise<Product[]> {
  return (await getCatalogWithMetadata(options)).products;
}

/**
 * Captures a public lead (Sysotto.Communication / SiteBuilder).
 * Fail-closed behavior: Returns success: false if the API is offline or unconfigured.
 */
export async function capturePublicLead(
  data: PublicLeadCaptureRequestDto,
  options: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    baseUrl?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<PublicLeadCaptureResponseDto> {
  const baseUrl = options.baseUrl ?? getSysottoApiBaseUrl();
  if (!baseUrl) {
    return { success: false, message: "Sysotto API não configurada" };
  }

  const siteSlug = data.siteSlug || getSiteSlug();
  const endpointUrl = `${baseUrl.replace(/\/+$/, "")}/api/v1/public/sites/${encodeURIComponent(siteSlug)}/leads`;
  const fetchFn = options.fetchFn || fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(endpointUrl, {
      method: "POST",
      headers: createPublicHeaders({
        ...options.headers,
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({ ...data, siteSlug }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { success: false, status: response.status, message: `Erro HTTP ${response.status}` };
    }

    const result = await response.json().catch(() => ({}));
    return { success: true, status: response.status, ...result };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    return { success: false, message };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Records a WhatsApp checkout order intent (Sysotto.Sales).
 * Fail-closed behavior: Returns success: false if the API is offline or unconfigured.
 */
export async function recordOrderIntent(
  data: WhatsAppOrderIntentDto,
  options: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    baseUrl?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<WhatsAppOrderIntentResponseDto> {
  const baseUrl = options.baseUrl ?? getSysottoApiBaseUrl();
  if (!baseUrl) {
    return { success: false, message: "Sysotto API não configurada" };
  }

  const siteSlug = data.siteSlug || getSiteSlug();
  const endpointUrl = `${baseUrl.replace(/\/+$/, "")}/api/v1/public/sites/${encodeURIComponent(siteSlug)}/orders/intent`;
  const fetchFn = options.fetchFn || fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(endpointUrl, {
      method: "POST",
      headers: createPublicHeaders({
        ...options.headers,
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({ ...data, siteSlug }),
      signal: controller.signal,
    });

    const result = await response.json().catch(() => null);
    const stockConflict = response.status === 409 || result?.code === "orders_intent.insufficient_stock";

    if (stockConflict || !response.ok || result?.success !== true) {
      return { success: false, stockConflict, message: `Erro HTTP ${response.status}` };
    }

    return { ...result, protocol: result.protocol ?? data.protocol };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    return { success: false, message };
  } finally {
    clearTimeout(timeoutId);
  }
}
