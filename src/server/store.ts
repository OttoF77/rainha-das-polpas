import { isIP } from "node:net";
import { MAX_PROOF_BYTES, PROOF_TYPES, type BuyerInvoice, type BuyerOrder } from "@/lib/buyer-orders";
import { PRIVATE_CACHE_HEADERS } from "@/lib/private-cache";
import { getSiteUrl } from "@/lib/site";
import { NextRequest, NextResponse } from "next/server";
import { addCartItem, cartTotals, validQuantity, type CartItem } from "@/lib/cart";
import { formatWhatsAppOrderMessage } from "@/lib/whatsapp";
import { getCatalogProducts, getSiteSlug } from "@/services/sysotto-api";
import type { RegionalPriceTable, StoreOrder, StoreSession } from "@/types/regional-pricing";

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

async function sysotto(path: string, token?: string, body?: object, headers?: Record<string, string>) {
  const multipart = body instanceof FormData;
  if (!upstream()) throw new Error("Sysotto API indisponível");
  return fetch(`${upstream()}${path}`, {
    method: body ? "POST" : "GET",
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

const BRAZILIAN_STATES = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

function trimmedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return undefined;
  return trimmed;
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
    responsiblePersonName: null,
    responsiblePersonCpf: null,
    responsiblePersonRole: null,
    email,
    phonePrimary,
    phoneSecondary: trimmedString(input.phoneSecondary, 30) ?? null,
    address: { zipCode, street, number, complement, neighborhood, city, state },
    billingPreferredChannel: null,
    billingContactName: null,
    billingContactPhone: null,
    billingContactEmail: null,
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

export async function publicCatalog() {
  const products = await getCatalogProducts({ baseUrl: upstream() });
  return products.map((product) => ({ ...product, availableQuantity: undefined }));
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
  return value as StoreOrder;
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
  const location = order.deliveryMode === "Entrega" ? order.location : undefined;
  if (Date.now() >= session.expiresAt) return unauthorized();
  const message = formatWhatsAppOrderMessage({
    items, ...totals, protocol: order.protocol, regionalTable: table,
    name: customerName, location,
    deliveryMode: order.deliveryMode,
    paymentMethod: "PIX",
    notes: order.notes,
  });
  return reply({ session, message });
}

const buyerOrdersPath = "/api/v1.0/client/pedidos";
const pixPath = "/api/v1/rainha/pix";
const guid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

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
  const profileResponse = await sysotto("/api/v1.0/client/profile/me", token, undefined, forwardedHeaders);
  if (profileResponse.status === 401) return unauthorized();
  const profile = (await profileResponse.json().catch(() => null))?.data;
  if (!profileResponse.ok) {
    return reply({ session, message: "Não foi possível consultar seu cadastro. Tente novamente." }, 502);
  }
  const deliveryAddress = profile?.profile?.address;
  if (!profile?.completeness?.isComplete || typeof deliveryAddress?.state !== "string" ||
      deliveryAddress.state.trim().toUpperCase() !== session.table.state) {
    return reply({ session, message: "Confira o endereço e os dados do seu cadastro antes de finalizar." }, 422);
  }

  const normalizedCountry = typeof deliveryAddress.country === "string" && /^[A-Za-z]{2}$/.test(deliveryAddress.country.trim())
    ? deliveryAddress.country.trim().toUpperCase()
    : "BR";
  const normalizedAddress = { ...deliveryAddress, country: normalizedCountry };

  const customerName = order.customerName?.trim() || session.user.name;
  const notes = [
    `Nome para o pedido: ${customerName}`,
    `Modalidade: ${order.deliveryMode}`,
    order.deliveryMode === "Entrega" && order.location && `Referência: ${order.location}`,
    order.notes,
  ].filter(Boolean).join("\n");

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
  const orders: BuyerOrder[] = await Promise.all(data.items.map(async (order: BuyerOrder) => {
    const { orderId, status, total } = order;
    if (!guid.test(orderId) || typeof status !== "string" || !Number.isFinite(total)) throw new Error("Pedido inválido");
    const result: BuyerOrder = { orderId, status, total, protocol: orderProtocol(orderId) };
    if (status !== "Entregue" || total <= 0) return result;
    try {
      const response = await sysotto(`${pixPath}/${orderId}`, token, undefined, forwardedHeaders);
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
