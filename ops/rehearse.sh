#!/usr/bin/env bash
# 只能在专用临时 runner 上使用，绝不把发布凭据传给演练。
set -euo pipefail
umask 077
trap 'echo "stopped at line $LINENO" >&2' ERR
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux && ${GITHUB_EVENT_NAME:-} == workflow_dispatch && ${REVIEW_RUNNER:-} == github-hosted ]] || exit 12
export APPROVED_STAGING_HOST=$(hostname) PORT_REVIEW=dedicated MODE=staging
export SITE_HOST=site.test ADMIN_HOST=admin.test DELIVERY=off BIND_ADDR=127.0.0.1
state=/srv/moneyagent-staging
cfg=/etc/moneyagent-staging
[[ ! -e $state && ! -e $cfg ]] || exit 13
sudo install -d -m 700 -o "$(id -u)" "$cfg" "$state"
sudo mount -t tmpfs -o "size=64m,uid=$(id -u),mode=0700" tmpfs "$state"
mkdir -p "$cfg"/{app,edge,pg} "$state"/{backups,releases,caddy/data,caddy/config}
work=$(mktemp -d "$RUNNER_TEMP/website.XXXXXXXX")
export CADDY_RULES="$work/Caddyfile"
sed -e '/admin off/a\  skip_install_trust' -e '/import \/run/i\  tls internal' ops/Caddyfile > "$CADDY_RULES"
chmod 644 "$CADDY_RULES"
# 只为本次隔离容器准备可读的配置挂载。
chmod 755 ops migrations
chmod 644 ops/migrate.sh migrations/001.sql
test "$(id -u)" = 0
git status --porcelain --untracked-files=no
openssl rand 32 > "$cfg/app/storage"
openssl genpkey -algorithm ED25519 -out "$cfg/app/lease"
openssl rand -hex 32 > "$cfg/pg/admin"
openssl rand -hex 32 > "$cfg/pg/database"
cp "$cfg/pg/database" "$cfg/app/database"
openssl rand -hex 32 > "$work/pin"
{ echo 'basic_auth {'; htpasswd -niB visitor < "$work/pin" | sed -n '1s/:/ /p';echo '}'; } > "$cfg/edge/access"
age-keygen -o "$work/identity" 2>/dev/null
age-keygen -y "$work/identity" > "$cfg/age-recipients"
sudo chown -R 999:999 "$cfg/pg"
sudo chown -R 1000:1000 "$cfg/app" "$cfg/edge" "$state/caddy" "$state/releases"
# 显示占用时不接管，也不修改占用者。
for port in 80 443;do
 docker run -d --name "occupied-$port" -p "127.0.0.1:$port:80" nginx:alpine > /dev/null
 sleep 1
 test "$(docker inspect -f '{{.State.Running}}' "occupied-$port")" = true
 rc=0; sh ops/preflight.sh >/dev/null || rc=$?
 test "$rc" = 13
 test "$(docker inspect -f '{{.State.Running}}' "occupied-$port")" = true
 docker stop "occupied-$port" >/dev/null
 echo "occupied $port refused"
done
sh ops/release.sh deploy
a=$(cat "$state/current")
export REVISION=$a
check(){
 for i in {1..40};do
  if [ "$(curl -ksS --noproxy '*' --resolve site.test:443:127.0.0.1 https://site.test/ -o /dev/null -w '%{http_code}' 2>/dev/null)" = 401 ];then return;fi
  sleep 1
 done
 return 1
}
check
echo "first installation OK $(uname -m)"
# 演练仓库独有的第二版，不推送。
echo '/* upgrade exercise */' >> pages/common.css
git -c user.name=runner -c user.email=runner@localhost commit -q -m 'test-only upgrade' -- pages/common.css
sh ops/release.sh deploy
b=$(cat "$state/current")
[[ "$a" != "$b" ]]
export REVISION=$b
check
sh ops/release.sh rollback
[[ $(cat "$state/current") == "$a" ]]
export REVISION=$a
test "$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q site)")" = "moneyagent-site:$a"
check
echo 'upgrade rollback OK'
load=0
docker compose exec -T -e REHEARSAL=local site node --input-type=module < ops/load.mjs || load=$?
bash ops/backup.sh
file=$(find "$state/backups" -name '*.dump.age' -print -quit)
sha256sum --status -c "$file.sha256"
export RESTORE_HOST=$(hostname)
age -d -i "$work/identity" "$file" | bash ops/restore-temp.sh > "$work/counts"
docker compose exec -T postgres psql -X -qAt -U postgres -d staging <<'SQL' > "$work/expected"
SELECT format('SELECT %L,count(*) FROM public.%I',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SQL
diff "$work/expected" "$work/counts"
grep -Fx 'devices|50' "$work/counts"
echo 'backup and isolated restore OK'
sudo systemctl restart docker
check
test "$(docker compose ps --status running -q | wc -l)" -eq 3
echo 'docker daemon restart OK'
bash ops/health.sh
dd if=/dev/zero of="$state/space-test" bs=1M count=53 status=none
for n in 1 2;do
 rc=0;bash ops/health.sh > "$work/health$n" || rc=$?
 test "$rc" = 1
 grep -q '检查异常 space' "$work/health$n"
done
grep -q '演练不发信 space' "$work/health1"
! grep -q '演练不发信 space' "$work/health2" || exit 1
truncate -s 0 "$state/space-test"
bash ops/health.sh
echo 'disk warning and daily dedup OK'
# 只报告命中类别，不显示匹配内容。
docker compose logs --no-color > "$work/logs"
docker compose exec -T site tar -cf - /site/src /site/dist /site/notify.mjs > "$work/app.tar"
python3 ops/scan.py "$work/logs" "$work/app.tar"
exit "$load"
