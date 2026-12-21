"use client";

import { useState } from "react";
import { type Product } from "@/data/products";
import { ProductCard } from "./ProductCard";
import { ProductDetailModal } from "./ProductDetailModal";
import { isProductAvailable, isRegionalProduct, matchesProductName, sortProductsByAvailability } from "@/lib/catalog";
import { useCart } from "@/hooks/useCart";

interface ProductGridProps {
  search?: string;
  onClearSearch?: () => void;
  onViewPrices?: () => void;
  isAuthenticated?: boolean;
  onPurchaseLogin?: () => void;
  hideDetails?: boolean;
  onAddToCart?: (product: Product, quantity?: number) => void;
}

export function ProductGrid({ search = "", onClearSearch, onViewPrices, isAuthenticated, onPurchaseLogin, hideDetails, onAddToCart }: ProductGridProps) {
  const { products, catalogMetadata, items, refreshCatalog, session } = useCart();
  const showStock = session?.status === "ACTIVE";
  const regionalState = session?.status === "ACTIVE" ? session.table.state : undefined;
  const requireLogin = session ? undefined : onPurchaseLogin;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const selectedProduct = products.find(({ id }) => id === selectedId);
  const [activeFilter, setActiveFilter] = useState<string>("todos");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [layoutOverride, setLayoutOverride] = useState<"cards" | "list" | null>(null);
  const applyOnlyAvailable = showStock && onlyAvailable;
  const layout: "cards" | "list" = layoutOverride ?? catalogMetadata?.presentation ?? "cards";
  const hasVisibleHeader = Boolean(catalogMetadata?.title || catalogMetadata?.introduction);

  function remaining(product: Product) {
    const inCart = items.find(({ productId }) => productId === product.id)?.quantity ?? 0;
    return Math.max(0, Math.min(999, product.availableQuantity ?? 0) - inCart);
  }

  const filterOptions = [
    { id: "todos", label: "Todos os 13 Sabores" },
    { id: "regional", label: "Típicas do Nordeste" },
    { id: "vitamina-c", label: "Ricas em Vitamina C" },
    { id: "cremosas", label: "Cremosas & Vitaminas" },
    { id: "digestivo", label: "Digestivas & Funcionais" },
  ];

  const filteredProducts = products.filter((product) => {
    if (!matchesProductName(product, search)) return false;
    if (applyOnlyAvailable && !isProductAvailable(product)) return false;
    if (activeFilter === "vitamina-c") {
      return product.tags.some((tag) => tag.includes("Vitamina C"));
    }
    if (activeFilter === "regional") {
      return isRegionalProduct(product);
    }
    if (activeFilter === "cremosas") {
      return product.tags.includes("Cremosa") || ["manga", "graviola", "goiaba", "morango"].includes(product.id);
    }
    if (activeFilter === "digestivo") {
      return (
        product.tags.includes("Digestivo") ||
        product.tags.includes("Calmante Natural") ||
        product.tags.includes("Funcional") ||
        product.tags.includes("Rica em Fibras")
      );
    }
    return true;
  });
  const displayedProducts = showStock ? sortProductsByAvailability(filteredProducts) : filteredProducts;

  return (
    <section id="produtos" aria-labelledby="catalog-title" className="pt-8 pb-14">
      <div className="mx-auto max-w-7xl px-5">
        {hasVisibleHeader ? (
          <header className="mb-5 space-y-1">
            <h2 id="catalog-title" className="font-display text-2xl font-bold text-sysotto-navy-dark sm:text-[28px]">
              {catalogMetadata?.title || "Catálogo de sabores"}
            </h2>
            {catalogMetadata?.introduction && (
              <p className="max-w-3xl text-sm text-store-secondary sm:text-[15px]">
                {catalogMetadata.introduction}
              </p>
            )}
          </header>
        ) : (
          <h2 id="catalog-title" className="sr-only">Catálogo de sabores</h2>
        )}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar sabores por categoria">
            {filterOptions.map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={activeFilter === filter.id}
                onClick={() => setActiveFilter(filter.id)}
                className={`touch-target rounded-full border px-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${
                  activeFilter === filter.id
                    ? "border-store-green bg-store-green text-white"
                    : "border-slate-200 bg-white text-sysotto-navy-dark hover:bg-emerald-50"
                }`}
              >
                {filter.label}
              </button>
            ))}
            {showStock && (
              <button
                type="button"
                aria-pressed={onlyAvailable}
                onClick={() => setOnlyAvailable((current) => !current)}
                className={`touch-target rounded-full border px-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${
                  onlyAvailable
                    ? "border-store-green bg-store-green text-white"
                    : "border-slate-200 bg-white text-sysotto-navy-dark hover:bg-emerald-50"
                }`}
              >
                Disponíveis agora
              </button>
            )}
          </div>
          {showStock && products.some(({ availableQuantity }) => availableQuantity === undefined) && (
            <button
              type="button"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await refreshCatalog();
                } finally {
                  setRefreshing(false);
                }
              }}
              className="touch-target rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold"
            >
              {refreshing ? "Consultando estoque…" : "Atualizar estoque"}
            </button>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label="Visualização do catálogo" className="inline-flex rounded-full border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                aria-pressed={layout === "cards"}
                onClick={() => setLayoutOverride("cards")}
                className="touch-target rounded-full px-3 text-xs font-semibold text-store-secondary transition-colors aria-pressed:bg-store-green aria-pressed:text-white"
              >
                Grade
              </button>
              <button
                type="button"
                aria-pressed={layout === "list"}
                onClick={() => setLayoutOverride("list")}
                className="touch-target rounded-full px-3 text-xs font-semibold text-store-secondary transition-colors aria-pressed:bg-store-green aria-pressed:text-white"
              >
                Lista
              </button>
            </div>
            <p role="status" className="text-sm font-medium text-store-secondary">
              {displayedProducts.length === 1 ? "1 sabor encontrado" : `${displayedProducts.length} sabores encontrados`}
            </p>
          </div>
        </div>

        {displayedProducts.length === 0 && (
          <div className="rounded-2xl border border-emerald-100 bg-white p-6 text-center">
            <p>Nenhum sabor encontrado. Tente outro nome ou filtro.</p>
            <button
              type="button"
              className="touch-target mt-2 rounded-lg px-4 font-semibold text-emerald-900 underline underline-offset-4"
              onClick={() => {
                onClearSearch?.();
                setActiveFilter("todos");
                setOnlyAvailable(false);
              }}
            >
              Limpar busca e filtros
            </button>
          </div>
        )}

        <div className={layout === "list" ? "flex flex-col gap-3" : "grid grid-cols-2 gap-3 min-[681px]:grid-cols-3 min-[681px]:gap-5 min-[1025px]:grid-cols-4"}>
          {displayedProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              layout={layout}
              onSelect={({ id }) => setSelectedId(id)}
              maxQuantity={remaining(product)}
              onAddToCart={onAddToCart}
              onPurchaseLogin={requireLogin && (() => {
                setSelectedId(product.id);
                requireLogin();
              })}
              onViewPrices={onViewPrices}
              isAuthenticated={isAuthenticated}
              showStock={showStock}
              regionalState={regionalState}
            />
          ))}
        </div>

        {/* Modal */}
        {selectedProduct && !hideDetails && <ProductDetailModal
          key={selectedProduct.id}
          product={selectedProduct}
          showStock={showStock}
          regionalState={regionalState}
          maxQuantity={remaining(selectedProduct)}
          onClose={() => setSelectedId(null)}
          onAddToCart={onAddToCart}
          onPurchaseLogin={requireLogin}
        />}
      </div>
    </section>
  );
}
