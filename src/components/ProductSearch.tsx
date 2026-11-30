"use client";

export function ProductSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div role="search" aria-label="Catálogo de polpas" className="relative w-full min-w-0 md:w-auto md:flex-1">
      <label htmlFor="product-search" className="sr-only">Buscar polpas por sabor</label>
      <svg className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-store-secondary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" strokeLinecap="round" />
      </svg>
      <input
        id="product-search"
        type="search"
        autoComplete="off"
        className="min-h-11 w-full rounded-full border border-slate-200 bg-store-muted py-2.5 pr-4 pl-10 text-base placeholder:text-store-secondary focus:bg-white sm:text-sm"
        placeholder="Buscar sabor (ex: mangaba, cajá, acerola, graviola)…"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
