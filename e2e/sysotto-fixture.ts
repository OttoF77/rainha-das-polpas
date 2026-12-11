import { randomUUID } from "node:crypto";
import { fixtureProductId } from "./sysotto-product-id";
import { createServer } from "node:http";
import { PRODUCTS } from "../src/data/products";

const buyers: Record<string, { id: string; name: string; state: string; requiresMfa?: boolean; seller?: boolean }> = {
  "maria.ce@exemplo.com": { id: "buyer-ce", name: "Maria Oliveira", state: "CE" },
  "seller@exemplo.com": { id: "seller", name: "Vendedor", state: "CE", seller: true },
  "mfa@exemplo.com": { id: "buyer-mfa", name: "Comprador", state: "CE", requiresMfa: true },
  "carlos.sp@exemplo.com": { id: "buyer-sp", name: "Carlos", state: "SP" },
};
const orders = new Map<string, {
  orderId: string; email: string; status: string; total: number; hasProof: boolean;
}>();
const attempts = new Map<string, string>();
let loseConfirmation = false;
const ordersPath = "/api/v1.0/client/pedidos";
const sessions = new Map<string, keyof typeof buyers>();
const prices = { CE: { name: "Ceará", mangaba: 16.5 }, SP: { name: "São Paulo", mangaba: 22 } };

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
    sessions.clear();
    orders.clear();
    attempts.clear();
    loseConfirmation = false;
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
      products: PRODUCTS.map(({ id, nome }) => ({
        productId: fixtureProductId(id), name: nome, availableQuantity: 10, unitPrice: 8765.43,
      })),
    });
  }
  if (url.pathname === "/api/v1/public/sites/rainhadaspolpas/pricing") {
    if (url.search || request.headers["x-region"]) return send(400, {});
    if (!email) return send(401, {});
    if (buyers[email].seller) return send(403, {});
    const state = buyers[email].state as keyof typeof prices;
    return send(200, {
      state, stateName: prices[state].name, effectiveDate: "2026-10-01", includesRegionalFreight: true,
      stock: Object.fromEntries(PRODUCTS.map(({ id }) => [fixtureProductId(id), state === "CE" ? 10 : 6])),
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
    return send(200, { data: {
      completeness: { isComplete: true },
      profile: { address: { street: "Rua Teste", number: "1", neighborhood: "Centro",
        city: "Cidade Teste", state: buyers[email].state, zipCode: "60000-000", country: "BR" } },
    } });
  }
  if (url.pathname === ordersPath) {
    if (!email) return send(401, {});
    if (request.method === "GET") {
      const items = [...orders.values()].filter((order) => order.email === email).map((order) => ({
        orderId: order.orderId, status: order.status === "Pago" ? "Entregue" : order.status, total: order.total,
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
    const total = body.items.reduce((sum: number, item: { quantity: number }) =>
      sum + item.quantity * prices[buyers[email].state as keyof typeof prices].mangaba, 0);
    orders.set(orderId, { orderId, email, total, status: "Pendente", hasProof: false });
    attempts.set(`${email}:${key}`, orderId);
    return send(201, { data: { orderId } });
  }
  const confirmation = url.pathname.match(/^\/api\/v1\.0\/client\/pedidos\/([^/]+)\/confirmar$/);
  if (confirmation) {
    const order = orders.get(confirmation[1]);
    if (!email) return send(401, {});
    if (!order || order.email !== email) return send(404, {});
    if (body.shippingCost !== 0) return send(400, {});
    if (order.status === "Pendente") order.status = "Confirmado";
    if (loseConfirmation) {
      loseConfirmation = false;
      return send(503, {});
    }
    return send(200, { data: { order: { orderId: order.orderId } } });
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
