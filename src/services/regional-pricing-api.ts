import type { BuyerOrder } from "@/lib/buyer-orders";
import type { Product } from "@/data/products";
import { getAssetPath } from "@/lib/assets";
import type { StoreOrder, StoreSession } from "@/types/regional-pricing";

type StoreResponse = {
  session?: StoreSession;
  mfaRequired?: boolean;
  message?: string;
  stockConflict?: boolean;
  protocol?: string;
};

export type BuyerRegistrationPayload = {
  personType: "PF" | "PJ";
  fullName?: string;
  cpf?: string;
  birthDate?: string;
  cnpj?: string;
  corporateName?: string;
  tradeName?: string;
  stateRegistration?: string;
  stateRegistrationIsExempt: boolean;
  email: string;
  phonePrimary: string;
  phoneSecondary?: string;
  address: {
    zipCode: string;
    street: string;
    number: string;
    complement?: string;
    neighborhood: string;
    city: string;
    state: string;
  };
  password: string;
  acceptTerms: boolean;
};

export type BuyerRegistrationResponse = {
  ok: boolean;
  status: number;
  registered?: boolean;
  existing?: boolean;
  documentConflict?: boolean;
  message?: string;
};

export async function registerStoreBuyer(payload: BuyerRegistrationPayload): Promise<BuyerRegistrationResponse> {
  try {
    const response = await fetch(getAssetPath("/sysotto-api/register/"), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({})) as Partial<BuyerRegistrationResponse>;
    return { ...data, ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 503, message: "Serviço indisponível. Tente novamente." };
  }
}

export async function storeRequest(action: "login" | "mfa" | "logout" | "session" | "summary" | "checkout",
  body?: StoreOrder | { email: string; password: string } | { code: string } | Record<string, never>) {
  try {
    const response = await fetch(getAssetPath(`/sysotto-api/${action}/`), {
      cache: "no-store",
      ...(body && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    return { ...await response.json() as StoreResponse, ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 503, message: "Serviço indisponível. Tente novamente." };
  }
}

export async function fetchStoreCatalog(): Promise<Product[]> {
  try {
    const response = await fetch(getAssetPath("/sysotto-api/catalog/"), { cache: "no-store" });
    if (response.ok) return (await response.json()).products;
  } catch {
    // CartProvider keeps the local product descriptions available.
  }
  return [];
}


export async function fetchBuyerOrders(page: number, signal: AbortSignal) {
  const response = await fetch(getAssetPath(`/sysotto-api/orders/?page=${page}`), { cache: "no-store", signal });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Pedidos indisponíveis");
  return await response.json() as { orders: BuyerOrder[]; totalPages: number };
}

export async function sendBuyerProof(orderId: string, file: File, signal: AbortSignal) {
  const body = new FormData();
  body.set("file", file, "comprovante");
  const response = await fetch(getAssetPath(`/sysotto-api/orders/${encodeURIComponent(orderId)}/proof/`), {
    method: "POST", body, cache: "no-store", signal,
  });
  const result = await response.json();
  return { ...result as { message?: string }, ok: response.ok, status: response.status };
}
