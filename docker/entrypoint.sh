#!/bin/sh
# Runs database migrations (safe to run from several containers: they take an advisory lock),
# then starts the requested process: "web" (default), "worker", or any command.
set -e
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node --conditions=react-server --import tsx scripts/migrate.ts
fi
case "$1" in
  web) exec node_modules/.bin/next start -p "${PORT:-3000}" ;;
  worker) exec node --conditions=react-server --import tsx src/worker.ts ;;
  *) exec "$@" ;;
esac
