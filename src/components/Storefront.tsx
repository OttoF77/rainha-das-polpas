"use client";

import { useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { Hero } from "@/components/Hero";
import { About } from "@/components/About";
import { ProductGrid } from "@/components/ProductGrid";
import { FloatingWhatsApp } from "@/components/FloatingWhatsApp";
import { Footer } from "@/components/Footer";
import { CartDrawer } from "@/components/CartDrawer";
import { CustomerAccountModal } from "@/components/CustomerAccountModal";
import { CartProvider } from "@/contexts/CartContext";
import { useCart } from "@/hooks/useCart";

function StorefrontContent({ portalLoginUrl }: { portalLoginUrl?: string }) {
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [account, setAccount] = useState<"account" | "purchase" | null>(null);
  const { totalItems, addItem, isAuthenticated } = useCart();
  const openCart = () => setCartOpen(true);
  const openAccount = () => setAccount("account");
  const requireLogin = () => {
    setCartOpen(false);
    setAccount("purchase");
  };
  const viewPrices = isAuthenticated ? openCart : openAccount;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHydrated(true);
  }, []);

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
      </main>
      <Footer onOpenAccount={openAccount} isAuthenticated={isAuthenticated} portalLoginUrl={portalLoginUrl} />
      {!(cartOpen && isAuthenticated) && !account && <FloatingWhatsApp />}
      {cartOpen && isAuthenticated && <CartDrawer onOpenAccount={openAccount} onClose={() => setCartOpen(false)} />}
      {account && <CustomerAccountModal purchaseLogin={account === "purchase"} onClose={() => setAccount(null)} />}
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
