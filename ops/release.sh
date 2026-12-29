#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
. ops/guard.sh
[ "${PORT_REVIEW:-}" = dedicated ] || exit 13
[ "$SITE_HOST" != "$ADMIN_HOST" ] || exit 14
[ -s "$cfg/edge/access" ] || exit 15
grep -Eq '^[[:space:]]*basic_auth[[:space:]]*\{' "$cfg/edge/access" || exit 16
exec 9>"$state/release.lock"
flock -n 9
previous=
if [ -s "$state/current" ];then previous=$(cat "$state/current");fi
case "${1:-}" in
 deploy)
   git diff --quiet HEAD
   test -z "$(git ls-files --others --exclude-standard -- src pages scripts)"
   REVISION=$(git rev-parse --verify HEAD)
   if [ -z "$previous" ]; then sh ops/preflight.sh; fi
   case "$(uname -m)" in x86_64) arch=amd64;; aarch64|arm64) arch=arm64;; *) exit 19;; esac
   set -- "$1" --platform "linux/$arch"
   for key in MODE PRICE_FEN RENEWAL_FEN COMPANY CONTACT FILING COPY_APPROVED RELEASE_VERSION RELEASE_DATE RELEASE_SIZE RELEASE_OS RELEASE_SHA256; do
    set -- "$@" --build-arg "$key"
   done
   cmd=$1; shift
   docker build "$@" -t "moneyagent-site:$REVISION" .
   set -- "$cmd"
   test "$(docker image inspect --format '{{.Architecture}}' moneyagent-site:"$REVISION")" = "$arch"
   ;;
 rollback) REVISION=$(cat "$state/previous")
   ;;
 *) exit 2;;
esac
echo "$REVISION"|grep -Eq '^[0-9a-f]{40}$'
export REVISION
docker compose config -q
docker compose up -d --wait postgres
if [ "$1" = deploy ];then
 docker compose exec -T postgres sh /opt/migrate.sh
fi
docker compose up -d --no-build --wait
if [ -n "$previous" ] && [ "$previous" != "$REVISION" ];then
 printf '%s\n' "$previous" > "$state/previous.tmp"
 mv "$state/previous.tmp" "$state/previous"
fi
printf '%s\n' "$REVISION" > "$state/current.tmp"
mv "$state/current.tmp" "$state/current"
