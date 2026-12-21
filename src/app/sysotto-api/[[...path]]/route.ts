import { getSiteUrl } from "@/lib/site";
import { NextRequest } from "next/server";
import { cancelBuyerOrder, clearSession, getBuyerOrderDetail, getBuyerProfile, getSession, listBuyerOrders, login, publicCatalogWithVersion, recordStoreOrderIntent, registerBuyer, reply, submitBuyerDeliveryFeedback, submitPublicLead, summarize, updateBuyerProfile, uploadBuyerProof, verifyMfa } from "@/server/store";

export const runtime = "nodejs";

type Context = { params: Promise<{ path?: string[] }> };

function getConfiguredOrigin(): string | undefined {
  try {
    return new URL(getSiteUrl()).origin;
  } catch {
    return undefined;
  }
}

async function storeAction(params: Context["params"]) {
  const { path } = await params;
  return path?.length === 1 ? path[0] : undefined;
}

function hasValidOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const configuredOrigin = getConfiguredOrigin();
  const host = request.headers.get("host");
  const sameHost = host && (
    origin === `https://${host}` ||
    (origin === `http://${host}` && (request.nextUrl.protocol === "http:" || request.headers.get("sec-fetch-site") === "same-origin"))
  );
  return Boolean(origin && (origin === request.nextUrl.origin || origin === configuredOrigin || sameHost));
}

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { path } = await params;
    if (path?.length === 2 && path[0] === "orders") {
      return await getBuyerOrderDetail(request, path[1]);
    }
    switch (path?.length === 1 ? path[0] : undefined) {
      case "catalog": {
        const { payload, version } = await publicCatalogWithVersion();
        const response = reply(payload);
        response.headers.set("X-Catalog-Version", String(version));
        return response;
      }
      case "orders": return await listBuyerOrders(request);
      case "profile": return await getBuyerProfile(request);
      case "session": return await getSession(request);
      default: return reply({}, 404);
    }
  } catch {
    return reply({ message: "Serviço da Sysotto indisponível. Tente novamente." }, 503);
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  if (!hasValidOrigin(request)) {
    return reply({ message: "Origem inválida." }, 403);
  }
  try {
    const { path } = await params;
    const contentType = request.headers.get("content-type");
    if (path?.length === 3 && path[0] === "orders" && path[2] === "proof") {
      if (!contentType?.startsWith("multipart/form-data;")) return reply({}, 415);
      return await uploadBuyerProof(request, path[1]);
    }
    if (!contentType?.startsWith("application/json")) return reply({}, 415);
    if (path?.length === 3 && path[0] === "orders" && path[2] === "cancel") {
      return await cancelBuyerOrder(request, path[1]);
    }
    if (path?.length === 3 && path[0] === "orders" && path[2] === "delivery-feedback") {
      return await submitBuyerDeliveryFeedback(request, path[1]);
    }
    switch (await storeAction(params)) {
      case "login": return await login(request);
      case "register": return await registerBuyer(request);
      case "leads": return await submitPublicLead(request);
      case "order-intent": return await recordStoreOrderIntent(request);
      case "mfa": return await verifyMfa(request);
      case "logout": return await clearSession(request);
      case "summary": return await summarize(request, false);
      case "checkout": return await summarize(request, true);
      default: return reply({}, 404);
    }
  } catch {
    return reply({ message: "Serviço da Sysotto indisponível. Tente novamente." }, 503);
  }
}

export async function PUT(request: NextRequest, { params }: Context) {
  if (!hasValidOrigin(request)) {
    return reply({ message: "Origem inválida." }, 403);
  }
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("application/json")) return reply({}, 415);
  try {
    switch (await storeAction(params)) {
      case "profile": return await updateBuyerProfile(request);
      default: return reply({}, 404);
    }
  } catch {
    return reply({ message: "Serviço da Sysotto indisponível. Tente novamente." }, 503);
  }
}
