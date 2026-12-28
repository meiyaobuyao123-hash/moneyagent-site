#!/usr/bin/env bash
set -euo pipefail
# 独立恢复机。解密工具的身份由操作人保管，只通过标准输入把解密后的备份流传给这个程序。
umask 077
[[ -z "${APPROVED_STAGING_HOST:-}" && "${RESTORE_HOST:-}" == "$(hostname)" ]] || exit 12
[[ "$PGHOST" = /* && -S "$PGHOST/.s.PGSQL.$PGPORT" && "$PGUSER" == restore_review ]] || exit 13
db="review_$(date -u +%Y%m%d%H%M%S)_$$"
createdb --template=template0 "$db"
trap 'dropdb "$db"' EXIT
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$db"
psql -X -d "$db" -qAt -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('SELECT %L,count(*) FROM public.%I',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SQL
