"use client";

import Image from "next/image";
import { getAssetPath } from "@/lib/assets";
import { formatMoney, itemExceedsStock, type CartItem as CartItemModel } from "@/lib/cart";
import { availabilityLabel } from "@/lib/catalog";
import { useCart } from "@/hooks/useCart";

const control = "touch-target rounded-lg border border-slate-200 bg-white text-sm font-bold hover:bg-store-muted disabled:opacity-50";

export function CartItem({ item }: { item: CartItemModel }) {
  const { products, updateQuantity, removeItem, session } = useCart();
  const product = products.find(({ id }) => id === item.productId);
  const available = product?.availableQuantity;
  const hasStockConflict = session?.status === "ACTIVE" && itemExceedsStock(item, product);

  return (
    <li className={`flex flex-wrap items-center gap-2.5 rounded-xl border p-2.5 ${hasStockConflict ? "border-red-300 bg-red-50/40" : "border-slate-200 bg-white"}`}>
      <Image
        src={getAssetPath(item.image)}
        alt=""
        width={52}
        height={52}
        className="size-[52px] rounded-lg bg-amber-50 object-cover"
      />
      <div className="min-w-24 flex-1">
        <h3 className="text-sm font-bold text-sysotto-navy-dark">{item.name}</h3>
        <p className="mt-0.5 text-xs text-store-secondary">
          {item.subtotal === undefined ? "Sob consulta" : formatMoney(item.subtotal)}
          {" • "}
          <output aria-label={`Quantidade de ${item.name}`}>{item.quantity} {item.quantity === 1 ? "pacote" : "pacotes"}</output>
        </p>
        {item.unitPrice !== undefined && <p className="text-xs text-store-secondary">{formatMoney(item.unitPrice)} por pacote</p>}
        {session?.status === "ACTIVE" && (
          <p className={`text-xs ${hasStockConflict ? "font-semibold text-red-700" : "text-store-secondary"}`}>
            {availabilityLabel(available)}
          </p>
        )}
      </div>
      <div className="ml-auto flex gap-1.5">
        <button type="button" className={control} aria-label={`Diminuir quantidade de ${item.name}`} onClick={() => updateQuantity(item.productId, item.quantity - 1)}>
          −
        </button>
        <button type="button" className={control} aria-label={`Aumentar quantidade de ${item.name}`} onClick={() => updateQuantity(item.productId, item.quantity + 1)} disabled={item.quantity >= Math.min(999, available ?? 0)}>
          +
        </button>
        <button type="button" className={`${control} text-red-700`} aria-label={`Remover ${item.name}`} onClick={() => removeItem(item.productId)}>
          ×
        </button>
      </div>
    </li>
  );
}
