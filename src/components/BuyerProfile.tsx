"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  BILLING_CHANNEL_OPTIONS,
  BRAZILIAN_UFS,
  formatPendingFieldLabel,
  formatProfileAddress,
  type BuyerProfile as BuyerProfileRecord,
  type BuyerProfileCompleteness,
  type BuyerProfileData,
} from "@/lib/buyer-profile";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { fetchBuyerProfile, updateBuyerProfile } from "@/services/regional-pricing-api";
import type { StoreSession } from "@/types/regional-pricing";

type ProfileFormState = {
  personType: "PF" | "PJ";
  fullNameOrTradeName: string;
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
  emailPrincipal: string;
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
  acceptTerms: boolean;
};

const action = "touch-target rounded-lg border border-slate-300 px-3 text-sm font-bold text-sysotto-navy-dark hover:bg-store-muted disabled:opacity-60";
const primaryAction = "touch-target rounded-lg bg-store-green px-4 text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60";

function hasResponsibleData(profile: BuyerProfileRecord): boolean {
  return Boolean(
    profile.responsiblePersonName ||
    profile.responsiblePersonCpf ||
    profile.responsiblePersonRole,
  );
}

function hasBillingData(profile: BuyerProfileRecord): boolean {
  return Boolean(
    profile.billingPreferredChannel ||
    profile.billingContactName ||
    profile.billingContactPhone ||
    profile.billingContactEmail,
  );
}

function buildInitialForm(profile: BuyerProfileRecord, session: StoreSession): ProfileFormState {
  const lockedUf = session.status === "ACTIVE" ? session.table.state : undefined;
  const personType: "PF" | "PJ" = profile.personType === "PJ" || (!profile.personType && profile.cnpj) ? "PJ" : "PF";
  const address = profile.address;
  return {
    personType,
    fullNameOrTradeName: profile.fullNameOrTradeName ?? session.user.name ?? "",
    cpf: profile.cpf ?? "",
    birthDate: profile.birthDate ?? "",
    cnpj: profile.cnpj ?? "",
    corporateName: profile.corporateName ?? "",
    tradeName: profile.tradeName ?? (personType === "PJ" ? (profile.fullNameOrTradeName ?? "") : ""),
    stateRegistration: profile.stateRegistration ?? "",
    stateRegistrationIsExempt: Boolean(profile.stateRegistrationIsExempt),
    responsiblePersonName: profile.responsiblePersonName ?? "",
    responsiblePersonCpf: profile.responsiblePersonCpf ?? "",
    responsiblePersonRole: profile.responsiblePersonRole ?? "",
    emailPrincipal: profile.emailPrincipal ?? session.user.email ?? "",
    phonePrimary: profile.phonePrimary ?? "",
    phoneSecondary: profile.phoneSecondary ?? "",
    zipCode: address?.zipCode ?? "",
    street: address?.street ?? "",
    number: address?.number ?? "",
    complement: address?.complement ?? "",
    neighborhood: address?.neighborhood ?? "",
    city: address?.city ?? "",
    state: lockedUf ?? address?.state ?? "CE",
    billingPreferredChannel: profile.billingPreferredChannel ?? "",
    billingContactName: profile.billingContactName ?? "",
    billingContactPhone: profile.billingContactPhone ?? "",
    billingContactEmail: profile.billingContactEmail ?? "",
    acceptTerms: Boolean(profile.legalTermsAcceptedAt),
  };
}

export function BuyerProfile({
  session,
  onUnauthorized,
  onProfileUpdated,
}: {
  session: StoreSession;
  onUnauthorized: () => void;
  onProfileUpdated?: () => void;
}) {
  const formId = useId();
  const [data, setData] = useState<BuyerProfileData>();
  const [form, setForm] = useState<ProfileFormState>();
  const [editing, setEditing] = useState(false);
  const [showResponsible, setShowResponsible] = useState(false);
  const [showBilling, setShowBilling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [revision, setRevision] = useState(0);

  const ufLocked = session.status === "ACTIVE";
  const lockedUf = session.status === "ACTIVE" ? session.table.state : undefined;

  const reload = useCallback(() => {
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setLoadError("");
    fetchBuyerProfile(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result) {
          setData(undefined);
          setForm(undefined);
          setLoadError("Sua sessão expirou. Entre novamente.");
          onUnauthorized();
          return;
        }
        setData(result);
        setForm(buildInitialForm(result.profile, session));
        setShowResponsible(
          hasResponsibleData(result.profile) ||
          result.completeness.pendingFields.includes("responsiblePersonCpf"),
        );
        setShowBilling(hasBillingData(result.profile));
        setEditing(!result.completeness.isComplete);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadError("Não foi possível consultar seus dados cadastrais. Tente novamente.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision, onUnauthorized, session.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function updateField<K extends keyof ProfileFormState>(field: K, value: ProfileFormState[K]) {
    setForm((current) => (current ? { ...current, [field]: value } : current));
    setSaveError("");
    setStatusMessage("");
  }

  function startEditing() {
    if (!data) return;
    setForm(buildInitialForm(data.profile, session));
    setShowResponsible(
      hasResponsibleData(data.profile) ||
      data.completeness.pendingFields.includes("responsiblePersonCpf"),
    );
    setShowBilling(hasBillingData(data.profile));
    setSaveError("");
    setStatusMessage("");
    setEditing(true);
  }

  function cancelEditing() {
    if (!data) return;
    setForm(buildInitialForm(data.profile, session));
    setSaveError("");
    setEditing(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || !data || saving) return;
    setSaveError("");
    setStatusMessage("");

    const requiresTermsAcceptance = !data.profile.legalTermsAcceptedAt;
    if (requiresTermsAcceptance && !form.acceptTerms) {
      setSaveError("É necessário aceitar os Termos de Uso e Política de Privacidade.");
      return;
    }

    setSaving(true);
    try {
      const stateValue = lockedUf ?? form.state;
      const result = await updateBuyerProfile({
        personType: form.personType,
        ...(form.personType === "PF"
          ? {
              fullNameOrTradeName: form.fullNameOrTradeName.trim(),
              cpf: form.cpf.trim(),
              birthDate: form.birthDate.trim() ? form.birthDate.trim() : null,
            }
          : {
              cnpj: form.cnpj.trim(),
              corporateName: form.corporateName.trim(),
              tradeName: form.tradeName.trim(),
              fullNameOrTradeName: form.tradeName.trim() || form.corporateName.trim(),
              stateRegistration: form.stateRegistrationIsExempt ? "" : form.stateRegistration.trim(),
              stateRegistrationIsExempt: form.stateRegistrationIsExempt,
              responsiblePersonName: form.responsiblePersonName.trim(),
              responsiblePersonCpf: form.responsiblePersonCpf.trim() ? form.responsiblePersonCpf.trim() : null,
              responsiblePersonRole: form.responsiblePersonRole.trim(),
            }),
        emailPrincipal: form.emailPrincipal.trim().toLowerCase(),
        phonePrimary: form.phonePrimary.trim(),
        phoneSecondary: form.phoneSecondary.trim(),
        address: {
          zipCode: form.zipCode.trim(),
          street: form.street.trim(),
          number: form.number.trim(),
          complement: form.complement.trim(),
          neighborhood: form.neighborhood.trim(),
          city: form.city.trim(),
          state: stateValue,
          country: "BR",
        },
        billingPreferredChannel: form.billingPreferredChannel.trim(),
        billingContactName: form.billingContactName.trim(),
        billingContactPhone: form.billingContactPhone.trim(),
        billingContactEmail: form.billingContactEmail.trim().toLowerCase(),
        ...(requiresTermsAcceptance && form.acceptTerms ? { acceptTerms: true } : {}),
      });

      if (result.status === 401) {
        onUnauthorized();
        return;
      }

      if (!result.ok || !result.profile || !result.completeness) {
        setSaveError(result.message || "Não foi possível salvar seus dados. Confira as informações e tente novamente.");
        return;
      }

      const nextData: BuyerProfileData = {
        profile: result.profile,
        completeness: result.completeness,
      };
      setData(nextData);
      setForm(buildInitialForm(result.profile, result.session ?? session));
      setStatusMessage("Dados e endereço atualizados com sucesso.");
      setEditing(!result.completeness.isComplete);
      onProfileUpdated?.();
    } finally {
      setSaving(false);
    }
  }

  const profile = data?.profile;
  const completeness: BuyerProfileCompleteness | undefined = data?.completeness;
  const formattedAddress = formatProfileAddress(profile?.address);
  const ufHelpId = `${formId}-uf-help`;
  const requiresTerms = !profile?.legalTermsAcceptedAt;

  return (
    <section aria-labelledby={`${formId}-title`} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${formId}-title`} className="font-display text-lg font-bold">Meus Dados e Endereço</h3>
        {!loading && data && !editing && (
          <button type="button" className={action} onClick={startEditing}>
            Editar dados e endereço
          </button>
        )}
      </div>

      {statusMessage && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
          {statusMessage}
        </p>
      )}

      {loading && <p role="status" className="text-sm text-store-secondary">Carregando dados cadastrais…</p>}

      {!loading && loadError && (
        <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p>{loadError}</p>
          <button type="button" className={action} onClick={reload}>
            Tentar novamente
          </button>
        </div>
      )}

      {!loading && !loadError && profile && completeness && !completeness.isComplete && (
        <div role="status" className="space-y-1 rounded-xl border border-harvest-gold bg-amber-50 p-3 text-xs text-sysotto-navy-dark">
          <p className="font-bold">Complete seu cadastro para finalizar pedidos.</p>
          {completeness.pendingFields.length > 0 && (
            <p>
              Campos pendentes:{" "}
              <strong>{completeness.pendingFields.map(formatPendingFieldLabel).join(", ")}</strong>.
            </p>
          )}
        </div>
      )}

      {!loading && !loadError && profile && completeness && !editing && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-store-muted/50 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-fern-green">
              Cadastro completo
            </span>
            <span className="text-xs font-semibold text-store-secondary">
              {profile.personType === "PJ" ? "Pessoa Jurídica (PJ)" : "Pessoa Física (PF)"}
            </span>
          </div>

          <dl className="grid gap-2 sm:grid-cols-2">
            {profile.personType === "PJ" ? (
              <>
                <div>
                  <dt className="text-xs font-semibold text-store-secondary">Razão Social</dt>
                  <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.corporateName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-store-secondary">Nome Fantasia</dt>
                  <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.tradeName || profile.fullNameOrTradeName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-store-secondary">CNPJ</dt>
                  <dd className="font-medium text-sysotto-navy-dark">{profile.cnpj || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-store-secondary">Inscrição Estadual</dt>
                  <dd className="font-medium text-sysotto-navy-dark">
                    {profile.stateRegistrationIsExempt ? "Isento" : (profile.stateRegistration || "—")}
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div>
                  <dt className="text-xs font-semibold text-store-secondary">Nome completo</dt>
                  <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.fullNameOrTradeName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-store-secondary">CPF</dt>
                  <dd className="font-medium text-sysotto-navy-dark">{profile.cpf || "—"}</dd>
                </div>
                {profile.birthDate && (
                  <div>
                    <dt className="text-xs font-semibold text-store-secondary">Data de nascimento</dt>
                    <dd className="font-medium text-sysotto-navy-dark">{profile.birthDate}</dd>
                  </div>
                )}
              </>
            )}
            <div>
              <dt className="text-xs font-semibold text-store-secondary">E-mail principal</dt>
              <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.emailPrincipal || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-store-secondary">Telefone / WhatsApp</dt>
              <dd className="font-medium text-sysotto-navy-dark">{profile.phonePrimary || "—"}</dd>
            </div>
            {profile.phoneSecondary && (
              <div>
                <dt className="text-xs font-semibold text-store-secondary">Telefone secundário</dt>
                <dd className="font-medium text-sysotto-navy-dark">{profile.phoneSecondary}</dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold text-store-secondary">Endereço de entrega</dt>
              <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{formattedAddress || "—"}</dd>
            </div>
            {profile.personType === "PJ" && hasResponsibleData(profile) && (
              <div className="space-y-2 border-t border-slate-200 pt-2 sm:col-span-2">
                <p className="text-xs font-bold tracking-wide text-store-secondary uppercase">Responsável legal</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {profile.responsiblePersonName && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">Nome do responsável</dt>
                      <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.responsiblePersonName}</dd>
                    </div>
                  )}
                  {profile.responsiblePersonCpf && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">CPF do responsável</dt>
                      <dd className="font-medium text-sysotto-navy-dark">{profile.responsiblePersonCpf}</dd>
                    </div>
                  )}
                  {profile.responsiblePersonRole && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">Cargo</dt>
                      <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.responsiblePersonRole}</dd>
                    </div>
                  )}
                </div>
              </div>
            )}
            {hasBillingData(profile) && (
              <div className="space-y-2 border-t border-slate-200 pt-2 sm:col-span-2">
                <p className="text-xs font-bold tracking-wide text-store-secondary uppercase">Dados de cobrança</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {profile.billingPreferredChannel && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">Canal preferencial</dt>
                      <dd className="font-medium text-sysotto-navy-dark">{profile.billingPreferredChannel}</dd>
                    </div>
                  )}
                  {profile.billingContactName && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">Contato financeiro</dt>
                      <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.billingContactName}</dd>
                    </div>
                  )}
                  {profile.billingContactPhone && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">Telefone financeiro</dt>
                      <dd className="font-medium text-sysotto-navy-dark">{profile.billingContactPhone}</dd>
                    </div>
                  )}
                  {profile.billingContactEmail && (
                    <div>
                      <dt className="text-xs font-semibold text-store-secondary">E-mail financeiro</dt>
                      <dd className="wrap-anywhere font-medium text-sysotto-navy-dark">{profile.billingContactEmail}</dd>
                    </div>
                  )}
                </div>
              </div>
            )}
          </dl>
        </div>
      )}

      {!loading && !loadError && form && editing && (
        <form onSubmit={handleSubmit} aria-labelledby={`${formId}-title`} className="space-y-4">
          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
              Identificação
            </legend>
            <div role="group" aria-label="Tipo de pessoa" className="flex gap-1.5 rounded-xl bg-store-muted p-1">
              <button
                type="button"
                aria-pressed={form.personType === "PF"}
                onClick={() => updateField("personType", "PF")}
                className="touch-target flex-1 rounded-lg px-2 text-xs font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs"
              >
                Pessoa Física (PF)
              </button>
              <button
                type="button"
                aria-pressed={form.personType === "PJ"}
                onClick={() => updateField("personType", "PJ")}
                className="touch-target flex-1 rounded-lg px-2 text-xs font-bold text-store-secondary aria-pressed:bg-white aria-pressed:text-sysotto-navy-dark aria-pressed:shadow-xs"
              >
                Pessoa Jurídica (PJ)
              </button>
            </div>

            {form.personType === "PF" ? (
              <>
                <div>
                  <label htmlFor={`${formId}-fullName`} className="block text-sm font-semibold">
                    Nome completo <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${formId}-fullName`}
                    name="fullNameOrTradeName"
                    type="text"
                    autoComplete="name"
                    required
                    maxLength={160}
                    value={form.fullNameOrTradeName}
                    onChange={(event) => updateField("fullNameOrTradeName", event.target.value)}
                    className="order-input"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${formId}-cpf`} className="block text-sm font-semibold">
                      CPF <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id={`${formId}-cpf`}
                      name="cpf"
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={20}
                      placeholder="000.000.000-00"
                      value={form.cpf}
                      onChange={(event) => updateField("cpf", event.target.value)}
                      className="order-input"
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formId}-birthDate`} className="block text-sm font-semibold">
                      Data de nascimento <span className="font-normal text-store-secondary">(opcional)</span>
                    </label>
                    <input
                      id={`${formId}-birthDate`}
                      name="birthDate"
                      type="date"
                      value={form.birthDate}
                      onChange={(event) => updateField("birthDate", event.target.value)}
                      className="order-input"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label htmlFor={`${formId}-cnpj`} className="block text-sm font-semibold">
                    CNPJ <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${formId}-cnpj`}
                    name="cnpj"
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={25}
                    placeholder="00.000.000/0000-00"
                    value={form.cnpj}
                    onChange={(event) => updateField("cnpj", event.target.value)}
                    className="order-input"
                  />
                </div>
                <div>
                  <label htmlFor={`${formId}-corporateName`} className="block text-sm font-semibold">
                    Razão Social <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${formId}-corporateName`}
                    name="corporateName"
                    type="text"
                    autoComplete="organization"
                    required
                    maxLength={180}
                    value={form.corporateName}
                    onChange={(event) => updateField("corporateName", event.target.value)}
                    className="order-input"
                  />
                </div>
                <div>
                  <label htmlFor={`${formId}-tradeName`} className="block text-sm font-semibold">
                    Nome Fantasia <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${formId}-tradeName`}
                    name="tradeName"
                    type="text"
                    required
                    maxLength={180}
                    value={form.tradeName}
                    onChange={(event) => updateField("tradeName", event.target.value)}
                    className="order-input"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      id={`${formId}-ieExempt`}
                      name="stateRegistrationIsExempt"
                      type="checkbox"
                      checked={form.stateRegistrationIsExempt}
                      onChange={(event) => updateField("stateRegistrationIsExempt", event.target.checked)}
                      className="size-4 accent-store-green"
                    />
                    <label htmlFor={`${formId}-ieExempt`} className="text-sm font-medium text-store-secondary">
                      Isento de Inscrição Estadual
                    </label>
                  </div>
                  {!form.stateRegistrationIsExempt && (
                    <div>
                      <label htmlFor={`${formId}-ie`} className="block text-sm font-semibold">
                        Inscrição Estadual <span aria-hidden="true">*</span>
                      </label>
                      <input
                        id={`${formId}-ie`}
                        name="stateRegistration"
                        type="text"
                        required
                        maxLength={40}
                        value={form.stateRegistration}
                        onChange={(event) => updateField("stateRegistration", event.target.value)}
                        className="order-input"
                      />
                    </div>
                  )}
                </div>
                <div className="space-y-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    aria-expanded={showResponsible}
                    aria-controls={`${formId}-responsible`}
                    onClick={() => setShowResponsible((open) => !open)}
                    className="touch-target rounded-lg px-1 text-xs font-bold text-store-green underline underline-offset-4"
                  >
                    {showResponsible ? "Ocultar responsável legal" : "Adicionar responsável legal (opcional)"}
                  </button>
                  {showResponsible && (
                    <fieldset id={`${formId}-responsible`} className="space-y-3 rounded-xl border border-slate-200 p-3">
                      <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
                        Responsável legal (opcional)
                      </legend>
                      <div>
                        <label htmlFor={`${formId}-respName`} className="block text-sm font-semibold">
                          Nome do responsável
                        </label>
                        <input
                          id={`${formId}-respName`}
                          name="responsiblePersonName"
                          type="text"
                          autoComplete="name"
                          maxLength={160}
                          value={form.responsiblePersonName}
                          onChange={(event) => updateField("responsiblePersonName", event.target.value)}
                          className="order-input"
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor={`${formId}-respCpf`} className="block text-sm font-semibold">
                            CPF do responsável
                          </label>
                          <input
                            id={`${formId}-respCpf`}
                            name="responsiblePersonCpf"
                            type="text"
                            inputMode="numeric"
                            maxLength={20}
                            placeholder="000.000.000-00"
                            value={form.responsiblePersonCpf}
                            onChange={(event) => updateField("responsiblePersonCpf", event.target.value)}
                            className="order-input"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${formId}-respRole`} className="block text-sm font-semibold">
                            Cargo
                          </label>
                          <input
                            id={`${formId}-respRole`}
                            name="responsiblePersonRole"
                            type="text"
                            maxLength={80}
                            placeholder="Ex.: Sócio-administrador"
                            value={form.responsiblePersonRole}
                            onChange={(event) => updateField("responsiblePersonRole", event.target.value)}
                            className="order-input"
                          />
                        </div>
                      </div>
                    </fieldset>
                  )}
                </div>
              </>
            )}
          </fieldset>

          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
              Contato
            </legend>
            <div>
              <label htmlFor={`${formId}-email`} className="block text-sm font-semibold">
                E-mail principal <span aria-hidden="true">*</span>
              </label>
              <input
                id={`${formId}-email`}
                name="emailPrincipal"
                type="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={254}
                value={form.emailPrincipal}
                onChange={(event) => updateField("emailPrincipal", event.target.value)}
                className="order-input"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${formId}-phonePrimary`} className="block text-sm font-semibold">
                  Telefone / WhatsApp <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-phonePrimary`}
                  name="phonePrimary"
                  type="tel"
                  autoComplete="tel"
                  required
                  maxLength={30}
                  placeholder="(88) 99999-9999"
                  value={form.phonePrimary}
                  onChange={(event) => updateField("phonePrimary", event.target.value)}
                  className="order-input"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-phoneSecondary`} className="block text-sm font-semibold">
                  Telefone secundário <span className="font-normal text-store-secondary">(opcional)</span>
                </label>
                <input
                  id={`${formId}-phoneSecondary`}
                  name="phoneSecondary"
                  type="tel"
                  autoComplete="tel"
                  maxLength={30}
                  placeholder="(88) 99999-9999"
                  value={form.phoneSecondary}
                  onChange={(event) => updateField("phoneSecondary", event.target.value)}
                  className="order-input"
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
              Endereço de entrega
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor={`${formId}-zipCode`} className="block text-sm font-semibold">
                  CEP <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-zipCode`}
                  name="zipCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  required
                  maxLength={20}
                  placeholder="00000-000"
                  value={form.zipCode}
                  onChange={(event) => updateField("zipCode", event.target.value)}
                  className="order-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`${formId}-street`} className="block text-sm font-semibold">
                  Logradouro <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-street`}
                  name="street"
                  type="text"
                  autoComplete="address-line1"
                  required
                  maxLength={200}
                  value={form.street}
                  onChange={(event) => updateField("street", event.target.value)}
                  className="order-input"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor={`${formId}-number`} className="block text-sm font-semibold">
                  Número <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-number`}
                  name="number"
                  type="text"
                  required
                  maxLength={30}
                  value={form.number}
                  onChange={(event) => updateField("number", event.target.value)}
                  className="order-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`${formId}-complement`} className="block text-sm font-semibold">
                  Complemento <span className="font-normal text-store-secondary">(opcional)</span>
                </label>
                <input
                  id={`${formId}-complement`}
                  name="complement"
                  type="text"
                  autoComplete="address-line2"
                  maxLength={120}
                  value={form.complement}
                  onChange={(event) => updateField("complement", event.target.value)}
                  className="order-input"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor={`${formId}-neighborhood`} className="block text-sm font-semibold">
                  Bairro <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-neighborhood`}
                  name="neighborhood"
                  type="text"
                  required
                  maxLength={120}
                  value={form.neighborhood}
                  onChange={(event) => updateField("neighborhood", event.target.value)}
                  className="order-input"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-city`} className="block text-sm font-semibold">
                  Cidade <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-city`}
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  required
                  maxLength={120}
                  value={form.city}
                  onChange={(event) => updateField("city", event.target.value)}
                  className="order-input"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-state`} className="block text-sm font-semibold">
                  UF <span aria-hidden="true">*</span>
                </label>
                <select
                  id={`${formId}-state`}
                  name="state"
                  autoComplete="address-level1"
                  required
                  disabled={ufLocked}
                  value={lockedUf ?? form.state}
                  onChange={(event) => updateField("state", event.target.value)}
                  aria-describedby={ufLocked ? ufHelpId : undefined}
                  className="order-input disabled:bg-store-muted disabled:text-store-secondary"
                >
                  {BRAZILIAN_UFS.map((uf) => (
                    <option key={uf} value={uf}>{uf}</option>
                  ))}
                </select>
              </div>
            </div>

            {ufLocked && (
              <p id={ufHelpId} className="text-xs text-store-secondary">
                A UF define sua tabela comercial regional e não pode ser alterada diretamente aqui.{" "}
                <a
                  href={buildWhatsAppUrl(`Olá! Gostaria de solicitar alteração da UF de entrega da minha conta (${session.user.email}, UF atual: ${lockedUf}).`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-store-green underline"
                >
                  Solicitar alteração de UF pelo WhatsApp
                </a>
              </p>
            )}
          </fieldset>

          <div className="space-y-2 border-t border-slate-100 pt-2">
            <button
              type="button"
              aria-expanded={showBilling}
              aria-controls={`${formId}-billing`}
              onClick={() => setShowBilling((open) => !open)}
              className="touch-target rounded-lg px-1 text-xs font-bold text-store-green underline underline-offset-4"
            >
              {showBilling ? "Ocultar dados de cobrança" : "Adicionar dados de cobrança / financeiro (opcional)"}
            </button>
            {showBilling && (
              <fieldset id={`${formId}-billing`} className="space-y-3 rounded-xl border border-slate-200 p-3">
                <legend className="px-1 text-xs font-bold tracking-wide text-store-secondary uppercase">
                  Dados de cobrança / financeiro (opcional)
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${formId}-billingChannel`} className="block text-sm font-semibold">
                      Canal preferencial de cobrança
                    </label>
                    <select
                      id={`${formId}-billingChannel`}
                      name="billingPreferredChannel"
                      value={form.billingPreferredChannel}
                      onChange={(event) => updateField("billingPreferredChannel", event.target.value)}
                      className="order-input"
                    >
                      <option value="">Padrão (contato principal)</option>
                      {form.billingPreferredChannel &&
                        !(BILLING_CHANNEL_OPTIONS as readonly string[]).includes(form.billingPreferredChannel) && (
                          <option value={form.billingPreferredChannel}>{form.billingPreferredChannel}</option>
                        )}
                      {BILLING_CHANNEL_OPTIONS.map((channel) => (
                        <option key={channel} value={channel}>{channel}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`${formId}-billingName`} className="block text-sm font-semibold">
                      Contato financeiro
                    </label>
                    <input
                      id={`${formId}-billingName`}
                      name="billingContactName"
                      type="text"
                      maxLength={160}
                      value={form.billingContactName}
                      onChange={(event) => updateField("billingContactName", event.target.value)}
                      className="order-input"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${formId}-billingPhone`} className="block text-sm font-semibold">
                      Telefone financeiro
                    </label>
                    <input
                      id={`${formId}-billingPhone`}
                      name="billingContactPhone"
                      type="tel"
                      autoComplete="tel"
                      maxLength={30}
                      placeholder="(88) 99999-9999"
                      value={form.billingContactPhone}
                      onChange={(event) => updateField("billingContactPhone", event.target.value)}
                      className="order-input"
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formId}-billingEmail`} className="block text-sm font-semibold">
                      E-mail financeiro
                    </label>
                    <input
                      id={`${formId}-billingEmail`}
                      name="billingContactEmail"
                      type="email"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={254}
                      placeholder="financeiro@exemplo.com"
                      value={form.billingContactEmail}
                      onChange={(event) => updateField("billingContactEmail", event.target.value)}
                      className="order-input"
                    />
                  </div>
                </div>
              </fieldset>
            )}
          </div>

          {requiresTerms && (
            <div className="flex items-start gap-2">
              <input
                id={`${formId}-acceptTerms`}
                name="acceptTerms"
                type="checkbox"
                required
                checked={form.acceptTerms}
                onChange={(event) => updateField("acceptTerms", event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-store-green"
              />
              <label htmlFor={`${formId}-acceptTerms`} className="text-xs text-store-secondary">
                Aceito os Termos de Uso e Política de Privacidade.
              </label>
            </div>
          )}

          {saveError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {saveError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={saving} className={primaryAction}>
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
            {completeness?.isComplete && (
              <button type="button" disabled={saving} className={action} onClick={cancelEditing}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
