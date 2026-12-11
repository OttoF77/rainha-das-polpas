"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCart } from "@/hooks/useCart";
import { getAssetPath } from "@/lib/assets";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { BuyerOrders } from "./BuyerOrders";

export function CustomerAccount({ onClose, purchaseLogin }: { onClose?: () => void; purchaseLogin?: boolean }) {
  const { session, login, verifyMfa, logout, refreshSession } = useCart();
  const user = session?.user;
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [code, setCode] = useState("");
  const [closingSession, setClosingSession] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);

    try {
      const result = mfaRequired ? await verifyMfa(code) : await login(email, password);
      if (!active.current) return;
      if (result.success) {
        setPassword("");
        setCode("");
        setMfaRequired(false);
        onClose?.();
      } else if (result.mfaRequired) {
        setPassword("");
        setMfaRequired(true);
      } else {
        if (result.challengeExpired) setMfaRequired(false);
        setError(result.message || "Não foi possível entrar. Confira suas credenciais e tente novamente.");
      }
    } finally {
      if (active.current) setPending(false);
    }
  }

  async function endSession() {
    setClosingSession(true);
    setPending(true);
    const success = await logout();
    if (!active.current) return;
    setPending(false);
    if (success) {
      setClosingSession(false);
      setMode("login");
      onClose?.();
    }
  }

  const primary = "touch-target w-full rounded-xl bg-store-green px-4 py-2 text-center text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60";

  const Heading = onClose ? "h2" : "h1";

  return (
    <div className={`space-y-4 rounded-3xl bg-white p-5 shadow-xl sm:p-[22px] ${onClose ? "max-h-[calc(100dvh-2rem)] overflow-y-auto" : ""}`}>
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Image src={getAssetPath("/images/logo.png")} alt="" width={40} height={40} className="size-10 rounded-full border border-harvest-gold object-contain" />
          <div>
            <Heading id="customer-account-title" className="font-display text-xl font-bold">Área do Cliente</Heading>
            <p className="text-xs text-store-secondary">Preços calculados pelo estado de entrega</p>
          </div>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="touch-target shrink-0 rounded-full border border-slate-200 bg-white hover:bg-store-muted" aria-label="Fechar janela de acesso">
            ×
          </button>
        )}
      </header>

      {user ? (
        <div className="space-y-4">
          <div className="wrap-anywhere rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
            <p className="font-bold">{user.name}</p>
            <p>{user.email}</p>
            <p className="mt-1">
              {session.status === "ACTIVE" ? `UF cadastrada: ${session.table.state}` : session.message}
            </p>
          </div>
          <BuyerOrders key={user.id} onUnauthorized={refreshSession} />
          <button type="button" disabled={pending} onClick={endSession} className="touch-target rounded-lg border border-slate-200 px-4 text-sm font-bold text-red-700 hover:bg-red-50">
            Sair da conta
          </button>
        </div>
      ) : closingSession ? (
        <div className="space-y-2">
          <p role="status">{pending ? "Encerrando sessão…" : "Não foi possível encerrar a sessão. Tente novamente."}</p>
          <button type="button" disabled={pending} className={primary} onClick={endSession}>Tentar novamente</button>
        </div>
      ) : (
        <>
          {purchaseLogin && (
            <p className="text-sm text-store-secondary">
              Entre ou cadastre-se para consultar a disponibilidade na sua região e montar seu carrinho.
            </p>
          )}
          <div role="group" aria-label="Acesso à conta" className="flex gap-1.5 rounded-xl bg-store-muted p-1">
            <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")} className="touch-target flex-1 rounded-lg px-2 text-sm font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs">
              Entrar
            </button>
            <button type="button" aria-pressed={mode === "signup"} onClick={() => setMode("signup")} className="touch-target flex-1 rounded-lg px-2 text-sm font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs">
              Criar cadastro
            </button>
          </div>

          {mode === "login" ? (
            <form onSubmit={submitLogin} className="space-y-3">
              {mfaRequired ? (
                <label className="block text-sm font-semibold">
                  Código do autenticador
                  <input inputMode="numeric" autoComplete="one-time-code" required maxLength={6}
                    pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value)} className="order-input" />
                </label>
              ) : (
                <>
                  <label className="block text-sm font-semibold">
                    E-mail cadastrado
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(event) => { setEmail(event.target.value); setError(""); }}
                      placeholder="voce@exemplo.com"
                      className="order-input"
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? "customer-login-error" : undefined}
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Senha
                    <input type="password" autoComplete="current-password" required value={password}
                      onChange={(event) => { setPassword(event.target.value); setError(""); }} className="order-input" />
                  </label>
                </>
              )}
              {error && <p id="customer-login-error" role="alert" className="text-sm text-red-700">{error}</p>}
              <button type="submit" className={primary} disabled={pending}>
                {pending ? "Entrando…" : mfaRequired ? "Confirmar código" : "Entrar e liberar preços da região"}
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-store-secondary">Solicite seu cadastro pelo canal oficial da Rainha das Polpas.</p>
              <a href={buildWhatsAppUrl("Olá! Gostaria de solicitar um cadastro de comprador na Rainha das Polpas.")} target="_blank" rel="noopener noreferrer" className={primary}>
                Solicitar cadastro pelo WhatsApp
              </a>
            </div>
          )}
        </>
      )}
    </div>
  );
}
