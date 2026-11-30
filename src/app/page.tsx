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

function Storefront() {
  const [hydrated, setHydrated] = useState(false);
  const [search, setSearch] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const { totalItems, addItem, isAuthenticated } = useCart();
  const openCart = () => setCartOpen(true);
  const openAccount = () => setAccountOpen(true);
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
        cartCount={totalItems}
        search={search}
        onSearchChange={setSearch}
        onOpenCart={openCart}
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
          onAddToCart={(product, quantity) => {
            if (addItem(product, quantity)) openCart();
          }}
        />
        <About />
      </main>
      <Footer onOpenAccount={openAccount} isAuthenticated={isAuthenticated} />
      {!cartOpen && !accountOpen && <FloatingWhatsApp />}
      {cartOpen && <CartDrawer onOpenAccount={openAccount} onClose={() => setCartOpen(false)} />}
      {accountOpen && <CustomerAccountModal onClose={() => setAccountOpen(false)} />}
    </div>
  );
}

export default function Home() {
  return (
    <CartProvider>
      <Storefront />
    </CartProvider>
  );
}
