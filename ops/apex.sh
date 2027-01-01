#!/bin/bash
set -euo pipefail
umask 077
cd /srv/moneyagent-production
cfg=/etc/nginx/sites-enabled/zz-moneyagent-aitrading1000
saved=/srv/moneyagent-production/backups
test -f "$cfg" && test ! -L "$cfg"
exec 8> "$saved/switch.lock"
flock -n 8
switch(){
 install -m644 "$1" "$saved/staged.conf"
 mv -T "$saved/staged.conf" "$cfg"
 nginx -t && systemctl reload nginx
}
restore(){
 trap - ERR INT TERM EXIT
 switch "$saved/preview.conf" || exit 2
 echo "PREVIEW"
}
if [[ "$1" == preview ]];then restore;exit;fi
test "$1" = live
test "$(curl -fsS --max-time 4 http://127.0.0.1:18080/healthz)" = '{"ok":true}'
if [ ! -e "$saved/preview.conf" ];then
 grep -Fq 'root /var/www/aitrading1000.com/public;' "$cfg"
 tar czf "$saved/preview-$(date -u +%Y%m%d-%H%M%S).tgz" -C /var/www/aitrading1000.com public
 cp -p "$cfg" "$saved/preview.conf"
fi
cmp "$cfg" "$saved/preview.conf"
check=current/ops/apex/check.py
python3 "$check" original >"$saved/before.txt"
cat "$saved/before.txt"
head -n 0 "$cfg" >"$saved/live.conf"
cat >> "$saved/live.conf" <<'NGX'
limit_req_zone $binary_remote_addr zone=ma_public:1m rate=15r/m;
limit_conn_zone $binary_remote_addr zone=ma_download:1m;
NGX
sed '/^    root \/var\/www\/aitrading1000.com\/public;/,$d' "$cfg" >>"$saved/live.conf"
cat >>"$saved/live.conf" <<'NGX'
    access_log off;
    error_log /dev/null crit;
    client_max_body_size 40k;
    proxy_set_header Host aitrading1000.com;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Host aitrading1000.com;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Forwarded "";
    proxy_set_header Authorization "";
    proxy_connect_timeout 3s;
    proxy_read_timeout 35s;
    limit_req_status 429;
    location ~* ^/admin(?:/|$) { return 404; }
    location ~ ^/api/(orders|pin|login|activate|recover|support|experience|simulate)/?$ {
        limit_req zone=ma_public burst=18 nodelay;
        proxy_pass http://127.0.0.1:18080;
    }
    location ~ ^/api/(download|file/) {
        limit_conn ma_download 2;
        limit_rate 6m;
        proxy_pass http://127.0.0.1:18080;
    }
    location / { proxy_pass http://127.0.0.1:18080; }
}
NGX
trap 'restore;exit 1' ERR INT TERM EXIT
switch "$saved/live.conf"
sleep 2
start=$SECONDS
python3 "$check" first
count=1
while ((SECONDS-start<300));do
 sleep 10
 python3 "$check" normal >/dev/null
 count=$((count+1))
done
python3 "$check" original >"$saved/after.txt"
cmp "$saved/before.txt" "$saved/after.txt"
trap - ERR INT TERM EXIT
printf 'LIVE %d checks in %d seconds. Original unchanged.\n' "$count" "$((SECONDS-start))"
