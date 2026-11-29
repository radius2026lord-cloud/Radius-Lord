#!/usr/bin/env bash
set -euo pipefail
: "${RADIUS_RELEASE_MANIFEST:?Missing release manifest}"
: "${RADIUS_RELEASE_RESULT:?Missing migration result path}"
cd -- "$(dirname -- "$RADIUS_RELEASE_MANIFEST")/src/app/backend"
exec node dist/scripts/migrate-tenant-schemas.js
