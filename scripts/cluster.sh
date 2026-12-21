#!/bin/sh
set -eu
: "${REDIS_URL:?Start a local Redis instance and export REDIS_URL}"
export HOST=127.0.0.1
export DB_PATH=$(mktemp -d)/cluster.sqlite
PORT=3411 node src/server.js &
primary=$!
trap 'kill "$primary" ${secondary:-} 2>/dev/null || true' EXIT
sleep 1
HUB_ONLY=1 PORT=3412 node src/server.js &
secondary=$!
sleep 1
node scripts/load.js http://127.0.0.1:3411,http://127.0.0.1:3412
