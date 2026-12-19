#!/usr/bin/env bash
set -euo pipefail
umask 077
folder="$HOME/loom-metrics/$(date -u +%F)"
mkdir -p "$folder"
gh api repos/monabji/Loom/traffic/views \
  --jq '.views[] | [.timestamp,.count,.uniques] | @tsv' > "$folder/views.tsv"
gh api --paginate repos/monabji/Loom/releases \
  --jq '.[] | select(.draft == false and .prerelease == false) | .tag_name as $tag | .assets[] | select(.name | test("AppImage$|exe$")) | [$tag,.name,.download_count] | @tsv' > "$folder/downloads.tsv"
gh api repos/monabji/Loom/traffic/popular/referrers \
  --jq '.[] | [.referrer,.count,.uniques] | @tsv' > "$folder/referrers.tsv"
echo "$folder"
