import Image from "next/image";
import { getAssetPath } from "@/lib/assets";

export function Hero({ onViewPrices, isAuthenticated }: { onViewPrices: () => void; isAuthenticated: boolean }) {
  return (
    <section className="border-b border-slate-200 bg-[linear-gradient(135deg,#fffbeb_0%,#fff_55%,#ecfdf5_100%)] py-7">
      <div className="mx-auto grid max-w-7xl items-center gap-8 px-5 min-[1025px]:grid-cols-[1.25fr_.95fr]">
        <div>
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900">
            <span className="size-2 rounded-full bg-fruit-salad" aria-hidden="true" />
            13 Sabores Oficiais • Direto da Fábrica
          </p>
          <h1 className="mb-3 font-display text-[clamp(28px,3.6vw,42px)] leading-[1.12] font-extrabold text-sysotto-navy-dark">
            Vitrine de Polpas{" "}
            <span className="bg-linear-to-r from-fern-green via-emerald-700 to-amber-800 bg-clip-text text-transparent">100% Naturais</span>
          </h1>
          <p className="mb-4 max-w-[600px] text-base leading-relaxed text-store-secondary">
            Frutas rigorosamente selecionadas, ultracongeladas e fracionadas em pacotes de 1 kg (10×100 g).
            Monte seu pedido e acompanhe a entrega na sua conta.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-harvest-gold bg-white px-4 py-3 text-[13px]">
            <p>
              <span aria-hidden="true">{isAuthenticated ? "✓ " : "🔒 "}</span>
              <strong>Preços por região.</strong>{" "}
              {isAuthenticated
                ? "Consulte a tabela com frete do seu estado no carrinho."
                : "Entre ou cadastre-se para liberar a tabela com frete do seu estado."}
            </p>
            <button
              type="button"
              onClick={onViewPrices}
              className="touch-target rounded-[10px] bg-sysotto-navy-dark px-3 text-xs font-bold text-white hover:bg-sysotto-navy-light"
              aria-haspopup="dialog"
            >
              {isAuthenticated ? "Ver preços no carrinho" : "Entrar / Cadastrar"}
            </button>
          </div>
        </div>
        <div className="relative">
          <div className="relative aspect-4/3 overflow-hidden rounded-[22px] border-4 border-white shadow-lg">
            <Image
              src={getAssetPath("/images/storefront-hero.webp")}
              alt="Embalagens de polpas cercadas por frutas tropicais frescas"
              fill
              sizes="(max-width: 1024px) 100vw, 45vw"
              className="object-cover"
              preload
            />
          </div>
          <div className="absolute -bottom-3 -left-3 hidden items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-lg min-[681px]:flex">
            <strong className="grid size-[38px] place-items-center rounded-[10px] bg-emerald-100 text-lg text-fern-green">13</strong>
            <div>
              <p className="text-[13px] font-bold">Sabores Naturais</p>
              <p className="text-[11px] text-store-secondary">Inclui Mangaba, Cajá e Seriguela</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
