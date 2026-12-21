import { isIP } from "node:net";
import {
  MAX_PROOF_BYTES,
  PROOF_TYPES,
  canReportDeliveryFeedback,
  getDiscrepancyCategoryLabel,
  isDeliveryDiscrepancyCategory,
  type BuyerInvoice,
  type BuyerOrder,
  type BuyerOrderItem,
  type DeliveryDiscrepancyCategory,
  type DeliveryFeedbackKind,
} from "@/lib/buyer-orders";
import {
  BRAZILIAN_UFS,
  formatProfileAddress,
  type BuyerProfile,
  type BuyerProfileAddress,
  type BuyerProfileCompleteness,
  type BuyerProfileData,
} from "@/lib/buyer-profile";
import { PRIVATE_CACHE_HEADERS } from "@/lib/private-cache";
import { getSiteUrl } from "@/lib/site";
import { NextRequest, NextResponse } from "next/server";
import { addCartItem, cartTotals, validQuantity, type CartItem } from "@/lib/cart";
import { formatWhatsAppOrderMessage } from "@/lib/whatsapp";
import { getCachedPublicCatalog } from "@/server/catalog-cache";
import { capturePublicLead, getCatalogWithMetadata, getSiteSlug, recordOrderIntent } from "@/services/sysotto-api";
import type { WhatsAppOrderIntentDto } from "@/types/sysotto-contracts";
import type { OrderDeliveryAddress, OrderPickupDetails, RegionalPriceTable, StoreOrder, StoreSession } from "@/types/regional-pricing";

const cookieName = "rainha_buyer";
const refreshCookie = "rainha_buyer_rt";
const challengeCookie = "rainha_buyer_mfa";
const upstream = () => (process.env.SYSOTTO_API_UPSTREAM ?? "").replace(/\/+$/, "");
const sitePath = () => `/api/v1/public/sites/${encodeURIComponent(getSiteSlug())}`;

export function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_CACHE_HEADERS });
}

function clientIpHeader(request?: NextRequest): Record<string, string> {
  const forwarded = request?.headers.get("x-forwarded-for");
  if (!forwarded) return {};
  const candidate = forwarded.split(",").map((entry) => entry.trim()).filter(Boolean).at(-1);
  if (!candidate || isIP(candidate) === 0) return {};
  return { "X-Forwarded-For": candidate };
}

function sessionCookie(request: NextRequest, response: NextResponse, value: string, expiresAt: number, name = cookieName) {
  response.cookies.set(name, value, {
    httpOnly: true,
    sameSite: "strict",
    secure: request.nextUrl.protocol === "https:" || getSiteUrl().startsWith("https://"),
    path: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/sysotto-api/`,
    expires: new Date(expiresAt),
  });
  return response;
}

export async function clearSession(request: NextRequest, response = reply({ success: true })) {
  const refreshToken = request.cookies.get(refreshCookie)?.value;
  if (refreshToken && upstream()) {
    await sysotto("/api/v1/auth/logout", undefined, { refreshToken }, clientIpHeader(request)).catch(() => undefined);
  }
  sessionCookie(request, response, "", 0, challengeCookie);
  sessionCookie(request, response, "", 0, refreshCookie);
  return sessionCookie(request, response, "", 0);
}

async function sysotto(
  path: string,
  token?: string,
  body?: object,
  headers?: Record<string, string>,
  method?: "GET" | "POST" | "PUT" | "PATCH",
) {
  const multipart = body instanceof FormData;
  if (!upstream()) throw new Error("Sysotto API indisponível");
  return fetch(`${upstream()}${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      Accept: "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && !multipart && { "Content-Type": "application/json" }),
      ...headers,
    },
    body: multipart ? body : body && JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(body && path.startsWith(buyerOrdersPath) ? 18000 : 5000),
  });
}

function claims(token: string) {
  try {
    const data = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    const { email, exp } = data;
    const name = data.unique_name ?? data.name;
    const id = data.nameid ?? data.sub;
    if ([id, name, email].every((value) => typeof value === "string") && Number.isSafeInteger(exp) && exp * 1000 > Date.now()) {
      return { user: { id, name, email }, expiresAt: exp * 1000 };
    }
  } catch {
    // Malformed tokens cannot establish a session.
  }
  return null;
}

function priceTable(data: RegionalPriceTable): RegionalPriceTable {
  if (!/^[A-Z]{2}$/.test(data.state) || typeof data.stateName !== "string" || typeof data.effectiveDate !== "string" ||
      typeof data.includesRegionalFreight !== "boolean" || !data.prices || typeof data.prices !== "object" ||
      Array.isArray(data.prices)) throw new Error("Tabela inválida");
  const { state, stateName, effectiveDate, includesRegionalFreight } = data;
  const prices = Object.fromEntries(Object.entries(data.prices).filter(([, value]) =>
    typeof value === "number" && Number.isSafeInteger(Math.round(value * 100)) && value >= 0));
  const stock = data.stock && typeof data.stock === "object" && !Array.isArray(data.stock)
    ? Object.fromEntries(Object.entries(data.stock).filter(([, quantity]) => Number.isSafeInteger(quantity) && quantity >= 0))
    : undefined;
  return { state, stateName, effectiveDate, includesRegionalFreight, prices, stock };
}

async function verifyBuyer(token?: string, request?: NextRequest): Promise<StoreSession | null> {
  const identity = token && claims(token);
  if (!identity) return null;
  // Sysotto verifies the signature, active buyer role and tenant before resolving the registered UF.
  const response = await sysotto(`${sitePath()}/pricing`, token, undefined, clientIpHeader(request));
  if (response.status === 401 || Date.now() >= identity.expiresAt) return null;
  const data = await response.json().catch(() => null);
  if (response.status === 403 && data?.code === "pricing.address_required") {
    return { ...identity, status: "NO_ADDRESS", message: "Complete seu endereço de entrega no cadastro para consultar preços." };
  }
  if (response.status === 404 && data?.code === "pricing.unsupported_region") {
    return { ...identity, status: "UNSUPPORTED_REGION", message: "Tabela comercial indisponível para a UF cadastrada." };
  }
  if (response.status === 403) return null;
  if (!response.ok || !data) throw new Error("Precificação indisponível");
  return { ...identity, status: "ACTIVE", table: priceTable(data) };
}

function unauthorized() {
  return reply({ message: "Entre com uma conta de Comprador da Rainha das Polpas." }, 401);
}

export async function getSession(request: NextRequest) {
  const session = await verifyBuyer(request.cookies.get(cookieName)?.value, request);
  return session ? reply({ session }) : unauthorized();
}

export async function login(request: NextRequest) {
  const input = await request.json().catch(() => null);
  const username = typeof input?.email === "string" && input.email.trim().toLowerCase();
  if (!username || username.length > 254 || typeof input.password !== "string" || !input.password || input.password.length > 1024) {
    return reply({ message: "Informe o e-mail e a senha cadastrados." }, 400);
  }
  const response = await sysotto("/api/v1/auth/login", undefined, { username, password: input.password }, clientIpHeader(request));
  return createSession(request, response);
}

const BRAZILIAN_STATES = new Set<string>(BRAZILIAN_UFS);

function trimmedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return undefined;
  return trimmed;
}

function parseOptionalTextField(
  value: unknown,
  maxLength: number,
  label: string,
): { value: string; error?: string } {
  if (value === undefined || value === null) return { value: "" };
  if (typeof value !== "string") {
    return { value: "", error: `${label} inválido.` };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return { value: "", error: `${label} deve ter no máximo ${maxLength} caracteres.` };
  }
  return { value: trimmed };
}

function parseOptionalEmailField(
  value: unknown,
  maxLength: number,
  label: string,
): { value: string; error?: string } {
  const parsed = parseOptionalTextField(value, maxLength, label);
  if (parsed.error) return parsed;
  if (!parsed.value) return { value: "" };
  const normalized = parsed.value.toLowerCase();
  if (!normalized.includes("@")) {
    return { value: "", error: `Informe um ${label.toLowerCase()} válido.` };
  }
  return { value: normalized };
}

function parseOptionalPjAndBillingFields(
  input: Record<string, unknown>,
  personType: "PF" | "PJ",
) {
  const phoneSecondary = parseOptionalTextField(input.phoneSecondary, 30, "Telefone secundário");
  const responsiblePersonName = personType === "PJ"
    ? parseOptionalTextField(input.responsiblePersonName, 160, "Nome do responsável")
    : { value: "" };
  const responsiblePersonCpf = personType === "PJ"
    ? parseOptionalTextField(input.responsiblePersonCpf, 20, "CPF do responsável")
    : { value: "" };
  const responsiblePersonRole = personType === "PJ"
    ? parseOptionalTextField(input.responsiblePersonRole, 80, "Cargo do responsável")
    : { value: "" };
  const billingPreferredChannel = parseOptionalTextField(
    input.billingPreferredChannel,
    60,
    "Canal preferencial de cobrança",
  );
  const billingContactName = parseOptionalTextField(input.billingContactName, 160, "Contato financeiro");
  const billingContactPhone = parseOptionalTextField(input.billingContactPhone, 30, "Telefone financeiro");
  const billingContactEmail = parseOptionalEmailField(input.billingContactEmail, 254, "E-mail financeiro");

  const error =
    phoneSecondary.error ??
    responsiblePersonName.error ??
    responsiblePersonCpf.error ??
    responsiblePersonRole.error ??
    billingPreferredChannel.error ??
    billingContactName.error ??
    billingContactPhone.error ??
    billingContactEmail.error;

  return {
    error,
    phoneSecondary: phoneSecondary.value,
    responsiblePersonName: responsiblePersonName.value,
    responsiblePersonCpf: responsiblePersonCpf.value,
    responsiblePersonRole: responsiblePersonRole.value,
    billingPreferredChannel: billingPreferredChannel.value,
    billingContactName: billingContactName.value,
    billingContactPhone: billingContactPhone.value,
    billingContactEmail: billingContactEmail.value,
  };
}

export async function registerBuyer(request: NextRequest) {
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") {
    return reply({ message: "Confira os dados do cadastro e tente novamente." }, 400);
  }
  if (input.acceptTerms !== true) {
    return reply({ message: "É necessário aceitar os Termos de Uso e Política de Privacidade." }, 400);
  }

  const personType = input.personType === "PF" || input.personType === "PJ" ? input.personType : null;
  if (!personType) {
    return reply({ message: "Selecione Pessoa Física (PF) ou Pessoa Jurídica (PJ)." }, 400);
  }

  const email = trimmedString(input.email, 254)?.toLowerCase();
  const phonePrimary = trimmedString(input.phonePrimary, 30);
  const password = typeof input.password === "string" ? input.password : "";
  if (!email || !email.includes("@")) {
    return reply({ message: "Informe um e-mail válido." }, 400);
  }
  if (!phonePrimary) {
    return reply({ message: "Informe um telefone ou WhatsApp para contato." }, 400);
  }
  if (!password || password.length > 1024) {
    return reply({ message: "Informe uma senha válida." }, 400);
  }

  const addressInput = input.address && typeof input.address === "object" ? input.address : null;
  const zipCode = trimmedString(addressInput?.zipCode, 20);
  const street = trimmedString(addressInput?.street, 200);
  const number = trimmedString(addressInput?.number, 30);
  const complement = trimmedString(addressInput?.complement, 120) ?? null;
  const neighborhood = trimmedString(addressInput?.neighborhood, 120);
  const city = trimmedString(addressInput?.city, 120);
  const state = trimmedString(addressInput?.state, 2)?.toUpperCase();
  if (!zipCode || !street || !number || !neighborhood || !city || !state || !BRAZILIAN_STATES.has(state)) {
    return reply({ message: "Preencha o endereço completo de entrega com UF válida." }, 400);
  }

  const optionalFields = parseOptionalPjAndBillingFields(input as Record<string, unknown>, personType);
  if (optionalFields.error) {
    return reply({ message: optionalFields.error }, 400);
  }

  const payload = {
    personType,
    fullName: personType === "PF" ? trimmedString(input.fullName, 160) ?? null : null,
    cpf: personType === "PF" ? trimmedString(input.cpf, 20) ?? null : null,
    birthDate: personType === "PF" ? trimmedString(input.birthDate, 10) ?? null : null,
    cnpj: personType === "PJ" ? trimmedString(input.cnpj, 25) ?? null : null,
    corporateName: personType === "PJ" ? trimmedString(input.corporateName, 180) ?? null : null,
    tradeName: personType === "PJ" ? trimmedString(input.tradeName, 180) ?? null : null,
    stateRegistration: personType === "PJ" ? trimmedString(input.stateRegistration, 40) ?? null : null,
    stateRegistrationIsExempt: personType === "PJ" && Boolean(input.stateRegistrationIsExempt),
    responsiblePersonName: personType === "PJ" ? (optionalFields.responsiblePersonName || null) : null,
    responsiblePersonCpf: personType === "PJ" ? (optionalFields.responsiblePersonCpf || null) : null,
    responsiblePersonRole: personType === "PJ" ? (optionalFields.responsiblePersonRole || null) : null,
    email,
    phonePrimary,
    phoneSecondary: optionalFields.phoneSecondary || null,
    address: { zipCode, street, number, complement, neighborhood, city, state },
    billingPreferredChannel: optionalFields.billingPreferredChannel || null,
    billingContactName: optionalFields.billingContactName || null,
    billingContactPhone: optionalFields.billingContactPhone || null,
    billingContactEmail: optionalFields.billingContactEmail || null,
    password,
    acceptTerms: true,
  };

  if (personType === "PF" && (!payload.fullName || !payload.cpf)) {
    return reply({ message: "Informe o nome completo e o CPF." }, 400);
  }
  if (personType === "PJ" && (!payload.cnpj || !payload.corporateName || !payload.tradeName || (!payload.stateRegistrationIsExempt && !payload.stateRegistration))) {
    return reply({ message: "Informe CNPJ, Razão Social, Nome Fantasia e Inscrição Estadual (ou marque Isento)." }, 400);
  }

  // Public storefront endpoint: never forward X-Tenant-Id; Sysotto resolves tenant from site slug.
  const response = await sysotto(`${sitePath()}/buyers/register`, undefined, payload, clientIpHeader(request));
  const data = await response.json().catch(() => null);

  if (response.status === 201) {
    return reply({
      registered: true,
      message: typeof data?.message === "string" && data.message
        ? data.message
        : "Cadastro realizado com sucesso!",
    }, 201);
  }
  if (response.status === 200) {
    return reply({
      existing: true,
      message: typeof data?.message === "string" && data.message
        ? data.message
        : "Se já existir um cadastro com este e-mail, enviamos um link de ativação ou você pode usar 'Entrar'.",
    }, 200);
  }
  if (response.status === 409) {
    return reply({
      documentConflict: true,
      message: typeof data?.message === "string" && data.message
        ? data.message
        : "Já existe um cadastro com este CPF/CNPJ. Fale com nossa equipe pelo WhatsApp oficial para liberar seu acesso.",
    }, 409);
  }
  if (response.status === 400) {
    return reply({
      message: typeof data?.message === "string" && data.message
        ? data.message
        : "Confira os dados informados e tente novamente.",
    }, 400);
  }
  if (response.status === 429) {
    return reply({ message: "Muitas tentativas. Aguarde alguns instantes e tente novamente." }, 429);
  }
  return reply({
    message: typeof data?.message === "string" && data.message
      ? data.message
      : "Não foi possível concluir seu cadastro agora. Tente novamente mais tarde.",
  }, 503);
}

export async function verifyMfa(request: NextRequest) {
  const input = await request.json().catch(() => null);
  const mfaToken = request.cookies.get(challengeCookie)?.value;
  if (!mfaToken) return reply({ message: "A verificação expirou. Entre novamente." }, 410);
  if (typeof input?.code !== "string" || !/^\d{6}$/.test(input.code)) {
    return reply({ message: "Informe o código de seis dígitos." }, 400);
  }
  const response = await sysotto("/api/v1/auth/mfa/login", undefined, { code: input.code, mfaToken }, clientIpHeader(request));
  return createSession(request, response);
}

async function createSession(request: NextRequest, response: Response) {
  if (response.status === 429) return reply({ message: "Muitas tentativas. Tente novamente mais tarde." }, 429);
  if ([400, 401, 403].includes(response.status)) {
    return reply({ message: "Confira suas credenciais e tente novamente." }, 401);
  }
  if (!response.ok) throw new Error("Identity indisponível");
  const data = await response.json();
  if (data.mfaSetupRequired) {
    return reply({ message: "Configure a verificação em duas etapas no portal Sysotto antes de entrar na loja." }, 403);
  }
  if (data.mfaRequired && typeof data.mfaToken === "string") {
    return sessionCookie(request, reply({ mfaRequired: true }, 202), data.mfaToken, Date.now() + 300_000, challengeCookie);
  }
  const session = await verifyBuyer(data.accessToken, request);
  if (!session || Date.now() >= session.expiresAt) return unauthorized();
  const result = reply({ session });
  sessionCookie(request, result, "", 0, challengeCookie);
  if (typeof data.refreshToken === "string" && data.refreshToken) {
    sessionCookie(request, result, data.refreshToken, Date.now() + 14 * 24 * 60 * 60 * 1000, refreshCookie);
  } else {
    sessionCookie(request, result, "", 0, refreshCookie);
  }
  return sessionCookie(request, result, data.accessToken, session.expiresAt);
}

export async function publicCatalogWithVersion() {
  return getCachedPublicCatalog(async () => {
    const { products, metadata } = await getCatalogWithMetadata({ baseUrl: upstream() });
    return {
      products: products.map(({ availableQuantity, ...product }) => ({
        ...product,
        ...(typeof availableQuantity === "number" ? { inStock: availableQuantity > 0 } : {}),
      })),
      ...(metadata ? { metadata } : {}),
    };
  });
}

export async function publicCatalogWithMetadata() {
  return (await publicCatalogWithVersion()).payload;
}

export async function publicCatalog() {
  return (await publicCatalogWithMetadata()).products;
}

function parseOrderDeliveryAddress(value: unknown): OrderDeliveryAddress | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const zipCode = trimmedString(raw.zipCode, 10);
  const street = trimmedString(raw.street, 200);
  const number = trimmedString(raw.number, 20);
  const neighborhood = trimmedString(raw.neighborhood, 100);
  const city = trimmedString(raw.city, 100);
  const state = trimmedString(raw.state, 2)?.toUpperCase();
  if (!zipCode || !street || !number || !neighborhood || !city || !state || !BRAZILIAN_STATES.has(state)) {
    return null;
  }
  const complementField = parseOptionalTextField(raw.complement, 100, "Complemento");
  const labelField = parseOptionalTextField(raw.label, 60, "Identificação do local");
  if (complementField.error || labelField.error) return null;

  return {
    ...(labelField.value ? { label: labelField.value } : {}),
    zipCode,
    street,
    number,
    ...(complementField.value ? { complement: complementField.value } : {}),
    neighborhood,
    city,
    state,
  };
}

function parseOrderPickup(value: unknown): OrderPickupDetails | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const contactName = parseOptionalTextField(raw.contactName, 80, "Quem vai retirar");
  const contactPhone = parseOptionalTextField(raw.contactPhone, 30, "Telefone para retirada");
  const windowField = parseOptionalTextField(raw.window, 60, "Período de retirada");
  if (contactName.error || contactPhone.error || windowField.error) return null;
  if (!contactName.value && !contactPhone.value && !windowField.value) return undefined;
  return {
    ...(contactName.value ? { contactName: contactName.value } : {}),
    ...(contactPhone.value ? { contactPhone: contactPhone.value } : {}),
    ...(windowField.value ? { window: windowField.value } : {}),
  };
}

function resolveOrderLocation(order: StoreOrder): string | undefined {
  if (order.deliveryMode !== "Entrega") return undefined;
  const addressText = formatProfileAddress(order.deliveryAddress);
  const reference = order.location?.trim();
  if (addressText && reference) return `${addressText} — Ref.: ${reference}`;
  return addressText || reference || undefined;
}

function buildOrderNotes(order: StoreOrder, customerName: string): string {
  const lines: string[] = [
    `Nome para o pedido: ${customerName}`,
    `Modalidade: ${order.deliveryMode}`,
  ];
  if (order.deliveryMode === "Entrega") {
    if (order.deliveryAddress?.label) lines.push(`Destino: ${order.deliveryAddress.label}`);
    if (order.location?.trim()) lines.push(`Referência: ${order.location.trim()}`);
  } else if (order.pickup) {
    if (order.pickup.contactName?.trim()) lines.push(`Retirada por: ${order.pickup.contactName.trim()}`);
    if (order.pickup.contactPhone?.trim()) lines.push(`Telefone para retirada: ${order.pickup.contactPhone.trim()}`);
    if (order.pickup.window?.trim()) lines.push(`Período de retirada: ${order.pickup.window.trim()}`);
  }
  if (order.notes?.trim()) lines.push(order.notes.trim());
  return lines.join("\n").slice(0, 1000);
}

function parseOrder(value: Partial<StoreOrder> | null): StoreOrder | null {
  if (!value || typeof value.protocol !== "string" || !/^#RP-\d{4}$/.test(value.protocol) ||
      (value.deliveryMode !== "Entrega" && value.deliveryMode !== "Retirada") ||
      (value.customerName !== undefined && (typeof value.customerName !== "string" || value.customerName.length > 80)) ||
      (value.location !== undefined && (typeof value.location !== "string" || value.location.length > 120)) ||
      (value.notes !== undefined && (typeof value.notes !== "string" || value.notes.length > 300)) ||
      !Array.isArray(value.items) || !value.items.length || value.items.length > 100 ||
      value.items.some((line) => !line || typeof line.productId !== "string" || line.productId.length > 128 || !validQuantity(line.quantity)) ||
      new Set(value.items.map(({ productId }) => productId)).size !== value.items.length) return null;

  const parsedAddress = parseOrderDeliveryAddress(value.deliveryAddress);
  if (parsedAddress === null) return null;
  const parsedPickup = parseOrderPickup(value.pickup);
  if (parsedPickup === null) return null;

  return {
    ...value,
    deliveryAddress: value.deliveryMode === "Entrega" ? parsedAddress : undefined,
    pickup: value.deliveryMode === "Retirada" ? parsedPickup : undefined,
  } as StoreOrder;
}

function buildOrderIntentDto(
  order: StoreOrder,
  items: CartItem[],
  productBySysottoId: Map<string | undefined, { id?: string; sysottoProductId?: string }>,
  totals: ReturnType<typeof cartTotals>,
  customerName: string,
  location?: string,
): WhatsAppOrderIntentDto {
  const sysottoIdByLocalId = new Map<string, string>();
  for (const [sysottoId, product] of productBySysottoId.entries()) {
    if (sysottoId && product.id && product.sysottoProductId) {
      sysottoIdByLocalId.set(product.id, sysottoId);
    }
  }
  return {
    siteSlug: getSiteSlug(),
    protocol: order.protocol,
    customerName,
    deliveryMode: order.deliveryMode,
    ...(location ? { location } : {}),
    paymentMethod: "PIX",
    ...(order.notes ? { notes: order.notes } : {}),
    items: items.map((item) => ({
      productId: sysottoIdByLocalId.get(item.productId) ?? item.productId,
      productName: item.name,
      quantity: item.quantity,
      unit: item.unit,
      ...(item.unitPrice !== undefined ? { unitPrice: item.unitPrice } : {}),
      ...(item.subtotal !== undefined ? { subtotal: item.subtotal } : {}),
    })),
    totalItems: totals.totalItems,
    ...(totals.estimatedTotal !== undefined ? { estimatedTotal: totals.estimatedTotal } : {}),
    hasUnpricedItems: totals.hasUnpricedItems,
    createdAtUtc: new Date().toISOString(),
  };
}

function dispatchOrderIntent(dto: WhatsAppOrderIntentDto, headers: Record<string, string>) {
  void recordOrderIntent(dto, { baseUrl: upstream(), headers }).catch(() => undefined);
}

export async function recordStoreOrderIntent(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  const order = parseOrder(await request.json().catch(() => null));
  if (!order) return reply({ message: "Confira os dados do pedido." }, 400);

  const [products, session] = await Promise.all([publicCatalog(), verifyBuyer(token, request)]);
  if (!session) return unauthorized();

  const productById = new Map(products.map((product) => [product.sysottoProductId, product]));
  const prices = session.status === "ACTIVE" ? session.table.prices : undefined;
  let items: CartItem[] = [];
  for (const { productId, quantity } of order.items) {
    const product = productById.get(productId);
    if (!product) continue;
    const price = prices && Object.hasOwn(prices, productId) ? prices[productId] : undefined;
    items = addCartItem(items, product, quantity, price);
  }
  if (items.length === 0) {
    return reply({ message: "Confira os dados do pedido." }, 400);
  }

  const totals = cartTotals(items);
  const customerName = order.customerName?.trim() || session.user.name;
  const location = resolveOrderLocation(order);
  dispatchOrderIntent(
    buildOrderIntentDto(order, items, productById, totals, customerName, location),
    clientIpHeader(request),
  );
  return reply({ accepted: true, protocol: order.protocol }, 202);
}

export async function summarize(request: NextRequest, submit: boolean) {
  const token = request.cookies.get(cookieName)?.value;
  const order = parseOrder(await request.json().catch(() => null));
  if (!order) return reply({ message: "Confira os dados do pedido." }, 400);
  if (submit) return checkout(request, token, order);
  const [products, session] = await Promise.all([publicCatalog(), verifyBuyer(token, request)]);
  if (!session) return unauthorized();
  if (session.status !== "ACTIVE") return reply({ session, message: session.message }, 422);
  const { table } = session;
  const { stock } = table;
  const productById = new Map(products.map((product) => [product.sysottoProductId, product]));
  let items: CartItem[] = [];
  for (const { productId, quantity } of order.items) {
    const product = productById.get(productId);
    if (!product || !stock || !Object.hasOwn(stock, productId) || quantity > stock[productId]) {
      return reply({ session, stockConflict: true, message: "O estoque mudou. Confira os itens do carrinho." }, 409);
    }
    const price = Object.hasOwn(table.prices, productId) ? table.prices[productId] : undefined;
    items = addCartItem(items, product, quantity, price);
  }
  const totals = cartTotals(items);
  if (totals.hasUnpricedItems) return reply({ session, message: "Há itens sem preço na tabela da sua UF." }, 422);

  const customerName = order.customerName?.trim() || session.user.name;
  const location = resolveOrderLocation(order);
  if (Date.now() >= session.expiresAt) return unauthorized();
  const message = formatWhatsAppOrderMessage({
    items, ...totals, protocol: order.protocol, regionalTable: table,
    name: customerName, location,
    deliveryAddressLabel: order.deliveryMode === "Entrega" ? order.deliveryAddress?.label : undefined,
    pickup: order.deliveryMode === "Retirada" ? order.pickup : undefined,
    deliveryMode: order.deliveryMode,
    paymentMethod: "PIX",
    notes: order.notes,
  });
  dispatchOrderIntent(
    buildOrderIntentDto(order, items, productById, totals, customerName, location),
    clientIpHeader(request),
  );
  return reply({ session, message });
}

const buyerOrdersPath = "/api/v1.0/client/pedidos";
const buyerProfilePath = "/api/v1.0/client/profile/me";
const pixPath = "/api/v1/rainha/pix";
const guid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isoDateOnly = /^\d{4}-\d{2}-\d{2}$/;

function optionalProfileString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeBuyerProfileAddress(raw: unknown): BuyerProfileAddress | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const state = optionalProfileString(record.state)?.toUpperCase() ?? null;
  return {
    zipCode: optionalProfileString(record.zipCode),
    street: optionalProfileString(record.street),
    number: optionalProfileString(record.number),
    complement: optionalProfileString(record.complement),
    neighborhood: optionalProfileString(record.neighborhood),
    city: optionalProfileString(record.city),
    state,
    country: optionalProfileString(record.country)?.toUpperCase() ?? null,
  };
}

function normalizeBuyerProfileData(raw: unknown): BuyerProfileData {
  const envelope = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  const data = envelope?.data && typeof envelope.data === "object"
    ? envelope.data as Record<string, unknown>
    : envelope;
  const rawProfile = data?.profile && typeof data.profile === "object" && !Array.isArray(data.profile)
    ? data.profile as Record<string, unknown>
    : {};
  const rawCompleteness = data?.completeness && typeof data.completeness === "object" && !Array.isArray(data.completeness)
    ? data.completeness as Record<string, unknown>
    : {};

  const rawPersonType = typeof rawProfile.personType === "string"
    ? rawProfile.personType.trim().toUpperCase()
    : "";
  const personType: BuyerProfile["personType"] = rawPersonType === "PF" || rawPersonType === "PJ"
    ? rawPersonType
    : "";

  const profile: BuyerProfile = {
    personType,
    fullNameOrTradeName: optionalProfileString(rawProfile.fullNameOrTradeName),
    emailPrincipal: optionalProfileString(rawProfile.emailPrincipal),
    phonePrimary: optionalProfileString(rawProfile.phonePrimary),
    phoneSecondary: optionalProfileString(rawProfile.phoneSecondary),
    cpf: optionalProfileString(rawProfile.cpf),
    birthDate: optionalProfileString(rawProfile.birthDate),
    cnpj: optionalProfileString(rawProfile.cnpj),
    corporateName: optionalProfileString(rawProfile.corporateName),
    tradeName: optionalProfileString(rawProfile.tradeName),
    stateRegistration: optionalProfileString(rawProfile.stateRegistration),
    stateRegistrationIsExempt: typeof rawProfile.stateRegistrationIsExempt === "boolean"
      ? rawProfile.stateRegistrationIsExempt
      : null,
    responsiblePersonName: optionalProfileString(rawProfile.responsiblePersonName),
    responsiblePersonCpf: optionalProfileString(rawProfile.responsiblePersonCpf),
    responsiblePersonRole: optionalProfileString(rawProfile.responsiblePersonRole),
    address: normalizeBuyerProfileAddress(rawProfile.address),
    billingPreferredChannel: optionalProfileString(rawProfile.billingPreferredChannel),
    billingContactName: optionalProfileString(rawProfile.billingContactName),
    billingContactPhone: optionalProfileString(rawProfile.billingContactPhone),
    billingContactEmail: optionalProfileString(rawProfile.billingContactEmail),
    legalTermsAcceptedAt: optionalProfileString(rawProfile.legalTermsAcceptedAt),
    termsVersion: optionalProfileString(rawProfile.termsVersion),
    updatedAt: optionalProfileString(rawProfile.updatedAt),
  };

  const pendingFields = Array.isArray(rawCompleteness.pendingFields)
    ? rawCompleteness.pendingFields.filter((field): field is string => typeof field === "string" && field.trim().length > 0)
    : [];
  const completeness: BuyerProfileCompleteness = {
    isComplete: Boolean(rawCompleteness.isComplete),
    status: typeof rawCompleteness.status === "string" && rawCompleteness.status.trim()
      ? rawCompleteness.status.trim()
      : rawCompleteness.isComplete ? "COMPLETE" : "PARTIAL",
    pendingFields,
  };

  return { profile, completeness };
}

export async function getBuyerProfile(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  if (!token || !await verifyBuyer(token, request)) return unauthorized();

  const response = await sysotto(buyerProfilePath, token, undefined, clientIpHeader(request));
  if (response.status === 401) return unauthorized();
  if (!response.ok) {
    return reply(
      { message: "Não foi possível consultar seus dados cadastrais. Tente novamente." },
      response.status < 500 ? response.status : 502,
    );
  }
  const payload = await response.json().catch(() => null);
  return reply(normalizeBuyerProfileData(payload));
}

export async function updateBuyerProfile(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  const session = await verifyBuyer(token, request);
  if (!token || !session) return unauthorized();

  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return reply({ message: "Confira os dados informados e tente novamente." }, 400);
  }

  const rawPersonType = typeof input.personType === "string" ? input.personType.trim().toUpperCase() : "";
  const personType = rawPersonType === "PF" || rawPersonType === "PJ" ? rawPersonType : null;
  if (!personType) {
    return reply({ message: "Selecione Pessoa Física (PF) ou Pessoa Jurídica (PJ)." }, 400);
  }

  const emailPrincipal = trimmedString(input.emailPrincipal, 254)?.toLowerCase();
  if (!emailPrincipal || !emailPrincipal.includes("@")) {
    return reply({ message: "Informe um e-mail principal válido." }, 400);
  }

  const phonePrimary = trimmedString(input.phonePrimary, 30);
  if (!phonePrimary) {
    return reply({ message: "Informe um telefone ou WhatsApp para contato." }, 400);
  }

  const optionalFields = parseOptionalPjAndBillingFields(input as Record<string, unknown>, personType);
  if (optionalFields.error) {
    return reply({ message: optionalFields.error }, 400);
  }
  const phoneSecondary = optionalFields.phoneSecondary;

  const addressInput = input.address && typeof input.address === "object" && !Array.isArray(input.address)
    ? input.address as Record<string, unknown>
    : null;
  const zipCode = trimmedString(addressInput?.zipCode, 20);
  const street = trimmedString(addressInput?.street, 200);
  const number = trimmedString(addressInput?.number, 30);
  if (addressInput?.complement !== undefined && addressInput.complement !== null && typeof addressInput.complement !== "string") {
    return reply({ message: "Complemento de endereço inválido." }, 400);
  }
  if (typeof addressInput?.complement === "string" && addressInput.complement.trim().length > 120) {
    return reply({ message: "Complemento de endereço deve ter no máximo 120 caracteres." }, 400);
  }
  const complement = typeof addressInput?.complement === "string" ? addressInput.complement.trim() : "";
  const neighborhood = trimmedString(addressInput?.neighborhood, 120);
  const city = trimmedString(addressInput?.city, 120);
  const state = trimmedString(addressInput?.state, 2)?.toUpperCase();
  if (!zipCode || !street || !number || !neighborhood || !city || !state || !BRAZILIAN_STATES.has(state)) {
    return reply({ message: "Preencha o endereço completo de entrega com UF válida." }, 400);
  }

  if (session.status === "ACTIVE" && state !== session.table.state) {
    return reply({
      message: "Para alterar a UF de entrega (e a tabela comercial regional), solicite o ajuste pelo WhatsApp oficial.",
    }, 422);
  }

  let fullNameOrTradeName: string;
  let cpf: string | null = null;
  let birthDate: string | null = null;
  let cnpj: string | null = null;
  let corporateName: string | null = null;
  let tradeName: string | null = null;
  let stateRegistration: string | null = null;
  let stateRegistrationIsExempt: boolean | null = null;

  if (personType === "PF") {
    const validName = trimmedString(input.fullNameOrTradeName, 160);
    const validCpf = trimmedString(input.cpf, 20);
    if (!validName || !validCpf) {
      return reply({ message: "Informe o nome completo e o CPF." }, 400);
    }
    fullNameOrTradeName = validName;
    cpf = validCpf;

    if (input.birthDate !== undefined && input.birthDate !== null && input.birthDate !== "") {
      if (typeof input.birthDate !== "string" || !isoDateOnly.test(input.birthDate.trim())) {
        return reply({ message: "Informe uma data de nascimento válida (AAAA-MM-DD)." }, 400);
      }
      birthDate = input.birthDate.trim();
    }
  } else {
    const validCnpj = trimmedString(input.cnpj, 25);
    const validCorporateName = trimmedString(input.corporateName, 180);
    const validTradeName = trimmedString(input.tradeName, 180);
    stateRegistrationIsExempt = Boolean(input.stateRegistrationIsExempt);
    const validIe = stateRegistrationIsExempt ? "" : (trimmedString(input.stateRegistration, 40) ?? "");

    if (!validCnpj || !validCorporateName || !validTradeName || (!stateRegistrationIsExempt && !validIe)) {
      return reply({
        message: "Informe CNPJ, Razão Social, Nome Fantasia e Inscrição Estadual (ou marque Isento).",
      }, 400);
    }

    cnpj = validCnpj;
    corporateName = validCorporateName;
    tradeName = validTradeName;
    stateRegistration = validIe;
    fullNameOrTradeName = validTradeName || validCorporateName;
  }

  // Note: Sysotto UpsertProfileAsync uses null-coalescing for strings, so cleared optional text fields send "".
  // Exception: birthDate is DateOnly? in C# and must be null when empty.
  const payload: Record<string, unknown> = {
    personType,
    fullNameOrTradeName,
    emailPrincipal,
    phonePrimary,
    phoneSecondary,
    cpf,
    birthDate,
    cnpj,
    corporateName,
    tradeName,
    stateRegistration,
    stateRegistrationIsExempt,
    responsiblePersonName: personType === "PJ" ? optionalFields.responsiblePersonName : "",
    responsiblePersonCpf: personType === "PJ" && optionalFields.responsiblePersonCpf
      ? optionalFields.responsiblePersonCpf
      : null,
    responsiblePersonRole: personType === "PJ" ? optionalFields.responsiblePersonRole : "",
    address: {
      zipCode,
      street,
      number,
      complement,
      neighborhood,
      city,
      state,
      country: "BR",
    },
    billingPreferredChannel: optionalFields.billingPreferredChannel,
    billingContactName: optionalFields.billingContactName,
    billingContactPhone: optionalFields.billingContactPhone,
    billingContactEmail: optionalFields.billingContactEmail,
    ...(input.acceptTerms === true ? { acceptTerms: true } : {}),
  };

  const response = await sysotto(buyerProfilePath, token, payload, clientIpHeader(request), "PUT");
  if (response.status === 401) return unauthorized();
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    const message = typeof errorData?.error?.message === "string" && errorData.error.message
      ? errorData.error.message
      : typeof errorData?.message === "string" && errorData.message
        ? errorData.message
        : "Não foi possível salvar seus dados cadastrais. Confira as informações e tente novamente.";
    return reply({ message }, response.status < 500 ? response.status : 502);
  }

  const data = normalizeBuyerProfileData(await response.json().catch(() => null));
  const refreshedSession = await verifyBuyer(token, request).catch(() => null);
  return reply({ ...data, ...(refreshedSession ? { session: refreshedSession } : {}) });
}

// Matches the protocol used by RainhaPixDelivery when the invoice is opened.
function orderProtocol(orderId: string) {
  return `#RP-${orderId.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}

async function checkout(request: NextRequest, token: string | undefined, order: StoreOrder) {
  const session = await verifyBuyer(token, request);
  if (!session || !token || order.buyerId !== session.user.id) return unauthorized();
  if (session.status !== "ACTIVE") return reply({ session, message: session.message }, 422);
  if (!order.checkoutKey || !guid.test(order.checkoutKey) || order.items.some(({ productId }) => !guid.test(productId))) {
    return reply({ session, message: "Confira os dados do pedido." }, 400);
  }

  const forwardedHeaders = clientIpHeader(request);
  const profileResponse = await sysotto(buyerProfilePath, token, undefined, forwardedHeaders);
  if (profileResponse.status === 401) return unauthorized();
  const profile = (await profileResponse.json().catch(() => null))?.data;
  if (!profileResponse.ok) {
    return reply({ session, message: "Não foi possível consultar seu cadastro. Tente novamente." }, 502);
  }
  const profileAddress = profile?.profile?.address;
  if (!profile?.completeness?.isComplete || typeof profileAddress?.state !== "string" ||
      profileAddress.state.trim().toUpperCase() !== session.table.state) {
    return reply({ session, message: "Confira o endereço e os dados do seu cadastro antes de finalizar." }, 422);
  }

  let normalizedAddress: Record<string, unknown>;
  if (order.deliveryMode === "Entrega" && order.deliveryAddress) {
    if (order.deliveryAddress.state !== session.table.state) {
      return reply({
        session,
        message: "O endereço de entrega precisa estar na mesma UF da sua tabela comercial ativa.",
      }, 422);
    }
    normalizedAddress = {
      zipCode: order.deliveryAddress.zipCode,
      street: order.deliveryAddress.street,
      number: order.deliveryAddress.number,
      complement: order.deliveryAddress.complement ?? null,
      neighborhood: order.deliveryAddress.neighborhood,
      city: order.deliveryAddress.city,
      state: order.deliveryAddress.state,
      country: "BR",
    };
  } else {
    const normalizedCountry = typeof profileAddress.country === "string" && /^[A-Za-z]{2}$/.test(profileAddress.country.trim())
      ? profileAddress.country.trim().toUpperCase()
      : "BR";
    normalizedAddress = { ...profileAddress, country: normalizedCountry };
  }

  const customerName = order.customerName?.trim() || session.user.name;
  const notes = buildOrderNotes(order, customerName);

  const created = await sysotto(buyerOrdersPath, token, {
    items: order.items,
    deliveryAddress: normalizedAddress,
    notes,
  }, { ...forwardedHeaders, "Idempotency-Key": order.checkoutKey });
  const creation = await created.json().catch(() => null);
  if (!created.ok) return checkoutFailure(created.status, creation?.error?.code, session);
  const orderId = creation?.data?.orderId;
  if (typeof orderId !== "string" || !guid.test(orderId)) throw new Error("Pedido inválido");

  // Regional prices already include applicable regional freight.
  const confirmed = await sysotto(`${buyerOrdersPath}/${orderId}/confirmar`, token, { shippingCost: 0 }, forwardedHeaders);
  const confirmation = await confirmed.json().catch(() => null);
  if (!confirmed.ok) return checkoutFailure(confirmed.status, confirmation?.error?.code, session);
  if (confirmation?.data?.order?.orderId !== orderId) throw new Error("Confirmação inválida");

  const protocol = orderProtocol(orderId);
  return reply({ session, protocol, message: `Olá! Gostaria de falar sobre o pedido ${protocol} da Rainha das Polpas.` });
}

function checkoutFailure(status: number, code: unknown, session: StoreSession) {
  if (status === 401) return unauthorized();
  if (code === "ORDER_STOCK_UNAVAILABLE") {
    return reply({ session, stockConflict: true, message: "O estoque mudou. Confira os itens do carrinho." }, 409);
  }
  if (code === "PROFILE_INCOMPLETE") {
    return reply({ session, message: "Complete seu cadastro antes de finalizar o pedido." }, 422);
  }
  if (code === "ORDER_REQUEST_INVALID") {
    return reply({ session, message: "Confira o endereço e os dados do seu cadastro antes de finalizar." }, 422);
  }
  return reply({ session, message: "Não foi possível confirmar o pedido. Confira Meus Pedidos ou tente novamente com os mesmos dados." }, 502);
}

function parseOrderDate(raw: Record<string, unknown>): string | undefined {
  const candidate = raw.createdAt ?? raw.createdAtUtc ?? raw.orderDate;
  if (typeof candidate !== "string") return undefined;
  const trimmed = candidate.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return undefined;
  return trimmed;
}

function parseOrderItems(rawItems: unknown): BuyerOrderItem[] | undefined {
  if (!Array.isArray(rawItems)) return undefined;
  const items: BuyerOrderItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const rawQty = item.quantity;
    if (typeof rawQty !== "number" || !Number.isInteger(rawQty) || rawQty < 1) continue;

    const rawProductId = item.productId ?? item.skuId;
    const rawProductName = item.productName ?? item.name ?? item.description;
    const productId = typeof rawProductId === "string" && rawProductId.trim() ? rawProductId.trim() : undefined;
    const productName = typeof rawProductName === "string" && rawProductName.trim() ? rawProductName.trim() : undefined;

    const rawUnitPrice = item.unitPrice ?? item.price;
    const unitPrice = typeof rawUnitPrice === "number" && Number.isFinite(rawUnitPrice) && rawUnitPrice >= 0
      ? rawUnitPrice
      : undefined;

    const rawSubtotal = item.subtotal ?? item.lineTotal ?? item.total;
    const subtotal = typeof rawSubtotal === "number" && Number.isFinite(rawSubtotal) && rawSubtotal >= 0
      ? rawSubtotal
      : unitPrice !== undefined
        ? (Math.round(unitPrice * 100) * rawQty) / 100
        : undefined;

    items.push({
      ...(productId !== undefined ? { productId } : {}),
      ...(productName !== undefined ? { productName } : {}),
      quantity: rawQty,
      ...(unitPrice !== undefined ? { unitPrice } : {}),
      ...(subtotal !== undefined ? { subtotal } : {}),
    });
  }
  return items;
}

function parseOrderNotes(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.notes !== "string") return undefined;
  const trimmed = raw.notes.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, 1000);
}

function normalizeBuyerOrder(raw: Record<string, unknown>, fallbackOrderId?: string): BuyerOrder {
  const orderId = typeof raw.orderId === "string" ? raw.orderId : fallbackOrderId;
  const { status, total } = raw;
  if (typeof orderId !== "string" || !guid.test(orderId) || typeof status !== "string" || typeof total !== "number" || !Number.isFinite(total)) {
    throw new Error("Pedido inválido");
  }
  const createdAt = parseOrderDate(raw);
  const items = parseOrderItems(raw.items);
  const notes = parseOrderNotes(raw);
  return {
    orderId,
    status,
    total,
    protocol: orderProtocol(orderId),
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(items !== undefined ? { items } : {}),
    ...(notes !== undefined ? { notes } : {}),
  };
}

export async function listBuyerOrders(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  if (!token || !await verifyBuyer(token, request)) return unauthorized();
  const page = Number(request.nextUrl.searchParams.get("page") ?? "1");
  if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) return reply({}, 400);

  const forwardedHeaders = clientIpHeader(request);
  const response = await sysotto(`${buyerOrdersPath}?page=${page}&pageSize=10`, token, undefined, forwardedHeaders);
  if (response.status === 401) return unauthorized();
  if (!response.ok) throw new Error("Pedidos indisponíveis");
  const { data } = await response.json();
  const orders: BuyerOrder[] = await Promise.all(data.items.map(async (order: Record<string, unknown>) => {
    const result = normalizeBuyerOrder(order);
    if (result.status !== "Entregue" || result.total <= 0) return result;
    try {
      const response = await sysotto(`${pixPath}/${result.orderId}`, token, undefined, forwardedHeaders);
      if (!response.ok) return { ...result, invoiceUnavailable: true };
      const { id, protocol, status, pixKey, balance, hasProof }: BuyerInvoice = await response.json();
      if (typeof id !== "string" || typeof protocol !== "string" || typeof pixKey !== "string" ||
          !Number.isFinite(balance) || typeof status !== "string" || typeof hasProof !== "boolean") {
        throw new Error("Cobrança inválida");
      }
      return { ...result, protocol, invoice: { id, protocol, status, pixKey, balance, hasProof } };
    } catch {
      return { ...result, invoiceUnavailable: true };
    }
  }));
  return reply({ orders, totalPages: data.totalPages });
}

export async function getBuyerOrderDetail(request: NextRequest, orderId: string) {
  if (!guid.test(orderId)) return reply({}, 404);
  const token = request.cookies.get(cookieName)?.value;
  if (!token || !await verifyBuyer(token, request)) return unauthorized();

  const response = await sysotto(`${buyerOrdersPath}/${orderId}`, token, undefined, clientIpHeader(request));
  if (response.status === 401) return unauthorized();
  if (response.status === 404) return reply({ message: "Pedido não encontrado." }, 404);
  if (!response.ok) {
    return reply(
      { message: "Não foi possível carregar os detalhes do pedido." },
      response.status < 500 ? response.status : 502,
    );
  }
  const payload = await response.json().catch(() => null);
  const record = payload?.data?.order ?? payload?.data ?? payload;
  if (!record || typeof record !== "object") throw new Error("Pedido inválido");
  const order = normalizeBuyerOrder(record as Record<string, unknown>, orderId);
  return reply({ order });
}

export async function cancelBuyerOrder(request: NextRequest, orderId: string) {
  if (!guid.test(orderId)) return reply({}, 404);
  const token = request.cookies.get(cookieName)?.value;
  if (!token || !await verifyBuyer(token, request)) return unauthorized();

  const input = await request.json().catch(() => null);
  if (input !== null && typeof input !== "object") {
    return reply({ message: "Confira os dados informados." }, 400);
  }
  if (input?.reason !== undefined && typeof input.reason !== "string") {
    return reply({ message: "Motivo de cancelamento inválido." }, 400);
  }
  const reason = trimmedString(input?.reason, 300);

  const response = await sysotto(
    `${buyerOrdersPath}/${orderId}/cancelar`,
    token,
    reason ? { reason } : {},
    clientIpHeader(request),
  );
  if (response.status === 401) return unauthorized();
  if (response.status === 404) return reply({ message: "Pedido não encontrado." }, 404);
  if (response.status === 409 || response.status === 422) {
    const data = await response.json().catch(() => null);
    const code = data?.error?.code ?? data?.code;
    if (code === "ORDER_ALREADY_CANCELLED") {
      return reply({ cannotCancel: true, message: "Este pedido já foi cancelado." }, response.status);
    }
    return reply({
      cannotCancel: true,
      message: "Este pedido não pode mais ser cancelado porque já avançou na operação. Fale com nossa equipe pelo WhatsApp.",
    }, response.status);
  }
  if (response.status === 400) {
    return reply({ message: "Não foi possível cancelar o pedido. Confira os dados e tente novamente." }, 400);
  }
  if (!response.ok) {
    return reply(
      { message: "Não foi possível cancelar o pedido no momento. Tente novamente ou fale pelo WhatsApp." },
      response.status < 500 ? response.status : 502,
    );
  }
  return reply({ success: true, orderId, status: "Cancelado" });
}

export async function submitBuyerDeliveryFeedback(request: NextRequest, orderId: string) {
  if (!guid.test(orderId)) return reply({}, 404);
  const token = request.cookies.get(cookieName)?.value;
  const session = token ? await verifyBuyer(token, request) : null;
  if (!token || !session) return unauthorized();

  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return reply({ message: "Confira os dados informados." }, 400);
  }

  const rawKind = (input as Record<string, unknown>).kind;
  if (rawKind !== "confirmed" && rawKind !== "discrepancy") {
    return reply({ message: "Informe se deseja confirmar o recebimento ou registrar uma divergência." }, 400);
  }
  const kind: DeliveryFeedbackKind = rawKind;

  let category: DeliveryDiscrepancyCategory | undefined;
  let affectedItems: string | undefined;
  let notes: string | undefined;

  if (kind === "discrepancy") {
    const rawCategory = (input as Record<string, unknown>).category;
    if (!isDeliveryDiscrepancyCategory(rawCategory)) {
      return reply({ message: "Selecione o tipo de divergência." }, 400);
    }
    category = rawCategory;

    const rawAffected = (input as Record<string, unknown>).affectedItems;
    if (rawAffected !== undefined && rawAffected !== null) {
      if (typeof rawAffected !== "string" || rawAffected.trim().length > 240) {
        return reply({ message: "Informe os itens afetados com até 240 caracteres." }, 400);
      }
      affectedItems = rawAffected.trim() || undefined;
    }

    const rawNotes = (input as Record<string, unknown>).notes;
    if (typeof rawNotes !== "string" || rawNotes.trim().length < 5 || rawNotes.trim().length > 500) {
      return reply({ message: "Descreva brevemente o ocorrido (entre 5 e 500 caracteres)." }, 400);
    }
    notes = rawNotes.trim();
  } else {
    const rawNotes = (input as Record<string, unknown>).notes;
    if (rawNotes !== undefined && rawNotes !== null) {
      if (typeof rawNotes !== "string" || rawNotes.trim().length > 500) {
        return reply({ message: "Observação deve ter no máximo 500 caracteres." }, 400);
      }
      notes = rawNotes.trim() || undefined;
    }
  }

  const forwardedHeaders = clientIpHeader(request);
  const orderResponse = await sysotto(`${buyerOrdersPath}/${orderId}`, token, undefined, forwardedHeaders);
  if (orderResponse.status === 401) return unauthorized();
  if (orderResponse.status === 404) return reply({ message: "Pedido não encontrado." }, 404);
  if (!orderResponse.ok) {
    return reply(
      { message: "Não foi possível consultar este pedido no momento." },
      orderResponse.status < 500 ? orderResponse.status : 502,
    );
  }

  const orderPayload = await orderResponse.json().catch(() => null);
  const record = orderPayload?.data?.order ?? orderPayload?.data ?? orderPayload;
  if (!record || typeof record !== "object") throw new Error("Pedido inválido");
  const order = normalizeBuyerOrder(record as Record<string, unknown>, orderId);

  if (!canReportDeliveryFeedback(order)) {
    return reply(
      { message: "A confirmação de recebimento ou registro de divergência fica disponível após a entrega do pedido." },
      409,
    );
  }

  const recordedAtUtc = new Date().toISOString();
  const categoryLabel = category ? getDiscrepancyCategoryLabel(category) : undefined;
  const successMessage = kind === "confirmed"
    ? "Recebimento confirmado com sucesso. Obrigado pelo retorno!"
    : "Divergência registrada! Nossa equipe vai analisar e retornar o quanto antes.";

  const nativePath = kind === "confirmed"
    ? `${buyerOrdersPath}/${orderId}/recebimento`
    : `${buyerOrdersPath}/${orderId}/ocorrencias`;
  const nativeBody = kind === "confirmed"
    ? { confirmed: true, ...(notes ? { notes } : {}) }
    : { category, ...(affectedItems ? { affectedItems } : {}), notes };

  const nativeResponse = await sysotto(nativePath, token, nativeBody, forwardedHeaders);
  if (nativeResponse.status === 401) return unauthorized();

  if (nativeResponse.ok) {
    const nativeData = await nativeResponse.json().catch(() => null);
    const rawReference = nativeData?.data?.referenceId
      ?? nativeData?.data?.id
      ?? nativeData?.referenceId
      ?? nativeData?.id;
    const referenceId = typeof rawReference === "string" && rawReference.trim() ? rawReference.trim() : undefined;
    return reply({
      success: true,
      orderId,
      protocol: order.protocol,
      kind,
      ...(category ? { category } : {}),
      ...(referenceId ? { referenceId } : {}),
      recordedAtUtc,
      channel: "industry",
      message: successMessage,
    }, 201);
  }

  if (nativeResponse.status === 404 || nativeResponse.status === 405) {
    const source = kind === "confirmed"
      ? "storefront_delivery_confirmation"
      : "storefront_delivery_discrepancy";
    const summaryMessage = kind === "confirmed"
      ? `Confirmação de recebimento do pedido ${order.protocol}${notes ? ` — ${notes}` : ""}`.slice(0, 600)
      : `Divergência pós-entrega no pedido ${order.protocol} (${categoryLabel})${affectedItems ? ` | Itens: ${affectedItems}` : ""} — ${notes}`.slice(0, 600);

    const leadResult = await capturePublicLead(
      {
        siteSlug: getSiteSlug(),
        name: session.user.name,
        email: session.user.email,
        source,
        message: summaryMessage,
        metadata: {
          orderId,
          protocol: order.protocol,
          orderStatus: order.status,
          kind,
          ...(category ? { category, categoryLabel } : {}),
          ...(affectedItems ? { affectedItems } : {}),
          ...(notes ? { notes } : {}),
          submittedAtUtc: recordedAtUtc,
        },
      },
      { baseUrl: upstream(), headers: forwardedHeaders },
    );

    if (leadResult.success) {
      return reply({
        success: true,
        orderId,
        protocol: order.protocol,
        kind,
        ...(category ? { category } : {}),
        ...(leadResult.leadId ? { referenceId: leadResult.leadId } : {}),
        recordedAtUtc,
        channel: "support_queue",
        message: successMessage,
      }, 201);
    }
    if (leadResult.status === 429) {
      return reply({ message: "Muitas tentativas. Aguarde alguns instantes ou fale pelo WhatsApp." }, 429);
    }
    return reply({ message: "Não foi possível registrar agora. Fale diretamente com nossa equipe pelo WhatsApp." }, 503);
  }

  if (nativeResponse.status === 409 || nativeResponse.status === 422) {
    const nativeError = await nativeResponse.json().catch(() => null);
    const errorMessage = typeof nativeError?.error?.message === "string" && nativeError.error.message.trim()
      ? nativeError.error.message.trim()
      : typeof nativeError?.message === "string" && nativeError.message.trim()
        ? nativeError.message.trim()
        : "Este registro não pôde ser concluído para o status atual do pedido.";
    return reply({ message: errorMessage }, nativeResponse.status);
  }

  return reply({ message: "Não foi possível registrar agora. Fale diretamente com nossa equipe pelo WhatsApp." }, 503);
}

export async function uploadBuyerProof(request: NextRequest, orderId: string) {
  if (!guid.test(orderId)) return reply({}, 404);
  const token = request.cookies.get(cookieName)?.value;
  if (!token || !await verifyBuyer(token, request)) return unauthorized();
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_PROOF_BYTES + 16 * 1024) {
      return reply({ message: "Envie uma foto PNG ou JPEG de até 5 MB." }, 413);
    }
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string" || !PROOF_TYPES.includes(file.type) || file.size <= 0 || file.size > MAX_PROOF_BYTES) {
    return reply({ message: "Envie uma foto PNG ou JPEG de até 5 MB." }, 400);
  }
  const proof = new FormData();
  proof.set("file", file, "comprovante");
  const response = await sysotto(`${pixPath}/${orderId}/proof`, token, proof, clientIpHeader(request));
  if (response.status === 401) return unauthorized();
  if (!response.ok) {
    return reply({ message: "Não foi possível anexar o comprovante. Atualize seus pedidos ou envie pelo WhatsApp." },
      response.status < 500 ? response.status : 502);
  }
  return reply({ success: true });
}

const LEAD_INTERESTS = new Set(["UNSUPPORTED_REGION", "WHOLESALE_FOOD_SERVICE"]);

export async function submitPublicLead(request: NextRequest) {
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") {
    return reply({ success: false, message: "Confira os dados informados e tente novamente." }, 400);
  }

  if (typeof input.website === "string" && input.website.trim().length > 0) {
    return reply({
      success: true,
      message: "Recebemos seu interesse! Nossa equipe comercial entrará em contato em breve.",
    }, 201);
  }

  const name = trimmedString(input.name, 160);
  if (!name || name.length < 2) {
    return reply({ success: false, message: "Informe seu nome para retorno." }, 400);
  }

  const rawPhone = typeof input.phone === "string" ? input.phone.trim() : "";
  const rawEmail = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (rawPhone.length > 30) {
    return reply({ success: false, message: "Informe um telefone ou WhatsApp válido." }, 400);
  }
  if (rawEmail && (rawEmail.length > 254 || !rawEmail.includes("@"))) {
    return reply({ success: false, message: "Informe um e-mail válido." }, 400);
  }
  const phone = rawPhone || undefined;
  const email = rawEmail || undefined;
  if (!phone && !email) {
    return reply({ success: false, message: "Informe um WhatsApp/telefone ou e-mail para retorno." }, 400);
  }

  const interest = input.interest === undefined ? "WHOLESALE_FOOD_SERVICE" : input.interest;
  if (typeof interest !== "string" || !LEAD_INTERESTS.has(interest)) {
    return reply({ success: false, message: "Selecione um tipo de interesse válido." }, 400);
  }

  const rawState = typeof input.state === "string" ? input.state.trim().toUpperCase() : "";
  if (rawState && !BRAZILIAN_STATES.has(rawState)) {
    return reply({ success: false, message: "Selecione uma UF válida." }, 400);
  }
  const state = rawState || undefined;
  if (interest === "UNSUPPORTED_REGION" && !state) {
    return reply({ success: false, message: "Selecione a UF onde deseja receber entregas." }, 400);
  }

  const city = trimmedString(input.city, 120);
  const company = trimmedString(input.company, 160);
  const estimatedVolume = trimmedString(input.estimatedVolume, 80);
  const message = trimmedString(input.message, 600);

  const source = interest === "UNSUPPORTED_REGION"
    ? "storefront_unsupported_region"
    : "storefront_wholesale_food_service";

  const result = await capturePublicLead(
    {
      siteSlug: getSiteSlug(),
      name,
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      ...(company ? { company } : {}),
      ...(message ? { message } : {}),
      source,
      metadata: {
        interest,
        ...(state ? { state } : {}),
        ...(city ? { city } : {}),
        ...(estimatedVolume ? { estimatedVolume } : {}),
      },
    },
    { baseUrl: upstream(), headers: clientIpHeader(request) },
  );

  if (result.success) {
    return reply({
      success: true,
      ...(result.leadId ? { leadId: result.leadId } : {}),
      message: "Recebemos seu interesse! Nossa equipe comercial entrará em contato em breve.",
    }, 201);
  }
  if (result.status === 429) {
    return reply({
      success: false,
      message: "Muitas tentativas. Aguarde alguns instantes ou fale pelo WhatsApp.",
    }, 429);
  }
  if (result.status === 400) {
    return reply({
      success: false,
      message: "Confira os dados informados e tente novamente.",
    }, 400);
  }
  return reply({
    success: false,
    message: "Não foi possível registrar seu interesse agora. Fale diretamente pelo nosso WhatsApp oficial.",
  }, 503);
}
