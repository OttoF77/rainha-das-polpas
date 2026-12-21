"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useCart } from "@/hooks/useCart";
import { formatProfileAddress, type BuyerProfileData } from "@/lib/buyer-profile";
import { formatEffectiveDate, formatMoney, itemExceedsStock } from "@/lib/cart";
import { WHATSAPP_DISPLAY, buildWhatsAppUrl, formatWhatsAppOrderMessage, generateOrderProtocol } from "@/lib/whatsapp";
import { fetchBuyerProfile, sendOrderIntentTelemetry } from "@/services/regional-pricing-api";
import { PICKUP_WINDOW_OPTIONS, type OrderDeliveryAddress, type OrderPickupDetails, type StoreOrder } from "@/types/regional-pricing";
import { Modal } from "./Modal";
import { CartItem } from "./CartItem";
import { CommercialLeadForm } from "./CommercialLeadForm";

type DraftAddress = {
  label: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
};

const EMPTY_DRAFT_ADDRESS: DraftAddress = {
  label: "",
  zipCode: "",
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
};

export function CartDrawer({ onClose, onOpenAccount, onEditAddress }: {
  onClose: () => void;
  onOpenAccount: () => void;
  onEditAddress?: () => void;
}) {
  const formId = useId();
  const {
    items, totalItems, estimatedTotal, hasUnpricedItems, adjustCartToStock, stockAdjustmentNotice,
    clearStockAdjustmentNotice, clearCart, products, refreshCatalog,
    savedAddresses, addSavedAddress, removeSavedAddress,
    session, pricingMessage, refreshSession, prepareOrder,
  } = useCart();
  const [deliveryMode, setDeliveryMode] = useState<"Entrega" | "Retirada">("Entrega");
  const [customName, setCustomName] = useState<string>();
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedAddressId, setSelectedAddressId] = useState<string>("primary");
  const [addingAddress, setAddingAddress] = useState(false);
  const [draftAddress, setDraftAddress] = useState<DraftAddress>(EMPTY_DRAFT_ADDRESS);
  const [addressError, setAddressError] = useState("");
  const [pickupContactName, setPickupContactName] = useState("");
  const [pickupContactPhone, setPickupContactPhone] = useState("");
  const [pickupWindow, setPickupWindow] = useState<string>(PICKUP_WINDOW_OPTIONS[0]);
  const [copyStatus, setCopyStatus] = useState<"copied" | "error" | null>(null);
  const [checkoutError, setCheckoutError] = useState<string>();
  const [receipt, setReceipt] = useState<{ protocol: string; message: string; buyer: string }>();
  const [submitting, setSubmitting] = useState(false);
  const [leadOpen, setLeadOpen] = useState(false);
  const [profileData, setProfileData] = useState<BuyerProfileData | null>(null);
  const checkoutPending = useRef(false);
  const stockBlocked = !!session && items.some((item) => itemExceedsStock(item, products.find(({ id }) => id === item.productId)));
  const [protocol] = useState(() => generateOrderProtocol());

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const buyerId = session?.user.id;
  useEffect(() => {
    if (!buyerId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProfileData(null);
      return;
    }
    const controller = new AbortController();
    fetchBuyerProfile(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setProfileData(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileData(null);
      });
    return () => controller.abort();
  }, [buyerId]);

  const name = customName ?? session?.user.name ?? "";
  const formattedAddress = formatProfileAddress(profileData?.profile.address);
  const profileIncomplete = Boolean(profileData && !profileData.completeness.isComplete);
  const editAddressAction = onEditAddress ?? onOpenAccount;
  const activeTable = session?.status === "ACTIVE" ? session.table : null;
  const eligibleSavedAddresses = activeTable
    ? savedAddresses.filter((address) => address.state === activeTable.state)
    : [];
  const selectedSavedAddress = deliveryMode === "Entrega"
    ? eligibleSavedAddresses.find((address) => address.id === selectedAddressId)
    : undefined;
  const orderDeliveryAddress: OrderDeliveryAddress | undefined = selectedSavedAddress
    ? {
        label: selectedSavedAddress.label,
        zipCode: selectedSavedAddress.zipCode,
        street: selectedSavedAddress.street,
        number: selectedSavedAddress.number,
        ...(selectedSavedAddress.complement ? { complement: selectedSavedAddress.complement } : {}),
        neighborhood: selectedSavedAddress.neighborhood,
        city: selectedSavedAddress.city,
        state: selectedSavedAddress.state,
      }
    : undefined;
  const pickupDetails: OrderPickupDetails | undefined = deliveryMode === "Retirada"
    ? {
        ...(pickupContactName.trim() ? { contactName: pickupContactName.trim() } : {}),
        ...(pickupContactPhone.trim() ? { contactPhone: pickupContactPhone.trim() } : {}),
        ...(pickupWindow.trim() ? { window: pickupWindow.trim() } : {}),
      }
    : undefined;
  const resolvedLocationForMessage = deliveryMode === "Entrega"
    ? (() => {
        const addrText = formatProfileAddress(orderDeliveryAddress);
        const ref = location.trim();
        if (addrText && ref) return `${addrText} — Ref.: ${ref}`;
        return addrText || ref || undefined;
      })()
    : undefined;

  function handleSaveNewAddress() {
    if (!activeTable) return;
    setAddressError("");
    const label = draftAddress.label.trim();
    const zipCode = draftAddress.zipCode.trim();
    const street = draftAddress.street.trim();
    const number = draftAddress.number.trim();
    const complement = draftAddress.complement.trim();
    const neighborhood = draftAddress.neighborhood.trim();
    const city = draftAddress.city.trim();

    if (!label || !zipCode || !street || !number || !neighborhood || !city) {
      setAddressError("Preencha identificação, CEP, logradouro, número, bairro e cidade.");
      return;
    }
    if (zipCode.length > 10) {
      setAddressError("CEP deve ter no máximo 10 caracteres.");
      return;
    }
    if (number.length > 20) {
      setAddressError("Número deve ter no máximo 20 caracteres.");
      return;
    }

    const created = addSavedAddress({
      label,
      zipCode,
      street,
      number,
      ...(complement ? { complement } : {}),
      neighborhood,
      city,
      state: activeTable.state,
    });
    setSelectedAddressId(created.id);
    setDraftAddress(EMPTY_DRAFT_ADDRESS);
    setAddingAddress(false);
    setCheckoutError(undefined);
  }

  const effectiveDateLabel = formatEffectiveDate(activeTable?.effectiveDate);
  const totalLabel = activeTable && !hasUnpricedItems && estimatedTotal !== undefined
    ? formatMoney(estimatedTotal)
    : "Sob consulta";
  const whatsAppOrderUrl = items.length > 0
    ? buildWhatsAppUrl(
        formatWhatsAppOrderMessage({
          items,
          totalItems,
          hasUnpricedItems,
          estimatedTotal,
          protocol,
          regionalTable: activeTable ?? undefined,
          name,
          location: resolvedLocationForMessage,
          deliveryAddressLabel: orderDeliveryAddress?.label,
          pickup: pickupDetails,
          deliveryMode,
          paymentMethod: "PIX",
          notes,
        }),
      )
    : buildWhatsAppUrl();

  function handleWhatsAppIntent() {
    if (!session || items.length === 0) return;
    const mappedItems = items.flatMap((item) => {
      const product = products.find(({ id }) => id === item.productId);
      return product?.sysottoProductId
        ? [{ productId: product.sysottoProductId, quantity: item.quantity }]
        : [];
    });
    if (mappedItems.length === 0) return;
    sendOrderIntentTelemetry({
      protocol,
      deliveryMode,
      notes,
      customerName: name,
      location,
      ...(orderDeliveryAddress ? { deliveryAddress: orderDeliveryAddress } : {}),
      ...(pickupDetails ? { pickup: pickupDetails } : {}),
      items: mappedItems,
    });
  }

  function handleAdjustCartToStock() {
    const adjustments = adjustCartToStock();
    if (adjustments.length > 0) {
      setCheckoutError(undefined);
      setCopyStatus(null);
    }
  }

  async function submitOrder(submit: boolean) {
    if (!session || checkoutPending.current || stockBlocked || items.length === 0) return;
    checkoutPending.current = true;
    setSubmitting(true);
    setCheckoutError(undefined);
    clearStockAdjustmentNotice();
    setCopyStatus(null);
    try {
      const order: StoreOrder = {
        protocol, deliveryMode, notes, customerName: name, location,
        ...(orderDeliveryAddress ? { deliveryAddress: orderDeliveryAddress } : {}),
        ...(pickupDetails ? { pickup: pickupDetails } : {}),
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
      await navigator.clipboard.writeText(result.message);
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
                  {effectiveDateLabel && (
                    <span className="block text-xs text-store-secondary">
                      Vigência da tabela: <time dateTime={activeTable.effectiveDate}>{effectiveDateLabel}</time>
                    </span>
                  )}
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
          {session?.status === "UNSUPPORTED_REGION" && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                aria-expanded={leadOpen}
                onClick={() => setLeadOpen((open) => !open)}
                className="touch-target rounded-[10px] border border-harvest-gold bg-white px-3 text-xs font-bold text-sysotto-navy-dark hover:bg-amber-50"
              >
                Avise-me quando atender minha UF
              </button>
              {leadOpen && (
                <div className="rounded-xl border border-harvest-gold bg-white p-3">
                  <CommercialLeadForm
                    key={`cart-unsupported-${session.user.id}`}
                    defaultInterest="UNSUPPORTED_REGION"
                    lockInterest
                    compact
                    defaultName={session.user.name}
                    defaultEmail={session.user.email}
                  />
                </div>
              )}
            </div>
          )}
        </section>

        {receipt && receipt.buyer === session?.user.id && (
          <section className="space-y-2 bg-emerald-50 px-5 py-4">
            <p role="status" className="font-bold">Pedido confirmado {receipt.protocol}</p>
            <p className="text-sm">Acompanhe a entrega e o pagamento em Meus Pedidos.</p>
            <button type="button" onClick={onOpenAccount} className="touch-target mr-4 text-sm font-bold underline">Meus Pedidos</button>
            <a href={buildWhatsAppUrl(receipt.message)} target="_blank" rel="noopener noreferrer" className="inline-flex touch-target items-center text-sm font-bold underline">Falar pelo WhatsApp</a>
          </section>
        )}
        {stockAdjustmentNotice && stockAdjustmentNotice.adjustments.length > 0 && (
          <section role="status" className="space-y-2 border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-sysotto-navy-dark">
            <div className="flex items-start justify-between gap-2">
              <p className="font-bold">{stockAdjustmentNotice.title}</p>
              <button
                type="button"
                onClick={clearStockAdjustmentNotice}
                className="touch-target shrink-0 rounded-md px-2 text-xs font-semibold text-store-secondary hover:bg-amber-100"
              >
                Fechar aviso
              </button>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs">
              {stockAdjustmentNotice.adjustments.map((adj) => (
                <li key={adj.productId}>
                  {adj.reason === "removed"
                    ? `${adj.name}: removido (indisponível)`
                    : `${adj.name}: de ${adj.previousQuantity} para ${adj.nextQuantity} ${adj.nextQuantity === 1 ? "pacote" : "pacotes"}`}
                </li>
              ))}
            </ul>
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

              {deliveryMode === "Entrega" && session && (formattedAddress || profileIncomplete || activeTable) && (
                <fieldset className="space-y-2 rounded-xl border border-slate-200 bg-store-muted/60 p-3 text-xs">
                  <legend className="px-1 font-bold text-sysotto-navy-dark">Endereço de entrega</legend>

                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5 has-checked:border-store-green has-checked:bg-emerald-50/60">
                    <input
                      type="radio"
                      name={`${formId}-deliveryAddress`}
                      value="primary"
                      checked={!selectedSavedAddress}
                      onChange={() => setSelectedAddressId("primary")}
                      className="mt-0.5 size-4 shrink-0 accent-store-green"
                    />
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block font-bold text-sysotto-navy-dark">Endereço principal do cadastro</span>
                      {formattedAddress && (
                        <span className="wrap-anywhere block text-store-secondary">{formattedAddress}</span>
                      )}
                      {profileIncomplete && (
                        <span className="block font-semibold text-amber-800">
                          Seu cadastro possui campos pendentes para finalizar o pedido.
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={editAddressAction}
                        className="touch-target rounded-md text-xs font-bold text-store-green underline"
                      >
                        {profileIncomplete ? "Completar cadastro e endereço" : "Editar endereço"}
                      </button>
                    </span>
                  </label>

                  {eligibleSavedAddresses.map((address) => {
                    const text = formatProfileAddress(address);
                    return (
                      <div
                        key={address.id}
                        className={`flex items-start gap-2 rounded-lg border bg-white p-2.5 ${
                          selectedSavedAddress?.id === address.id
                            ? "border-store-green bg-emerald-50/60"
                            : "border-slate-200"
                        }`}
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                          <input
                            type="radio"
                            name={`${formId}-deliveryAddress`}
                            value={address.id}
                            checked={selectedSavedAddress?.id === address.id}
                            onChange={() => setSelectedAddressId(address.id)}
                            className="mt-0.5 size-4 shrink-0 accent-store-green"
                          />
                          <span className="min-w-0 flex-1 space-y-0.5">
                            <span className="wrap-anywhere block font-bold text-sysotto-navy-dark">{address.label}</span>
                            {text && <span className="wrap-anywhere block text-store-secondary">{text}</span>}
                          </span>
                        </label>
                        <button
                          type="button"
                          aria-label={`Remover endereço ${address.label}`}
                          onClick={() => {
                            removeSavedAddress(address.id);
                            if (selectedAddressId === address.id) setSelectedAddressId("primary");
                          }}
                          className="touch-target shrink-0 rounded-md px-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Remover
                        </button>
                      </div>
                    );
                  })}

                  {activeTable && (
                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        aria-expanded={addingAddress}
                        aria-controls={`${formId}-new-address`}
                        onClick={() => {
                          setAddingAddress((open) => !open);
                          setAddressError("");
                        }}
                        className="touch-target rounded-md text-xs font-bold text-store-green underline"
                      >
                        {addingAddress ? "Cancelar novo endereço" : "Entregar em outro endereço (mesma UF)"}
                      </button>

                      {addingAddress && (
                        <div id={`${formId}-new-address`} className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                          <p className="text-[11px] text-store-secondary">
                            Válido para esta sessão e restrito à UF da tabela ativa (<strong>{activeTable.state}</strong>).
                          </p>
                          <div>
                            <label htmlFor={`${formId}-addrLabel`} className="block font-semibold text-sysotto-navy-dark">
                              Nome do local / Filial
                            </label>
                            <input
                              id={`${formId}-addrLabel`}
                              type="text"
                              maxLength={60}
                              placeholder="Ex.: Filial Aldeota"
                              value={draftAddress.label}
                              onChange={(event) => {
                                setDraftAddress((prev) => ({ ...prev, label: event.target.value }));
                                setAddressError("");
                              }}
                              className="order-input"
                            />
                          </div>
                          <div className="grid grid-cols-[7rem_1fr] gap-2">
                            <div>
                              <label htmlFor={`${formId}-addrZip`} className="block font-semibold text-sysotto-navy-dark">
                                CEP
                              </label>
                              <input
                                id={`${formId}-addrZip`}
                                type="text"
                                inputMode="numeric"
                                maxLength={10}
                                placeholder="60000-000"
                                value={draftAddress.zipCode}
                                onChange={(event) => {
                                  setDraftAddress((prev) => ({ ...prev, zipCode: event.target.value }));
                                  setAddressError("");
                                }}
                                className="order-input"
                              />
                            </div>
                            <div>
                              <label htmlFor={`${formId}-addrStreet`} className="block font-semibold text-sysotto-navy-dark">
                                Logradouro
                              </label>
                              <input
                                id={`${formId}-addrStreet`}
                                type="text"
                                maxLength={200}
                                value={draftAddress.street}
                                onChange={(event) => {
                                  setDraftAddress((prev) => ({ ...prev, street: event.target.value }));
                                  setAddressError("");
                                }}
                                className="order-input"
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-[5.5rem_1fr] gap-2">
                            <div>
                              <label htmlFor={`${formId}-addrNumber`} className="block font-semibold text-sysotto-navy-dark">
                                Número
                              </label>
                              <input
                                id={`${formId}-addrNumber`}
                                type="text"
                                maxLength={20}
                                value={draftAddress.number}
                                onChange={(event) => {
                                  setDraftAddress((prev) => ({ ...prev, number: event.target.value }));
                                  setAddressError("");
                                }}
                                className="order-input"
                              />
                            </div>
                            <div>
                              <label htmlFor={`${formId}-addrComplement`} className="block font-semibold text-sysotto-navy-dark">
                                Complemento (opcional)
                              </label>
                              <input
                                id={`${formId}-addrComplement`}
                                type="text"
                                maxLength={100}
                                value={draftAddress.complement}
                                onChange={(event) => {
                                  setDraftAddress((prev) => ({ ...prev, complement: event.target.value }));
                                  setAddressError("");
                                }}
                                className="order-input"
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label htmlFor={`${formId}-addrNeighborhood`} className="block font-semibold text-sysotto-navy-dark">
                                Bairro
                              </label>
                              <input
                                id={`${formId}-addrNeighborhood`}
                                type="text"
                                maxLength={100}
                                value={draftAddress.neighborhood}
                                onChange={(event) => {
                                  setDraftAddress((prev) => ({ ...prev, neighborhood: event.target.value }));
                                  setAddressError("");
                                }}
                                className="order-input"
                              />
                            </div>
                            <div>
                              <label htmlFor={`${formId}-addrCity`} className="block font-semibold text-sysotto-navy-dark">
                                Cidade
                              </label>
                              <input
                                id={`${formId}-addrCity`}
                                type="text"
                                maxLength={100}
                                value={draftAddress.city}
                                onChange={(event) => {
                                  setDraftAddress((prev) => ({ ...prev, city: event.target.value }));
                                  setAddressError("");
                                }}
                                className="order-input"
                              />
                            </div>
                          </div>
                          {addressError && (
                            <p role="alert" className="text-xs font-medium text-red-700">{addressError}</p>
                          )}
                          <button
                            type="button"
                            onClick={handleSaveNewAddress}
                            className="touch-target w-full rounded-[10px] bg-sysotto-navy-dark px-3 text-xs font-bold text-white hover:bg-sysotto-navy-light"
                          >
                            Usar este endereço
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </fieldset>
              )}
              {deliveryMode === "Entrega" && (
                <label className="block text-sm font-semibold">
                  Bairro/Cidade
                  <input className="order-input" maxLength={120} value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Referência de entrega na UF cadastrada" />
                </label>
              )}
              {deliveryMode === "Retirada" && (
                <fieldset className="space-y-2.5 rounded-xl border border-slate-200 bg-store-muted/60 p-3 text-xs">
                  <legend className="px-1 font-bold text-sysotto-navy-dark">Dados da retirada</legend>
                  <div>
                    <label htmlFor={`${formId}-pickupName`} className="block font-semibold text-sysotto-navy-dark">
                      Quem vai retirar
                    </label>
                    <input
                      id={`${formId}-pickupName`}
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      placeholder={name || "Nome de quem fará a retirada"}
                      value={pickupContactName}
                      onChange={(event) => setPickupContactName(event.target.value)}
                      className="order-input"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label htmlFor={`${formId}-pickupPhone`} className="block font-semibold text-sysotto-navy-dark">
                        Telefone para retirada
                      </label>
                      <input
                        id={`${formId}-pickupPhone`}
                        type="tel"
                        autoComplete="tel"
                        maxLength={30}
                        placeholder="(88) 99999-9999"
                        value={pickupContactPhone}
                        onChange={(event) => setPickupContactPhone(event.target.value)}
                        className="order-input"
                      />
                    </div>
                    <div>
                      <label htmlFor={`${formId}-pickupWindow`} className="block font-semibold text-sysotto-navy-dark">
                        Período preferencial
                      </label>
                      <select
                        id={`${formId}-pickupWindow`}
                        value={pickupWindow}
                        onChange={(event) => setPickupWindow(event.target.value)}
                        className="order-input"
                      >
                        {PICKUP_WINDOW_OPTIONS.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="text-[11px] text-store-secondary">
                    Confirmaremos a liberação para retirada pelo WhatsApp oficial {WHATSAPP_DISPLAY}.
                  </p>
                </fieldset>
              )}
              <label className="block text-sm font-semibold">
                Observações
                <textarea className="order-input" rows={3} maxLength={300} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Instruções para o pedido" />
              </label>
            </fieldset>

            <button
              type="button"
              onClick={clearCart}
              className="touch-target rounded-md text-sm font-semibold text-red-700 hover:underline"
            >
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
          {session?.status === "ACTIVE" && stockBlocked && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p role="status">Confira o saldo dos itens. Reduza a quantidade ou remova os produtos indisponíveis para finalizar.</p>
              <div className="flex flex-wrap items-center gap-2">
                {activeTable?.stock && (
                  <button
                    type="button"
                    onClick={handleAdjustCartToStock}
                    disabled={submitting}
                    className="touch-target rounded-[10px] bg-red-700 px-3 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
                  >
                    Ajustar carrinho ao estoque
                  </button>
                )}
                <button type="button" onClick={() => void refreshCatalog()} disabled={submitting} className="touch-target rounded-[10px] px-2 text-xs font-semibold underline disabled:opacity-60">
                  Atualizar estoque
                </button>
              </div>
            </div>
          )}

          <button type="button" onClick={() => void submitOrder(true)} disabled={submitting || stockBlocked} className="touch-target w-full rounded-[10px] bg-store-green px-3 py-2 text-center text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60">
            {submitting ? "Conferindo pedido…" : "Finalizar Pedido"}
          </button>

          <button type="button" onClick={() => void submitOrder(false)} disabled={submitting || stockBlocked} className="touch-target w-full rounded-[10px] border border-slate-300 px-3 py-2 text-sm font-bold text-sysotto-navy-dark hover:bg-white disabled:opacity-60" aria-label="Copiar resumo do pedido">
            Copiar Resumo ({protocol})
          </button>
          <a
            href={whatsAppOrderUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleWhatsAppIntent}
            className="touch-target w-full rounded-[10px] border border-emerald-300 bg-emerald-50 px-3 py-2 text-center text-sm font-bold text-fern-green hover:bg-emerald-100"
          >
            Enviar pelo WhatsApp
          </a>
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
