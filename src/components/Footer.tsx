"use client";

import { useState } from "react";
import Image from "next/image";
import { getAssetPath } from "@/lib/assets";
import { WHATSAPP_DISPLAY, buildWhatsAppUrl } from "@/lib/whatsapp";
import { Modal } from "./Modal";

export function Footer({ onOpenAccount, isAuthenticated, portalLoginUrl }: {
  onOpenAccount: () => void;
  isAuthenticated: boolean;
  portalLoginUrl?: string;
}) {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const footerLink = "touch-target justify-start rounded-sm text-sm text-slate-200 hover:text-white focus-visible:outline-harvest-gold";

  return (
    <footer id="contato" className="bg-sysotto-navy-dark py-10 text-white">
      <div className="mx-auto max-w-7xl px-5">
        <div className="grid gap-6 min-[681px]:grid-cols-2 min-[1025px]:grid-cols-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 font-display text-lg font-extrabold">
              <Image src={getAssetPath("/images/logo.png")} alt="" width={40} height={40} className="size-10 rounded-full border border-harvest-gold/60 bg-white object-contain" />
              Rainha das Polpas
            </div>
            <p className="text-sm leading-relaxed text-slate-200">Polpas de frutas 100% naturais e ultracongeladas direto para sua mesa.</p>
          </div>

          <nav aria-label="Navegação no rodapé">
            <h2 className="mb-1 font-display text-sm font-bold tracking-wide text-harvest-gold uppercase">Navegação</h2>
            <ul>
              <li><a href="#inicio" className={footerLink}>Início</a></li>
              <li><a href="#produtos" className={footerLink}>Catálogo de 13 Sabores</a></li>
              <li><a href="#sobre" className={footerLink}>Produção e Qualidade</a></li>
              <li><a href="#atacado" className={footerLink}>Atacado e Expansão</a></li>
              <li>
                <button type="button" onClick={onOpenAccount} className={footerLink} aria-haspopup="dialog">
                  {isAuthenticated ? "Minha conta" : "Entrar / Cadastrar região"}
                </button>
              </li>
            </ul>
          </nav>

          <div>
            <h2 className="mb-2 font-display text-sm font-bold tracking-wide text-harvest-gold uppercase">Canal exclusivo</h2>
            <p className="text-sm text-slate-200">Pedidos, cotações e atendimento</p>
            <a
              href={buildWhatsAppUrl("Olá! Gostaria de falar com o atendimento da Rainha das Polpas.")}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-target justify-start rounded-sm font-bold text-emerald-300 hover:underline focus-visible:outline-harvest-gold"
            >
              WhatsApp&nbsp;{WHATSAPP_DISPLAY}
            </a>
            <p className="text-xs text-slate-300">Atendimento de segunda a sábado</p>
          </div>

          <div>
            <h2 className="mb-2 font-display text-sm font-bold tracking-wide text-harvest-gold uppercase">Redes sociais</h2>
            <p className="text-sm text-slate-200">Acompanhe safras e novidades</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href="https://www.instagram.com/rainha_das_polpas/" target="_blank" rel="noopener noreferrer" className="touch-target rounded-full bg-white/15 px-3 text-xs font-semibold hover:bg-white/25 focus-visible:outline-harvest-gold" aria-label="Instagram da Rainha das Polpas">
                Instagram
              </a>
              <a href={buildWhatsAppUrl()} target="_blank" rel="noopener noreferrer" className="touch-target rounded-full bg-white/15 px-3 text-xs font-semibold hover:bg-white/25 focus-visible:outline-harvest-gold">
                WhatsApp
              </a>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-3 border-t border-white/20 pt-4 text-xs text-slate-300">
          <p>
            © 2026 Rainha das Polpas. Todos os direitos reservados. Desenvolvido por{" "}
            <a href="https://sysotto.com" target="_blank" rel="noopener noreferrer" className="touch-target rounded-sm font-semibold text-sysotto-cyan hover:underline focus-visible:outline-harvest-gold">
              Sysotto Softwares
            </a>
          </p>
          <div className="flex flex-wrap items-center gap-x-2">
            {portalLoginUrl && (
              <a href={portalLoginUrl} className="touch-target rounded-sm hover:underline focus-visible:outline-harvest-gold">
                Área da Equipe
              </a>
            )}
            <button type="button" onClick={() => setPrivacyOpen(true)} className="touch-target rounded-sm hover:underline focus-visible:outline-harvest-gold" aria-haspopup="dialog">
              Privacidade e LGPD
            </button>
            <span aria-hidden="true">•</span>
            <span>Ceará, Brasil</span>
          </div>
        </div>
      </div>

      {privacyOpen && (
        <Modal labelId="privacy-title" onClose={() => setPrivacyOpen(false)}>
          <div className="max-h-[calc(100dvh-2rem)] space-y-4 overflow-y-auto rounded-3xl bg-white p-5">
            <header className="flex items-center justify-between gap-3">
              <h2 id="privacy-title" className="font-display text-xl font-bold">Privacidade e LGPD</h2>
              <button type="button" onClick={() => setPrivacyOpen(false)} className="touch-target rounded-full border border-slate-200 hover:bg-store-muted" aria-label="Fechar janela de privacidade">
                ×
              </button>
            </header>
            <div className="space-y-3 text-sm leading-relaxed text-store-secondary">
              <p>A Rainha das Polpas valoriza a segurança e a transparência no tratamento dos seus dados conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).</p>
              <p>Ao finalizar seu pedido ou solicitar atendimento pelo WhatsApp, você será direcionado ao aplicativo para conversar com a loja.</p>
              <p>Para solicitar informações ou atualizar os dados de entrega, entre em contato pelo canal oficial <strong>{WHATSAPP_DISPLAY}</strong>.</p>
            </div>
          </div>
        </Modal>
      )}
    </footer>
  );
}
