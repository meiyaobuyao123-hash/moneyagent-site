#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
. ops/guard.sh
export REVISION=$(cat "$state/current")
mkdir -p "$state/alerts"
exec 8>"$state/alerts/lock"
flock -n 8 || exit 0
bad=0
alert(){
 local stamp="$state/alerts/$(TZ=Asia/Shanghai date +%F)-$1"
 bad=1
 echo "检查异常 $1"
 [[ ! -e "$stamp" ]] || return 0
 if [[ "$MODE" = staging && "${DELIVERY:-off}" = off ]];then
   echo "演练不发信 $1"
 else
   docker compose run --rm --no-deps -T site node /site/notify.mjs "$1" || return 0
 fi
 touch "$stamp"
}
used=$(df -P "$state" | awk 'END{sub(/%/,"",$5); print $5}')
((used<=80)) || alert space
find "$state/backups" -name '*.dump.age.sha256' -size +0c -mmin -1560 -print |grep . >/dev/null || alert backup
[[ ! -f "$state/backup-failed" ]] || alert backup
docker compose exec -T site node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1))" >/dev/null 2>&1 || alert site
for host in "$SITE_HOST" "$ADMIN_HOST"; do
 if ! cert=$(timeout 12 openssl s_client -connect 127.0.0.1:443 -servername "$host" </dev/null 2>/dev/null);then
  alert tls;continue
 fi
 if ! openssl x509 -noout -checkend 1209600 <<<"$cert" >/dev/null 2>&1 ||
    ! openssl x509 -noout -checkhost "$host" <<<"$cert" 2>/dev/null |grep -q 'does match certificate';then alert tls;fi
done
if status=$(docker compose exec -T postgres psql -XqAt -U postgres -d staging -v ON_ERROR_STOP=1 -c "select distinct case when why='付款通知校验失败' then 'pay' when why='邮件发送失败' then 'mail' else 'queue' end from attention where at>now()-interval '1 day' union select 'mail' where exists(select from mail where sent is null and attempts>0)");then
 for x in $status;do alert "$x";done
else alert database;fi
exit "$bad"
