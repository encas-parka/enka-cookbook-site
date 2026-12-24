#!/bin/bash
# Smoke HTTP des pages publiques d'equipes (PocketBase + edge Cloudflare).
#
# Verifie sur une cible deja configuree (dev local, preprod ou prod) :
#   - GET /cantines, /cantines/{slug}, /sitemap.xml : 200, Content-Type,
#     Cache-Control public/max-age=60/s-maxage=300, CSP et en-tetes de
#     securite, aucun Set-Cookie ;
#   - GET /cantines/{slug-inconnu} : 404 HTML no-store + noindex ;
#   - --post : POST /cantines/{slug}/contact -> 303 Location /merci +
#     GET /cantines/{slug}/merci -> 200 no-store noindex ;
#   - --expect-cf : deuxieme GET -> cf-cache-status HIT ; POST et 404 non
#     caches (pas de HIT). Le 404 n'est pas cache (Cache Rule GET/HEAD,
#     origine no-store) ; verifier a part que le 429 n'est pas cache
#     (releve sonde : Cache-Control vide).
#
# Le POST cree une vraie demande de contact (nom « Smoke test ») : a utiliser
# avec parcimonie sur la prod et sur une equipe publiee dediee si possible.
#
# Usage :
#   scripts_dev/smoke-public-pages.sh \
#     --base-url=https://enka-cookbook.app --slug=une-equipe [--post] [--expect-cf]
#   (ou SMOKE_BASE_URL / SMOKE_SLUG dans l'environnement)
set -u

BASE_URL="${SMOKE_BASE_URL:-}"
SLUG="${SMOKE_SLUG:-}"
DO_POST=0
EXPECT_CF=0

usage() {
  sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --base-url=*) BASE_URL="${1#*=}" ;;
    --slug=*) SLUG="${1#*=}" ;;
    --post) DO_POST=1 ;;
    --expect-cf) EXPECT_CF=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Option inconnue : $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

BASE_URL="${BASE_URL%/}"
if [ -z "$BASE_URL" ] || [ -z "$SLUG" ]; then
  echo "Base URL et slug requis (--base-url=... --slug=... ou SMOKE_BASE_URL / SMOKE_SLUG)." >&2
  usage >&2
  exit 2
fi

EXPECTED_CSP="default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP="$(mktemp -d /tmp/smoke-public-pages-XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0

check() {
  local tag="$1" ok="$2" detail="$3"
  if [ "$ok" = "1" ]; then
    echo "VERDICT $tag: ok — $detail"
    PASS=$((PASS + 1))
  else
    echo "VERDICT $tag: FAIL — $detail"
    FAIL=$((FAIL + 1))
  fi
}

# Valeur d'un en-tete (insensible a la casse, derniere occurrence).
get_header() {
  local file="$1" key
  key="$(printf '%s' "$2" | tr 'A-Z' 'a-z')"
  awk -v key="$key" '
    {
      line = $0
      sub(/\r$/, "", line)
      pos = index(line, ":")
      if (pos > 0 && tolower(substr(line, 1, pos - 1)) == key) {
        val = substr(line, pos + 1)
        gsub(/^[ \t]+|[ \t]+$/, "", val)
        found = val
      }
    }
    END { print found }
  ' "$file"
}

lower() {
  printf '%s' "$1" | tr 'A-Z' 'a-z'
}

http_get() {
  local path="$1" headers="$2" body="$3"
  curl -sS --max-time 20 -D "$headers" -o "$body" -w '%{http_code}' \
    "${BASE_URL}${path}"
}

has_public_cache_control() {
  local cc
  cc="$(lower "$1")"
  [[ "$cc" == *public* && "$cc" == *max-age=60* && "$cc" == *s-maxage=300* ]]
}

has_no_store() {
  [[ "$(lower "$1")" == *no-store* ]]
}

has_noindex() {
  [[ "$(lower "$1")" == *noindex* ]]
}

# Verifie Content-Type HTML, Cache-Control public, securite et absence de
# Set-Cookie sur une reponse 200. $1 = prefixe de tag, $2 = fichier en-tetes.
check_public_200_headers() {
  local prefix="$1" headers="$2"
  local ct cc csp xcto rp sc

  ct="$(get_header "$headers" Content-Type)"
  cc="$(get_header "$headers" Cache-Control)"
  csp="$(get_header "$headers" Content-Security-Policy)"
  xcto="$(get_header "$headers" X-Content-Type-Options)"
  rp="$(get_header "$headers" Referrer-Policy)"
  sc="$(get_header "$headers" Set-Cookie)"

  check "$prefix-content-type" \
    "$([[ "$(lower "$ct")" == text/html* ]] && echo 1 || echo 0)" "$ct"
  check "$prefix-cache-control" \
    "$(has_public_cache_control "$cc" && echo 1 || echo 0)" "$cc"
  check "$prefix-csp" \
    "$([[ "$csp" == "$EXPECTED_CSP" ]] && echo 1 || echo 0)" "$csp"
  check "$prefix-x-content-type-options" \
    "$([[ "$(lower "$xcto")" == nosniff ]] && echo 1 || echo 0)" "$xcto"
  check "$prefix-referrer-policy" \
    "$([[ "$(lower "$rp")" == strict-origin-when-cross-origin ]] && echo 1 || echo 0)" "$rp"
  check "$prefix-sans-set-cookie" \
    "$([[ -z "$sc" ]] && echo 1 || echo 0)" "${sc:-aucun}"
}

check_cf_hit_on_second_get() {
  local prefix="$1" path="$2"
  local headers="$TMP/cf-$prefix.h" body="$TMP/cf-$prefix.body" status value
  status="$(http_get "$path" "$headers" "$body")"
  value="$(get_header "$headers" cf-cache-status)"
  check "$prefix-cf-cache-status" \
    "$([[ "$(lower "$value")" == hit && "$status" == "200" ]] && echo 1 || echo 0)" \
    "2e GET ${path} -> ${status}, cf-cache-status=${value:-absent}"
}

# --- GET /cantines ----------------------------------------------------------
status="$(http_get "/cantines" "$TMP/dir.h" "$TMP/dir.body")"
check "annuaire-status" "$([[ "$status" == "200" ]] && echo 1 || echo 0)" "GET /cantines -> $status"
check_public_200_headers "annuaire" "$TMP/dir.h"
link_count="$(grep -c "/cantines/${SLUG}\"" "$TMP/dir.body" || true)"
check "annuaire-lien-equipe" \
  "$([[ "$link_count" -gt 0 ]] && echo 1 || echo 0)" \
  "lien /cantines/${SLUG} present (${link_count})"

# --- GET /cantines/{slug} ---------------------------------------------------
status="$(http_get "/cantines/${SLUG}" "$TMP/page.h" "$TMP/page.body")"
check "page-status" "$([[ "$status" == "200" ]] && echo 1 || echo 0)" "GET /cantines/${SLUG} -> $status"
check_public_200_headers "page" "$TMP/page.h"
check "page-canonical" \
  "$(grep -q 'rel="canonical"' "$TMP/page.body" && echo 1 || echo 0)" \
  "balise canonical presente"
page_robots="$(get_header "$TMP/page.h" X-Robots-Tag)"
check "page-indexable" \
  "$(! has_noindex "$page_robots" && echo 1 || echo 0)" \
  "X-Robots-Tag=${page_robots:-absent}"

# --- GET /sitemap.xml -------------------------------------------------------
status="$(http_get "/sitemap.xml" "$TMP/sitemap.h" "$TMP/sitemap.body")"
ct="$(get_header "$TMP/sitemap.h" Content-Type)"
cc="$(get_header "$TMP/sitemap.h" Cache-Control)"
sc="$(get_header "$TMP/sitemap.h" Set-Cookie)"
check "sitemap-status" "$([[ "$status" == "200" ]] && echo 1 || echo 0)" "GET /sitemap.xml -> $status"
check "sitemap-content-type" \
  "$([[ "$(lower "$ct")" == *application/xml* ]] && echo 1 || echo 0)" "$ct"
check "sitemap-cache-control" \
  "$(has_public_cache_control "$cc" && echo 1 || echo 0)" "$cc"
check "sitemap-sans-set-cookie" \
  "$([[ -z "$sc" ]] && echo 1 || echo 0)" "${sc:-aucun}"
check "sitemap-lien-equipe" \
  "$(grep -q "/cantines/${SLUG}<" "$TMP/sitemap.body" && echo 1 || echo 0)" \
  "URL /cantines/${SLUG} dans le sitemap"

# --- GET 404 (slug inconnu) -------------------------------------------------
UNKNOWN="smoke-inconnu-${STAMP}"
UNKNOWN="$(lower "$UNKNOWN")"
status="$(http_get "/cantines/${UNKNOWN}" "$TMP/404.h" "$TMP/404.body")"
check "404-status" "$([[ "$status" == "404" ]] && echo 1 || echo 0)" "GET /cantines/${UNKNOWN} -> $status"
ct="$(get_header "$TMP/404.h" Content-Type)"
cc="$(get_header "$TMP/404.h" Cache-Control)"
rb="$(get_header "$TMP/404.h" X-Robots-Tag)"
csp="$(get_header "$TMP/404.h" Content-Security-Policy)"
xcto="$(get_header "$TMP/404.h" X-Content-Type-Options)"
rp="$(get_header "$TMP/404.h" Referrer-Policy)"
sc="$(get_header "$TMP/404.h" Set-Cookie)"
check "404-content-type" "$([[ "$(lower "$ct")" == text/html* ]] && echo 1 || echo 0)" "$ct"
check "404-no-store" "$(has_no_store "$cc" && echo 1 || echo 0)" "$cc"
check "404-noindex" "$(has_noindex "$rb" && echo 1 || echo 0)" "$rb"
check "404-csp" "$([[ "$csp" == "$EXPECTED_CSP" ]] && echo 1 || echo 0)" "$csp"
check "404-x-content-type-options" "$([[ "$(lower "$xcto")" == nosniff ]] && echo 1 || echo 0)" "$xcto"
check "404-referrer-policy" "$([[ "$(lower "$rp")" == strict-origin-when-cross-origin ]] && echo 1 || echo 0)" "$rp"
check "404-sans-set-cookie" "$([[ -z "$sc" ]] && echo 1 || echo 0)" "${sc:-aucun}"
check "404-corps" "$(grep -q 'Page introuvable' "$TMP/404.body" && echo 1 || echo 0)" "texte Page introuvable"

# --- POST formulaire + /merci (optionnel) -----------------------------------
if [ "$DO_POST" = "1" ]; then
  status="$(curl -sS --max-time 20 -D "$TMP/post.h" -o "$TMP/post.body" -w '%{http_code}' \
    -X POST \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data-urlencode "senderName=Smoke test" \
    --data-urlencode "senderEmail=smoke-test@example.test" \
    --data-urlencode "message=Controle smoke ${STAMP} (demande de test, peut etre supprimee)" \
    --data-urlencode "website=" \
    "${BASE_URL}/cantines/${SLUG}/contact")"
  location="$(get_header "$TMP/post.h" Location)"
  cc="$(get_header "$TMP/post.h" Cache-Control)"
  rb="$(get_header "$TMP/post.h" X-Robots-Tag)"
  sc="$(get_header "$TMP/post.h" Set-Cookie)"
  check "post-status" "$([[ "$status" == "303" ]] && echo 1 || echo 0)" "POST /cantines/${SLUG}/contact -> $status"
  check "post-location" \
    "$([[ "$location" == "/cantines/${SLUG}/merci" ]] && echo 1 || echo 0)" "$location"
  check "post-no-store" "$(has_no_store "$cc" && echo 1 || echo 0)" "$cc"
  check "post-noindex" "$(has_noindex "$rb" && echo 1 || echo 0)" "$rb"
  check "post-sans-set-cookie" "$([[ -z "$sc" ]] && echo 1 || echo 0)" "${sc:-aucun}"

  status="$(http_get "/cantines/${SLUG}/merci" "$TMP/merci.h" "$TMP/merci.body")"
  ct="$(get_header "$TMP/merci.h" Content-Type)"
  cc="$(get_header "$TMP/merci.h" Cache-Control)"
  rb="$(get_header "$TMP/merci.h" X-Robots-Tag)"
  sc="$(get_header "$TMP/merci.h" Set-Cookie)"
  check "merci-status" "$([[ "$status" == "200" ]] && echo 1 || echo 0)" "GET /cantines/${SLUG}/merci -> $status"
  check "merci-content-type" "$([[ "$(lower "$ct")" == text/html* ]] && echo 1 || echo 0)" "$ct"
  check "merci-no-store" "$(has_no_store "$cc" && echo 1 || echo 0)" "$cc"
  check "merci-noindex" "$(has_noindex "$rb" && echo 1 || echo 0)" "$rb"
  check "merci-sans-set-cookie" "$([[ -z "$sc" ]] && echo 1 || echo 0)" "${sc:-aucun}"
  check "merci-corps" \
    "$(grep -q 'Votre message a bien été envoyé' "$TMP/merci.body" && echo 1 || echo 0)" \
    "confirmation presente"
fi

# --- Cloudflare (optionnel, prod) ------------------------------------------
if [ "$EXPECT_CF" = "1" ]; then
  check_cf_hit_on_second_get "annuaire" "/cantines"
  check_cf_hit_on_second_get "page" "/cantines/${SLUG}"
  check_cf_hit_on_second_get "sitemap" "/sitemap.xml"

  # Le 404 n'est pas cache : deuxieme GET toujours pas HIT.
  status="$(http_get "/cantines/${UNKNOWN}" "$TMP/404-2.h" "$TMP/404-2.body")"
  cf404="$(get_header "$TMP/404-2.h" cf-cache-status)"
  check "404-cf-non-cache" \
    "$([[ "$status" == "404" && "$(lower "$cf404")" != "hit" ]] && echo 1 || echo 0)" \
    "2e GET 404 -> ${status}, cf-cache-status=${cf404:-absent}"

  if [ "$DO_POST" = "1" ]; then
    cfpost="$(get_header "$TMP/post.h" cf-cache-status)"
    check "post-cf-non-cache" \
      "$([[ "$(lower "$cfpost")" != "hit" ]] && echo 1 || echo 0)" \
      "cf-cache-status=${cfpost:-absent}"
  fi
else
  echo "VERDICT cf-cache-status: skip — option --expect-cf non demandee (prod)"
fi

echo ""
if [ "$FAIL" -eq 0 ]; then
  echo "VERDICT global: ok — ${PASS} verification(s) ${BASE_URL} (slug ${SLUG})"
  exit 0
fi
echo "VERDICT global: FAIL — ${FAIL} verification(s) en echec sur ${PASS} ok (${BASE_URL}, slug ${SLUG})"
exit 1
