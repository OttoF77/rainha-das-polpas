# Arquitetura As-Is — Rainha das Polpas

Data da Revisão: **30/11/2026**. Fonte: Código implementado em `src/`, `Dockerfile` e `deploy/`.

---

## 1. Visão de Componentes e Runtime Atual

O storefront opera como aplicação Next.js 16 `standalone` (container Docker `node:22-slim`, usuário não-root `node`), expondo a vitrine pública, `/healthz`, rotas SEO dinâmicas (`robots.ts`, `sitemap.ts` governadas por `SYSOTTO_SITES_INDEXABLE`) e o BFF same-origin `/sysotto-api/*` (`src/server/store.ts`).

```mermaid
flowchart TD
    subgraph Browser["Runtime do Navegador"]
        App["App Entry (page.tsx)"]
        Nav["Navbar (busca, conta, carrinho)"]
        HeroSection["Hero (CTA região)"]
        Grid["ProductGrid (13 sabores + saldo)"]
        DetailModal["ProductDetailModal (<dialog>)"]
        FloatWA["FloatingWhatsAppButton (wa.me)"]
        Drawer["CartDrawer (PIX exclusivo + resumo + checkout)"]
        AccountModal["CustomerAccountModal (login, MFA, BuyerOrders)"]
        Store["CartProvider / CartContext"]
        LocalStore[("localStorage: rainha_das_polpas_cart_v1 (apenas IDs/qtds)")]
    end

    subgraph NextServer["Next.js Standalone (src/app/sysotto-api)"]
        BFF["src/server/store.ts (Cookies HttpOnly rainha_buyer / rainha_buyer_rt / rainha_buyer_mfa)"]
        SEO["robots.ts / sitemap.ts / layout.tsx (SYSOTTO_SITES_INDEXABLE)"]
        Health["/healthz"]
    end

    subgraph Sysotto["Sysotto.Api (SYSOTTO_API_UPSTREAM)"]
        Api["PublicSitesController + AuthController + Industry Client APIs + RainhaOperationsController"]
    end

    App --> Nav & HeroSection & Grid & FloatWA & Drawer & AccountModal
    Grid --> DetailModal
    DetailModal -->|addItem| Store
    Store <--> LocalStore
    Store -->|fetch /sysotto-api/*| BFF
    AccountModal -->|orders + proof| BFF
    BFF -->|Rede interna sem X-Tenant-Id| Api
```

## 2. Invariantes Comprovadas em Código
- Catálogo descritivo de 13 sabores em `src/data/products.ts` mesclado com `GET /api/v1/public/sites/{slug}/catalog` para `sysottoProductId` e `availableQuantity`.
- Persistência em `localStorage` estritamente limitada a `productId` e `quantity` (preços e credenciais nunca são persistidos no navegador).
- Sessão do Comprador em cookies `HttpOnly`, `SameSite=Strict`, escopo `/sysotto-api/`, com revogação de refresh token no logout e propagação de `X-Forwarded-For`.
- Canal único `5588997099082` garantido por testes de contrato em toda a interface.
- Normalização defensiva de `deliveryAddress.country` (`"BR"`) no checkout e suporte a upload multipart de comprovante PIX sem exigência de `Content-Length`.
- Política SEO fail-closed: `SYSOTTO_SITES_INDEXABLE=false` por padrão no `Dockerfile` e `.env.example`.

## 3. Limitações Atuais
- A visualização e edição de "Meus Dados e Endereço" (`GET`/`PUT /api/v1.0/client/profile/me`) está disponível na Área do Cliente, mas a alteração de UF comercial permanece bloqueada para compradores com tabela regional ativa (solicitada via canal oficial WhatsApp), pois o endpoint `UpsertProfileAsync` do `Sysotto.Industry` atualiza `industry."ClientProfiles"` sem alterar a UF de precificação em `sales."Customers"`.
- Testes E2E automatizados utilizam `e2e/sysotto-fixture.ts`; homologação integrada em Staging está pendente na task `#17`.
