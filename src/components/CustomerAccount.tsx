"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useCart } from "@/hooks/useCart";
import { getAssetPath } from "@/lib/assets";
import { BILLING_CHANNEL_OPTIONS } from "@/lib/buyer-profile";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { registerStoreBuyer } from "@/services/regional-pricing-api";
import { BuyerOrders } from "./BuyerOrders";
import { BuyerProfile } from "./BuyerProfile";
import { CommercialLeadForm } from "./CommercialLeadForm";

const BRAZILIAN_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

type SignupState = {
  personType: "PF" | "PJ";
  fullName: string;
  cpf: string;
  birthDate: string;
  cnpj: string;
  corporateName: string;
  tradeName: string;
  stateRegistration: string;
  stateRegistrationIsExempt: boolean;
  responsiblePersonName: string;
  responsiblePersonCpf: string;
  responsiblePersonRole: string;
  email: string;
  phonePrimary: string;
  phoneSecondary: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  billingPreferredChannel: string;
  billingContactName: string;
  billingContactPhone: string;
  billingContactEmail: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
};

const INITIAL_SIGNUP: SignupState = {
  personType: "PF",
  fullName: "",
  cpf: "",
  birthDate: "",
  cnpj: "",
  corporateName: "",
  tradeName: "",
  stateRegistration: "",
  stateRegistrationIsExempt: false,
  responsiblePersonName: "",
  responsiblePersonCpf: "",
  responsiblePersonRole: "",
  email: "",
  phonePrimary: "",
  phoneSecondary: "",
  zipCode: "",
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "CE",
  billingPreferredChannel: "",
  billingContactName: "",
  billingContactPhone: "",
  billingContactEmail: "",
  password: "",
  confirmPassword: "",
  acceptTerms: false,
};

export function CustomerAccount({ onClose, purchaseLogin, onOpenCart, initialTab }: {
  onClose?: () => void;
  purchaseLogin?: boolean;
  onOpenCart?: () => void;
  initialTab?: "orders" | "profile";
}) {
  const { session, login, verifyMfa, logout, refreshSession } = useCart();
  const user = session?.user;
  const [accountTab, setAccountTab] = useState<"orders" | "profile">(
    () => initialTab ?? (session?.status === "NO_ADDRESS" ? "profile" : "orders"),
  );
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [code, setCode] = useState("");
  const [closingSession, setClosingSession] = useState(false);
  const [error, setError] = useState("");
  const [loginStatus, setLoginStatus] = useState("");
  const [pending, setPending] = useState(false);
  const signupFormId = useId();
  const [showResponsible, setShowResponsible] = useState(false);
  const [showBilling, setShowBilling] = useState(false);
  const [signup, setSignup] = useState<SignupState>(INITIAL_SIGNUP);
  const [signupError, setSignupError] = useState("");
  const [signupStatus, setSignupStatus] = useState("");
  const [signupConflict, setSignupConflict] = useState(false);
  const [signupExisting, setSignupExisting] = useState(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (initialTab) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAccountTab(initialTab);
    } else if (session?.status === "NO_ADDRESS") {
      setAccountTab("profile");
    }
  }, [initialTab, session?.status]);

  function updateSignup<K extends keyof SignupState>(field: K, value: SignupState[K]) {
    setSignup((current) => ({ ...current, [field]: value }));
    setSignupError("");
    setSignupStatus("");
    setSignupConflict(false);
    setSignupExisting(false);
  }

  function switchMode(nextMode: "login" | "signup") {
    setMode(nextMode);
    setError("");
    setLoginStatus("");
    setSignupError("");
    setSignupStatus("");
    setSignupConflict(false);
    setSignupExisting(false);
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoginStatus("");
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

  async function submitSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSignupError("");
    setSignupStatus("");
    setSignupConflict(false);
    setSignupExisting(false);

    if (signup.password !== signup.confirmPassword) {
      setSignupError("As senhas informadas não conferem.");
      return;
    }
    if (!signup.acceptTerms) {
      setSignupError("É necessário aceitar os Termos de Uso e Política de Privacidade.");
      return;
    }

    const normalizedEmail = signup.email.trim().toLowerCase();
    setPending(true);

    try {
      const result = await registerStoreBuyer({
        personType: signup.personType,
        fullName: signup.personType === "PF" ? signup.fullName.trim() : undefined,
        cpf: signup.personType === "PF" ? signup.cpf.trim() : undefined,
        birthDate: signup.personType === "PF" && signup.birthDate ? signup.birthDate : undefined,
        cnpj: signup.personType === "PJ" ? signup.cnpj.trim() : undefined,
        corporateName: signup.personType === "PJ" ? signup.corporateName.trim() : undefined,
        tradeName: signup.personType === "PJ" ? signup.tradeName.trim() : undefined,
        stateRegistration: signup.personType === "PJ" && !signup.stateRegistrationIsExempt
          ? signup.stateRegistration.trim()
          : undefined,
        stateRegistrationIsExempt: signup.personType === "PJ" && signup.stateRegistrationIsExempt,
        responsiblePersonName: signup.personType === "PJ" ? (signup.responsiblePersonName.trim() || null) : null,
        responsiblePersonCpf: signup.personType === "PJ" ? (signup.responsiblePersonCpf.trim() || null) : null,
        responsiblePersonRole: signup.personType === "PJ" ? (signup.responsiblePersonRole.trim() || null) : null,
        email: normalizedEmail,
        phonePrimary: signup.phonePrimary.trim(),
        phoneSecondary: signup.phoneSecondary.trim() || undefined,
        address: {
          zipCode: signup.zipCode.trim(),
          street: signup.street.trim(),
          number: signup.number.trim(),
          complement: signup.complement.trim() || undefined,
          neighborhood: signup.neighborhood.trim(),
          city: signup.city.trim(),
          state: signup.state,
        },
        billingPreferredChannel: signup.billingPreferredChannel.trim() || null,
        billingContactName: signup.billingContactName.trim() || null,
        billingContactPhone: signup.billingContactPhone.trim() || null,
        billingContactEmail: signup.billingContactEmail.trim().toLowerCase() || null,
        password: signup.password,
        acceptTerms: signup.acceptTerms,
      });

      if (!active.current) return;

      if (result.status === 201 && result.registered) {
        const loginResult = await login(normalizedEmail, signup.password);
        if (!active.current) return;
        setSignup((current) => ({ ...current, password: "", confirmPassword: "" }));
        if (loginResult.success) {
          onClose?.();
          return;
        }
        setEmail(normalizedEmail);
        setMode("login");
        setLoginStatus("Cadastro criado com sucesso! Entre com seu e-mail e senha.");
        return;
      }

      if (result.status === 200 && result.existing) {
        setSignupExisting(true);
        setSignupStatus(
          result.message ||
            "Se já existir um cadastro com este e-mail, enviamos um link de ativação ou você pode usar 'Entrar'.",
        );
        return;
      }

      if (result.status === 409 && result.documentConflict) {
        setSignupConflict(true);
        setSignupError(
          result.message ||
            "Já existe um cadastro com este CPF/CNPJ. Fale com nossa equipe pelo WhatsApp oficial para liberar seu acesso.",
        );
        return;
      }

      setSignupError(result.message || "Não foi possível concluir o cadastro. Confira os dados e tente novamente.");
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
      switchMode("login");
      onClose?.();
    }
  }

  const primary = "touch-target w-full rounded-xl bg-store-green px-4 py-2 text-center text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60";
  const secondary = "touch-target inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-center text-sm font-bold text-sysotto-navy-dark hover:bg-store-muted";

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
          {session.status === "UNSUPPORTED_REGION" && (
            <section
              aria-labelledby="unsupported-region-lead-title"
              className="space-y-3 rounded-xl border border-harvest-gold bg-amber-50/70 p-4"
            >
              <div>
                <h3 id="unsupported-region-lead-title" className="font-display text-base font-bold text-sysotto-navy-dark">
                  Entre na lista de expansão da sua UF
                </h3>
                <p className="mt-1 text-xs text-store-secondary">
                  Deixe seu contato e avisaremos assim que liberarmos atendimento e tabela regional para o seu estado.
                </p>
              </div>
              <CommercialLeadForm
                key={`unsupported-${user.id}`}
                defaultInterest="UNSUPPORTED_REGION"
                lockInterest
                compact
                defaultName={user.name}
                defaultEmail={user.email}
                headingId="unsupported-region-lead-title"
              />
            </section>
          )}
          <div role="group" aria-label="Seções da conta" className="flex gap-1.5 rounded-xl bg-store-muted p-1">
            <button
              type="button"
              aria-pressed={accountTab === "orders"}
              onClick={() => setAccountTab("orders")}
              className="touch-target flex-1 rounded-lg px-2 text-sm font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs"
            >
              Meus Pedidos
            </button>
            <button
              type="button"
              aria-pressed={accountTab === "profile"}
              onClick={() => setAccountTab("profile")}
              className="touch-target flex-1 rounded-lg px-2 text-sm font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs"
            >
              Meus Dados e Endereço
            </button>
          </div>
          {accountTab === "profile" ? (
            <BuyerProfile
              key={user.id}
              session={session}
              onUnauthorized={refreshSession}
              onProfileUpdated={() => void refreshSession()}
            />
          ) : (
            <BuyerOrders key={user.id} onUnauthorized={refreshSession} onOpenCart={onOpenCart} />
          )}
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
            <button type="button" aria-pressed={mode === "login"} onClick={() => switchMode("login")} className="touch-target flex-1 rounded-lg px-2 text-sm font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs">
              Entrar
            </button>
            <button type="button" aria-pressed={mode === "signup"} onClick={() => switchMode("signup")} className="touch-target flex-1 rounded-lg px-2 text-sm font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs">
              Criar cadastro
            </button>
          </div>

          {mode === "login" ? (
            <form onSubmit={submitLogin} className="space-y-3">
              {loginStatus && (
                <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  {loginStatus}
                </p>
              )}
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
            <div className="space-y-4">
              <form onSubmit={submitSignup} className="space-y-3">
                <div role="group" aria-label="Tipo de cadastro" className="flex gap-1.5 rounded-xl bg-store-muted p-1">
                  <button
                    type="button"
                    aria-pressed={signup.personType === "PF"}
                    onClick={() => updateSignup("personType", "PF")}
                    className="touch-target flex-1 rounded-lg px-2 text-xs font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs"
                  >
                    Pessoa Física (PF)
                  </button>
                  <button
                    type="button"
                    aria-pressed={signup.personType === "PJ"}
                    onClick={() => updateSignup("personType", "PJ")}
                    className="touch-target flex-1 rounded-lg px-2 text-xs font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs"
                  >
                    Pessoa Jurídica (PJ)
                  </button>
                </div>

                {signup.personType === "PF" ? (
                  <>
                    <label className="block text-sm font-semibold">
                      Nome completo
                      <input
                        type="text"
                        autoComplete="name"
                        required
                        maxLength={160}
                        value={signup.fullName}
                        onChange={(event) => updateSignup("fullName", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-sm font-semibold">
                        CPF
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={20}
                          placeholder="000.000.000-00"
                          value={signup.cpf}
                          onChange={(event) => updateSignup("cpf", event.target.value)}
                          className="order-input"
                        />
                      </label>
                      <label className="block text-sm font-semibold">
                        Data de nascimento <span className="font-normal text-store-secondary">(opcional)</span>
                        <input
                          type="date"
                          value={signup.birthDate}
                          onChange={(event) => updateSignup("birthDate", event.target.value)}
                          className="order-input"
                        />
                      </label>
                    </div>
                  </>
                ) : (
                  <>
                    <label className="block text-sm font-semibold">
                      CNPJ
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={25}
                        placeholder="00.000.000/0000-00"
                        value={signup.cnpj}
                        onChange={(event) => updateSignup("cnpj", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <label className="block text-sm font-semibold">
                      Razão Social
                      <input
                        type="text"
                        required
                        maxLength={180}
                        value={signup.corporateName}
                        onChange={(event) => updateSignup("corporateName", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <label className="block text-sm font-semibold">
                      Nome Fantasia
                      <input
                        type="text"
                        required
                        maxLength={180}
                        value={signup.tradeName}
                        onChange={(event) => updateSignup("tradeName", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm font-medium text-store-secondary">
                        <input
                          type="checkbox"
                          checked={signup.stateRegistrationIsExempt}
                          onChange={(event) => updateSignup("stateRegistrationIsExempt", event.target.checked)}
                          className="size-4 accent-store-green"
                        />
                        Isento de Inscrição Estadual
                      </label>
                      {!signup.stateRegistrationIsExempt && (
                        <label className="block text-sm font-semibold">
                          Inscrição Estadual
                          <input
                            type="text"
                            required
                            maxLength={40}
                            value={signup.stateRegistration}
                            onChange={(event) => updateSignup("stateRegistration", event.target.value)}
                            className="order-input"
                          />
                        </label>
                      )}
                    </div>
                    <div className="space-y-2 border-t border-slate-100 pt-2">
                      <button
                        type="button"
                        aria-expanded={showResponsible}
                        aria-controls={`${signupFormId}-responsible`}
                        onClick={() => setShowResponsible((open) => !open)}
                        className="touch-target rounded-lg px-1 text-xs font-bold text-store-green underline underline-offset-4"
                      >
                        {showResponsible ? "Ocultar responsável legal" : "Adicionar responsável legal (opcional)"}
                      </button>
                      {showResponsible && (
                        <fieldset id={`${signupFormId}-responsible`} className="space-y-3 rounded-xl border border-slate-200 p-3">
                          <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
                            Responsável legal (opcional)
                          </legend>
                          <div>
                            <label htmlFor={`${signupFormId}-respName`} className="block text-sm font-semibold">
                              Nome do responsável
                            </label>
                            <input
                              id={`${signupFormId}-respName`}
                              name="responsiblePersonName"
                              type="text"
                              autoComplete="name"
                              maxLength={160}
                              value={signup.responsiblePersonName}
                              onChange={(event) => updateSignup("responsiblePersonName", event.target.value)}
                              className="order-input"
                            />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label htmlFor={`${signupFormId}-respCpf`} className="block text-sm font-semibold">
                                CPF do responsável
                              </label>
                              <input
                                id={`${signupFormId}-respCpf`}
                                name="responsiblePersonCpf"
                                type="text"
                                inputMode="numeric"
                                maxLength={20}
                                placeholder="000.000.000-00"
                                value={signup.responsiblePersonCpf}
                                onChange={(event) => updateSignup("responsiblePersonCpf", event.target.value)}
                                className="order-input"
                              />
                            </div>
                            <div>
                              <label htmlFor={`${signupFormId}-respRole`} className="block text-sm font-semibold">
                                Cargo
                              </label>
                              <input
                                id={`${signupFormId}-respRole`}
                                name="responsiblePersonRole"
                                type="text"
                                maxLength={80}
                                placeholder="Ex.: Sócio-administrador"
                                value={signup.responsiblePersonRole}
                                onChange={(event) => updateSignup("responsiblePersonRole", event.target.value)}
                                className="order-input"
                              />
                            </div>
                          </div>
                        </fieldset>
                      )}
                    </div>
                  </>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-semibold">
                    E-mail
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={254}
                      value={signup.email}
                      onChange={(event) => updateSignup("email", event.target.value)}
                      placeholder="voce@exemplo.com"
                      className="order-input"
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Telefone / WhatsApp
                    <input
                      type="tel"
                      autoComplete="tel"
                      required
                      maxLength={30}
                      value={signup.phonePrimary}
                      onChange={(event) => updateSignup("phonePrimary", event.target.value)}
                      placeholder="(88) 99999-9999"
                      className="order-input"
                    />
                  </label>
                </div>
                <div>
                  <label htmlFor={`${signupFormId}-phoneSecondary`} className="block text-sm font-semibold">
                    Telefone secundário <span className="font-normal text-store-secondary">(opcional)</span>
                  </label>
                  <input
                    id={`${signupFormId}-phoneSecondary`}
                    name="phoneSecondary"
                    type="tel"
                    autoComplete="tel"
                    maxLength={30}
                    value={signup.phoneSecondary}
                    onChange={(event) => updateSignup("phoneSecondary", event.target.value)}
                    placeholder="(88) 99999-9999"
                    className="order-input"
                  />
                </div>

                <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
                  <legend className="px-1 text-xs font-bold uppercase tracking-wide text-store-secondary">
                    Endereço de entrega
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block text-sm font-semibold">
                      CEP
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="postal-code"
                        required
                        maxLength={20}
                        placeholder="00000-000"
                        value={signup.zipCode}
                        onChange={(event) => updateSignup("zipCode", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <label className="block text-sm font-semibold sm:col-span-2">
                      Logradouro
                      <input
                        type="text"
                        autoComplete="street-address"
                        required
                        maxLength={200}
                        value={signup.street}
                        onChange={(event) => updateSignup("street", event.target.value)}
                        className="order-input"
                      />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block text-sm font-semibold">
                      Número
                      <input
                        type="text"
                        required
                        maxLength={30}
                        value={signup.number}
                        onChange={(event) => updateSignup("number", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <label className="block text-sm font-semibold sm:col-span-2">
                      Complemento <span className="font-normal text-store-secondary">(opcional)</span>
                      <input
                        type="text"
                        maxLength={120}
                        value={signup.complement}
                        onChange={(event) => updateSignup("complement", event.target.value)}
                        className="order-input"
                      />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block text-sm font-semibold">
                      Bairro
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={signup.neighborhood}
                        onChange={(event) => updateSignup("neighborhood", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <label className="block text-sm font-semibold">
                      Cidade
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={signup.city}
                        onChange={(event) => updateSignup("city", event.target.value)}
                        className="order-input"
                      />
                    </label>
                    <label className="block text-sm font-semibold">
                      UF
                      <select
                        required
                        value={signup.state}
                        onChange={(event) => updateSignup("state", event.target.value)}
                        className="order-input"
                      >
                        {BRAZILIAN_UFS.map((uf) => (
                          <option key={uf} value={uf}>{uf}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </fieldset>

                <div className="space-y-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    aria-expanded={showBilling}
                    aria-controls={`${signupFormId}-billing`}
                    onClick={() => setShowBilling((open) => !open)}
                    className="touch-target rounded-lg px-1 text-xs font-bold text-store-green underline underline-offset-4"
                  >
                    {showBilling ? "Ocultar dados de cobrança" : "Adicionar dados de cobrança / financeiro (opcional)"}
                  </button>
                  {showBilling && (
                    <fieldset id={`${signupFormId}-billing`} className="space-y-3 rounded-xl border border-slate-200 p-3">
                      <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
                        Dados de cobrança / financeiro (opcional)
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor={`${signupFormId}-billingChannel`} className="block text-sm font-semibold">
                            Canal preferencial de cobrança
                          </label>
                          <select
                            id={`${signupFormId}-billingChannel`}
                            name="billingPreferredChannel"
                            value={signup.billingPreferredChannel}
                            onChange={(event) => updateSignup("billingPreferredChannel", event.target.value)}
                            className="order-input"
                          >
                            <option value="">Padrão (contato principal)</option>
                            {BILLING_CHANNEL_OPTIONS.map((channel) => (
                              <option key={channel} value={channel}>{channel}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`${signupFormId}-billingName`} className="block text-sm font-semibold">
                            Contato financeiro
                          </label>
                          <input
                            id={`${signupFormId}-billingName`}
                            name="billingContactName"
                            type="text"
                            maxLength={160}
                            value={signup.billingContactName}
                            onChange={(event) => updateSignup("billingContactName", event.target.value)}
                            className="order-input"
                          />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor={`${signupFormId}-billingPhone`} className="block text-sm font-semibold">
                            Telefone financeiro
                          </label>
                          <input
                            id={`${signupFormId}-billingPhone`}
                            name="billingContactPhone"
                            type="tel"
                            autoComplete="tel"
                            maxLength={30}
                            placeholder="(88) 99999-9999"
                            value={signup.billingContactPhone}
                            onChange={(event) => updateSignup("billingContactPhone", event.target.value)}
                            className="order-input"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${signupFormId}-billingEmail`} className="block text-sm font-semibold">
                            E-mail financeiro
                          </label>
                          <input
                            id={`${signupFormId}-billingEmail`}
                            name="billingContactEmail"
                            type="email"
                            autoComplete="email"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            maxLength={254}
                            placeholder="financeiro@exemplo.com"
                            value={signup.billingContactEmail}
                            onChange={(event) => updateSignup("billingContactEmail", event.target.value)}
                            className="order-input"
                          />
                        </div>
                      </div>
                    </fieldset>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-semibold">
                    Senha
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={signup.password}
                      onChange={(event) => updateSignup("password", event.target.value)}
                      className="order-input"
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Confirmar senha
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={signup.confirmPassword}
                      onChange={(event) => updateSignup("confirmPassword", event.target.value)}
                      className="order-input"
                    />
                  </label>
                </div>
                <p className="text-xs text-store-secondary">
                  Mínimo de 8 caracteres, com letra maiúscula, minúscula, número e caractere especial.
                </p>

                <label className="flex items-start gap-2 text-xs text-store-secondary">
                  <input
                    type="checkbox"
                    required
                    checked={signup.acceptTerms}
                    onChange={(event) => updateSignup("acceptTerms", event.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-store-green"
                  />
                  <span>Aceito os Termos de Uso e Política de Privacidade.</span>
                </label>

                {signupStatus && (
                  <div role="status" className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                    <p>{signupStatus}</p>
                    {signupExisting && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetEmail = signup.email.trim().toLowerCase();
                          setEmail(targetEmail);
                          switchMode("login");
                        }}
                        className="font-bold underline"
                      >
                        Ir para Entrar
                      </button>
                    )}
                  </div>
                )}

                {signupError && (
                  <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    <p>{signupError}</p>
                    {signupConflict && (
                      <a
                        href={buildWhatsAppUrl("Olá! Já possuo cadastro na Rainha das Polpas e gostaria de liberar meu acesso pelo app.")}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block font-bold underline"
                      >
                        Falar pelo WhatsApp oficial
                      </a>
                    )}
                  </div>
                )}

                <button type="submit" className={primary} disabled={pending}>
                  {pending ? "Cadastrando…" : "Criar cadastro e ver preços da região"}
                </button>
              </form>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-center text-xs text-store-secondary">Prefere ajuda da nossa equipe para cadastrar?</p>
                <a
                  href={buildWhatsAppUrl("Olá! Gostaria de solicitar um cadastro de comprador na Rainha das Polpas.")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={secondary}
                >
                  Solicitar cadastro pelo WhatsApp
                </a>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
