# Rainha das Polpas — Documentação Técnica do Módulo

ID: `DOC-MOD-001`. Estado: **aceito**. Escopo: Storefront autenticado (Trilha 3 Sysotto), catálogo interativo de polpas, carrinho reativo com precificação regional pós-login, pedido B2B canônico e acompanhamento PIX da Rainha das Polpas.

Este documento declara o propósito, arquitetura, ownership, não-responsabilidades e inventário documental conforme o padrão spec-driven `DOC-MOD-001` do Sysotto.

---

## 1. Propósito e Identificação da Unidade

- **Nome da Aplicação / Módulo**: Rainha das Polpas (Storefront Trilha 3)
- **Repositório**: `OttoF77/rainha-das-polpas` (`/Users/otto/Documents/Projetos/NatuPolpas`)
- **Tipo da Unidade**: Aplicação Web Next.js 16 Standalone (App Router + BFF `/sysotto-api`, React 19, Tailwind CSS v4)
- **Domínio Público Principal**: `https://rainhadaspolpas.sysotto.com` (Staging: `https://rainhadaspolpas.staging.sysotto.com`)
- **Infraestrutura de Distribuição**: Container Docker Node 22 (usuário não-root `node`) atrás de Caddy reverso na rede Sysotto (`SYSOTTO_API_UPSTREAM=http://api:5036`), com indexação governada em runtime por `SYSOTTO_SITES_INDEXABLE` (fail-closed `noindex`).

---

## 2. Ownership e Responsabilidades

### O que o módulo É e FAZ:
1. **Catálogo de Sabores e Disponibilidade**: Apresenta interativamente os 13 sabores oficiais de polpa 100% natural com busca instantânea insensível a acentos, filtragem por tags e saldo disponível consultado via `IndustryCatalog_V1`.
2. **Carrinho Reativo sem Exposição Pública de Preços**: Permite seleção de quantidades (1 a 999 respeitando estoque), persistência local segura em `localStorage` (`rainha_das_polpas_cart_v1`, apenas `productId` e `quantity`) e exibição de preços regionais por UF **exclusivamente no carrinho após login** do Comprador.
3. **BFF de Sessão e Checkout Canônico (`ADR 009`)**: Autentica o Comprador (incluindo desafio MFA) via `Sysotto.Identity` armazenando tokens em cookies `HttpOnly` (`SameSite=Strict`), valida cadastro/endereço e envia criação (`Idempotency-Key`) e confirmação de pedidos B2B para `Sysotto.Industry` / `Sysotto.Sales` / `Sysotto.Inventory`.
4. **Área Meus Pedidos e Comprovação PIX**: Lista pedidos paginados do Comprador, consulta cobrança PIX pós-entrega (`GET /api/v1/rainha/pix/{id}`), encaminha comprovantes PNG/JPEG de até 5 MB (`POST /api/v1/rainha/pix/{id}/proof`) e direciona suporte ao WhatsApp exclusivo `(88) 99709-9082`.
5. **Resiliência e Fallback**: Mantém fallback descritivo local em `src/data/products.ts` quando a API pública estiver indisponível (deixando compra indisponível quando não há saldo validado) e opera fail-closed em escrita e autenticação.

### Não-Responsabilidades (Out of Scope):
- **Gestão Canônica de Estoque e Preços B2B**: Responsabilidade exclusiva de `Sysotto.Inventory` e `Sysotto.Sales`.
- **Baixa Financeira, Storage Privado S3/R2 e Lembretes PIX**: Centralizado em `Sysotto.Financial` e `Sysotto.Api`.
- **Armazenamento de Senhas, MFA ou Contas de Usuário**: Centralizado no `Sysotto.Identity`.
- **Emissão Fiscal (`Sysotto.Tax`)**: Mantida desativada (*fail-closed*) no escopo do MVP Não-Fiscal.
- **Automação de Roteirização e Separação/Entrega**: Pertence ao `Sysotto.Industry` / `Sysotto.Logistics` via portal `app.sysotto.com`.

---

## 3. Requisitos Globais Aplicáveis

| ID Global | Nome da Norma | Aplicação na Rainha das Polpas |
| :--- | :--- | :--- |
| `DOC-MOD-001` | Especificação Global de Documentação | 5 arquivos normativos + arquitetura em `docs/`. |
| `ADR 002` | Portal Único e Política de Indexação | `SYSOTTO_SITES_INDEXABLE` fail-closed `noindex` fora de produção. |
| `ADR 008` | Arquitetura Software House em 3 Trilhas | Storefront dedicado Trilha 3 integrado ao core Trilha 2 (`Sysotto.Api`). |
| `ADR 009` | Pedido B2B Canônico e Saga | Idempotência, reserva atômica e replay em `POST /client/pedidos` e `/confirmar`. |
| `IND-001` / `IND-005` | Boundary, Identidade e Isolamento | Proibição estrita de `X-Tenant-Id` em chamadas públicas; UF derivada no servidor. |
| `SAL-002` | Contratos de Itens e Pedidos | Modelagem de `CartItem` e pedidos B2B compatíveis com `Sysotto.Sales`. |
| `VER-001` | Versionamento e Promoção Imutável | Build standalone único configurável em runtime (`SYSOTTO_SITE_URL`, `SYSOTTO_SITES_INDEXABLE`). |

---

## 4. Índice de Documentos Disponíveis

- [`docs/spec.md`](spec.md): Requisitos normativos rastreáveis (`RP-001` a `RP-012`) com critérios de aceite verificáveis.
- [`docs/design.md`](design.md): Decisões arquiteturais, BFF `/sysotto-api`, padrões de acessibilidade, segurança e fluxos em diagramas Mermaid.
- [`docs/implementation-status.md`](implementation-status.md): Matriz de conformidade dos requisitos comprovada por suíte de testes unitários e E2E.
- [`docs/tasks.md`](tasks.md): Backlog técnico, estado das issues do MVP e itens pendentes de homologação em staging/produção.
- [`docs/architecture/README.md`](architecture/README.md): Índice das visões arquiteturais `as-is` e `to-be`.
