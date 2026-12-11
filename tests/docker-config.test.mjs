import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("Infraestrutura Docker local (Dockerfile, Compose, .dockerignore, docker-up.sh e docker-down.sh)", () => {
  const dockerfilePath = path.join(rootDir, "Dockerfile");
  const dockerignorePath = path.join(rootDir, ".dockerignore");
  const composePath = path.join(rootDir, "docker-compose.yml");
  const upScriptPath = path.join(rootDir, "docker-up.sh");
  const downScriptPath = path.join(rootDir, "docker-down.sh");
  const legacyScriptPath = path.join(rootDir, "run-docker.sh");

  assert.ok(fs.existsSync(dockerfilePath), "Dockerfile deve existir");
  assert.ok(fs.existsSync(dockerignorePath), ".dockerignore deve existir");
  assert.ok(fs.existsSync(composePath), "docker-compose.yml deve existir");
  assert.ok(fs.existsSync(upScriptPath), "docker-up.sh deve existir");
  assert.ok(fs.existsSync(downScriptPath), "docker-down.sh deve existir");
  assert.ok(!fs.existsSync(legacyScriptPath), "run-docker.sh não deve mais existir");

  const dockerfile = fs.readFileSync(dockerfilePath, "utf-8");
  assert.ok(dockerfile.includes("FROM node:22-slim AS builder"), "Dockerfile deve usar multi-stage com node:22-slim");
  assert.ok(dockerfile.includes("AS runner"), "Dockerfile deve possuir stage runner");
  assert.ok(dockerfile.includes("USER node"), "Dockerfile deve rodar em usuário não-root");
  assert.ok(dockerfile.includes("EXPOSE 3000"), "Dockerfile deve expor porta 3000");
  assert.ok(dockerfile.includes("/app/.next/standalone"), "O contêiner executa o servidor Next.js");
  assert.ok(dockerfile.includes('CMD ["node", "server.js"]'), "O contêiner inicia a loja e suas rotas autenticadas");

  assert.match(dockerfile, /HEALTHCHECK[^\n]+\n[^\n]+\/healthz/);
  assert.match(dockerfile, /ARG NEXT_PUBLIC_SITE_URL=https:\/\/rainhadaspolpas\.sysotto\.com/);
  assert.ok(dockerfile.includes("org.opencontainers.image.version="), "Dockerfile deve declarar label OCI version");
  assert.ok(dockerfile.includes("org.opencontainers.image.revision="), "Dockerfile deve declarar label OCI revision");
  assert.ok(dockerfile.includes("SYSOTTO_SITES_INDEXABLE=false"), "Dockerfile deve manter fail-closed noindex por padrão");

  const compose = fs.readFileSync(composePath, "utf-8");
  assert.ok(compose.includes("rainha-das-polpas-web"), "Compose deve declarar serviço rainha-das-polpas-web");
  assert.ok(compose.includes("FRONTEND_PORT:-3005"), "Compose deve suportar FRONTEND_PORT com fallback 3005");
  assert.ok(compose.includes("NEXT_PUBLIC_SITE_URL"), "Compose deve suportar NEXT_PUBLIC_SITE_URL");
  assert.ok(compose.includes("NEXT_PUBLIC_BASE_PATH"), "Compose deve suportar NEXT_PUBLIC_BASE_PATH");
  assert.ok(compose.includes("NEXT_PUBLIC_SITE_SLUG"), "Compose deve suportar NEXT_PUBLIC_SITE_SLUG");
  assert.ok(compose.includes("NEXT_PUBLIC_WHATSAPP_PHONE"), "Compose deve suportar NEXT_PUBLIC_WHATSAPP_PHONE");
  assert.match(compose, /environment:\s+NODE_ENV: production\s+NEXT_PUBLIC_PORTAL_LOGIN_URL: \$\{NEXT_PUBLIC_PORTAL_LOGIN_URL-http:\/\/app\.localhost:3000\/entrar\/rainhadaspolpas\}/);
  assert.ok(compose.includes("SYSOTTO_API_UPSTREAM"), "Compose deve configurar SYSOTTO_API_UPSTREAM");
  assert.ok(compose.includes("SYSOTTO_DOCKER_NETWORK:-sysotto_sysotto-network"), "Compose deve conectar na rede externa sysotto_sysotto-network");
  assert.ok(compose.includes("external: true"), "Rede Sysotto deve ser declarada como external: true");

  const standaloneComposePath = path.join(rootDir, "docker-compose.standalone.yml");
  assert.ok(fs.existsSync(standaloneComposePath), "docker-compose.standalone.yml deve existir");

  const upStat = fs.statSync(upScriptPath);
  assert.ok((upStat.mode & 0o111) !== 0, "docker-up.sh deve possuir permissão de execução");

  const downStat = fs.statSync(downScriptPath);
  assert.ok((downStat.mode & 0o111) !== 0, "docker-down.sh deve possuir permissão de execução");

  const upScript = fs.readFileSync(upScriptPath, "utf-8");
  assert.ok(upScript.startsWith("#!/usr/bin/env bash"), "docker-up.sh deve usar #!/usr/bin/env bash");
  assert.ok(upScript.includes("set -Eeuo pipefail"), "docker-up.sh deve usar set -Eeuo pipefail");
  assert.ok(upScript.includes("docker compose"), "docker-up.sh deve usar docker compose v2");
  assert.ok(upScript.includes("--standalone"), "docker-up.sh deve suportar modo --standalone");
  assert.ok(upScript.includes("--logs"), "docker-up.sh deve suportar modo --logs");
  assert.ok(upScript.includes("--no-build"), "docker-up.sh deve suportar modo --no-build");

  const downScript = fs.readFileSync(downScriptPath, "utf-8");
  assert.ok(downScript.startsWith("#!/usr/bin/env bash"), "docker-down.sh deve usar #!/usr/bin/env bash");
  assert.ok(downScript.includes("set -Eeuo pipefail"), "docker-down.sh deve usar set -Eeuo pipefail");
  assert.ok(downScript.includes("docker compose"), "docker-down.sh deve usar docker compose v2");
  assert.ok(downScript.includes("--standalone"), "docker-down.sh deve suportar modo --standalone");
  assert.ok(downScript.includes("--remove-orphans"), "docker-down.sh deve usar --remove-orphans");
});
