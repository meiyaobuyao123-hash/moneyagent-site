#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
dir="$PWD/.build/pg"
[ ! -L "$dir" ] && [ ! -L .build ] || exit 1
if [ ! -e "$dir" ]; then
 mkdir -p .build
 initdb -D "$dir" -U site --no-locale --encoding=UTF8 --auth-host=reject --auth-local=trust >/dev/null
 touch "$dir/.site-tests"
fi
test -f "$dir/.site-tests"
if pg_ctl -D "$dir" status >/dev/null; then
 echo "独立测试库已在运行，本次不接管。" >&2
 exit 1
fi
pg_ctl -D "$dir" -l .build/pg-test.log -o "-c listen_addresses='' -c unix_socket_directories='$dir' -c log_statement=none -c log_min_error_statement=panic -c log_parameter_max_length_on_error=0 -p 54718" -w start
trap 'pg_ctl -D "$dir" -m fast -w stop' EXIT
npm run typecheck
npm run build
npm test
node scripts/keyboard.mjs
node scripts/manual-ui.mjs
node scripts/verify-ui.mjs
node scripts/verify-failures.mjs
