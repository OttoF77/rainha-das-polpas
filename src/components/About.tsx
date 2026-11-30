import Image from "next/image";
import { getAssetPath } from "@/lib/assets";

const qualityDetails = [
  { value: "100%", label: "Fruta natural e pura" },
  { value: "0%", label: "Conservantes artificiais" },
  { value: "10×100 g", label: "Porções por pacote de 1 kg" },
];

export function About() {
  return (
    <section id="sobre" aria-labelledby="quality-title" className="border-y border-slate-200 bg-white py-10">
      <div className="mx-auto grid max-w-7xl items-center gap-8 px-5 min-[1025px]:grid-cols-[.85fr_1.15fr]">
        <div className="relative aspect-4/3 overflow-hidden rounded-[20px] bg-store-muted">
          <Image
            src={getAssetPath("/images/about_production.jpg")}
            alt="Seleção de frutas tropicais frescas"
            fill
            sizes="(max-width: 1024px) 100vw, 44vw"
            className="object-cover"
          />
        </div>
        <div>
          <p className="mb-2 text-xs font-bold tracking-wide text-fern-green uppercase">Nossa produção e qualidade</p>
          <h2 id="quality-title" className="font-display text-[28px] leading-tight font-bold text-sysotto-navy-dark">
            Da fruta colhida no ponto certo ao congelamento rápido
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-store-secondary">
            Nosso despolpamento segue controle higiênico-sanitário para preservar vitaminas, fibras e o sabor
            das frutas do Brasil e do Nordeste, sem adição de água, açúcar, corantes ou conservantes.
          </p>
          <ul className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
            {qualityDetails.map(({ value, label }) => (
              <li key={value} className="rounded-xl border border-slate-200 bg-store-muted px-2 py-3 sm:px-3">
                <strong className="block font-display text-lg text-fern-green sm:text-xl">{value}</strong>
                <span className="block text-xs text-store-secondary">{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
