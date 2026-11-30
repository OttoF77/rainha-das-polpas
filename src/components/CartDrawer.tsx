"use client";

import { useEffect, useRef, useState } from "react";
import { useCart } from "@/hooks/useCart";
import { formatMoney, type CartItem as CartItemModel } from "@/lib/cart";
import { WHATSAPP_DISPLAY, formatWhatsAppOrderMessage, buildWhatsAppUrl, generateOrderProtocol } from "@/lib/whatsapp";
import type { Product } from "@/data/products";
import type { StoreOrder } from "@/types/regional-pricing";
import { Modal } from "./Modal";
import { CartItem } from "./CartItem";

function exceedsStock(item: CartItemModel, product?: Product) {
  return !product?.sysottoProductId || item.quantity > (product.availableQuantity ?? 0);
}

export function CartDrawer({ onClose, onOpenAccount }: { onClose: () => void; onOpenAccount: () => void }) {
  const {
    items, totalItems, estimatedTotal, hasUnpricedItems, clearCart, products, refreshCatalog,
    session, pricingMessage, refreshSession, prepareOrder,
  } = useCart();
  const [deliveryMode, setDeliveryMode] = useState<"Entrega" | "Retirada">("Entrega");
  const [customName, setCustomName] = useState<string>();
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [copyStatus, setCopyStatus] = useState<"copied" | "error" | null>(null);
  const [checkoutError, setCheckoutError] = useState<string>();
  const [receipt, setReceipt] = useState<{ protocol: string; message: string; buyer: string }>();
  const [submitting, setSubmitting] = useState(false);
  const checkoutPending = useRef(false);
  const stockBlocked = items.some((item) => exceedsStock(item, products.find(({ id }) => id === item.productId)));
  const [protocol] = useState(() => generateOrderProtocol());

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const name = customName ?? session?.user.name ?? "";
  const activeTable = session?.status === "ACTIVE" ? session.table : null;
  const totalLabel = activeTable && !hasUnpricedItems && estimatedTotal !== undefined
    ? formatMoney(estimatedTotal)
    : "Sob consulta";

  async function submitOrder(submit: boolean) {
    if (checkoutPending.current || stockBlocked || items.length === 0) return;
    if (submit && !session) {
      onOpenAccount();
      return;
    }
    checkoutPending.current = true;
    setSubmitting(true);
    setCheckoutError(undefined);
    setCopyStatus(null);
    try {
      let message: string;
      if (session) {
        const order: StoreOrder = {
          protocol, deliveryMode, notes, customerName: name, location,
          items: items.map((item) => ({
            productId: products.find(({ id }) => id === item.productId)!.sysottoProductId!,
            quantity: item.quantity,
          })),
        };
        const result = await prepareOrder(order, submit);
        if (!result.ok || !result.message) {
          setCheckoutError(result.message || "Confira o carrinho e tente novamente.");
          if (result.stockConflict) await refreshCatalog();
          return;
        }
        if (submit) {
          if (!result.protocol) {
            setCheckoutError("Não foi possível obter o protocolo. Confira Meus Pedidos ou tente novamente.");
            return;
          }
          setReceipt({ protocol: result.protocol, message: result.message, buyer: session.user.id });
          clearCart();
          void refreshCatalog();
          return;
        }
        message = result.message;
      } else {
        message = formatWhatsAppOrderMessage({
          items: items.map(({ name, quantity, unit }) => ({ name, quantity, unit })),
          totalItems, hasUnpricedItems: true, protocol, deliveryMode, paymentMethod: "PIX", notes,
          name, location: deliveryMode === "Entrega" ? location : undefined,
        });
      }
      await navigator.clipboard.writeText(message);
      setCopyStatus("copied");
    } catch {
      if (submit) setCheckoutError("Não foi possível confirmar o pedido. Tente novamente.");
      else setCopyStatus("error");
    } finally {
      checkoutPending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Modal labelId="cart-title" onClose={() => { if (!checkoutPending.current) onClose(); }} drawer>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 id="cart-title" className="font-display text-2xl font-extrabold text-sysotto-navy-dark">Seu Pedido ({totalItems})</h2>
          <p className="text-xs text-store-secondary">Preços calculados pela região de entrega</p>
        </div>
        <button type="button" onClick={onClose} disabled={submitting} className="touch-target rounded-full border border-slate-200 bg-white hover:bg-store-muted" aria-label="Fechar carrinho">
          ×
        </button>
      </header>

      <div inert={submitting} className="cart-content min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <section aria-label="Preços por região" className="space-y-2 border-b border-slate-200 bg-store-muted px-5 py-3 text-[13px]">
          {session ? (
            <p role="status">
              {activeTable ? (
                <>
                  <strong className="text-fern-green">Tabela Regional: {activeTable.stateName} ({activeTable.state})</strong>
                  {activeTable.includesRegionalFreight && <span className="block text-store-secondary">Frete regional incluso</span>}
                </>
              ) : (
                session.status !== "ACTIVE" && session.message
              )}
            </p>
          ) : (
            <p>{pricingMessage || "Entre na sua conta para aplicar os preços da sua UF."}</p>
          )}
          <button type="button" onClick={onOpenAccount} className="touch-target rounded-[10px] bg-sysotto-navy-dark px-3 text-xs font-bold text-white hover:bg-sysotto-navy-light" aria-haspopup="dialog">
            {session ? "Minha conta" : "Entrar / Cadastrar"}
          </button>
        </section>

        {receipt && receipt.buyer === session?.user.id && (
          <section className="space-y-2 bg-emerald-50 px-5 py-4">
            <p role="status" className="font-bold">Pedido confirmado {receipt.protocol}</p>
            <p className="text-sm">Acompanhe a entrega e o pagamento em Meus Pedidos.</p>
            <button type="button" onClick={onOpenAccount} className="touch-target mr-4 text-sm font-bold underline">Meus Pedidos</button>
            <a href={buildWhatsAppUrl(receipt.message)} target="_blank" rel="noopener noreferrer" className="inline-flex touch-target items-center text-sm font-bold underline">Falar pelo WhatsApp</a>
          </section>
        )}
        {items.length === 0 ? (
          <p className="px-5 py-12 text-center text-store-secondary">Seu carrinho está vazio. Adicione sabores para montar seu pedido.</p>
        ) : (
          <div className="space-y-4 px-5 py-4">
            <ul className="space-y-3" aria-label="Itens do pedido">
              {items.map((item) => <CartItem key={item.productId} item={item} />)}
            </ul>

            <fieldset className="space-y-3">
              <legend className="sr-only">Dados do pedido</legend>
              <label className="block text-sm font-semibold">
                Nome para o pedido
                <input className="order-input" autoComplete="name" maxLength={80} value={name} onChange={(event) => setCustomName(event.target.value)} placeholder="Seu nome" />
              </label>

              <div className="grid grid-cols-2 gap-3 text-sm font-semibold">
                <label className="min-w-0">
                  Modalidade
                  <select className="order-input" value={deliveryMode} onChange={(event) => setDeliveryMode(event.target.value === "Retirada" ? "Retirada" : "Entrega")}>
                    <option>Entrega</option>
                    <option>Retirada</option>
                  </select>
                </label>
                <div>
                  <p>Pagamento</p>
                  <p className="order-input bg-emerald-50 font-bold text-fern-green">PIX</p>
                </div>
              </div>

              {deliveryMode === "Entrega" && (
                <label className="block text-sm font-semibold">
                  Bairro/Cidade
                  <input className="order-input" maxLength={120} value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Referência de entrega na UF cadastrada" />
                </label>
              )}
              <label className="block text-sm font-semibold">
                Observações
                <textarea className="order-input" rows={3} maxLength={300} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Instruções para o pedido" />
              </label>
            </fieldset>

            <button type="button" onClick={clearCart} className="touch-target rounded-md text-sm font-semibold text-red-700 hover:underline">
              Limpar carrinho
            </button>
          </div>
        )}
      </div>

      {items.length > 0 && (
        <footer className="shrink-0 space-y-2.5 border-t border-slate-200 bg-store-muted px-5 py-4">
          <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p>Total estimado <span className="text-xs text-store-secondary">({totalItems} {totalItems === 1 ? "pacote" : "pacotes"})</span></p>
            <strong className="font-display text-xl font-bold text-sysotto-navy-dark">{totalLabel}</strong>
          </div>

          {checkoutError && <p role="alert" className="text-sm text-red-700">{checkoutError}</p>}
          {stockBlocked && (
            <div className="text-sm text-red-700">
              <p role="status">Confira o saldo dos itens. Reduza a quantidade ou remova os produtos indisponíveis para finalizar.</p>
              <button type="button" onClick={() => void refreshCatalog()} disabled={submitting} className="touch-target underline">
                Atualizar estoque
              </button>
            </div>
          )}

          <button type="button" onClick={() => void submitOrder(true)} disabled={submitting || stockBlocked} className="touch-target w-full rounded-[10px] bg-store-green px-3 py-2 text-center text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60">
            {submitting ? "Conferindo pedido…" : "Finalizar Pedido"}
          </button>

          <button type="button" onClick={() => void submitOrder(false)} disabled={submitting || stockBlocked} className="touch-target w-full rounded-[10px] border border-slate-300 px-3 py-2 text-sm font-bold text-sysotto-navy-dark hover:bg-white disabled:opacity-60" aria-label="Copiar resumo do pedido">
            Copiar Resumo ({protocol})
          </button>
          <p role="status" className="text-center text-xs text-store-secondary empty:sr-only">
            {copyStatus === "copied" && "✓ Pedido copiado com sucesso!"}
            {copyStatus === "error" && "A cópia falhou. Você pode enviar o pedido pelo WhatsApp."}
          </p>
          <p className="text-center text-[11px] text-store-secondary">Canal exclusivo de atendimento: {WHATSAPP_DISPLAY}</p>
        </footer>
      )}
    </Modal>
  );
}
