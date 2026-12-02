#!/usr/bin/env bash
# Gives a buyer access to GalleryKit: invites their GitHub account to the customers team, which
# has read access to the repository, releases and server images. Needs the GitHub CLI (gh),
# signed in as an organisation owner.
#
#   scripts/grant-access.sh <github-username>          # after a sale
#   scripts/grant-access.sh --revoke <github-username> # after a refund
#
# GALLERYKIT_ORG and GALLERYKIT_TEAM override the organisation and team (default team: customers).
set -euo pipefail

ORG="${GALLERYKIT_ORG:-$(gh repo view --json owner -q .owner.login)}"
TEAM="${GALLERYKIT_TEAM:-customers}"

revoke=""
if [ "${1:-}" = "--revoke" ]; then revoke=1; shift; fi
user="${1:-}"
user="${user#@}"
[ -n "$user" ] || { echo "Usage: $0 [--revoke] <github-username>" >&2; exit 1; }

gh api "users/$user" --jq .login >/dev/null 2>&1 || { echo "No GitHub user called '$user'." >&2; exit 1; }

if [ -n "$revoke" ]; then
  gh api -X DELETE "orgs/$ORG/teams/$TEAM/memberships/$user" >/dev/null
  echo "Removed $user from $ORG/$TEAM."
else
  state="$(gh api -X PUT "orgs/$ORG/teams/$TEAM/memberships/$user" -f role=member --jq .state)"
  echo "$user → $ORG/$TEAM: $state (pending = GitHub emailed them an invitation to accept)."
fi
