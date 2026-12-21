"use client";

import { useState } from "react";
import { Modal } from "./Modal";
import { validQuantity } from "@/lib/cart";
import { availabilityLabel, getStockStatus, stockBadgeLabel } from "@/lib/catalog";
import Image from "next/image";
import { Product } from "@/data/products";
import { getAssetPath } from "@/lib/assets";
import { buildRestockWhatsAppUrl, buildWhatsAppUrl } from "@/lib/whatsapp";

interface ProductDetailModalProps {
  product: Product;
  maxQuantity?: number;
  showStock?: boolean;
  regionalState?: string;
  onClose: () => void;
  onPurchaseLogin?: () => void;
  onAddToCart?: (product: Product, quantity?: number) => void;
}

const UPDATED_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function formatUpdatedDate(iso?: string): string | null {
  if (!iso) return null;
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return null;
  return UPDATED_DATE_FORMATTER.format(new Date(timestamp));
}

export function ProductDetailModal({ product, maxQuantity = Math.min(999, product.availableQuantity ?? 0), onClose, onAddToCart, onPurchaseLogin, showStock, regionalState }: ProductDetailModalProps) {
  const [quantity, setQuantity] = useState("1");
  const [activeIndex, setActiveIndex] = useState(0);
  const gallery = product.imagens && product.imagens.length > 0
    ? product.imagens
    : [{ url: product.imagemTemporaria, altText: "" }];
  const safeIndex = activeIndex >= 0 && activeIndex < gallery.length ? activeIndex : 0;
  const activeImage = gallery[safeIndex];
  const hasGallery = gallery.length > 1;
  const updatedLabel = formatUpdatedDate(product.atualizadoEmUtc);
  const amount = Number(quantity);
  const canAdd = validQuantity(amount) && amount <= maxQuantity;
  const stockStatus = getStockStatus(product.availableQuantity);
  const stockBadge = stockBadgeLabel(product.availableQuantity);
  const publiclyOutOfStock = !showStock && product.inStock === false;
  const limitReached = maxQuantity === 0 && (product.availableQuantity ?? 0) > 0;
  const stockTextClass = stockStatus === "out"
    ? "text-red-700"
    : limitReached || stockStatus === "low"
      ? "text-amber-800"
      : stockStatus === "in_stock"
        ? "text-fern-green"
        : "text-store-secondary";

  return (
    <Modal labelId="modal-product-title" onClose={onClose}>
      <div className="relative flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-emerald-100 bg-white shadow-xl">
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-10 p-2.5 rounded-full bg-white/90 text-sysotto-navy-dark hover:bg-gray-100 transition-colors shadow-xs touch-target focus:outline-hidden focus:ring-2 focus:ring-fruit-salad"
          aria-label="Fechar detalhes da polpa"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {/* Modal Image Header */}
        <div className="relative aspect-video w-full shrink-0 bg-amber-50 max-sm:max-h-[33dvh]">
          <Image
            src={getAssetPath(activeImage.url)}
            alt={activeImage.altText ?? ""}
            fill
            sizes="(max-width: 639px) 100vw, 560px"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
          {hasGallery && (
            <>
              <button
                type="button"
                aria-label="Foto anterior"
                onClick={() => setActiveIndex((current) => (current - 1 + gallery.length) % gallery.length)}
                className="touch-target absolute top-1/2 left-3 z-10 -translate-y-1/2 rounded-full bg-white/90 text-sysotto-navy-dark shadow-xs transition-colors hover:bg-white"
              >
                <span aria-hidden="true">‹</span>
              </button>
              <button
                type="button"
                aria-label="Próxima foto"
                onClick={() => setActiveIndex((current) => (current + 1) % gallery.length)}
                className="touch-target absolute top-1/2 right-3 z-10 -translate-y-1/2 rounded-full bg-white/90 text-sysotto-navy-dark shadow-xs transition-colors hover:bg-white"
              >
                <span aria-hidden="true">›</span>
              </button>
            </>
          )}
          <div className="absolute bottom-4 left-4 right-4 text-white">
            <p className="text-[11px] font-bold tracking-wide text-harvest-gold uppercase">Ficha nutricional</p>
            <h2 id="modal-product-title" className="font-display text-2xl font-bold leading-tight text-white sm:text-3xl">
              {product.nome}
            </h2>
            <p className="mt-1 text-xs text-white italic">{product.nomeCientifico} • {product.unidadePadrao}</p>
          </div>
        </div>

        {/* Modal Body */}
        <div role="region" aria-label="Informações da polpa" tabIndex={0} className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-4 focus-visible:-outline-offset-4 sm:p-6">
          {hasGallery && (
            <div className="space-y-2">
              <div
                role="group"
                aria-label={`Galeria de fotos de ${product.nome}`}
                className="flex flex-wrap gap-2"
              >
                {gallery.map((img, idx) => (
                  <button
                    key={img.assetId ?? img.url}
                    type="button"
                    aria-pressed={idx === safeIndex}
                    aria-label={img.altText ? `Ver foto ${idx + 1}: ${img.altText}` : `Ver foto ${idx + 1} de ${product.nome}`}
                    onClick={() => setActiveIndex(idx)}
                    className={`touch-target overflow-hidden rounded-lg border-2 p-0.5 transition-colors ${
                      idx === safeIndex
                        ? "border-store-green"
                        : "border-slate-200 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <Image
                      src={getAssetPath(img.url)}
                      alt=""
                      width={64}
                      height={48}
                      className="h-12 w-16 rounded-md object-cover"
                    />
                  </button>
                ))}
              </div>
              {activeImage.altText && (
                <p className="text-xs text-store-secondary">{activeImage.altText}</p>
              )}
            </div>
          )}
          {/* Tags */}
          <div className="flex flex-wrap gap-1.5">
            {product.tags.map((tag) => (
              <span
                key={tag}
                className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
              >
                {tag}
              </span>
            ))}
          </div>
          <div>
            <h3 className="mb-1 text-xs font-bold text-store-secondary uppercase">Sobre a fruta e o sabor</h3>
            <p className="text-sm text-sysotto-navy-dark leading-relaxed">
              {product.descricaoCurta}
            </p>
          </div>

          {/* Health Benefits List */}
          <div>
            <h3 className="mb-2 text-xs font-bold text-store-secondary uppercase">Principais benefícios</h3>
            <ul className="space-y-2">
              {product.beneficios.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-sm text-sysotto-navy-dark/90">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-black shrink-0 mt-0.5">
                    ✓
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 rounded-xl bg-store-muted p-3 text-store-secondary">
            <table className="w-full text-sm text-left">
              <caption className="text-left font-bold mb-2">Informações nutricionais</caption>
              <tbody>
                {["Valor energético", "Carboidratos", "Proteínas", "Gorduras totais", "Fibras alimentares", "Sódio"].map(
                  (label) => (
                    <tr key={label} className="border-b">
                      <th scope="row" className="py-2 font-medium">
                        {label}
                      </th>
                      <td>Consultar rótulo</td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
            <p className="text-xs">Consulte os valores nutricionais no rótulo da embalagem.</p>
            <p className="text-xs">
              Mantenha congelado e siga a temperatura, a validade e as instruções indicadas no rótulo da embalagem. Não recongele após descongelar.
            </p>
          </div>
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] font-bold text-fern-green">Preços regionais disponíveis no carrinho após o login.</p>
          {updatedLabel && product.atualizadoEmUtc && (
            <p className="text-xs text-store-secondary">
              Catálogo atualizado em <time dateTime={product.atualizadoEmUtc}>{updatedLabel}</time>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white p-4">
          {showStock && (
            <div className="flex w-full flex-wrap items-center gap-2">
              <p className={`text-sm font-semibold ${stockTextClass}`}>
                {limitReached
                  ? "Limite atingido no carrinho"
                  : availabilityLabel(product.availableQuantity)}
              </p>
              {stockStatus === "low" && stockBadge && (
                <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-950">
                  {stockBadge}
                </span>
              )}
            </div>
          )}
          {publiclyOutOfStock && (
            <p className="w-full text-sm font-semibold text-store-secondary">
              Indisponível no momento
            </p>
          )}
          {onPurchaseLogin ? (
            <button type="button" onClick={onPurchaseLogin} className="touch-target flex-1 rounded-lg bg-store-green px-3 py-2 text-sm font-bold text-white hover:bg-fern-green">
              Entrar ou cadastrar para comprar
            </button>
          ) : onAddToCart && (
            <>
              <div className="inline-flex rounded-[10px] border border-slate-200">
                <button type="button" disabled={maxQuantity === 0 || amount === 1} onClick={() => setQuantity(String(Math.max(1, Math.min(maxQuantity, Math.floor(amount) - 1))))} className="touch-target rounded-l-[10px] bg-store-muted text-lg font-bold" aria-label="Diminuir quantidade">
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, maxQuantity)}
                  disabled={maxQuantity === 0}
                  step={1}
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  className="w-12 text-center text-sm font-bold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  aria-label="Quantidade em pacotes"
                  aria-invalid={maxQuantity > 0 && !canAdd}
                  aria-describedby={maxQuantity > 0 && !canAdd ? "quantity-help" : undefined}
                />
                <button type="button" disabled={maxQuantity === 0 || amount >= maxQuantity} onClick={() => setQuantity(String(Math.min(maxQuantity, Math.floor(amount) + 1)))} className="touch-target rounded-r-[10px] bg-store-muted text-lg font-bold" aria-label="Aumentar quantidade">
                  +
                </button>
              </div>
              <button
                type="button"
                disabled={!canAdd}
                onClick={() => {
                  onAddToCart(product, Number(quantity));
                  onClose();
                }}
                className="touch-target flex-1 rounded-lg bg-store-green px-3 py-2 text-center text-sm font-bold text-white transition-colors hover:bg-fern-green disabled:opacity-60"
              >
                Adicionar ao Carrinho
              </button>
              {maxQuantity > 0 && !canAdd && (
                <p id="quantity-help" role="alert" className="order-last w-full text-sm text-red-700">
                  {maxQuantity === 1 ? "Escolha 1 pacote." : `Escolha de 1 a ${maxQuantity} pacotes inteiros.`}
                </p>
              )}
            </>
          )}

          <a
            href={
              showStock && stockStatus === "out"
                ? buildRestockWhatsAppUrl(product, regionalState)
                : buildWhatsAppUrl(`Olá! Gostaria de tirar dúvidas sobre ${product.nome}.`)
            }
            target="_blank"
            rel="noopener noreferrer"
            className={
              showStock && stockStatus === "out"
                ? "touch-target rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-bold text-fern-green transition-colors hover:bg-emerald-100"
                : "touch-target rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-50"
            }
          >
            {showStock && stockStatus === "out" ? "Consultar reposição" : "WhatsApp"}
          </a>
        </div>
      </div>
    </Modal>
  );
}
