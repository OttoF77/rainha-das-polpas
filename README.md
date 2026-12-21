# Rainha das Polpas - Frontend Oficial

Website institucional e catálogo digital de polpas de frutas da **Rainha das Polpas**, desenvolvido com a tecnologia e design system da **Sysotto Softwares**.

## 🚀 Tecnologias

- **Framework**: Next.js 16 (App Router, Standalone Server + BFF `/sysotto-api`)
- **UI & Estilização**: React 19, Tailwind CSS v4 (`@tailwindcss/postcss`)
- **Linguagem**: TypeScript 5 (Strict Mode)
- **Qualidade & Testes**: ESLint 9, Node Native Test Runner, Playwright E2E
- **CI**: GitHub Actions para validar código, testar contêiner Docker e gerar artefato standalone

## 🎨 Catálogo Oficial (13 Sabores)

1. Abacaxi (*Ananas comosus*)
2. Acerola (*Malpighia emarginata*)
3. Cajá (*Spondias mombin*)
4. Caju (*Anacardium occidentale*)
5. Goiaba (*Psidium guajava*)
6. Graviola (*Annona muricata*)
7. Manga (*Mangifera indica*)
8. Mangaba (*Hancornia speciosa*)
9. Maracujá (*Passiflora edulis*)
10. Morango (*Fragaria x ananassa*)
11. Seriguela (*Spondias purpurea*)
12. Tamarindo (*Tamarindus indica*)
13. Uva (*Vitis vinifera*)

## 📞 Canal de Atendimento

- **WhatsApp Oficial Exclusivo**: (88) 99709-9082
- **Link Direto**: [Conversar no WhatsApp](https://wa.me/5588997099082)

## 📦 Scripts Disponíveis

```bash
# Instalação das dependências
npm install

# Execução em ambiente de desenvolvimento
npm run dev

# Verificação estática de tipos
npm run typecheck

# Lint de código
npm run lint

# Execução dos testes unitários
npm test

# Build Next.js para revisão e integração
npm run build
```

## 🐳 Execução Local com Docker (Conectado à Stack Sysotto)

Para executar o frontend em contêiner sem depender de Node.js instalado no host e conectado à rede da stack Sysotto:

```bash
# 1. Garanta que a stack da Sysotto esteja em execução (./docker-up.sh no repositório Sysotto)
# 2. Builda e sobe o contêiner conectado à rede e à API da Sysotto (porta padrão: 3005)
./docker-up.sh
```

O contêiner executa o servidor Next.js. As rotas `/sysotto-api/` consultam a Sysotto pela rede Docker interna usando `SYSOTTO_API_UPSTREAM`. O catálogo público entrega somente dados de produtos e estoque. A sessão do Comprador usa um cookie HttpOnly, e os preços são consultados na rota autenticada do Sysotto para a UF do cadastro.

Opções disponíveis nos scripts:

```bash
./docker-up.sh --build       # Força reconstrução da imagem e sobe o contêiner
./docker-up.sh --no-build    # Sobe reutilizando a imagem já construída
./docker-up.sh --standalone  # Sobe de forma isolada sem exigir a rede externa da Sysotto
./docker-up.sh --logs        # Acompanha os logs do contêiner
./docker-down.sh             # Para e remove o contêiner
./docker-down.sh --standalone # Para e remove o contêiner no modo isolado
```

Para personalizar `FRONTEND_PORT`, `NEXT_PUBLIC_BASE_PATH`, `NEXT_PUBLIC_SITE_SLUG`, `SYSOTTO_SITE_URL`, `SYSOTTO_SITES_INDEXABLE`, `SYSOTTO_DOCKER_NETWORK` ou `SYSOTTO_API_UPSTREAM`, crie um arquivo `.env` a partir de `.env.example`. O Compose usa `http://localhost:3005/` para a loja e `http://sysotto-backend:5036` para a API por padrão. Em staging/produção na stack Sysotto (`rainha-web`), `SYSOTTO_API_UPSTREAM` aponta para `http://api:5036` e `SYSOTTO_SITES_INDEXABLE` permanece `false` em staging (`noindex` fail-closed). Para desenvolvimento fora do Docker, aponte `SYSOTTO_API_UPSTREAM` para o endereço que o servidor Next.js consegue alcançar.

## Acesso do comprador e da equipe

O comprador pode abrir o modal na página inicial ou acessar diretamente `/entrar` no domínio da loja. Ambos usam o BFF da própria loja em `/sysotto-api/` para autenticação e sessão.

O link **Área da Equipe**, no rodapé da vitrine, leva gerente e vendedor diretamente ao login da **Opção A** do tenant. Configure `NEXT_PUBLIC_PORTAL_LOGIN_URL` no ambiente de execução:

| Ambiente | `NEXT_PUBLIC_PORTAL_LOGIN_URL` |
| --- | --- |
| Local | `http://app.localhost:3000/entrar/rainhadaspolpas` |
| Staging | `https://app.staging.sysotto.com/entrar/rainhadaspolpas` |
| Produção | `https://app.sysotto.com/entrar/rainhadaspolpas` |

O Compose local usa o endereço da primeira linha por padrão. Para publicar a imagem ou o artefato standalone, configure a URL do ambiente ao iniciar o servidor. Uma variável vazia oculta o link, e alterações na URL dispensam novo build.

A loja autentica o comprador pelo Sysotto.Identity e consulta a precificação regional por `GET /api/v1/public/sites/rainhadaspolpas/pricing`. O checkout usa o endereço cadastrado em `GET /api/v1.0/client/profile/me` para criar o pedido em `POST /api/v1.0/client/pedidos` e confirmá-lo em `POST /api/v1.0/client/pedidos/{id}/confirmar`. O Sysotto calcula os preços e reserva o estoque na confirmação. A loja exibe o protocolo e o link de contato oficial após a confirmação.

Em **Meus Pedidos**, o comprador consulta os seus pedidos e pode enviar uma foto PNG ou JPEG de até 5 MB quando houver cobrança PIX em aberto. A loja consulta `GET /api/v1/rainha/pix/{id}` e encaminha o anexo para `POST /api/v1/rainha/pix/{id}/proof`. A baixa ocorre na retaguarda. A integração exige as capacidades `CanUseIndustryLite` e `CanUseIndustryBuyerOrders` e a configuração `RainhaPix` no Sysotto.

## Publicação na Sysotto

O endereço canônico do MVP é `https://rainhadaspolpas.sysotto.com`, conforme os ADRs 002 e 008 da Sysotto. A loja é servida na raiz, com `NEXT_PUBLIC_BASE_PATH=""`. O workflow gera o artefato standalone `rainha-storefront` para revisão e publicação pela infraestrutura Sysotto.

```bash
NEXT_PUBLIC_SITE_URL=https://rainhadaspolpas.sysotto.com NEXT_PUBLIC_BASE_PATH="" npm run build
```

Para executar o Playwright, instale o Chromium com `npx playwright install chromium` e rode `npm run test:e2e`. Os testes compilam a loja e iniciam uma API Sysotto simulada localmente.

### Publicação no domínio oficial

Execute a imagem Docker ou o artefato standalone da CI com `SYSOTTO_API_UPSTREAM` apontando para a API interna. Importe `deploy/sites-route.caddy` e adicione `import rainha_das_polpas rainha-das-polpas-web:3000` ao bloco de `rainhadaspolpas.sysotto.com`. O domínio encaminha a vitrine, `/entrar`, `/healthz` e as operações da loja em `/sysotto-api/` para o servidor Next.js.

Antes de promover, conclua o onboarding do tenant oficial `rainhadaspolpas` com um administrador confirmado e concessões ativas de publicação e operações de estoque. Execute o job `dotnet Sysotto.Api.dll --provision-rainha-storefront` com `RainhaStorefront__OperatorUserId` igual ao ID desse administrador. O job publica o catálogo e vincula os 13 produtos ao Inventory. O saldo físico vem do fluxo de estoque do Sysotto. Use dados sintéticos para testes de concorrência em staging.

### Revalidação de catálogo por webhook (`TASK-RP-030`)

O servidor mantém cache em memória do catálogo público por `SYSOTTO_CATALOG_CACHE_TTL_MS` (padrão `30000` ms) e expõe `X-Catalog-Version` em `GET /sysotto-api/catalog/`. Para invalidar imediatamente após publicar uma nova versão do catálogo, configure `SYSOTTO_REVALIDATE_WEBHOOK_SECRET` (mínimo de 32 caracteres; vazio responde `503` *fail-closed*) e envie:

- `POST /api/webhooks/catalog-revalidate` (`Content-Type: application/json`, máx. 16 KB)
- Autenticação preferencial: `x-sysotto-signature: sha256=<hmac-hex>` + `x-sysotto-timestamp` (janela de ±300s, assinando `${timestamp}.${rawBody}`; sem timestamp, assina `rawBody`).
- Alternativa de compatibilidade: `x-sysotto-webhook-secret` (comparação em tempo constante).
- Corpo JSON opcional: `{ "eventId": "...", "event": "catalog.published", "siteSlug": "rainhadaspolpas", "snapshotVersion": "..." }` (eventos aceitos: `catalog.published`, `catalog.unpublished`, `catalog.updated`, `inventory.updated`, `site.published`). Reenvios com o mesmo `eventId` são idempotentes (`duplicate: true, revalidated: false`).

## 🛡️ Conformidade & Copyright

© 2026 Rainha das Polpas. Todos os direitos reservados. Desenvolvido por [Sysotto Softwares](https://sysotto.com).
