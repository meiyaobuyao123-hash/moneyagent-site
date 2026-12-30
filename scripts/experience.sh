#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/postgresql@17/bin:/opt/homebrew/opt/postgresql@16/bin:/usr/local/bin:$PATH"
root="${2:-$HOME/Library/Application Support/MoneyAgent-Local-V2}"
if [ ! -e "$root" ]; then
 mkdir -m 700 "$root"
 touch "$root/.moneyagent-local-v2"
fi
[ -d "$root" ] && [ ! -L "$root" ] && [ -f "$root/.moneyagent-local-v2" ] || exit 1
pg="$root/pg"
[ ! -L "$pg" ] || exit 1
stop(){
 if [ -f "$root/server.pid" ]; then
  pid=$(cat "$root/server.pid")
  case "$pid" in *[!0-9]*|'') exit 1;; esac
  if ps -p "$pid" -o command= | grep -Fq "scripts/experience.ts $root"; then
    kill -TERM "$pid"
    for i in {1..30}; do kill -0 "$pid" 2>/dev/null || break; sleep .2; done
    if kill -0 "$pid" 2>/dev/null; then echo '服务仍在退出，请稍后再试'; exit 1; fi
  fi
 fi
 if pg_ctl -D "$pg" status >/dev/null 2>&1; then pg_ctl -D "$pg" -m fast -w stop; fi
}
case "${1:-}" in
 stop) stop; exit;;
 prepare) exec node scripts/experience.ts "$root" prepare;;
 init|start|smoke) ;;
 *) exit 2;;
esac
if [ ! -e "$pg" ]; then initdb -D "$pg" -U demo --no-locale --encoding=UTF8 --auth-host=reject --auth-local=trust >/dev/null; fi
if pg_ctl -D "$pg" status >/dev/null; then echo '体验库已启动，请先使用关闭体验环境。'; exit 1; fi
pg_ctl -D "$pg" -l "$root/postgres.log" -o "-c listen_addresses='' -c unix_socket_directories='$pg' -c log_statement=none -c log_min_error_statement=panic -c log_parameter_max_length_on_error=0 -p 54729" -w start
if [ "$1" = init ]; then trap stop EXIT; node scripts/experience.ts "$root" init; exit; fi
nohup node scripts/experience.ts "$root" "$1" >"$root/service.log" 2>&1 </dev/null &
pid=$!
echo "$pid" >"$root/server.pid"
sleep 2
if ! kill -0 "$pid" 2>/dev/null; then echo '体验服务启动失败'; stop; exit 1; fi
echo '本机模拟服务已启动。请勿输入真实支付信息。'
