# Backlog de Tarefas e Melhorias Futuras — Rainha das Polpas

ID: `TASKS-RP-001`. Estado: **ativo**. Módulo: `Rainha das Polpas (Storefront D2C)`.

Este documento registra as tarefas concluídas da baseline e o backlog técnico priorizado para as próximas fases do produto, em conformidade com o padrão `DOC-MOD-001`.

---

## 1. Baseline Concluída (Sprint 0 a Sprint 3)

- [x] **RP-001**: Catálogo completo dos 13 sabores oficiais com Mangaba regional e busca insensível a acentos. (Evidência: `tests/products.test.mjs`, `tests/storefront.test.tsx`).
- [x] **RP-002**: Modal de detalhes nutricionais acessível com foco contido e controle de quantidade inteiro 1 a 999. (Evidência: `tests/storefront.test.tsx`).
- [x] **RP-003**: Carrinho reativo com drawer lateral, cálculo híbrido de BRL / Sob consulta e atualização reativa do badge. (Evidência: `tests/cart.test.ts`, `tests/storefront.test.tsx`).
- [x] **RP-004**: Persistência local em `localStorage` com versionamento de schema v1 e hidratação segura SSR. (Evidência: `tests/cart.test.ts`).
- [x] **RP-005**: Centralização estrita no canal de comunicação oficial único `(88) 99709-9082`. (Evidência: `tests/components-contract.test.mjs`, `tests/whatsapp.test.ts`).
- [x] **RP-006**: Checkout via WhatsApp com protocolo curto `#RP-XXXX`, sanitização e limite seguro de 1.800 caracteres. (Evidência: `tests/whatsapp.test.ts`).
- [x] **RP-007**: Preservação de carrinho pós-clique e botão de fallback para cópia na área de transferência. (Evidência: `tests/whatsapp.test.ts`, `tests/storefront.test.tsx`).
- [x] **RP-008**: Botão flutuante de WhatsApp com classes de movimento reduzido e ocultação automática quando modais estiverem abertos. (Evidência: `tests/whatsapp.test.ts`).
- [x] **RP-009**: Portas de integração Sysotto tipadas por slug/host sem `X-Tenant-Id`, com timeout de 3.000 ms e fail-closed na escrita. (Evidência: `tests/sysotto-api.test.ts`).
- [x] **RP-010**: Compatibilidade de catálogo com a projeção `IndustryCatalog_V1` e fallback transparente para o dataset estático. (Evidência: `tests/sysotto-api.test.ts`).
- [x] **RP-011**: Precificação regional por estado (UF) exclusiva no carrinho após login e identificação de região (S3-04). Preços ocultos na vitrine/modal; tabelas CE/SP/PI com frete embutido; invalidação no logout; sem `X-Tenant-Id`. (Evidência: `tests/regional-pricing.test.ts`, `tests/storefront.test.tsx`, `e2e/order-flow.spec.ts`).
- [x] **DOC-MOD-001**: Baseline documental spec-driven com 5 arquivos normativos e diagramas Mermaid. (Evidência: diretório `docs/`).
- [x] **Sprint 4 (`#12`, `#13`, `#14`)**: Containerização Docker/Nginx para integração local com `Sysotto.Api` e aprovação formal do protótipo de Loja Virtual no Figma com canal WhatsApp `(88) 99709-9082`.

---

## 2. Roadmap MVP Go-Live (Sprint 5 — Trilha 3 Loja + Base Sysotto Trilha 2)

Decisões fechadas com o cliente e alinhadas ao **ADR 002** e **ADR 008**:
- **URL oficial da loja no MVP (Trilha 3):** `https://rainhadaspolpas.sysotto.com` (Staging: `https://rainhadaspolpas.staging.sysotto.com`).
- **Retaguarda Gerente/Vendedor (Trilha 2):** `https://app.sysotto.com` (`Sysotto.Web`), tenant `rainhadaspolpas`.
- **Perfis ativos no MVP (3):** `Cliente (Comprador)`, `Vendedor` e `Gerente`.
- **Escopo modular inicial:** `Identity`, `Sales`, `Inventory`, `Financial` (cobrança pós-entrega + comprovante + baixa manual PIX, sem Asaas) e `Billing`. **Módulo Fiscal (`Sysotto.Tax`) permanece desativado (*fail-closed*).**
- **Canal oficial WhatsApp:** `(88) 99709-9082` (`5588997099082`).

### 2.1 Issues da Loja (`OttoF77/rainha-das-polpas` — Project #7)
- [x] **#15 (`P0`)**: Layout de Loja Virtual implementado com centralização no WhatsApp `(88) 99709-9082`, pagamento restrito a **PIX exclusivo** e remoção de simulações de cliente do `CartDrawer`. (Evidência: `tests/components-contract.test.mjs`, `e2e/order-flow.spec.ts`).
- [x] **#16 (`P0`)**: Autenticação real do perfil `Comprador` via `Sysotto.Identity`, remoção de `regional-prices.ts` e `mock-customers.ts` do bundle e blindagem server-side de preços regionais por UF (`Cache-Control: private, no-store`). (Evidência: `tests/regional-pricing.test.ts`, `tests/store-bff-and-seo.test.ts`, `e2e/order-flow.spec.ts`).
- [x] **#18 (`P0`)**: Exibição de disponibilidade real de estoque (`Sysotto.Inventory` via `IndustryCatalog_V1`) na vitrine e validação de saldo no carrinho/checkout com preservação em `ORDER_STOCK_UNAVAILABLE`. (Evidência: `tests/storefront.test.tsx`, `e2e/order-flow.spec.ts`).
- [x] **#19 (`P0`)**: Submissão real de pedidos (`Sysotto.Sales` / `Sysotto.Industry` `ADR 009`) com idempotência e área **"Meus Pedidos"** com status, dados PIX pós-entrega e envio de comprovante PNG/JPEG. (Evidência: `tests/store-bff-and-seo.test.ts`, `e2e/order-flow.spec.ts`).
- [x] **#20 (`P1`)**: URL canônica configurável em runtime (`SYSOTTO_SITE_URL`), fail-closed `noindex` (`SYSOTTO_SITES_INDEXABLE`), `NEXT_PUBLIC_BASE_PATH=""`, BFF `/sysotto-api`, `/healthz` e headers `no-store`. (Evidência: `tests/store-bff-and-seo.test.ts`, `tests/docker-config.test.mjs`, `e2e/order-flow.spec.ts`).
- [ ] **#17 (`P0`)**: Provisionamento na Control Tower, onboarding de compradores (`Identity` + `sales."Customers"` + `industry."ClientProfiles"`), carga inicial de estoque e homologação ponta a ponta em Staging → Promoção para Produção (`rainha-staging-production-onboarding-runbook.md`).

### 2.2 Pré-requisitos e Complementos em `OttoF77/Sysotto` (Project #9)
- **Pré-requisitos já abertos no núcleo (não duplicar):**
  - Core/Host & Segurança: `#111`, `#114`, `#116`, `#117`, `#148`.
  - Vendas, Estoque & Financeiro: `#98`, `#99`, `#100`, `#136` (gates fiscais fechados), `#139`, `#140`, `#141`, `#142`.
  - Infra/Rollout Produção: `#123`, `#134`–`#138`.
- **Issues complementares criadas para o MVP e governança:**
  - [ ] **`OttoF77/Sysotto#151` (`RP-MVP-02`, `P0`)**: Matriz RBAC dos 3 perfis (`Comprador`, `Vendedor`, `Gerente`) e endpoint autenticado de tabela regional por UF (`rainhadaspolpas`).
  - [ ] **`OttoF77/Sysotto#152` (`RP-MVP-01`, `P0`)**: Gatilho `Entrega Confirmada -> Fatura PIX em aberto`, anexo de comprovante e régua de cobrança/lembrete até baixa manual (`Sales` + `Financial`).
  - [ ] **`OttoF77/Sysotto#153` (`ADR-002/008`, `P1`)**: Formalização da separação de painéis gerenciais multi-cliente na Trilha 2 (`app.sysotto.com` vs. domínio próprio white-label — não bloqueante para o MVP).

---

## 3. Backlog Pós-MVP e Evoluções Futuras (Sprint 6+)

### Prioridade P1 — Financeiro & Fiscal (Acoplamento Progressivo)
- [ ] **TASK-RP-010**: Avaliar integração automática de cobrança/baixa PIX (API bancária compatível com conta PF ou migração para conta PJ / gateway).
- [ ] **TASK-RP-011**: Ativar Módulo Fiscal (`Sysotto.Tax` / NF-e / NFC-e) na Control Tower quando o cliente iniciar faturamento de notas (vinculado a `OttoF77/Sysotto#109` e `#133`).
- [ ] **TASK-RP-012**: Migração opcional de `https://rainhadaspolpas.sysotto.com` para domínio próprio quando contratado pelo cliente.

### Prioridade P2 — Comercial, Conteúdo & Integrações Sysotto
- [ ] **TASK-RP-020**: Inserir fotos reais de estúdio das embalagens de 1kg e 100g para os 13 sabores, substituindo os mockups temporários.
- [ ] **TASK-RP-021**: Atualizar tabela nutricional com laudos laboratoriais oficiais fornecidos pelo responsável técnico da fábrica.
- [ ] **TASK-RP-022**: Adicionar modalidade de cotação para Atacado/Food Service (caixas de 10kg, 25kg e 50kg) e novos perfis/módulos (Produção, Logística).
- [x] **TASK-RP-030**: Conectar webhook de publicação para revalidação sob demanda (`POST /api/webhooks/catalog-revalidate`, HMAC-SHA256 / segredo >= 32 chars fail-closed, proteção anti-replay e idempotência por `eventId`). (Evidência: `tests/catalog-webhook.test.ts`, `e2e/order-flow.spec.ts`).
- [ ] **TASK-RP-031**: Enviar telemetria de intenção de pedido para o `Sysotto.Sales` em background sem bloquear a abertura do WhatsApp.
- [ ] **TASK-RP-032**: Adicionar formulário de contato B2B conectado ao `capturePublicLead()` de `Sysotto.Communication`.

### Prioridade P3 — UX & Internacionalização
- [ ] **TASK-RP-040**: Suporte a tema escuro (Dark Mode) respeitando `prefers-color-scheme`.
- [ ] **TASK-RP-041**: Localização de interface e catálogo para Inglês e Espanhol para suporte a exportação.
