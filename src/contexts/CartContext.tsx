"use client";

import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PRODUCTS, type Product } from "@/data/products";
import {
  addCartItem, updateCartQuantity, applyRegionalPrices, cartTotals, validQuantity,
  deserializeCart, readCartSelection, serializeCart, CART_STORAGE_KEY, type CartItem,
} from "@/lib/cart";
import { fetchStoreCatalog, storeRequest } from "@/services/regional-pricing-api";
import type { StoreOrder, StoreSession } from "@/types/regional-pricing";

const LEGACY_SESSION_KEY = "rainha_das_polpas_customer_session_v1";
const SESSION_EVENT_KEY = "rainha_das_polpas_session_changed";

type LoginResult = { success: boolean; message?: string; mfaRequired?: boolean; challengeExpired?: boolean };

export interface CartContextValue {
  items: CartItem[];
  totalItems: number;
  hasUnpricedItems: boolean;
  estimatedTotal?: number;
  products: Product[];
  refreshCatalog: () => Promise<void>;
  addItem: (product: Product, quantity?: number) => boolean;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  session: StoreSession | null;
  isAuthenticated: boolean;
  pricingMessage?: string;
  refreshSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyMfa: (code: string) => Promise<LoginResult>;
  logout: () => Promise<boolean>;
  prepareOrder: (order: StoreOrder, submit: boolean) => Promise<{ ok: boolean; message?: string; stockConflict?: boolean; protocol?: string }>;
}

export const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const currentItems = useRef<CartItem[]>([]);
  const [publicProducts, setPublicProducts] = useState(PRODUCTS);
  const pendingCatalog = useRef<Promise<Product[]> | null>(null);
  const [announcement, setAnnouncement] = useState({ text: "", revision: 0 });
  const [session, setSession] = useState<StoreSession | null>(null);
  const [pricingMessage, setPricingMessage] = useState<string>();
  const sessionRevision = useRef(0);
  const mutationPending = useRef(false);
  const orderPending = useRef(false);
  const checkoutAttempts = useRef(new Map<string, string>());
  const logoutPending = useRef(false);

  const refreshPublicCatalog = useCallback(() => {
    pendingCatalog.current ??= fetchStoreCatalog().then((remote) => {
      const ids = new Set(remote.map((product) => product.id));
      const next = [...remote, ...PRODUCTS.filter((product) => !ids.has(product.id))];
      setPublicProducts(next);
      return next;
    }).finally(() => {
      pendingCatalog.current = null;
    });
    return pendingCatalog.current;
  }, []);

  const refreshSession = useCallback(async () => {
    if (mutationPending.current || logoutPending.current || orderPending.current) return;
    const revision = ++sessionRevision.current;
    const result = await storeRequest("session");
    if (revision !== sessionRevision.current) return;
    setSession(result.session ?? null);
    setPricingMessage(result.status === 503 ? result.message : undefined);
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(CART_STORAGE_KEY);
      const restored = deserializeCart(stored, PRODUCTS);
      currentItems.current = restored;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setItems(restored);
      window.localStorage.removeItem(LEGACY_SESSION_KEY);
      if (stored) window.localStorage.setItem(CART_STORAGE_KEY, serializeCart(readCartSelection(stored)));
      if (stored) void refreshPublicCatalog().then((next) => {
        if (currentItems.current !== restored) return;
        const hydrated = deserializeCart(stored, next);
        currentItems.current = hydrated;
        setItems(hydrated);
      });
    } catch {
      // Storage may be unavailable.
    }

    void refreshPublicCatalog();
    void refreshSession();
    function onStorage(event: StorageEvent) {
      if (event.key !== SESSION_EVENT_KEY) return;
      logoutPending.current = false;
      ++sessionRevision.current;
      setSession(null);
      void refreshSession();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refreshSession);
    window.addEventListener("pageshow", refreshSession);
    return () => {
      // Invalidate the latest outstanding request, including those started after mounting.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ++sessionRevision.current;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refreshSession);
      window.removeEventListener("pageshow", refreshSession);
    };
  }, [refreshPublicCatalog, refreshSession]);

  useEffect(() => {
    if (!session) return;
    const expiry = window.setTimeout(() => {
      ++sessionRevision.current;
      setSession(null);
    }, Math.max(0, session.expiresAt - Date.now()));
    const refresh = window.setInterval(refreshSession, 30_000);
    return () => {
      window.clearTimeout(expiry);
      window.clearInterval(refresh);
    };
  }, [session, refreshSession]);

  function commitItems(next: CartItem[]) {
    currentItems.current = next;
    setItems(next);
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, serializeCart(next));
    } catch {
      // Continue in memory.
    }
  }

  const table = session?.status === "ACTIVE" ? session.table : undefined;
  const stock = table?.stock;
  const products = publicProducts.map((product) => ({
    ...product,
    availableQuantity: product.sysottoProductId && stock && Object.hasOwn(stock, product.sysottoProductId)
      ? stock[product.sysottoProductId]
      : undefined,
  }));

  async function refreshCatalog() {
    await Promise.all([refreshPublicCatalog(), refreshSession()]);
  }

  function addItem(product: Product, quantity = 1) {
    const currentProduct = products.find(({ id }) => id === product.id);
    const currentQuantity = currentItems.current.find(({ productId }) => productId === product.id)?.quantity ?? 0;
    if (!session || !currentProduct || !validQuantity(quantity) || !validQuantity(currentQuantity + quantity)
      || currentQuantity + quantity > (currentProduct.availableQuantity ?? 0)) {
      return false;
    }

    commitItems(addCartItem(currentItems.current, currentProduct, quantity));
    setAnnouncement((previous) => ({
      revision: previous.revision + 1,
      text: `${quantity} unidade(s) de ${currentProduct.nome} adicionada(s) ao carrinho.`,
    }));
    return true;
  }

  function removeItem(productId: string) {
    if (!session) return;
    commitItems(currentItems.current.filter((item) => item.productId !== productId));
  }

  function updateQuantity(productId: string, quantity: number) {
    const item = currentItems.current.find((entry) => entry.productId === productId);
    const available = products.find(({ id }) => id === productId)?.availableQuantity ?? 0;
    if (session && item && (quantity <= item.quantity || quantity <= available)) {
      commitItems(updateCartQuantity(currentItems.current, productId, quantity));
    }
  }

  function broadcastSessionChange() {
    try {
      window.localStorage.setItem(SESSION_EVENT_KEY, crypto.randomUUID());
    } catch {
      // Other tabs revalidate on focus.
    }
  }

  async function authenticate(input: { email: string; password: string } | { code: string }): Promise<LoginResult> {
    if (mutationPending.current) return { success: false };
    mutationPending.current = true;
    ++sessionRevision.current;
    setSession(null);
    try {
      const result = await storeRequest("code" in input ? "mfa" : "login", input);
      if (!result.ok || !result.session) {
        return { success: false, message: result.message, mfaRequired: result.mfaRequired, challengeExpired: result.status === 410 };
      }
      logoutPending.current = false;
      setSession(result.session);
      setPricingMessage(undefined);
      broadcastSessionChange();
      return { success: true };
    } finally {
      mutationPending.current = false;
    }
  }

  async function logout() {
    if (mutationPending.current) return false;
    mutationPending.current = true;
    logoutPending.current = true;
    ++sessionRevision.current;
    setSession(null);
    try {
      const result = await storeRequest("logout", {});
      if (result.ok) {
        logoutPending.current = false;
        broadcastSessionChange();
      }
      return result.ok;
    } finally {
      mutationPending.current = false;
    }
  }

  async function prepareOrder(order: StoreOrder, submit: boolean) {
    const buyer = session?.user.id;
    if (!buyer || mutationPending.current || orderPending.current) return { ok: false, message: "Entre na sua conta para continuar." };
    orderPending.current = true;
    const revision = ++sessionRevision.current;
    const attempt = JSON.stringify([
      buyer, order.deliveryMode, order.customerName, order.location, order.notes,
      [...order.items].sort((a, b) => a.productId.localeCompare(b.productId)),
    ]);
    const checkoutKey = submit ? checkoutAttempts.current.get(attempt) ?? crypto.randomUUID() : undefined;
    if (checkoutKey) checkoutAttempts.current.set(attempt, checkoutKey);
    const result = await storeRequest(submit ? "checkout" : "summary", submit ? { ...order, checkoutKey, buyerId: buyer } : order);
    orderPending.current = false;
    if (result.status === 401 && revision === sessionRevision.current) {
      ++sessionRevision.current;
      setSession(null);
      return result;
    }
    if (revision !== sessionRevision.current || (result.session && result.session.user.id !== buyer)) {
      void refreshSession();
      return { ok: false, message: "A sessão mudou. Confira o carrinho e tente novamente." };
    }
    if (result.session) setSession(result.session);
    if (result.ok && result.protocol) checkoutAttempts.current.delete(attempt);
    return result;
  }

  const prices = table && Object.fromEntries(products.flatMap(({ id, sysottoProductId }) =>
    sysottoProductId && Object.hasOwn(table.prices, sysottoProductId) ? [[id, table.prices[sysottoProductId]]] : []));
  const pricedItems = applyRegionalPrices(items, prices);

  return (
    <CartContext.Provider value={{
      items: pricedItems, products, refreshCatalog, ...cartTotals(pricedItems), addItem, removeItem, updateQuantity,
      clearCart: () => { if (session) commitItems([]); }, session, isAuthenticated: !!session, pricingMessage,
      refreshSession, logout, prepareOrder,
      login: (email, password) => authenticate({ email, password }),
      verifyMfa: (code) => authenticate({ code }),
    }}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        <span key={announcement.revision}>{announcement.text}</span>
      </div>
    </CartContext.Provider>
  );
}
