import { SITE_URL, getSiteUrl, isSiteIndexable } from "@/lib/site";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { WHATSAPP_DISPLAY, WHATSAPP_PHONE } from "@/lib/whatsapp";
import "./globals.css";

const inter = localFont({ src: "./fonts/inter-latin.woff2", weight: "400 700", variable: "--store-inter", display: "swap" });
const outfit = localFont({ src: "./fonts/outfit-latin.woff2", weight: "600 800", variable: "--store-outfit", display: "swap" });

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = getSiteUrl() || SITE_URL;
  const indexable = isSiteIndexable();

  return {
    metadataBase: new URL(siteUrl),
    alternates: { canonical: `${siteUrl}/` },
    title: "Rainha das Polpas | Loja Virtual 100% Fruta Natural",
    description:
      `Polpas de frutas 100% naturais, sem conservantes e ultracongeladas. Catálogo com 13 sabores autênticos. Peça direto no WhatsApp ${WHATSAPP_DISPLAY}.`,
    keywords: [
      "polpas de frutas",
      "polpa natural",
      "Rainha das Polpas",
      "polpa congelada",
      "mangaba",
      "caju",
      "acerola",
      "cajá",
      "graviola",
      "seriguela",
      "Ceará",
      "sucos naturais",
    ],
    authors: [{ name: "Sysotto Softwares", url: "https://sysotto.com" }],
    creator: "Sysotto Softwares",
    publisher: "Rainha das Polpas",
    openGraph: {
      title: "Rainha das Polpas | 100% Fruta Natural",
      description: "Polpas de frutas ultracongeladas sem conservantes. 13 sabores deliciosos direto para sua mesa.",
      url: siteUrl,
      siteName: "Rainha das Polpas",
      locale: "pt_BR",
      type: "website",
      images: [
        {
          url: `${siteUrl}/images/logo.png`,
          width: 800,
          height: 600,
          alt: "Rainha das Polpas",
        },
      ],
    },
    robots: indexable
      ? { index: true, follow: true }
      : { index: false, follow: false },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const siteUrl = getSiteUrl() || SITE_URL;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FoodEstablishment",
    "name": "Rainha das Polpas",
    "image": `${siteUrl}/images/logo.png`,
    "telephone": `+${WHATSAPP_PHONE}`,
    "url": siteUrl,
    "servesCuisine": "Polpas de Frutas Naturais",
    "address": {
      "@type": "PostalAddress",
      "addressRegion": "CE",
      "addressCountry": "BR",
    },
    "description":
      "Polpas de frutas 100% naturais, sem conservantes e com o máximo de sabor e nutrientes. Distribuição regional em pacotes de 1kg fracionados em 10x100g.",
  };

  return (
    <html lang="pt-BR" className={`${inter.variable} ${outfit.variable}`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="min-h-screen flex flex-col bg-[#fcfbfa] text-[#0A2540] antialiased">
        {children}
      </body>
    </html>
  );
}
