#!/usr/bin/env bash
# For agencies: run a GalleryKit command on every client server you manage.
#
#   ./fleet.sh status            # or doctor, backup, "upgrade 1.1.0"
#
# Reads fleet.txt next to this script: one line per site, "<ssh-host> <folder on server>", e.g.
#   studio-ana   /opt/gallerykit
#   lumen-photo  /opt/gallerykit
set -uo pipefail
cd "$(cd "$(dirname "$0")" && pwd)" || exit 1
[ -f fleet.txt ] || { echo "Create fleet.txt (see the top of this script)."; exit 1; }
[ $# -gt 0 ] || { echo "Usage: ./fleet.sh <gk command>"; exit 1; }
failed=0
while read -r host path; do
  [ -z "${host:-}" ] && continue
  case "$host" in \#*) continue ;; esac
  printf '\n\033[1m== %s ==\033[0m\n' "$host"
  # shellcheck disable=SC2029 # the command is meant to expand locally
  ssh -o BatchMode=yes "$host" "cd '$path' && ./gk $*" </dev/null || { echo "!! failed on $host"; failed=$((failed + 1)); }
done < fleet.txt
echo
if [ "$failed" -eq 0 ]; then echo "Done on all sites."; else echo "$failed site(s) failed."; exit 1; fi
