#!/usr/bin/env bash
# Renderzy REST API v1 curl examples
# Docs: https://renderzy.com/docs/

set -euo pipefail

# 1. Public live pricing JSON (no auth required)
curl -sS "https://renderzy.com/api/pricing" | head -c 500
echo ""

# 2. Submit a MiniMax H3 5s text-to-video job (requires RENDERZY_API_KEY)
if [[ -n "${RENDERZY_API_KEY:-}" ]]; then
  curl -sS -X POST "https://renderzy.com/api/v1/generate" \
    -H "Authorization: Bearer ${RENDERZY_API_KEY}" \
    -H "Content-Type: application/json" \
    -d '{"modelSlug":"minimax-h3","prompt":"Cinematic aerial sunset over misty mountains, 4k film grain"}'
  echo ""
fi
