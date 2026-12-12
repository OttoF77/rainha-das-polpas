#!/usr/bin/env bash
# ============================================================================
# docker-down.sh - Para o Frontend Rainha das Polpas em Contêiner Docker
# ============================================================================
# Uso:
#   ./docker-down.sh               # Para e remove o contêiner
#   ./docker-down.sh --standalone  # Para o contêiner no modo isolado
# ============================================================================

set -Eeuo pipefail

# Navega para o diretório do script para que possa ser executado de qualquer subpasta
cd "$(dirname "$0")"

STANDALONE=false

for arg in "$@"; do
    case "$arg" in
        --standalone)
            STANDALONE=true
            ;;
        -h|--help)
            sed -n '2,8p' "$0"
            exit 0
            ;;
        *)
            echo "❌ Opção desconhecida: $arg"
            echo "   Uso: ./docker-down.sh [--standalone]"
            exit 2
            ;;
    esac
done

# Verifica se Docker e Docker Compose v2 estão disponíveis
if ! command -v docker > /dev/null 2>&1; then
    echo "❌ Erro: Docker não está instalado ou não está disponível no PATH."
    exit 1
fi

if ! docker compose version > /dev/null 2>&1; then
    echo "❌ Erro: Docker Compose v2 não está disponível."
    exit 1
fi

COMPOSE_FILES=(-f docker-compose.yml)
if [[ "$STANDALONE" == "true" ]]; then
    COMPOSE_FILES+=(-f docker-compose.standalone.yml)
fi

echo "🛑 Parando contêiner do frontend Rainha das Polpas..."
docker compose "${COMPOSE_FILES[@]}" down --remove-orphans

echo ""
echo "✅ Contêiner parado com sucesso."
echo ""
