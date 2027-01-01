#!/bin/bash
# Run after DNS is in place. Never let certbot rewrite other vhosts.
set -euo pipefail
umask 077
cd /srv/moneyagent-production
name=admin.aitrading1000.com
cfg=/etc/nginx/sites-enabled/zz-moneyagent-admin-aitrading1000
perm=/etc/moneyagent-production
test "$(getent ahostsv4 "$name" |awk '{print $1}'|sort -u)" = 43.156.207.26
test -s "$perm/htpasswd"
test ! -e "$cfg" && test ! -L "$cfg"
exec 8>backups/admin.lock
flock -n 8
test ! -e "$cfg" && test ! -L "$cfg"
curl -fsS --max-time 4 http://127.0.0.1:18080/healthz |grep -q '"ok":true'
mkdir -p admin-acme/.well-known/acme-challenge
chmod 755 admin-acme admin-acme/.well-known admin-acme/.well-known/acme-challenge
install -m640 -g www-data "$perm/htpasswd" ./admin-access
cat >backups/admin.http <<'HTTP'
server {
    listen 80;
    server_name admin.aitrading1000.com;
    access_log off;
    location ^~ /.well-known/acme-challenge/ { root /srv/moneyagent-production/admin-acme; }
    location / { return 308 https://admin.aitrading1000.com$request_uri; }
}
HTTP
undo(){
 trap - ERR INT TERM
 mv "$cfg" "backups/admin-aborted-$(date -u +%s).conf"
 nginx -t && systemctl reload nginx
 exit 1
}
install -m644 backups/admin.http "$cfg"
trap undo ERR INT TERM
nginx -t
systemctl reload nginx
certbot certonly --non-interactive --webroot -w "$PWD/admin-acme" -d "$name" --cert-name "$name" --keep-until-expiring
cat >>"$cfg" <<'SSL'
limit_req_zone $binary_remote_addr zone=ma_admin:1m rate=120r/m;
server {
    listen 443 ssl;
    server_name admin.aitrading1000.com;
    ssl_certificate /etc/letsencrypt/live/admin.aitrading1000.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/admin.aitrading1000.com/privkey.pem;
    access_log off;
    error_log /dev/null crit;
    auth_basic "MoneyAgent";
    auth_basic_user_file /srv/moneyagent-production/admin-access;
    client_max_body_size 40k;
    limit_req zone=ma_admin burst=20 nodelay;
    limit_req_status 429;
    add_header Strict-Transport-Security "max-age=31536000" always;
    location / {
        proxy_set_header Host admin.aitrading1000.com;
        proxy_set_header X-Forwarded-Host admin.aitrading1000.com;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Authorization "";
        proxy_set_header Forwarded "";
        proxy_pass http://127.0.0.1:18080;
    }
}
SSL
nginx -t
systemctl reload nginx
sleep 2
test "$(curl --max-time 6 -sS -o /dev/null --resolve "$name:443:127.0.0.1" -w '%{http_code}' "https://$name/admin/adminlogin")" = 401
test "$(curl --max-time 6 -sS -o /dev/null --resolve "aitrading1000.com:443:127.0.0.1" -w '%{http_code}' https://aitrading1000.com/admin/)" = 404
trap - ERR INT TERM
echo "admin ready"
