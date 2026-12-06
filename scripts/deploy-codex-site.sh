#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "=== [1/3] Checking Codex CLI authentication ==="
if ! codex login status >/dev/null 2>&1; then
  if [[ -n "${CODEX_ACCESS_TOKEN:-}" ]]; then
    echo "Signing in to Codex CLI via CODEX_ACCESS_TOKEN..."
    printenv CODEX_ACCESS_TOKEN | codex login --with-access-token
  elif [[ -n "${OPENAI_API_KEY:-}" ]]; then
    echo "Signing in to Codex CLI via OPENAI_API_KEY..."
    printenv OPENAI_API_KEY | codex login --with-api-key
  else
    echo "Codex CLI is not logged in yet."
    echo "Provide CODEX_ACCESS_TOKEN / OPENAI_API_KEY or run: codex login --device-auth"
    exit 1
  fi
fi

echo "=== [2/3] Running tests & building production site bundles ==="
npm test -- --run
npm run build
node scripts/bundle-single.mjs

echo "=== [3/3] Syncing & deploying with Codex Sol 6.2 High (gpt-6.2-sol) ==="
codex exec \
  -m gpt-6.2-sol \
  -c model_reasoning_effort="high" \
  "请读取 AGENTS.md 与 CODEX_SITES_DEPLOY.md，审查并同步当前《杀戮小队：战棋对弈 (Kill Team: Chibi Ops)》全部最新代码与 ./dist 生产构建产物；如当前环境已启用 @Sites 工具，请直接使用 Sites 功能将其部署为公开可访问的独立网页应用（含 /api/rooms/:code 轻量房间状态接口），并输出可分享给外部玩家访问的站点 URL。"
