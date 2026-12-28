#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
state=/srv/moneyagent-staging
[[ "${APPROVED_STAGING_HOST:-}" == "$(hostname)" && -d "$state/backups" ]] || exit 12
export REVISION=$(cat "$state/current")
keyfile=/etc/moneyagent-staging/age-recipients
test -s "$keyfile"
command -v age >/dev/null
exec 9>"$state/release.lock"
flock -n 9
archive="$state/backups/site-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
test ! -e "$archive"
docker compose exec -T postgres pg_dump -Fc -U postgres -d staging --no-owner --no-privileges |
 age -R "$keyfile" -o "$archive.tmp"
test -s "$archive.tmp"
mv "$archive.tmp" "$archive"
sha256sum "$archive" > "$archive.sha256"
# 仅对本工具产生且有摘要的归档执行 14 天保留策略。没有独立恢复证明时保留旧档。
if [[ -f "$state/restore-verified" ]] && find "$state/restore-verified" -mtime -8 -print | grep -q .; then
 for item in "$state"/backups/site-????????T??????Z.dump.age; do
  [[ -f "$item.sha256" && -f "$item" && ! -L "$item" ]] || continue
  if find "$item" -mmin +20160 -print |grep -q .;then
   sha256sum --check --status "$item.sha256"
   unlink "$item"
   unlink "$item.sha256"
  fi
 done
fi
