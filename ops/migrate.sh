#!/bin/sh
set -eu
# 由数据库容器执行。应用角色不拥有表，不能关闭审计触发器。
exec psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U postgres -d staging <<'SQL'
SELECT pg_advisory_xact_lock(719151);
DO $block$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='staging') THEN
  EXECUTE format('CREATE ROLE staging LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',btrim(pg_read_file('/run/pg/database'),E'\n\r'));
 END IF;
END $block$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
\i /opt/migrations/001.sql
GRANT USAGE ON SCHEMA public TO staging;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO staging;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO staging;
REVOKE UPDATE,DELETE ON audit,events FROM staging;
SQL
