import { getSiteUrl } from "@/lib/site";
import { NextRequest } from "next/server";
import { clearSession, getSession, listBuyerOrders, login, publicCatalog, registerBuyer, reply, summarize, uploadBuyerProof, verifyMfa } from "@/server/store";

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

export async function GET(request: NextRequest, { params }: Context) {
  try {
    switch (await storeAction(params)) {
      case "catalog": return reply({ products: await publicCatalog() });
      case "orders": return await listBuyerOrders(request);
      case "session": return await getSession(request);
      default: return reply({}, 404);
    }
  } catch {
    return reply({ message: "Serviço da Sysotto indisponível. Tente novamente." }, 503);
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  const origin = request.headers.get("origin");
  const configuredOrigin = getConfiguredOrigin();
  const host = request.headers.get("host");
  const sameHost = host && (
    origin === `https://${host}` ||
    (origin === `http://${host}` && (request.nextUrl.protocol === "http:" || request.headers.get("sec-fetch-site") === "same-origin"))
  );
  if (!origin || (origin !== request.nextUrl.origin && origin !== configuredOrigin && !sameHost)) {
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
    switch (await storeAction(params)) {
      case "login": return await login(request);
      case "register": return await registerBuyer(request);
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
