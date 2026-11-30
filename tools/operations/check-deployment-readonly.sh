#!/usr/bin/env bash
# Read-only verification of the protocol regression fixed by PR #39.
set -euo pipefail
state=$(systemctl is-active campus-backend.service)
http=$(curl -s -o /dev/null -m 10 -w '%{http_code}' http://127.0.0.1/)
# Only the server-local loopback certificate hostname mismatch is bypassed here.
# Public TLS verification is performed without bypass by verify-public-operation.mjs.
https=$(curl -sk -o /dev/null -m 10 -w '%{http_code}' https://127.0.0.1/)
digest=$(sha256sum /srv/campus/server/dist/index.mjs | cut -d ' ' -f 1)
test "$state" = active
test "$http" = 301
test "$https" = 200
printf '{"capturedAt":"%s","test":"TC-DEPLOY-PROTOCOL","service":"%s","backendSha256":"%s","oldHttpStatus":%s,"fixedHttpsStatus":%s,"oldRulePass":false,"fixedRulePass":true}\n' \
  "$(date --iso-8601=seconds)" "$state" "$digest" "$http" "$https"
