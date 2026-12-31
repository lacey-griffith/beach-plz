#!/usr/bin/env bash
# Runs a browser test in the Playwright image: Chromium, and WebKit, which is
# the engine inside Safari. Usage: browser.sh <test.mjs> [args]
set -e; cd "$(dirname "$0")"
V=$(node -p "require('$(npm root -g)/playwright/package.json').version" 2>/dev/null || echo 1.63.0)
docker run --rm --network host --ipc host -v "$(dirname "$(readlink -f "$(npm root -g)/playwright")"):/pw/node_modules:ro" -v "$PWD:/t:ro" -v "${SHOTS:-/tmp/shots}:/shots" -v "$(cd ../.. && pwd):/site:ro" -e NODE_PATH=/pw/node_modules -e COPY -e ENGINE -w /t "mcr.microsoft.com/playwright:v$V-noble" node "$@"
