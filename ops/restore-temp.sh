#!/usr/bin/env bash
# 只接收已解密的数据库流。新 PostgreSQL 容器无网络，无宿主数据卷。
set -euo pipefail
[[ "${RESTORE_HOST:-}" = "$(hostname)" ]] || exit 12
cid=$(docker run -d --network none -u 999:999 --tmpfs /var/lib/postgresql/data:rw,noexec,uid=999,gid=999,mode=0700 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-bookworm -c log_min_error_statement=panic)
trap 'docker stop -t 10 "$cid" >/dev/null; docker rm -v "$cid" >/dev/null' EXIT
for i in {1..60};do docker exec "$cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null && break; sleep 1; done
docker exec -i "$cid" pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname=postgres -U postgres 2>/dev/null
docker exec -i "$cid" psql -X -qAt -U postgres -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('SELECT %L,count(*) FROM public.%I',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
DO $$ BEGIN IF EXISTS (SELECT 1 FROM orders o LEFT JOIN licenses l ON o.lic=l.id WHERE o.state='issued' AND l.id IS NULL) THEN RAISE EXCEPTION '订单缺授权'; END IF; END $$;
SQL
