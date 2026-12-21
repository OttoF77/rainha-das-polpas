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

export const PICKUP_WINDOW_OPTIONS = [
  "Combinar pelo WhatsApp",
  "Manhã (08h às 12h)",
  "Tarde (13h às 17h)",
  "Hoje (a confirmar)",
] as const;

export interface OrderDeliveryAddress {
  label?: string;
  zipCode: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
}

export interface SavedDeliveryAddress extends OrderDeliveryAddress {
  id: string;
  label: string;
}

export interface OrderPickupDetails {
  contactName?: string;
  contactPhone?: string;
  window?: string;
}

export interface StoreOrder {
  protocol: string;
  checkoutKey?: string;
  buyerId?: string;
  deliveryMode: "Entrega" | "Retirada";
  customerName?: string;
  location?: string;
  deliveryAddress?: OrderDeliveryAddress;
  pickup?: OrderPickupDetails;
  notes?: string;
  items: { productId: string; quantity: number }[];
}
