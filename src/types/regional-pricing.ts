export interface CustomerUser {
  id: string;
  name: string;
  email: string;
}

export interface RegionalPriceTable {
  state: string;
  stateName: string;
  effectiveDate: string;
  includesRegionalFreight: boolean;
  prices: Record<string, number>;
  stock?: Record<string, number>;
}

export type StoreSession = {
  user: CustomerUser;
  expiresAt: number;
} & (
  | { status: "ACTIVE"; table: RegionalPriceTable }
  | { status: "NO_ADDRESS" | "UNSUPPORTED_REGION"; message: string }
);

export interface StoreOrder {
  protocol: string;
  checkoutKey?: string;
  buyerId?: string;
  deliveryMode: "Entrega" | "Retirada";
  customerName?: string;
  location?: string;
  notes?: string;
  items: { productId: string; quantity: number }[];
}
