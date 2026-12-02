#!/usr/bin/env bash
# GalleryKit installer for a fresh Ubuntu/Debian server (run as root from the release folder).
#
#   sudo ./install.sh
#
# Asks for the domain and bucket details (or reads them from the environment: APP_DOMAIN,
# S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, optional
# S3_FORCE_PATH_STYLE), installs Docker if
# needed, writes .env with generated secrets, starts GalleryKit with automatic HTTPS, and prints the
# address and one-time setup secret. Safe to re-run: an existing .env is kept.
#
# Private images: set GHCR_USER and GHCR_TOKEN (a GitHub token with read:packages) first.
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run as root: sudo ./install.sh"
[ -f docker-compose.yml ] || fail "Run this from the GalleryKit release folder (docker-compose.yml not found)."

ask() { # ask VAR "Question" [default] [secret]
  local var="$1" question="$2" default="${3:-}" secret="${4:-}" value="${!1:-}"
  while [ -z "$value" ]; do
    if [ -n "$secret" ]; then read -r -s -p "$question: " value; echo; else read -r -p "$question${default:+ [$default]}: " value; fi
    value="${value:-$default}"
  done
  printf -v "$var" '%s' "$value"
}

set_env() { # set_env KEY VALUE (replaces or appends; values never pass through sed)
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  grep -v "^${key}=" .env > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  cat "$tmp" > .env && rm -f "$tmp"
}

if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker…"
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required (docker compose)."

if [ ! -f .env ]; then
  say "Setting up GalleryKit"
  ask APP_DOMAIN "Domain for the galleries (e.g. gallery.example.com)"
  ask S3_ENDPOINT "S3 endpoint (Cloudflare R2: https://<account-id>.r2.cloudflarestorage.com)"
  ask S3_REGION "S3 region" "auto"
  ask S3_BUCKET "Bucket name"
  ask S3_ACCESS_KEY_ID "Access key ID"
  ask S3_SECRET_ACCESS_KEY "Secret access key" "" secret

  cp .env.example .env
  chmod 600 .env
  set_env APP_DOMAIN "$APP_DOMAIN"
  set_env APP_URL "https://$APP_DOMAIN"
  set_env SESSION_SECRET "$(openssl rand -hex 32)"
  set_env GALLERYKIT_BOOTSTRAP_SECRET "$(openssl rand -hex 16)"
  set_env POSTGRES_PASSWORD "$(openssl rand -hex 16)"
  set_env DATABASE_POOL_MAX 10
  set_env STORAGE_DRIVER s3
  set_env S3_ENDPOINT "$S3_ENDPOINT"
  set_env S3_REGION "$S3_REGION"
  set_env S3_BUCKET "$S3_BUCKET"
  set_env S3_ACCESS_KEY_ID "$S3_ACCESS_KEY_ID"
  set_env S3_SECRET_ACCESS_KEY "$S3_SECRET_ACCESS_KEY"
  # Self-hosted S3 servers (MinIO, Garage…) usually need path-style URLs.
  if [ -n "${S3_FORCE_PATH_STYLE:-}" ]; then set_env S3_FORCE_PATH_STYLE "$S3_FORCE_PATH_STYLE"; fi
  set_env JOB_RUNNER_MODE worker
  set_env JOB_CONCURRENCY 2
  set_env GALLERYKIT_VERSION "$(cat VERSION 2>/dev/null || echo latest)"
else
  say "Keeping the existing .env"
fi

if [ -n "${GHCR_TOKEN:-}" ]; then
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "${GHCR_USER:-gallerykit}" --password-stdin >/dev/null
fi

say "Starting GalleryKit (first start downloads about 400 MB)…"
if ! docker compose pull; then
  # Private images: ask for GitHub access instead of failing, when someone is at the keyboard.
  if [ ! -t 0 ] || [ -n "${GHCR_TOKEN:-}" ]; then
    fail "Couldn't download the GalleryKit images. Check GHCR_USER and GHCR_TOKEN (a GitHub token with read:packages)."
  fi
  say "GalleryKit's images are private. Sign in with the GitHub account that has GalleryKit access."
  echo "Token: github.com/settings/tokens → Generate new token (classic) → tick only read:packages."
  GHCR_USER="${GHCR_USER:-}"
  ask GHCR_USER "GitHub username"
  ask GHCR_TOKEN "GitHub token (typing is hidden)" "" secret
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null \
    || fail "GitHub didn't accept that username and token."
  docker compose pull || fail "Signed in, but the images still couldn't be downloaded. Has your GitHub invitation been accepted?"
fi
docker compose up -d

./gk wait-healthy || fail "GalleryKit didn't become healthy. Check: ./gk logs web"
mkdir -p backups
./gk install-backup-schedule || echo "Couldn't schedule nightly backups; run ./gk install-backup-schedule later."

DOMAIN="$(grep '^APP_DOMAIN=' .env | cut -d= -f2-)"
SECRET="$(grep '^GALLERYKIT_BOOTSTRAP_SECRET=' .env | cut -d= -f2-)"
./gk doctor || true

say "GalleryKit is running."
cat <<MSG
  1. Make sure your bucket's CORS rule allows https://$DOMAIN (docs: INSTALL.md).
  2. Open https://$DOMAIN/setup and create the owner account with this one-time secret:

       $SECRET

  Database backups run every night at 03:30 into $(pwd)/backups (newest 14 kept).
  Photos live in your bucket: turn on bucket replication or versioning for those.

  Day-to-day: ./gk status · ./gk backup · ./gk upgrade <version> · ./gk help
MSG
