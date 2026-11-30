# Status de Implementação e Conformidade — Rainha das Polpas

ID: `STATUS-RP-001`. Data da Baseline: **30/11/2026**. Versão: `1.0.0`.

Este documento registra exclusivamente os fatos comprovados por testes automatizados e builds homologados localmente no repositório `OttoF77/rainha-das-polpas`, conforme a seção 2 do padrão normativo `DOC-MOD-001`.

---

## 1. Resumo Executivo

- **Total de Requisitos Normativos**: 12 (`RP-001` a `RP-012`)
- **Requisitos Conformes em Testes Locais/Simulados (`conforme`)**: 12
- **Pendência para Go-Live**: Homologação ponta a ponta no ambiente **Staging** contra `Sysotto.Api` real e provisionamento de produção (ver `docs/tasks.md` #17).
- **Suíte de Testes Unitários e Contrato**: 46 testes em `tests/*.test.{mjs,ts,tsx}` aprovados (`npm test`).
- **Suíte E2E Playwright**: 12 testes (Desktop Chrome + Mobile Chrome) contra API Sysotto simulada (`e2e/sysotto-fixture.ts`).
- **TypeScript & Linting**: 0 erros, 0 avisos (`npm run typecheck` e `npm run lint`).
- **Build Standalone**: Homologado com Next.js 16 (`output: 'standalone'`) e contêiner Docker não-root (`node`).

---

## 2. Matriz de Conformidade por Requisito

| ID Requisito | Título / Descrição | Estado | Fonte de Evidência Comprovada |
| :--- | :--- | :--- | :--- |
| **RP-001** | Catálogo dos 13 Sabores Oficiais com Mangaba | `conforme` | `tests/products.test.mjs`, `tests/storefront.test.tsx` (13 articles renderizados, Mangaba com *Hancornia speciosa*, busca sem acentos). |
| **RP-002** | Modal de Detalhes Nutricionais e Controle de Quantidade | `conforme` | `tests/storefront.test.tsx` (`showModal`, `dialog`, foco contido, limite 1 a 999 respeitando saldo disponível, fechamento por Esc). |
| **RP-003** | Carrinho Reativo e Drawer Lateral | `conforme` | `tests/cart.test.ts`, `tests/storefront.test.tsx` (adição, acumulação, remoção, subtotais em BRL pós-login e modo "Sob consulta"). |
| **RP-004** | Persistência Local Resiliente (v1) e SSR-Safe | `conforme` | `tests/cart.test.ts`, `tests/storefront.test.tsx` (schema `rainha_das_polpas_cart_v1`, limpeza de sessão/preços legados, tolerância a storage bloqueado). |
| **RP-005** | Canal Único e Exclusivo (88) 99709-9082 | `conforme` | `tests/components-contract.test.mjs`, `tests/whatsapp.test.ts` (exclusividade estrita de `5588997099082` em todos os links e botões). |
| **RP-006** | Resumo Estruturado do Carrinho (PIX exclusivo) | `conforme` | `tests/whatsapp.test.ts`, `e2e/order-flow.spec.ts` (`#RP-XXXX`, pagamento restrito a PIX, sanitização de controle, limite 1.800 chars). |
| **RP-007** | Prevenção de Perda de Carrinho e Fallback Clipboard | `conforme` | `tests/storefront.test.tsx`, `e2e/order-flow.spec.ts` (preservação do carrinho se `Sysotto` não confirmar; limpeza e protocolo após confirmação). |
| **RP-008** | Botão Flutuante e Acessibilidade | `conforme` | `tests/whatsapp.test.ts`, `e2e/order-flow.spec.ts` (`prefers-reduced-motion`, ocultação sob modais/drawer). |
| **RP-009** | Integração Sysotto por Slug/Host (Sem `X-Tenant-Id`) | `conforme` | `tests/sysotto-api.test.ts`, `tests/store-bff-and-seo.test.ts` (proibição de `X-Tenant-Id`, resolução por `siteSlug`, forwarding de IP no BFF, timeout e fail-closed). |
| **RP-010** | Compatibilidade com `IndustryCatalog_V1` e Estoque | `conforme` | `tests/sysotto-api.test.ts`, `tests/storefront.test.tsx`, `e2e/order-flow.spec.ts` (saldo zero bloqueia adição; saldo ausente bloqueia compra; `ORDER_STOCK_UNAVAILABLE` atualiza catálogo e preserva carrinho). |
| **RP-011** | Precificação Regional por UF Exclusiva no Carrinho pós-Login | `conforme` | `tests/regional-pricing.test.ts`, `tests/store-bff-and-seo.test.ts`, `e2e/order-flow.spec.ts` (preços ocultos na vitrine/modal; cookies `HttpOnly` + `Cache-Control: private, no-store`; MFA; logout e 401 limpam preços; `SYSOTTO_SITES_INDEXABLE` fail-closed). |
| **RP-012** | Meus Pedidos e Comprovação PIX | `conforme` | `tests/store-bff-and-seo.test.ts`, `e2e/order-flow.spec.ts` (idempotência de checkout + retry pós-503, listagem paginada, cobrança PIX pós-entrega, upload PNG/JPEG até 5 MB com ou sem `Content-Length`, estado Pago após baixa no fixture). |

---

## 3. Limitações Conhecidas Registradas

- A suíte E2E (`e2e/order-flow.spec.ts`) valida o storefront contra o servidor simulado `e2e/sysotto-fixture.ts`. A homologação contra a stack `Sysotto.Api` real (PostgreSQL + Redis + bucket S3/R2 + portal `app.staging.sysotto.com`) permanece pendente na etapa de Staging do runbook `rainha-staging-production-onboarding-runbook.md`.
- O cadastro inicial de cada comprador exige conta ativa no `Sysotto.Identity` (papel `Client`), endereço padrão em `sales."Customers"` (para resolução da UF na tabela regional) e perfil completo em `industry."ClientProfiles"` (para criação de pedidos B2B).
