#!/bin/sh
set -eu
npm run typecheck
npm run build
status=0
for run in 'npm test' 'node scripts/keyboard.mjs' 'node scripts/manual-ui.mjs' 'node scripts/verify-ui.mjs' 'node scripts/verify-failures.mjs'; do
 echo "RUN $run"
 $run || status=1
done
exit "$status"
