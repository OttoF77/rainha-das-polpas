export const MAX_PROOF_BYTES = 5 * 1024 * 1024;
export const PROOF_TYPES = ["image/jpeg", "image/png"];

export interface BuyerInvoice {
  id: string;
  protocol: string;
  status: string;
  pixKey: string;
  balance: number;
  hasProof: boolean;
}

export interface BuyerOrder {
  orderId: string;
  protocol: string;
  status: string;
  total: number;
  invoice?: BuyerInvoice;
  invoiceUnavailable?: boolean;
}
