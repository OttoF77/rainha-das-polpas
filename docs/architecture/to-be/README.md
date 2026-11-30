# Arquitetura To-Be — Rainha das Polpas

Decisão Normativa: `DESIGN-RP-001`, `ADR 002`, `ADR 008` e `ADR 009`. Fonte: `Sysotto.Docs/runbooks/rainha-staging-production-onboarding-runbook.md`.

---

## 1. Topologia Alvo de Staging e Produção (Trilha 3)

Na arquitetura-alvo em Staging e Produção, o contêiner `rainha-web` executa a mesma imagem OCI imutável promovida via manifesto, atrás do proxy reverso Caddy da infraestrutura Sysotto, comunicando-se exclusivamente pela rede interna com `Sysotto.Api` (`http://api:5036`).

```mermaid
flowchart LR
    Buyer["Comprador / Visitante"] -->|HTTPS| Caddy["Caddy Edge (Sysotto)"]
    Caddy -->|"rainhadaspolpas[.staging].sysotto.com"| RainhaWeb["rainha-web (Next.js Standalone, read_only)"]
    RainhaWeb -->|"SYSOTTO_API_UPSTREAM=http://api:5036 (X-Forwarded-For)"| SysottoApi["Sysotto.Api (TrustedProxy)"]
    SysottoApi --> Identity["Sysotto.Identity (JWT + MFA)"]
    SysottoApi --> Inventory["Sysotto.Inventory (Saldo e Reserva)"]
    SysottoApi --> Sales["Sysotto.Sales (Tabelas Regionais e Pedido)"]
    SysottoApi --> Industry["Sysotto.Industry (Saga ADR 009)"]
    SysottoApi --> Financial["Sysotto.Financial (PIX + Storage S3/R2 Privado)"]
```

## 2. Invariantes Arquiteturais To-Be
- Imagem OCI única (`linux/arm64`) com labels `org.opencontainers.image.*` e configuração de URL (`SYSOTTO_SITE_URL`) e indexação (`SYSOTTO_SITES_INDEXABLE`) injetada em runtime.
- Resolução anônima de catálogo exclusivamente por `siteSlug` (`rainhadaspolpas`), sem `X-Tenant-Id`.
- Isolamento de `HostSecurity__TrustedProxies` para preservar rate limiting individual por comprador autenticado/visitante atrás do BFF.
- Evoluções pós-MVP previstas no backlog (`docs/tasks.md`): cobrança PIX automatizada/gateway, ativação controlada do módulo fiscal (`Sysotto.Tax`) e eventual migração para domínio próprio.
