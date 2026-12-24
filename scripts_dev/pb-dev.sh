#!/bin/bash
# Start PocketBase in development mode
# Admin UI: http://localhost:8090/_/
# API: http://localhost:8090/api/

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PB_DIR="$SCRIPT_DIR/../pocketbase"

# Variables locales de dev (ENKA_BASE_URL, ENKA_PUBLIC_CONTACT_EMAIL,
# ENKA_CONTACT_MAIL_DRY_RUN, emails des comptes...) exportées vers PocketBase
# et ses hooks JSVM. Fichier gitignoré, optionnel.
ENV_LOCAL="$SCRIPT_DIR/.env.local"
if [ -f "$ENV_LOCAL" ]; then
    while IFS='=' read -r key value || [ -n "$key" ]; do
        case "$key" in
            ''|\#*) continue ;;
        esac
        if [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
            value="${value%$'\r'}"
            export "$key=$value"
        fi
    done < "$ENV_LOCAL"
    echo "Variables locales chargées depuis scripts_dev/.env.local"
fi

if [ ! -f "$PB_DIR/pocketbase" ]; then
    echo "PocketBase binary not found. Downloading..."
    mkdir -p "$PB_DIR"
    # Depuis PB 0.41, les releases ne sont plus publiees sur GitHub.
    PB_VERSION="0.41.1"
    PB_BASE_URL="https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v${PB_VERSION}"
    curl -fL "${PB_BASE_URL}/pocketbase_${PB_VERSION}_linux_amd64.zip" -o /tmp/pocketbase.zip
    unzip -o /tmp/pocketbase.zip pocketbase -d "$PB_DIR"
    rm /tmp/pocketbase.zip
    chmod +x "$PB_DIR/pocketbase"
    echo "PocketBase v${PB_VERSION} downloaded."
fi

# Pages publiques d'equipes : echec ferme cote serveur si ces variables
# manquent (500 sur /cantines, pages d'equipe et apercu). Signalées tot.
if [ -z "${ENKA_BASE_URL:-}" ] || [ -z "${ENKA_PUBLIC_CONTACT_EMAIL:-}" ]; then
    echo "Attention : ENKA_BASE_URL et/ou ENKA_PUBLIC_CONTACT_EMAIL manquantes"
    echo "  (scripts_dev/.env.local absent ou incomplet) — /cantines et l'apercu"
    echo "  repondront 500 tant que le serveur n'est pas relance avec ces variables."
fi

echo "Starting PocketBase dev server..."
echo "  Admin UI: http://localhost:8090/_/"
echo "  API:      http://localhost:8090/api/"
echo ""

# PB_DEV=1 → imprime les logs et les requêtes SQL (utile pour diagnostiquer un 400/403)
EXTRA_FLAGS=()
if [ "${PB_DEV:-}" = "1" ]; then
    EXTRA_FLAGS+=(--dev)
    echo "  Mode dev verbeux activé (PB_DEV=1)"
    echo ""
fi

# Les arguments supplementaires sont relayes (ex. --http=127.0.0.1:8091 pour un
# arbre secondaire, cf. docs/local/worktrees.md) : les variables locales et
# PB_DEV restent ainsi appliques.
"$PB_DIR/pocketbase" serve "${EXTRA_FLAGS[@]}" --dir="$PB_DIR/pb_data" --publicDir="$PB_DIR/pb_public" --migrationsDir="$PB_DIR/pb_migrations" "$@"
