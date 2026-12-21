import type { BuyerOrder, DeliveryFeedbackPayload, DeliveryFeedbackResult } from "@/lib/buyer-orders";
import type { BuyerProfileData, BuyerProfileUpdatePayload } from "@/lib/buyer-profile";
import type { Product } from "@/data/products";
import { getAssetPath } from "@/lib/assets";
import type { CatalogMetadata } from "@/services/sysotto-api";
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
  responsiblePersonName?: string | null;
  responsiblePersonCpf?: string | null;
  responsiblePersonRole?: string | null;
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
  billingPreferredChannel?: string | null;
  billingContactName?: string | null;
  billingContactPhone?: string | null;
  billingContactEmail?: string | null;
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

export async function fetchStoreCatalogPayload(): Promise<{ products: Product[]; metadata?: CatalogMetadata }> {
  try {
    const response = await fetch(getAssetPath("/sysotto-api/catalog/"), { cache: "no-store" });
    if (response.ok) {
      const data = await response.json() as { products?: Product[]; metadata?: CatalogMetadata };
      return {
        products: Array.isArray(data.products) ? data.products : [],
        ...(data.metadata ? { metadata: data.metadata } : {}),
      };
    }
  } catch {
    // CartProvider keeps the local product descriptions available.
  }
  return { products: [] };
}

export async function fetchStoreCatalog(): Promise<Product[]> {
  return (await fetchStoreCatalogPayload()).products;
}


export async function fetchBuyerOrders(page: number, signal: AbortSignal) {
  const response = await fetch(getAssetPath(`/sysotto-api/orders/?page=${page}`), { cache: "no-store", signal });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Pedidos indisponíveis");
  return await response.json() as { orders: BuyerOrder[]; totalPages: number };
}

export async function fetchBuyerOrderDetail(orderId: string, signal?: AbortSignal) {
  const response = await fetch(getAssetPath(`/sysotto-api/orders/${encodeURIComponent(orderId)}/`), {
    cache: "no-store",
    signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Detalhes indisponíveis");
  return await response.json() as { order: BuyerOrder };
}

export async function cancelBuyerOrder(orderId: string, reason?: string, signal?: AbortSignal) {
  try {
    const response = await fetch(getAssetPath(`/sysotto-api/orders/${encodeURIComponent(orderId)}/cancel/`), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reason ? { reason } : {}),
      signal,
    });
    const data = await response.json().catch(() => ({})) as {
      success?: boolean;
      cannotCancel?: boolean;
      message?: string;
    };
    return { ...data, ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 503, message: "Não foi possível cancelar o pedido. Tente novamente." };
  }
}

export type LeadInterestType = "UNSUPPORTED_REGION" | "WHOLESALE_FOOD_SERVICE";

export type PublicLeadPayload = {
  interest: LeadInterestType;
  name: string;
  phone?: string;
  email?: string;
  state?: string;
  city?: string;
  company?: string;
  estimatedVolume?: string;
  message?: string;
  website?: string;
};

export type PublicLeadResponse = {
  ok: boolean;
  status: number;
  success: boolean;
  leadId?: string;
  message?: string;
};

export async function submitStoreLead(payload: PublicLeadPayload): Promise<PublicLeadResponse> {
  try {
    const response = await fetch(getAssetPath("/sysotto-api/leads/"), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({})) as Partial<PublicLeadResponse>;
    return {
      ...data,
      ok: response.ok,
      status: response.status,
      success: Boolean(data.success && response.ok),
    };
  } catch {
    return {
      ok: false,
      status: 503,
      success: false,
      message: "Não foi possível registrar seu interesse agora. Fale diretamente pelo nosso WhatsApp oficial.",
    };
  }
}

export function sendOrderIntentTelemetry(order: StoreOrder): void {
  void fetch(getAssetPath("/sysotto-api/order-intent/"), {
    method: "POST",
    cache: "no-store",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(order),
  }).catch(() => undefined);
}

export async function fetchBuyerProfile(signal?: AbortSignal): Promise<BuyerProfileData | null> {
  const response = await fetch(getAssetPath("/sysotto-api/profile/"), { cache: "no-store", signal });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Perfil indisponível");
  return await response.json() as BuyerProfileData;
}

export type BuyerProfileSaveResponse = {
  ok: boolean;
  status: number;
  profile?: BuyerProfileData["profile"];
  completeness?: BuyerProfileData["completeness"];
  session?: StoreSession;
  message?: string;
};

export async function updateBuyerProfile(
  payload: BuyerProfileUpdatePayload,
  signal?: AbortSignal,
): Promise<BuyerProfileSaveResponse> {
  try {
    const response = await fetch(getAssetPath("/sysotto-api/profile/"), {
      method: "PUT",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await response.json().catch(() => ({})) as Partial<BuyerProfileSaveResponse>;
    return { ...data, ok: response.ok, status: response.status };
  } catch {
    return {
      ok: false,
      status: 503,
      message: "Não foi possível salvar seus dados agora. Tente novamente.",
    };
  }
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

export type DeliveryFeedbackResponse = Partial<DeliveryFeedbackResult> & {
  ok: boolean;
  status: number;
  message?: string;
};

export async function submitDeliveryFeedback(
  orderId: string,
  payload: DeliveryFeedbackPayload,
  signal?: AbortSignal,
): Promise<DeliveryFeedbackResponse> {
  try {
    const response = await fetch(
      getAssetPath(`/sysotto-api/orders/${encodeURIComponent(orderId)}/delivery-feedback/`),
      {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      },
    );
    const data = await response.json().catch(() => ({})) as Partial<DeliveryFeedbackResult> & { message?: string };
    return { ...data, ok: response.ok, status: response.status };
  } catch {
    return {
      ok: false,
      status: 503,
      message: "Não foi possível enviar o registro agora. Tente novamente ou fale pelo WhatsApp.",
    };
  }
}
