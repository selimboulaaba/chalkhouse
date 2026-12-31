#!/usr/bin/env sh
# Rebuilds the shared physics/rules crate for the browser.
set -e
cd "$(dirname "$0")"
wasm-pack build crates/pool-core --release --target web --out-dir ../../web/src/game/wasm --out-name pool_core -- --features wasm
rm -f web/src/game/wasm/.gitignore
mkdir -p web/public/wasm
cp web/src/game/wasm/pool_core_bg.wasm web/public/wasm/
