#!/bin/sh
case "${MODE:-staging}" in staging|production) ;; *) exit 12;; esac
export MODE=${MODE:-staging}
state=/srv/moneyagent-$MODE
cfg=/etc/moneyagent-$MODE
[ "${APPROVED_STAGING_HOST:-}" = "$(hostname)" ] && [ -d "$state" ] || exit 12
[ -z "${MERCHANT_ID:-}" ] || { echo '商户通道尚未上线。' >&2; exit 17; }
[ "$MODE" != production ] || { [ "${DELIVERY:-}" = live ] && [ "${COPY_APPROVED:-}" = yes ] && [ -s "$cfg/app/smtp" ]; } || exit 17
if [ "$MODE" = production ]; then export CADDY_RULES=./ops/production.Caddyfile; fi
