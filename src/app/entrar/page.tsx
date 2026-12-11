import type { Metadata } from "next";
import Link from "next/link";
import { CustomerAccount } from "@/components/CustomerAccount";
import { CartProvider } from "@/contexts/CartContext";

export const metadata: Metadata = {
  title: "Área do Cliente | Rainha das Polpas",
  alternates: { canonical: "/entrar" },
  robots: { index: false, follow: false },
};

export default function BuyerLoginPage() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-10">
      <Link href="/" className="touch-target mb-4 rounded-sm text-sm font-bold text-store-green hover:underline">
        Voltar à loja
      </Link>
      <CartProvider>
        <CustomerAccount />
      </CartProvider>
    </main>
  );
}
