import Image from "next/image";
import { Product } from "@/data/products";
import { getAssetPath } from "@/lib/assets";
import { availabilityLabel, isRegionalProduct } from "@/lib/catalog";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

interface ProductCardProps {
  product: Product;
  maxQuantity?: number;
  showStock?: boolean;
  onSelect: (product: Product) => void;
  onAddToCart?: (product: Product) => void;
  onPurchaseLogin?: () => void;
  onViewPrices?: () => void;
  isAuthenticated?: boolean;
}

export function ProductCard({ product, maxQuantity = product.availableQuantity ?? 0, onSelect, onAddToCart, onPurchaseLogin, onViewPrices, isAuthenticated, showStock }: ProductCardProps) {
  const purchaseClassName = "touch-target gap-1 rounded-[10px] bg-store-green px-2 py-2 text-center text-[13px] font-bold text-white transition-colors hover:bg-fern-green disabled:opacity-60";

  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-xs">
      <div className="relative aspect-4/3 bg-amber-50">
        <Image
          src={getAssetPath(product.imagemTemporaria)}
          alt=""
          fill
          sizes="(max-width: 680px) 50vw, (max-width: 1024px) 33vw, 25vw"
          className="object-cover"
        />
        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1 text-[11px] font-bold">
          <span className="rounded-full bg-white px-2 py-1 text-fern-green">100% Polpa</span>
          {isRegionalProduct(product) && <span className="rounded-full bg-harvest-gold px-2 py-1 text-sysotto-navy-dark">Regional</span>}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <h3 className="font-display text-lg font-bold leading-tight text-sysotto-navy-dark">{product.nome}</h3>
        <p className="mt-0.5 text-xs text-store-secondary italic">{product.nomeCientifico}</p>
        <p className="mt-2 self-start rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-bold text-fern-green">{product.unidadePadrao}</p>
        <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-store-secondary">
          {product.descricaoCurta}
        </p>

        {showStock && (
          <p className="mt-2 text-xs font-semibold text-store-secondary">
            {maxQuantity === 0 && (product.availableQuantity ?? 0) > 0
              ? "Limite atingido no carrinho"
              : availabilityLabel(product.availableQuantity)}
          </p>
        )}

        <div className="mt-auto space-y-2.5 pt-3">
          {onViewPrices && (
            <button
              type="button"
              onClick={onViewPrices}
              aria-haspopup="dialog"
              className="touch-target w-full justify-start rounded-[10px] border border-slate-200 bg-store-muted px-3 py-2 text-left text-xs font-bold hover:bg-emerald-50"
            >
              <span><span aria-hidden="true">{isAuthenticated ? "› " : "🔒 "}</span>{isAuthenticated ? "Preço regional no carrinho" : "Entre para ver preço regional"}</span>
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
        </div>
      </div>
    </article>
  );
}
