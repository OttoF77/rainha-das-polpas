"use client";

import { useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { Hero } from "@/components/Hero";
import { About } from "@/components/About";
import { ProductGrid } from "@/components/ProductGrid";
import { FloatingWhatsApp } from "@/components/FloatingWhatsApp";
import { Footer } from "@/components/Footer";
import { CartDrawer } from "@/components/CartDrawer";
import { CommercialLeadForm } from "@/components/CommercialLeadForm";
import { CustomerAccountModal } from "@/components/CustomerAccountModal";
import { CartProvider } from "@/contexts/CartContext";
import { useCart } from "@/hooks/useCart";
import { WHATSAPP_DISPLAY, buildWhatsAppUrl, generateOrderProtocol } from "@/lib/whatsapp";
import { sendOrderIntentTelemetry } from "@/services/regional-pricing-api";

function StorefrontContent({ portalLoginUrl }: { portalLoginUrl?: string }) {
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [account, setAccount] = useState<"account" | "profile" | "purchase" | null>(null);
  const { items, products, totalItems, addItem, isAuthenticated, session } = useCart();

  function handleFloatingWhatsAppClick() {
    if (!isAuthenticated || !session || items.length === 0) return;
    const mappedItems = items.flatMap((item) => {
      const product = products.find(({ id }) => id === item.productId);
      return product?.sysottoProductId
        ? [{ productId: product.sysottoProductId, quantity: item.quantity }]
        : [];
    });
    if (mappedItems.length === 0) return;
    sendOrderIntentTelemetry({
      protocol: generateOrderProtocol(),
      deliveryMode: "Entrega",
      customerName: session.user.name,
      items: mappedItems,
    });
  }
  const openCart = () => setCartOpen(true);
  const openAccount = () => setAccount("account");
  const openAccountProfile = () => setAccount("profile");
  const requireLogin = () => {
    setCartOpen(false);
    setAccount("purchase");
  };
  const viewPrices = isAuthenticated ? openCart : openAccount;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("carrinho") !== "1") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCartOpen(true);
    params.delete("carrinho");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);
  }, [isAuthenticated]);

  return (
    <div data-hydrated={hydrated} className="flex-1 flex flex-col">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-white focus:p-3">
        Ir para o conteúdo
      </a>
      <Navbar
        cartCount={isAuthenticated ? totalItems : 0}
        search={search}
        onSearchChange={setSearch}
        onOpenCart={isAuthenticated ? openCart : requireLogin}
        onOpenAccount={openAccount}
        isAuthenticated={isAuthenticated}
      />
      <main id="conteudo" className="flex-1" tabIndex={-1}>
        <Hero onViewPrices={viewPrices} isAuthenticated={isAuthenticated} />
        <ProductGrid
          search={search}
          onClearSearch={() => setSearch("")}
          onViewPrices={viewPrices}
          isAuthenticated={isAuthenticated}
          onPurchaseLogin={requireLogin}
          hideDetails={account !== null}
          onAddToCart={(product, quantity) => {
            if (addItem(product, quantity)) openCart();
          }}
        />
        <About />
        <section
          id="atacado"
          aria-labelledby="commercial-lead-title"
          className="border-b border-slate-200 bg-[linear-gradient(135deg,#ecfdf5_0%,#fff_55%,#fffbeb_100%)] py-10"
        >
          <div className="mx-auto grid max-w-7xl items-start gap-8 px-5 min-[1025px]:grid-cols-[.9fr_1.1fr]">
            <div className="space-y-3">
              <p className="text-xs font-bold tracking-wide text-fern-green uppercase">
                Atacado, Food Service & Expansão
              </p>
              <h2 id="commercial-lead-title" className="font-display text-[28px] leading-tight font-bold text-sysotto-navy-dark">
                Cote grandes volumes ou peça atendimento na sua região
              </h2>
              <p className="text-[15px] leading-relaxed text-store-secondary">
                Atendemos lanchonetes, açaiterias, restaurantes, mercados e distribuidores com fornecimento
                recorrente direto da fábrica. Ainda não atendemos sua UF? Deixe seu contato para entrar na
                nossa lista prioritária de expansão regional.
              </p>
              <a
                href={buildWhatsAppUrl("Olá! Gostaria de cotar atacado / food service ou consultar atendimento na minha região.")}
                target="_blank"
                rel="noopener noreferrer"
                className="touch-target rounded-xl border border-store-green bg-white px-4 text-sm font-bold text-store-green hover:bg-emerald-50"
              >
                Falar no WhatsApp {WHATSAPP_DISPLAY}
              </a>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <CommercialLeadForm
                key={session?.user.id ?? "visitor"}
                defaultInterest="WHOLESALE_FOOD_SERVICE"
                defaultName={session?.user.name}
                defaultEmail={session?.user.email}
                headingId="commercial-lead-title"
              />
            </div>
          </div>
        </section>
      </main>
      <Footer onOpenAccount={openAccount} isAuthenticated={isAuthenticated} portalLoginUrl={portalLoginUrl} />
      {!(cartOpen && isAuthenticated) && !account && <FloatingWhatsApp onWhatsAppClick={handleFloatingWhatsAppClick} />}
      {cartOpen && isAuthenticated && (
        <CartDrawer onOpenAccount={openAccount} onEditAddress={openAccountProfile} onClose={() => setCartOpen(false)} />
      )}
      {account && (
        <CustomerAccountModal
          purchaseLogin={account === "purchase"}
          initialTab={account === "profile" ? "profile" : undefined}
          onClose={() => setAccount(null)}
          onOpenCart={() => {
            setAccount(null);
            setCartOpen(true);
          }}
        />
      )}
    </div>
  );
}

export function Storefront({ portalLoginUrl }: { portalLoginUrl?: string }) {
  return (
    <CartProvider>
      <StorefrontContent portalLoginUrl={portalLoginUrl} />
    </CartProvider>
  );
}
