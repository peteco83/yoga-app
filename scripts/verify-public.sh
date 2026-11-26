#!/usr/bin/env bash
# Walks the public site the way a browser does and prints one line per check, so
# a deploy ends either all-green or with a list of what broke.
#
#   ./scripts/verify-public.sh                          # https://momkari.com
#   ./scripts/verify-public.sh https://example.com      # any other origin
#   ./scripts/verify-public.sh http://192.168.1.20:5007 # the LAN, before DNS exists
#
# Needs only curl and grep, so it runs on the NAS and on the Mac. It deliberately
# does not use `set -e`: one broken URL must not hide the checks after it. The
# exit code is non-zero if anything mandatory failed.
set -uo pipefail

BASE=${1:-https://momkari.com}
BASE=${BASE%/}

# A stale frontend image is exactly what this script exists to catch: the old
# illustration (404 now), the new one with its byte count, and the parallax
# values inside the bundle. If these match, the deploy is really out.
IMAGE=/assets/images/kids-sound-bowl-lotus.webp
IMAGE_BYTES=235954
OLD_IMAGE=/assets/images/kids-sound-bowl.webp

if [ -t 1 ]; then
  RED=$'\033[31m' GREEN=$'\033[32m' YELLOW=$'\033[33m' DIM=$'\033[2m' OFF=$'\033[0m'
else
  RED='' GREEN='' YELLOW='' DIM='' OFF=''
fi

failures=0
warnings=0

pass() { printf '  %sok%s   %s\n' "$GREEN" "$OFF" "$1"; }
fail() { printf '  %sFAIL%s %s\n' "$RED" "$OFF" "$1"; failures=$((failures + 1)); }
warn() { printf '  %swarn%s %s\n' "$YELLOW" "$OFF" "$1"; warnings=$((warnings + 1)); }
info() { printf '  %s%s%s\n' "$DIM" "$1" "$OFF"; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# get URL OUT -> prints the status code (000 when curl could not even connect)
get() {
  local code
  # Pre-create the target: when curl cannot connect it writes nothing, and the
  # checks below would otherwise spew "No such file or directory".
  : >"$2"
  code=$(curl -sSL --max-time 25 -A 'momkari-verify-public' \
    -o "$2" -w '%{http_code}' "$1" 2>/dev/null) || true
  printf '%s' "${code:-000}"
}

host_of() { printf '%s' "${1#*://}" | cut -d/ -f1 | cut -d: -f1; }

printf '\n%sverifying %s%s\n\n' "$DIM" "$BASE" "$OFF"

# --- 1. the page itself -------------------------------------------------------
code=$(get "$BASE/" "$TMP/index.html")
if [ "$code" = 200 ] && grep -q '<app-root' "$TMP/index.html"; then
  pass "GET / 200, sirve el shell de Angular"
else
  fail "GET / devolvió $code (o no contiene <app-root>)"
fi

# The meta tags only make sense once a domain exists; on the LAN they are just
# absolute URLs to a site that is not reachable from here.
if grep -q 'property="og:image"' "$TMP/index.html"; then
  pass "index.html trae canonical/og:image"
else
  warn "index.html sin og:image: la imagen del enlace no se mostrará al compartir"
fi

# --- 2. the two health probes ------------------------------------------------
code=$(get "$BASE/healthz" "$TMP/healthz")
if [ "$code" = 200 ] && [ "$(tr -d '[:space:]' <"$TMP/healthz")" = ok ]; then
  pass "GET /healthz 200 'ok' (nginx)"
else
  fail "GET /healthz devolvió $code: $(tr -d '\n' <"$TMP/healthz" | head -c 80)"
fi

code=$(get "$BASE/api/health" "$TMP/api-health")
if [ "$code" = 200 ] && grep -q '"status"' "$TMP/api-health"; then
  pass "GET /api/health 200 $(tr -d '\n' <"$TMP/api-health" | head -c 60)"
else
  fail "GET /api/health devolvió $code: $(tr -d '\n' <"$TMP/api-health" | head -c 80)"
fi

# --- 3. the illustrations the last deploy changed ----------------------------
code=$(get "$BASE$IMAGE" "$TMP/image")
bytes=$(wc -c <"$TMP/image" | tr -d ' ')
if [ "$code" = 200 ] && [ "$bytes" = "$IMAGE_BYTES" ]; then
  pass "imagen nueva $IMAGE 200, $bytes bytes"
elif [ "$code" = 200 ]; then
  fail "imagen nueva 200 pero $bytes bytes (se esperaban $IMAGE_BYTES)"
else
  fail "imagen nueva $IMAGE devolvió $code"
fi

code=$(get "$BASE$OLD_IMAGE" "$TMP/old-image")
if [ "$code" = 404 ]; then
  pass "la imagen anterior $OLD_IMAGE ya no existe (404)"
else
  fail "la imagen anterior sigue sirviéndose: $code"
fi

# --- 4. the frontend fix, straight out of the bundle -------------------------
bundle=$(grep -oE 'main[^"]*\.js' "$TMP/index.html" | head -n 1)
if [ -z "$bundle" ]; then
  warn "no encontré el bundle principal en index.html"
else
  code=$(get "$BASE/$bundle" "$TMP/bundle.js")
  if [ "$code" != 200 ]; then
    fail "GET /$bundle devolvió $code"
  elif grep -q 'scale:1\.05' "$TMP/bundle.js" &&
    grep -q 'data-style=SOUND_BATH' "$TMP/bundle.js"; then
    pass "el bundle trae el parallax suave (scale:1.05) y el recorte de SOUND_BATH"
  else
    fail "el bundle no es el esperado (parallax/crop antiguos): falta el rebuild"
  fi
fi

# --- 5. things that only exist behind Cloudflare -----------------------------
case "$BASE" in
https://*)
  host=$(host_of "$BASE")
  headers=$(curl -sSI --max-time 25 "$BASE/" 2>/dev/null || true)
  if printf '%s' "$headers" | grep -qi '^server: cloudflare'; then
    pass "el tráfico entra por Cloudflare"
  else
    warn "sin cabecera 'server: cloudflare': ¿el DNS está proxied?"
  fi
  if printf '%s' "$headers" | grep -qi '^strict-transport-security:'; then
    pass "HSTS activo"
  else
    warn "sin HSTS (Cloudflare → SSL/TLS → Edge Certificates → HSTS)"
  fi
  code=$(curl -sS -o /dev/null --max-time 25 -w '%{http_code}' "http://$host/" 2>/dev/null) || true
  case "$code" in
  301 | 308) pass "http://$host redirige a https ($code)" ;;
  *) fail "http://$host no redirige a https (código ${code:-000})" ;;
  esac
  if [ "${host#www.}" = "$host" ]; then
    code=$(curl -sS -o /dev/null --max-time 25 -w '%{http_code}' "https://www.$host/healthz" 2>/dev/null) || true
    case "$code" in
    200 | 301 | 308) pass "www.$host responde ($code)" ;;
    *) warn "www.$host no responde (${code:-000}): añádelo al túnel o redirige" ;;
    esac
  fi
  ;;
*)
  info "origen sin TLS ($BASE): se omiten las comprobaciones de Cloudflare"
  ;;
esac

# --- summary -----------------------------------------------------------------
printf '\n'
if [ "$failures" -eq 0 ]; then
  printf '%s%s listo%s: todo verde' "$GREEN" "$BASE" "$OFF"
  [ "$warnings" -gt 0 ] && printf ' (%d aviso(s))' "$warnings"
  printf '\n\n'
  exit 0
fi
printf '%s%s: %d comprobación(es) fallida(s)%s' "$RED" "$BASE" "$failures" "$OFF"
[ "$warnings" -gt 0 ] && printf ', %d aviso(s)' "$warnings"
printf '\n\n'
exit 1
