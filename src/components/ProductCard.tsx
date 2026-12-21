import Image from "next/image";
import { Product } from "@/data/products";
import { getAssetPath } from "@/lib/assets";
import { availabilityLabel, getStockStatus, isRegionalProduct, stockBadgeLabel } from "@/lib/catalog";
import { buildRestockWhatsAppUrl, buildWhatsAppUrl } from "@/lib/whatsapp";

interface ProductCardProps {
  product: Product;
  layout?: "cards" | "list";
  maxQuantity?: number;
  showStock?: boolean;
  regionalState?: string;
  onSelect: (product: Product) => void;
  onAddToCart?: (product: Product) => void;
  onPurchaseLogin?: () => void;
  onViewPrices?: () => void;
  isAuthenticated?: boolean;
}

export function ProductCard({ product, layout = "cards", maxQuantity = product.availableQuantity ?? 0, onSelect, onAddToCart, onPurchaseLogin, onViewPrices, isAuthenticated, showStock, regionalState }: ProductCardProps) {
  const isList = layout === "list";
  const purchaseClassName = "touch-target gap-1 rounded-[10px] bg-store-green px-2 py-2 text-center text-[13px] font-bold text-white transition-colors hover:bg-fern-green disabled:opacity-60";
  const stockStatus = getStockStatus(product.availableQuantity);
  const stockBadge = showStock ? stockBadgeLabel(product.availableQuantity) : null;
  const publiclyOutOfStock = !showStock && product.inStock === false;
  const limitReached = maxQuantity === 0 && (product.availableQuantity ?? 0) > 0;
  const primaryAlt = product.imagens?.[0]?.altText ?? "";
  const stockTextClass = limitReached || stockStatus === "low"
    ? "text-amber-800"
    : stockStatus === "out"
      ? "text-red-700"
      : stockStatus === "in_stock"
        ? "text-fern-green"
        : "text-store-secondary";

  return (
    <article className={`flex min-w-0 overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-xs ${isList ? "flex-col sm:flex-row" : "flex-col"}`}>
      <div className={`relative bg-amber-50 ${isList ? "aspect-4/3 shrink-0 sm:aspect-auto sm:w-44" : "aspect-4/3"}`}>
        <Image
          src={getAssetPath(product.imagemTemporaria)}
          alt={primaryAlt}
          fill
          sizes={isList ? "(max-width: 639px) 100vw, 176px" : "(max-width: 680px) 50vw, (max-width: 1024px) 33vw, 25vw"}
          className={`object-cover ${(showStock && stockStatus === "out") || publiclyOutOfStock ? "opacity-75 grayscale-[30%]" : ""}`}
        />
        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1 text-[11px] font-bold">
          <span className="rounded-full bg-white px-2 py-1 text-fern-green">100% Polpa</span>
          {isRegionalProduct(product) && <span className="rounded-full bg-harvest-gold px-2 py-1 text-sysotto-navy-dark">Regional</span>}
        </div>
        {stockBadge ? (
          <span
            className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-1 text-[11px] font-bold shadow-xs ${
              stockStatus === "out"
                ? "bg-red-700 text-white"
                : "border border-amber-300 bg-amber-100 text-amber-950"
            }`}
          >
            {stockBadge}
          </span>
        ) : publiclyOutOfStock ? (
          <span className="absolute top-2.5 right-2.5 rounded-full bg-slate-800/90 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs">
            Indisponível no momento
          </span>
        ) : null}
      </div>

      <div className={`flex min-w-0 flex-1 flex-col p-3 sm:p-4 ${isList ? "min-[860px]:flex-row min-[860px]:items-center min-[860px]:gap-5" : ""}`}>
        <div className={`flex min-w-0 flex-1 flex-col ${isList ? "" : ""}`}>
          <h3 className="font-display text-lg font-bold leading-tight text-sysotto-navy-dark">{product.nome}</h3>
          <p className="mt-0.5 text-xs text-store-secondary italic">{product.nomeCientifico}</p>
          <p className="mt-2 self-start rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-bold text-fern-green">{product.unidadePadrao}</p>
          <p className={`mt-2 text-[13px] leading-relaxed text-store-secondary ${isList ? "line-clamp-3" : "line-clamp-2"}`}>
            {product.descricaoCurta}
          </p>

          {showStock && (
            <p className={`mt-2 text-xs font-semibold ${stockTextClass}`}>
              {limitReached
                ? "Limite atingido no carrinho"
                : stockStatus === "out"
                  ? "Temporariamente sem estoque"
                  : availabilityLabel(product.availableQuantity)}
            </p>
          )}
        </div>

        <div className={`space-y-2.5 pt-3 ${isList ? "min-[860px]:w-64 min-[860px]:shrink-0 min-[860px]:pt-0" : "mt-auto"}`}>
          {onViewPrices && (
            <button
              type="button"
              onClick={onViewPrices}
              aria-haspopup="dialog"
              className="touch-target w-full justify-start rounded-[10px] border border-slate-200 bg-store-muted px-3 py-2 text-left text-xs font-bold hover:bg-emerald-50"
            >
              <span><span aria-hidden="true">{isAuthenticated ? "› " : "🔒 "}</span>{isAuthenticated ? "Preço regional no carrinho" : "Entre para ver o preço"}</span>
            </button>
          )}
          <div className="grid gap-2 min-[681px]:grid-cols-2">
            <button
              type="button"
              onClick={() => onSelect(product)}
              className="touch-target rounded-[10px] border border-slate-200 bg-store-muted px-2 py-2 text-[13px] font-bold transition-colors hover:bg-slate-100"
              aria-label={`Detalhes de ${product.nome}`}
            >
              Detalhes
            </button>

            {onPurchaseLogin || onAddToCart || maxQuantity === 0 ? (
              <button
                type="button"
                disabled={!onPurchaseLogin && maxQuantity === 0}
                onClick={onPurchaseLogin ?? (() => onAddToCart?.(product))}
                className={purchaseClassName}
                aria-label={`Adicionar ${product.nome} ao carrinho`}
              >
                <span aria-hidden="true">+</span> Adicionar
              </button>
            ) : (
              <a
                href={buildWhatsAppUrl(`Olá! Gostaria de pedir ${product.nome} (${product.unidadePadrao}).`)}
                target="_blank"
                rel="noopener noreferrer"
                className={purchaseClassName}
              >
                Pedir
              </a>
            )}
          </div>
          {showStock && stockStatus === "out" && (
            <a
              href={buildRestockWhatsAppUrl(product, regionalState)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Consultar reposição de ${product.nome} pelo WhatsApp`}
              className="touch-target flex w-full items-center justify-center rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-center text-xs font-bold text-fern-green transition-colors hover:bg-emerald-100"
            >
              Consultar reposição
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
