#!/bin/bash
# Start PocketBase in development mode
# Admin UI: http://localhost:8090/_/
# API: http://localhost:8090/api/

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PB_DIR="$SCRIPT_DIR/../pocketbase"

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

"$PB_DIR/pocketbase" serve "${EXTRA_FLAGS[@]}" --dir="$PB_DIR/pb_data" --publicDir="$PB_DIR/pb_public" --migrationsDir="$PB_DIR/pb_migrations"
