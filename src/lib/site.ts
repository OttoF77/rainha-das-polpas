export const DEFAULT_SITE_URL = "https://rainhadaspolpas.sysotto.com";

export function getSiteUrl(): string {
  return (process.env.SYSOTTO_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
}

export function isSiteIndexable(): boolean {
  return process.env.SYSOTTO_SITES_INDEXABLE === "true";
}

export const SITE_URL = getSiteUrl();
