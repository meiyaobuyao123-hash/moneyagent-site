#!/bin/sh
# 只读，不访问任何远端地址。
set -eu
uname -sm
. /etc/os-release
printf '系统 %s\n' "$PRETTY_NAME"
free -m
df -h /
for bin in docker flock ss age openssl; do command -v "$bin" || exit 10; done
docker compose version
docker ps --format '{{.Names}} {{.Ports}}'
ports=$(ss -H -lnt '( sport = :80 or sport = :443 )')
udp=$(ss -H -lnu 'sport = :443')
if [ -n "$ports$udp" ]; then printf '占用，停止首次部署\n%s\n%s\n' "$ports" "$udp"; exit 13; fi
usage=$(df -P "/srv/moneyagent-${MODE:-staging}" | awk 'END{sub(/%/,"",$5); print $5}')
[ "$usage" -le 80 ] || exit 18
