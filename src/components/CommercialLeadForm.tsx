"use client";

import { useId, useState, type FormEvent } from "react";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { submitStoreLead, type LeadInterestType } from "@/services/regional-pricing-api";

const BRAZILIAN_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

const VOLUME_OPTIONS = [
  "Até 50 kg/mês",
  "50 a 200 kg/mês",
  "Acima de 200 kg/mês",
];

export interface CommercialLeadFormProps {
  defaultInterest?: LeadInterestType;
  lockInterest?: boolean;
  defaultName?: string;
  defaultEmail?: string;
  defaultState?: string;
  compact?: boolean;
  headingId?: string;
}

export function CommercialLeadForm({
  defaultInterest = "WHOLESALE_FOOD_SERVICE",
  lockInterest = false,
  defaultName = "",
  defaultEmail = "",
  defaultState = "",
  compact = false,
  headingId,
}: CommercialLeadFormProps) {
  const formId = useId();
  const [interest, setInterest] = useState<LeadInterestType>(defaultInterest);
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [state, setState] = useState(defaultState);
  const [city, setCity] = useState("");
  const [company, setCompany] = useState("");
  const [estimatedVolume, setEstimatedVolume] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedMessage, setSubmittedMessage] = useState("");

  const isUnsupportedRegion = interest === "UNSUPPORTED_REGION";
  const helpContactId = `${formId}-contact-help`;
  const errorId = `${formId}-error`;

  function buildFallbackWhatsAppMessage() {
    const parts = [
      isUnsupportedRegion
        ? "Olá! Gostaria de entrar na lista de expansão regional da Rainha das Polpas."
        : "Olá! Gostaria de solicitar cotação para Atacado / Food Service da Rainha das Polpas.",
      name.trim() && `Nome: ${name.trim()}`,
      !isUnsupportedRegion && company.trim() && `Empresa: ${company.trim()}`,
      state && `UF: ${state}`,
      city.trim() && `Cidade: ${city.trim()}`,
      !isUnsupportedRegion && estimatedVolume && `Volume estimado: ${estimatedVolume}`,
    ].filter(Boolean);
    return buildWhatsAppUrl(parts.join("\n"));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setError("Informe seu nome para retorno.");
      return;
    }
    if (!trimmedPhone && !trimmedEmail) {
      setError("Informe um WhatsApp/telefone ou e-mail para retorno.");
      return;
    }
    if (isUnsupportedRegion && !state) {
      setError("Selecione a UF onde deseja receber entregas.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitStoreLead({
        interest,
        name: trimmedName,
        phone: trimmedPhone || undefined,
        email: trimmedEmail || undefined,
        state: state || undefined,
        city: city.trim() || undefined,
        company: !isUnsupportedRegion ? company.trim() || undefined : undefined,
        estimatedVolume: !isUnsupportedRegion ? estimatedVolume || undefined : undefined,
        message: message.trim() || undefined,
        website: website || undefined,
      });

      if (!result.success) {
        setError(
          result.message ||
            "Não foi possível registrar seu interesse agora. Fale diretamente pelo nosso WhatsApp oficial.",
        );
        return;
      }

      setSubmittedMessage(
        result.message ||
          "Recebemos seu interesse! Nossa equipe comercial entrará em contato em breve.",
      );
      setMessage("");
      setWebsite("");
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedMessage) {
    return (
      <div
        role="status"
        className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
      >
        <p className="font-bold">{submittedMessage}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setSubmittedMessage("")}
            className="touch-target rounded-lg border border-emerald-300 bg-white px-3 text-xs font-bold text-fern-green hover:bg-emerald-100"
          >
            Enviar outra solicitação
          </button>
          <a
            href={buildFallbackWhatsAppMessage()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex touch-target items-center text-xs font-bold text-fern-green underline"
          >
            Falar pelo WhatsApp oficial
          </a>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby={headingId}
      className={compact ? "space-y-2.5 text-sm" : "space-y-3 text-sm"}
    >
      {!lockInterest && (
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-bold tracking-wide text-store-secondary uppercase">
            Tipo de interesse
          </legend>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-store-muted px-3 text-xs font-bold text-sysotto-navy-dark has-checked:border-store-green has-checked:bg-emerald-50 has-checked:text-fern-green">
              <input
                type="radio"
                name="interest"
                value="WHOLESALE_FOOD_SERVICE"
                checked={interest === "WHOLESALE_FOOD_SERVICE"}
                onChange={() => {
                  setInterest("WHOLESALE_FOOD_SERVICE");
                  setError("");
                }}
                className="size-4 accent-store-green"
              />
              Atacado / Food Service
            </label>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-store-muted px-3 text-xs font-bold text-sysotto-navy-dark has-checked:border-store-green has-checked:bg-emerald-50 has-checked:text-fern-green">
              <input
                type="radio"
                name="interest"
                value="UNSUPPORTED_REGION"
                checked={interest === "UNSUPPORTED_REGION"}
                onChange={() => {
                  setInterest("UNSUPPORTED_REGION");
                  setError("");
                }}
                className="size-4 accent-store-green"
              />
              Expansão para minha UF
            </label>
          </div>
        </fieldset>
      )}

      <div>
        <label htmlFor={`${formId}-name`} className="block font-semibold text-sysotto-navy-dark">
          Nome <span aria-hidden="true">*</span>
        </label>
        <input
          id={`${formId}-name`}
          name="name"
          type="text"
          autoComplete="name"
          required
          maxLength={160}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
          placeholder="Seu nome completo"
          className="order-input"
          aria-describedby={error ? errorId : undefined}
        />
      </div>

      <div className={compact ? "space-y-2.5" : "grid gap-3 sm:grid-cols-2"}>
        <div>
          <label htmlFor={`${formId}-phone`} className="block font-semibold text-sysotto-navy-dark">
            WhatsApp ou Telefone
          </label>
          <input
            id={`${formId}-phone`}
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={30}
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              setError("");
            }}
            placeholder="(88) 99999-9999"
            className="order-input"
            aria-describedby={helpContactId}
          />
        </div>
        <div>
          <label htmlFor={`${formId}-email`} className="block font-semibold text-sysotto-navy-dark">
            E-mail
          </label>
          <input
            id={`${formId}-email`}
            name="email"
            type="email"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError("");
            }}
            placeholder="voce@exemplo.com"
            className="order-input"
            aria-describedby={helpContactId}
          />
        </div>
      </div>
      <p id={helpContactId} className="text-xs text-store-secondary">
        Informe WhatsApp/telefone ou e-mail para retorno.
      </p>

      <div className={compact ? "grid grid-cols-[6.5rem_1fr] gap-2.5" : "grid gap-3 sm:grid-cols-[7.5rem_1fr]"}>
        <div>
          <label htmlFor={`${formId}-state`} className="block font-semibold text-sysotto-navy-dark">
            UF {isUnsupportedRegion && <span aria-hidden="true">*</span>}
          </label>
          <select
            id={`${formId}-state`}
            name="state"
            required={isUnsupportedRegion}
            value={state}
            onChange={(event) => {
              setState(event.target.value);
              setError("");
            }}
            className="order-input"
          >
            <option value="">Selecione</option>
            {BRAZILIAN_UFS.map((uf) => (
              <option key={uf} value={uf}>{uf}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${formId}-city`} className="block font-semibold text-sysotto-navy-dark">
            Cidade <span className="font-normal text-store-secondary">(opcional)</span>
          </label>
          <input
            id={`${formId}-city`}
            name="city"
            type="text"
            maxLength={120}
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder="Sua cidade"
            className="order-input"
          />
        </div>
      </div>

      {!isUnsupportedRegion && (
        <div className={compact ? "space-y-2.5" : "grid gap-3 sm:grid-cols-2"}>
          <div>
            <label htmlFor={`${formId}-company`} className="block font-semibold text-sysotto-navy-dark">
              Empresa / Estabelecimento <span className="font-normal text-store-secondary">(opcional)</span>
            </label>
            <input
              id={`${formId}-company`}
              name="company"
              type="text"
              autoComplete="organization"
              maxLength={160}
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              placeholder="Lanchonete, açaiteria, mercado…"
              className="order-input"
            />
          </div>
          <div>
            <label htmlFor={`${formId}-volume`} className="block font-semibold text-sysotto-navy-dark">
              Volume mensal estimado <span className="font-normal text-store-secondary">(opcional)</span>
            </label>
            <select
              id={`${formId}-volume`}
              name="estimatedVolume"
              value={estimatedVolume}
              onChange={(event) => setEstimatedVolume(event.target.value)}
              className="order-input"
            >
              <option value="">Selecione</option>
              {VOLUME_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div>
        <label htmlFor={`${formId}-message`} className="block font-semibold text-sysotto-navy-dark">
          Mensagem ou sabores de interesse <span className="font-normal text-store-secondary">(opcional)</span>
        </label>
        <textarea
          id={`${formId}-message`}
          name="message"
          rows={compact ? 2 : 3}
          maxLength={600}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={
            isUnsupportedRegion
              ? "Conte se compra para casa ou para estabelecimento."
              : "Ex.: Mangaba, Cajá, Acerola e frequência desejada."
          }
          className="order-input"
        />
      </div>

      {/* Honeypot anti-spam */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        value={website}
        onChange={(event) => setWebsite(event.target.value)}
        className="sr-only"
      />

      {error && (
        <div
          id={errorId}
          role="alert"
          className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
        >
          <p>{error}</p>
          <a
            href={buildFallbackWhatsAppMessage()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex touch-target items-center font-bold underline"
          >
            Falar pelo WhatsApp oficial
          </a>
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="touch-target w-full rounded-xl bg-store-green px-4 py-2 text-center text-sm font-bold text-white hover:bg-fern-green disabled:opacity-60"
      >
        {submitting
          ? "Enviando…"
          : isUnsupportedRegion
            ? "Avisar quando atender minha UF"
            : "Solicitar cotação comercial"}
      </button>
    </form>
  );
}
