import { randomUUID } from "node:crypto";
import { fixtureProductId } from "./sysotto-product-id";
import { createServer } from "node:http";
import { PRODUCTS } from "../src/data/products";

const buyers: Record<string, { id: string; name: string; state: string; requiresMfa?: boolean; seller?: boolean; unsupportedRegion?: boolean }> = {
  "maria.ce@exemplo.com": { id: "buyer-ce", name: "Maria Oliveira", state: "CE" },
  "seller@exemplo.com": { id: "seller", name: "Vendedor", state: "CE", seller: true },
  "mfa@exemplo.com": { id: "buyer-mfa", name: "Comprador", state: "CE", requiresMfa: true },
  "carlos.sp@exemplo.com": { id: "buyer-sp", name: "Carlos", state: "SP" },
  "ana.ba@exemplo.com": { id: "buyer-ba", name: "Ana Bahia", state: "BA", unsupportedRegion: true },
};
const leads: Record<string, unknown>[] = [];
const orderIntents: Record<string, unknown>[] = [];
const profiles = new Map<string, {
  personType: "PF" | "PJ";
  fullNameOrTradeName: string;
  emailPrincipal: string;
  phonePrimary: string;
  phoneSecondary: string | null;
  cpf: string | null;
  birthDate: string | null;
  cnpj: string | null;
  corporateName: string | null;
  tradeName: string | null;
  stateRegistration: string | null;
  stateRegistrationIsExempt: boolean | null;
  responsiblePersonName: string | null;
  responsiblePersonCpf: string | null;
  responsiblePersonRole: string | null;
  address: {
    zipCode: string;
    street: string;
    number: string;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
    country: string;
  };
  billingPreferredChannel: string | null;
  billingContactName: string | null;
  billingContactPhone: string | null;
  billingContactEmail: string | null;
  legalTermsAcceptedAt: string | null;
  termsVersion: string | null;
  updatedAt: string;
}>();

function createInitialProfiles() {
  profiles.clear();
  const now = new Date().toISOString();
  const defaults: [string, string, string, string, string][] = [
    ["maria.ce@exemplo.com", "Maria Oliveira", "CE", "Fortaleza", "60000-000"],
    ["carlos.sp@exemplo.com", "Carlos", "SP", "São Paulo", "01000-000"],
    ["mfa@exemplo.com", "Comprador", "CE", "Juazeiro do Norte", "63000-000"],
    ["ana.ba@exemplo.com", "Ana Bahia", "BA", "Salvador", "40000-000"],
  ];
  for (const [email, fullName, state, city, zipCode] of defaults) {
    profiles.set(email, {
      personType: "PF",
      fullNameOrTradeName: fullName,
      emailPrincipal: email,
      phonePrimary: "(88) 99999-0000",
      phoneSecondary: null,
      cpf: "12345678909",
      birthDate: "1990-05-15",
      cnpj: null,
      corporateName: null,
      tradeName: null,
      stateRegistration: null,
      stateRegistrationIsExempt: null,
      responsiblePersonName: null,
      responsiblePersonCpf: null,
      responsiblePersonRole: null,
      address: {
        zipCode,
        street: "Rua Teste",
        number: "1",
        complement: null,
        neighborhood: "Centro",
        city,
        state,
        country: "BR",
      },
      billingPreferredChannel: null,
      billingContactName: null,
      billingContactPhone: null,
      billingContactEmail: null,
      legalTermsAcceptedAt: now,
      termsVersion: "industry-lite-2026-09",
      updatedAt: now,
    });
  }
}

createInitialProfiles();

function evaluateCompleteness(profile: ReturnType<typeof profiles.get>) {
  if (!profile) {
    return { isComplete: false, status: "DRAFT", pendingFields: ["personType"] };
  }
  const pendingFields: string[] = [];
  if (!profile.fullNameOrTradeName) pendingFields.push("fullNameOrTradeName");
  if (!profile.emailPrincipal) pendingFields.push("emailPrincipal");
  if (!profile.phonePrimary) pendingFields.push("phonePrimary");
  if (!profile.address?.zipCode) pendingFields.push("address.zipCode");
  if (!profile.address?.street) pendingFields.push("address.street");
  if (!profile.address?.number) pendingFields.push("address.number");
  if (!profile.address?.neighborhood) pendingFields.push("address.neighborhood");
  if (!profile.address?.city) pendingFields.push("address.city");
  if (!profile.address?.state) pendingFields.push("address.state");
  if (!profile.legalTermsAcceptedAt) pendingFields.push("legalTermsAcceptedAt");
  if (profile.personType === "PF" && !profile.cpf) pendingFields.push("cpf");
  if (profile.personType === "PJ") {
    if (!profile.cnpj) pendingFields.push("cnpj");
    if (!profile.corporateName) pendingFields.push("corporateName");
    if (!profile.tradeName) pendingFields.push("tradeName");
    if (!profile.stateRegistrationIsExempt && !profile.stateRegistration) pendingFields.push("stateRegistration");
  }
  const isComplete = pendingFields.length === 0;
  return { isComplete, status: isComplete ? "COMPLETE" : "PARTIAL", pendingFields };
}

const orders = new Map<string, {
  orderId: string;
  email: string;
  status: string;
  total: number;
  hasProof: boolean;
  createdAt: string;
  notes?: string;
  deliveryAddress?: Record<string, unknown>;
  items: { productId: string; productName: string; quantity: number; unitPrice: number; subtotal: number }[];
}>();
const stockOverrides = new Map<string, number>();
const reservedStock = new Map<string, number>();
const attempts = new Map<string, string>();
let loseConfirmation = false;
let catalogTitle = "Catálogo de Polpas";
const ordersPath = "/api/v1.0/client/pedidos";
const sessions = new Map<string, keyof typeof buyers>();
const prices = { CE: { name: "Ceará", mangaba: 16.5 }, SP: { name: "São Paulo", mangaba: 22 } };
const productNameByFixtureId = new Map(PRODUCTS.map(({ id, nome }) => [fixtureProductId(id), nome]));

createServer(async (request, response) => {
  const url = new URL(request.url!, "http://127.0.0.1");
  function send(status: number, body: object) {
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  }
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  const multipart = request.headers["content-type"]?.startsWith("multipart/form-data;");
  const body = raw.length && !multipart ? JSON.parse(raw.toString()) : {};
  const email = sessions.get(request.headers.authorization?.replace("Bearer ", "") ?? "");
  if (request.headers["x-tenant-id"]) return send(400, { message: "Tenant header forbidden" });

  if (url.pathname === "/test/reset") {
    buyers["maria.ce@exemplo.com"].state = "CE";
    createInitialProfiles();
    sessions.clear();
    orders.clear();
    stockOverrides.clear();
    reservedStock.clear();
    attempts.clear();
    leads.length = 0;
    orderIntents.length = 0;
    loseConfirmation = false;
    catalogTitle = "Catálogo de Polpas";
    return send(200, {});
  }
  if (url.pathname === "/test/set-catalog-title" && request.method === "POST") {
    if (typeof body.title === "string" && body.title.trim()) {
      catalogTitle = body.title.trim();
    }
    return send(200, { title: catalogTitle });
  }
  if (url.pathname === "/test/leads" && request.method === "GET") {
    return send(200, { leads });
  }
  if (url.pathname === "/test/order-intents" && request.method === "GET") {
    return send(200, { intents: orderIntents });
  }
  if (url.pathname === "/test/last-order" && request.method === "GET") {
    const last = [...orders.values()].at(-1) ?? null;
    return send(200, { order: last });
  }
  if (url.pathname === "/test/set-stock") {
    if (typeof body.productId === "string" && Number.isInteger(body.quantity) && body.quantity >= 0) {
      const fid = fixtureProductId(body.productId);
      stockOverrides.set(fid, body.quantity);
      reservedStock.delete(fid);
    }
    return send(200, {});
  }
  if (url.pathname === "/test/change-region") {
    buyers["maria.ce@exemplo.com"].state = "SP";
    return send(200, {});
  }
  if (url.pathname === "/test/expire") {
    sessions.clear();
    return send(200, {});
  }
  function issueToken(email: string) {
    const buyer = buyers[email];
    const claims = { nameid: buyer.id, unique_name: buyer.name, email, exp: Math.floor(Date.now() / 1000) + 120 };
    const token = `test.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test`;
    sessions.set(token, email);
    return send(200, { accessToken: token, refreshToken: "test-refresh-token", role: "Manager" });
  }
  if (url.pathname === "/api/v1/auth/login" && request.method === "POST") {
    const buyer = buyers[body.username];
    if (!buyer || body.password !== "senha-de-teste") return send(401, {});
    if (buyer.requiresMfa) return send(200, { mfaRequired: true, mfaToken: "test-mfa-challenge" });
    return issueToken(body.username);
  }
  if (url.pathname === "/api/v1/auth/mfa/login" && request.method === "POST") {
    if (body.mfaToken !== "test-mfa-challenge" || body.code !== "123456") return send(401, {});
    return issueToken("mfa@exemplo.com");
  }
  if (url.pathname === "/api/v1/public/sites/rainhadaspolpas/catalog") {
    return send(200, {
      type: "IndustryCatalog_V1",
      id: "catalog-rainha",
      isVisible: true,
      title: catalogTitle,
      introduction: "Fruta selecionada direto da fábrica com entrega refrigerada.",
      presentation: "cards",
      products: PRODUCTS.map(({ id, nome }) => ({
        productId: fixtureProductId(id),
        name: nome,
        availableQuantity: 10,
        unitPrice: 8765.43,
        sourceUpdatedAtUtc: "2026-11-20T12:00:00Z",
        ...(id === "mangaba"
          ? {
              images: [
                {
                  assetId: "mangaba-1",
                  url: "/images/products/mangaba.jpg",
                  altText: "Polpa de Mangaba natural",
                  width: 800,
                  height: 600,
                },
                {
                  assetId: "mangaba-2",
                  url: "/images/about_production.jpg",
                  altText: "Produção artesanal na fábrica",
                  width: 1200,
                  height: 800,
                },
              ],
            }
          : {}),
      })),
    });
  }
  if (url.pathname === "/api/v1/public/sites/rainhadaspolpas/leads" && request.method === "POST") {
    leads.push(body);
    return send(201, { success: true, leadId: randomUUID() });
  }
  if (url.pathname === "/api/v1/public/sites/rainhadaspolpas/orders/intent" && request.method === "POST") {
    orderIntents.push(body);
    return send(200, { success: true, intentId: randomUUID(), protocol: body.protocol });
  }
  if (url.pathname === "/api/v1/public/sites/rainhadaspolpas/pricing") {
    if (url.search || request.headers["x-region"]) return send(400, {});
    if (!email) return send(401, {});
    if (buyers[email].seller) return send(403, {});
    if (buyers[email].unsupportedRegion) return send(404, { code: "pricing.unsupported_region" });
    const state = buyers[email].state as keyof typeof prices;
    return send(200, {
      state, stateName: prices[state].name, effectiveDate: "2026-10-01", includesRegionalFreight: true,
      stock: Object.fromEntries(PRODUCTS.map(({ id }) => {
        const fid = fixtureProductId(id);
        const base = stockOverrides.has(fid) ? stockOverrides.get(fid)! : state === "CE" ? 10 : 6;
        return [fid, Math.max(0, base - (reservedStock.get(fid) ?? 0))];
      })),
      prices: { [fixtureProductId("mangaba")]: prices[state].mangaba, [fixtureProductId("abacaxi")]: 12.34 },
    });
  }
  if (url.pathname === "/test/lose-confirmation") {
    loseConfirmation = true;
    return send(200, {});
  }
  if (url.pathname === "/test/advance-order") {
    const order = orders.get(body.orderId);
    if (!order || (body.status === "Pago" && !order.hasProof)) return send(404, {});
    order.status = body.status;
    return send(200, {});
  }
  if (url.pathname === "/api/v1.0/client/profile/me") {
    if (!email) return send(401, {});
    const existing = profiles.get(email);
    if (request.method === "GET") {
      if (!existing) {
        return send(200, {
          data: {
            profile: { fullNameOrTradeName: buyers[email].name, emailPrincipal: email },
            completeness: evaluateCompleteness(undefined),
          },
        });
      }
      return send(200, {
        data: {
          profile: { ...existing, address: { ...existing.address, state: buyers[email].state } },
          completeness: evaluateCompleteness(existing),
        },
      });
    }
    if (request.method === "PUT" || request.method === "PATCH") {
      const personType = typeof body.personType === "string" ? body.personType.trim().toUpperCase() : existing?.personType;
      if (personType !== "PF" && personType !== "PJ") {
        return send(400, { error: { code: "PROFILE_PERSON_TYPE_INVALID", message: "Tipo de pessoa inválido." } });
      }
      const nextAddress = body.address && typeof body.address === "object"
        ? {
            zipCode: body.address.zipCode ?? existing?.address.zipCode ?? "",
            street: body.address.street ?? existing?.address.street ?? "",
            number: body.address.number ?? existing?.address.number ?? "",
            complement: body.address.complement !== undefined ? (body.address.complement || null) : (existing?.address.complement ?? null),
            neighborhood: body.address.neighborhood ?? existing?.address.neighborhood ?? "",
            city: body.address.city ?? existing?.address.city ?? "",
            state: body.address.state ?? existing?.address.state ?? buyers[email].state,
            country: body.address.country ?? existing?.address.country ?? "BR",
          }
        : existing!.address;
      const updated = {
        personType: personType as "PF" | "PJ",
        fullNameOrTradeName: body.fullNameOrTradeName ?? existing?.fullNameOrTradeName ?? buyers[email].name,
        emailPrincipal: body.emailPrincipal ?? existing?.emailPrincipal ?? email,
        phonePrimary: body.phonePrimary ?? existing?.phonePrimary ?? "",
        phoneSecondary: body.phoneSecondary !== undefined ? (body.phoneSecondary || null) : (existing?.phoneSecondary ?? null),
        cpf: body.cpf !== undefined ? (body.cpf || null) : (existing?.cpf ?? null),
        birthDate: body.birthDate !== undefined ? (body.birthDate || null) : (existing?.birthDate ?? null),
        cnpj: body.cnpj !== undefined ? (body.cnpj || null) : (existing?.cnpj ?? null),
        corporateName: body.corporateName !== undefined ? (body.corporateName || null) : (existing?.corporateName ?? null),
        tradeName: body.tradeName !== undefined ? (body.tradeName || null) : (existing?.tradeName ?? null),
        stateRegistration: body.stateRegistration !== undefined ? (body.stateRegistration || null) : (existing?.stateRegistration ?? null),
        stateRegistrationIsExempt: body.stateRegistrationIsExempt ?? existing?.stateRegistrationIsExempt ?? null,
        responsiblePersonName: body.responsiblePersonName !== undefined ? (body.responsiblePersonName || null) : (existing?.responsiblePersonName ?? null),
        responsiblePersonCpf: body.responsiblePersonCpf !== undefined ? (body.responsiblePersonCpf || null) : (existing?.responsiblePersonCpf ?? null),
        responsiblePersonRole: body.responsiblePersonRole !== undefined ? (body.responsiblePersonRole || null) : (existing?.responsiblePersonRole ?? null),
        address: nextAddress,
        billingPreferredChannel: body.billingPreferredChannel !== undefined ? (body.billingPreferredChannel || null) : (existing?.billingPreferredChannel ?? null),
        billingContactName: body.billingContactName !== undefined ? (body.billingContactName || null) : (existing?.billingContactName ?? null),
        billingContactPhone: body.billingContactPhone !== undefined ? (body.billingContactPhone || null) : (existing?.billingContactPhone ?? null),
        billingContactEmail: body.billingContactEmail !== undefined ? (body.billingContactEmail || null) : (existing?.billingContactEmail ?? null),
        legalTermsAcceptedAt: body.acceptTerms === true ? new Date().toISOString() : (existing?.legalTermsAcceptedAt ?? null),
        termsVersion: existing?.termsVersion ?? "industry-lite-2026-09",
        updatedAt: new Date().toISOString(),
      };
      profiles.set(email, updated);
      return send(200, {
        data: {
          profile: updated,
          completeness: evaluateCompleteness(updated),
        },
      });
    }
  }
  if (url.pathname === ordersPath) {
    if (!email) return send(401, {});
    if (request.method === "GET") {
      const items = [...orders.values()].filter((order) => order.email === email).map((order) => ({
        orderId: order.orderId,
        status: order.status === "Pago" ? "Entregue" : order.status,
        total: order.total,
        createdAt: order.createdAt,
        items: order.items,
      }));
      return send(200, { data: { items, totalPages: items.length ? 1 : 0 } });
    }
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || body.deliveryAddress?.state !== buyers[email].state ||
        body.customerUserId || body.items.some((item: Record<string, unknown>) => item.unitPrice !== undefined)) {
      return send(400, {});
    }
    const previous = attempts.get(`${email}:${key}`);
    if (previous) return send(200, { data: { orderId: previous } });
    const orderId = randomUUID();
    const state = buyers[email].state as keyof typeof prices;
    const orderItems = body.items.map((item: { productId: string; quantity: number }) => {
      const unitPrice = prices[state].mangaba;
      return {
        productId: item.productId,
        productName: productNameByFixtureId.get(item.productId) ?? "Produto",
        quantity: item.quantity,
        unitPrice,
        subtotal: (Math.round(unitPrice * 100) * item.quantity) / 100,
      };
    });
    const total = orderItems.reduce((sum: number, item: { subtotal: number }) => sum + item.subtotal, 0);
    orders.set(orderId, {
      orderId,
      email,
      total,
      status: "Pendente",
      hasProof: false,
      createdAt: new Date().toISOString(),
      notes: typeof body.notes === "string" ? body.notes : undefined,
      deliveryAddress: body.deliveryAddress && typeof body.deliveryAddress === "object"
        ? body.deliveryAddress as Record<string, unknown>
        : undefined,
      items: orderItems,
    });
    attempts.set(`${email}:${key}`, orderId);
    return send(201, { data: { orderId } });
  }
  const orderDetail = url.pathname.match(/^\/api\/v1\.0\/client\/pedidos\/([^/]+)$/);
  if (orderDetail && request.method === "GET") {
    if (!email) return send(401, {});
    const order = orders.get(orderDetail[1]);
    if (!order || order.email !== email) return send(404, {});
    return send(200, {
      data: {
        orderId: order.orderId,
        status: order.status === "Pago" ? "Entregue" : order.status,
        total: order.total,
        createdAt: order.createdAt,
        items: order.items,
        notes: order.notes,
      },
    });
  }
  const confirmation = url.pathname.match(/^\/api\/v1\.0\/client\/pedidos\/([^/]+)\/confirmar$/);
  if (confirmation) {
    const order = orders.get(confirmation[1]);
    if (!email) return send(401, {});
    if (!order || order.email !== email) return send(404, {});
    if (body.shippingCost !== 0) return send(400, {});
    if (order.status === "Pendente") {
      order.status = "Confirmado";
      for (const item of order.items) {
        reservedStock.set(item.productId, (reservedStock.get(item.productId) ?? 0) + item.quantity);
      }
    }
    if (loseConfirmation) {
      loseConfirmation = false;
      return send(503, {});
    }
    return send(200, { data: { order: { orderId: order.orderId } } });
  }
  const cancellation = url.pathname.match(/^\/api\/v1\.0\/client\/pedidos\/([^/]+)\/cancelar$/);
  if (cancellation && request.method === "POST") {
    const order = orders.get(cancellation[1]);
    if (!email) return send(401, {});
    if (!order || order.email !== email) return send(404, {});
    if (order.status !== "Pendente" && order.status !== "Confirmado") {
      return send(409, { error: { code: "ORDER_CANNOT_BE_CANCELLED" } });
    }
    if (order.status === "Confirmado") {
      for (const item of order.items) {
        const nextReserved = Math.max(0, (reservedStock.get(item.productId) ?? 0) - item.quantity);
        if (nextReserved === 0) reservedStock.delete(item.productId);
        else reservedStock.set(item.productId, nextReserved);
      }
    }
    order.status = "Cancelado";
    return send(200, { data: { orderId: order.orderId, status: "Cancelado" } });
  }
  const pix = url.pathname.match(/^\/api\/v1\/rainha\/pix\/([^/]+)(\/proof)?$/);
  if (pix) {
    if (!email) return send(401, {});
    const order = orders.get(pix[1]);
    if (!order || order.email !== email || !["Entregue", "Pago"].includes(order.status)) return send(404, {});
    if (pix[2]) {
      if (!multipart || !raw.includes('name="file"') || !raw.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
        return send(400, {});
      }
      order.hasProof = true;
      return send(200, {});
    }
    return send(200, {
      id: "fatura-teste", protocol: `#RP-${order.orderId.replaceAll("-", "").slice(0, 12).toUpperCase()}`,
      status: order.status === "Pago" ? "Paid" : "Pending", pixKey: "pix@example.test",
      balance: order.status === "Pago" ? 0 : order.total, hasProof: order.hasProof,
    });
  }
  return send(404, {});
}).listen(3219, "127.0.0.1");
