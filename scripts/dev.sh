#!/usr/bin/env bash
set -euo pipefail

echo "Starting TF2 Jump SyncView dev servers..."
cargo run -p syncview-server -- --no-open &
RUST_PID=$!
trap 'kill $RUST_PID 2>/dev/null || true' EXIT

npm --prefix web run dev
