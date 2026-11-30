# Decisões de Design e Arquitetura — Rainha das Polpas

ID: `DESIGN-RP-001`. Estado: **aprovado**. Módulo: `Rainha das Polpas (Storefront Trilha 3)`.

Este documento registra as decisões de design arquitetural, stack tecnológica, BFF de sessão, fluxos de checkout B2B/PIX e integrações em conformidade com o padrão `DOC-MOD-001`.

---

## 1. Stack Tecnológica e Decisões Fundamentais

| Camada | Tecnologia Adotada | Justificativa |
| :--- | :--- | :--- |
| **Framework Web** | Next.js 16 (App Router / `output: 'standalone'`) | Servidor Node com rotas App Router para BFF (`/sysotto-api/*`), SEO dinâmico (`SYSOTTO_SITES_INDEXABLE`) e `/healthz`. |
| **Biblioteca de UI** | React 19 | Renderização reativa com Context API (`CartContext`), `<dialog>` nativo acessível e estado sincronizado entre abas. |
| **Estilização** | Tailwind CSS v4 | Design tokens pré-processados pelo `@tailwindcss/postcss`, alvos táteis `>= 44px` e suporte a `prefers-reduced-motion`. |
| **Linguagem** | TypeScript 5.x | Tipagem estrita ponta a ponta garantindo contratos seguros com o ecossistema Sysotto. |
| **Testes Unitários & DOM** | Node.js Test Runner + JSDOM | Execução rápida de contratos, BFF, carrinho e componentes sem dependências pesadas. |
| **Testes End-to-End** | Playwright | Validação ponta a ponta (Desktop e Mobile) contra fixture HTTP fiel ao contrato da `Sysotto.Api`. |
| **Distribuição / Runtime** | Docker (`node:22-slim`, usuário `node`) + Caddy | Proxy reverso TLS na borda Sysotto e comunicação interna segura com `Sysotto.Api` via `SYSOTTO_API_UPSTREAM`. |

---

## 2. Diagrama de Arquitetura (BFF + Backend Sysotto)

O storefront opera como aplicação standalone na Trilha 3 (`ADR 008`): o navegador interage apenas com a mesma origem (`/sysotto-api/*`), enquanto o servidor Next.js encaminha chamadas autenticadas e públicas à `Sysotto.Api` pela rede interna.

```mermaid
flowchart TD
    subgraph Browser["Cliente / Navegador"]
        UI["Vitrine Rainha das Polpas (React 19)"]
        CartStore["CartContext (localStorage v1: apenas productId + quantity)"]
        WAService["WhatsApp Service (wa.me/5588997099082)"]
    end

    subgraph Edge["Borda Caddy (Sysotto)"]
        Proxy["TLS + Security Headers + Reverse Proxy"]
    end

    subgraph StorefrontServer["Container rainha-web (Next.js Standalone)"]
        App["App Router + SEO Runtime (SYSOTTO_SITES_INDEXABLE)"]
        BFF["BFF /sysotto-api/* (Cookies HttpOnly SameSite=Strict)"]
    end

    subgraph Sysotto["Sysotto.Api (Rede Interna)"]
        PublicSites["PublicSitesController (/api/v1/public/sites/{slug}/*)"]
        Identity["Sysotto.Identity (/api/v1/auth/*)"]
        Industry["Sysotto.Industry (/api/v1.0/client/*)"]
        RainhaPix["RainhaOperationsController (/api/v1/rainha/pix/*)"]
    end

    Browser -->|HTTPS| Proxy
    Proxy --> App
    Proxy --> BFF
    UI <--> CartStore
    UI -->|Contato / Comprovante opcional| WAService
    BFF -->|GET catalog sem X-Tenant-Id| PublicSites
    BFF -->|Login / MFA / Logout + X-Forwarded-For| Identity
    BFF -->|GET pricing com Bearer| PublicSites
    BFF -->|Profile / Pedidos / Confirmar| Industry
    BFF -->|Consulta PIX / Upload Comprovante| RainhaPix
```

---

## 3. Diagrama do Fluxo de Compra B2B, PIX e Fallback

```mermaid
sequenceDiagram
    autonumber
    actor C as Comprador
    participant UI as Vitrine / CartDrawer
    participant BFF as BFF (/sysotto-api)
    participant API as Sysotto.Api

    C->>UI: Seleciona sabores e quantidades (preços ocultos)
    UI->>BFF: GET /sysotto-api/catalog/
    BFF->>API: GET /api/v1/public/sites/rainhadaspolpas/catalog
    API-->>UI: Saldo disponível por SKU (sem preços)

    C->>UI: Clica em Entrar / Finalizar Pedido
    UI->>BFF: POST /sysotto-api/login/ (e /mfa/ se exigido)
    BFF->>API: POST /api/v1/auth/login (+ GET .../pricing)
    API-->>BFF: JWT + Refresh Token + Tabela Regional da UF
    BFF-->>UI: Cookie HttpOnly + Session com preços da UF

    C->>UI: Clica em Finalizar Pedido
    UI->>BFF: POST /sysotto-api/checkout/ (checkoutKey estável)
    BFF->>API: GET /api/v1.0/client/profile/me
    BFF->>API: POST /api/v1.0/client/pedidos (Idempotency-Key)
    BFF->>API: POST /api/v1.0/client/pedidos/{id}/confirmar (shippingCost=0)
    API-->>BFF: Pedido confirmado (#RP-...)
    BFF-->>UI: Protocolo oficial + limpa carrinho

    Note over C,API: Após entrega no portal app.sysotto.com:
    C->>UI: Abre Meus Pedidos
    UI->>BFF: GET /sysotto-api/orders/
    BFF->>API: GET /api/v1/rainha/pix/{orderId}
    UI->>BFF: POST /sysotto-api/orders/{orderId}/proof/ (PNG/JPEG <= 5MB)
    BFF->>API: POST /api/v1/rainha/pix/{orderId}/proof
```

---

## 4. Decisões de Integração, Segurança e SEO

1. **Canal Oficial Único (`WHATSAPP_NUMBER`)**:
   - Centralizado estritamente em `5588997099082` (`(88) 99709-9082`).
2. **Proibição Absoluta do Header `X-Tenant-Id` (`IND-001` / `IND-005`)**:
   - Endpoints públicos resolvem o tenant exclusivamente por `siteSlug` (`rainhadaspolpas`). Endpoints autenticados derivam tenant e UF exclusivamente do JWT e cadastro no servidor.
3. **Sessão Segura em BFF**:
   - Access token, refresh token (para revogação no logout) e desafio MFA trafegam exclusivamente em cookies `HttpOnly`, `SameSite=Strict`, com escopo `/sysotto-api/` e `Cache-Control: private, no-store, no-cache, must-revalidate`.
4. **Resiliência e Integridade**:
   - Na ausência da API, o catálogo mantém descrições locais, mas bloqueia compras sem saldo validado (`availableQuantity === undefined`). Em falhas de confirmação (`503`/rede), o carrinho preserva os itens e reutiliza a mesma `checkoutKey` para replay idempotente.
5. **Política de Indexação e Promoção Imutável (`ADR 002` / `VER-001`)**:
   - `SYSOTTO_SITE_URL` e `SYSOTTO_SITES_INDEXABLE` são lidos em runtime (`force-dynamic` em layout, `robots.ts` e `sitemap.ts`). Fora de produção com `SYSOTTO_SITES_INDEXABLE=true`, o site responde fail-closed com `noindex, nofollow` e `Disallow: /`.
