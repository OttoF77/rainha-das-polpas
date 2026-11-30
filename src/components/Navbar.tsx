"use client";

import Image from "next/image";
import { getAssetPath } from "@/lib/assets";
import { WHATSAPP_DISPLAY, buildWhatsAppUrl } from "@/lib/whatsapp";
import { ProductSearch } from "./ProductSearch";

interface NavbarProps {
  cartCount: number;
  search: string;
  onSearchChange: (value: string) => void;
  onOpenCart: () => void;
  onOpenAccount: () => void;
  isAuthenticated: boolean;
}

export function Navbar({ cartCount, search, onSearchChange, onOpenCart, onOpenAccount, isAuthenticated }: NavbarProps) {
  return (
    <>
      <div id="inicio" className="bg-sysotto-navy-dark text-xs text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 px-5">
          <span className="pt-2 sm:py-2">Polpas 100% naturais sem conservantes • Pacotes 1 kg (10 porções de 100 g)</span>
          <a
            href={buildWhatsAppUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="touch-target rounded-sm text-harvest-gold hover:underline focus-visible:outline-harvest-gold"
          >
            WhatsApp&nbsp;<strong>{WHATSAPP_DISPLAY}</strong>
          </a>
        </div>
      </div>
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-3 px-5 py-3">
          <a href="#inicio" className="touch-target shrink-0 gap-2.5 rounded-lg">
            <Image
              src={getAssetPath("/images/logo.png")}
              alt=""
              width={46}
              height={46}
              className="size-[46px] rounded-full border border-harvest-gold/70 bg-white object-contain"
              preload
            />
            <span>
              <span className="block font-display text-lg leading-tight font-extrabold text-sysotto-navy-dark">Rainha das Polpas</span>{" "}
              <span className="block text-[11px] font-bold tracking-wide text-fern-green">100% FRUTA NATURAL</span>
            </span>
          </a>

          <ProductSearch value={search} onChange={onSearchChange} />

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAccount}
              className="touch-target rounded-xl bg-sysotto-navy-dark px-3 text-[13px] font-bold text-white hover:bg-sysotto-navy-light sm:px-4"
              aria-haspopup="dialog"
            >
              {isAuthenticated ? "Minha conta" : "Entrar / Cadastrar"}
            </button>
            <button
              type="button"
              onClick={onOpenCart}
              className="touch-target gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-bold text-sysotto-navy-dark hover:bg-slate-50"
              aria-haspopup="dialog"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 7h12l1 13H5L6 7Z" strokeLinejoin="round" />
                <path d="M9 7V6a3 3 0 0 1 6 0v1" strokeLinecap="round" />
              </svg>
              <span>Carrinho</span>{" "}
              <span key={cartCount} className="cart-badge inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-store-green px-1.5 text-xs text-white">
                {cartCount}
              </span>{" "}
              <span className="sr-only">{cartCount === 1 ? "pacote" : "pacotes"}</span>
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
