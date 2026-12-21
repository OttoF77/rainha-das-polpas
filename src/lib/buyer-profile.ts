export const BRAZILIAN_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;

export const BILLING_CHANNEL_OPTIONS = ["WhatsApp", "E-mail", "Telefone", "PIX"] as const;

export type BrazilianUf = (typeof BRAZILIAN_UFS)[number];

export interface BuyerProfileAddress {
  zipCode?: string | null;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

export interface BuyerProfile {
  personType: "PF" | "PJ" | "";
  fullNameOrTradeName?: string | null;
  emailPrincipal?: string | null;
  phonePrimary?: string | null;
  phoneSecondary?: string | null;
  cpf?: string | null;
  birthDate?: string | null;
  cnpj?: string | null;
  corporateName?: string | null;
  tradeName?: string | null;
  stateRegistration?: string | null;
  stateRegistrationIsExempt?: boolean | null;
  responsiblePersonName?: string | null;
  responsiblePersonCpf?: string | null;
  responsiblePersonRole?: string | null;
  address?: BuyerProfileAddress | null;
  billingPreferredChannel?: string | null;
  billingContactName?: string | null;
  billingContactPhone?: string | null;
  billingContactEmail?: string | null;
  legalTermsAcceptedAt?: string | null;
  termsVersion?: string | null;
  updatedAt?: string | null;
}

export interface BuyerProfileCompleteness {
  isComplete: boolean;
  status: string;
  pendingFields: string[];
}

export interface BuyerProfileData {
  profile: BuyerProfile;
  completeness: BuyerProfileCompleteness;
}

export interface BuyerProfileUpdatePayload {
  personType: "PF" | "PJ";
  fullNameOrTradeName?: string;
  emailPrincipal: string;
  phonePrimary: string;
  phoneSecondary?: string;
  cpf?: string;
  birthDate?: string | null;
  cnpj?: string;
  corporateName?: string;
  tradeName?: string;
  stateRegistration?: string;
  stateRegistrationIsExempt?: boolean;
  responsiblePersonName?: string;
  responsiblePersonCpf?: string | null;
  responsiblePersonRole?: string;
  address: {
    zipCode: string;
    street: string;
    number: string;
    complement?: string;
    neighborhood: string;
    city: string;
    state: string;
    country: string;
  };
  billingPreferredChannel?: string;
  billingContactName?: string;
  billingContactPhone?: string;
  billingContactEmail?: string;
  acceptTerms?: boolean;
}

function cleanPart(value?: string | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export function formatProfileAddress(address?: Partial<BuyerProfileAddress> | null): string | null {
  if (!address) return null;
  const street = cleanPart(address.street);
  const number = cleanPart(address.number);
  const complement = cleanPart(address.complement);
  const neighborhood = cleanPart(address.neighborhood);
  const city = cleanPart(address.city);
  const state = cleanPart(address.state).toUpperCase();
  const zipCode = cleanPart(address.zipCode);

  if (!street && !city && !state) return null;

  const streetLine = [street, number].filter(Boolean).join(", ");
  const streetWithComplement = complement
    ? `${streetLine}${streetLine ? " " : ""}(${complement})`
    : streetLine;
  const cityState = [city, state].filter(Boolean).join("/");
  const locationParts = [neighborhood, cityState].filter(Boolean).join(", ");

  let result = [streetWithComplement, locationParts].filter(Boolean).join(" — ");
  if (zipCode) {
    result = result ? `${result} · CEP ${zipCode}` : `CEP ${zipCode}`;
  }
  return result || null;
}

const PENDING_FIELD_LABELS: Record<string, string> = {
  personType: "Tipo de pessoa (PF ou PJ)",
  fullNameOrTradeName: "Nome completo ou nome fantasia",
  emailPrincipal: "E-mail principal",
  phonePrimary: "Telefone ou WhatsApp",
  cpf: "CPF",
  birthDate: "Data de nascimento",
  cnpj: "CNPJ",
  corporateName: "Razão Social",
  tradeName: "Nome Fantasia",
  stateRegistration: "Inscrição Estadual (ou isenção)",
  stateRegistrationOrExempt: "Inscrição Estadual (ou isenção)",
  responsiblePersonName: "Nome do responsável",
  responsiblePersonCpf: "CPF do responsável",
  responsiblePersonRole: "Cargo do responsável",
  "address.zipCode": "CEP",
  "address.street": "Logradouro",
  "address.number": "Número",
  "address.neighborhood": "Bairro",
  "address.city": "Cidade",
  "address.state": "UF",
  legalTermsAcceptedAt: "Aceite dos Termos de Uso e Política de Privacidade",
};

export function formatPendingFieldLabel(field: string): string {
  const key = field.trim();
  return PENDING_FIELD_LABELS[key] ?? key;
}
