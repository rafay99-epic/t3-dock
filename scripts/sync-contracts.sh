#!/usr/bin/env bash
# Copies @t3tools/contracts from a local t3code checkout at a given tag into vendor/contracts.
# Match the tag to the server's version (GET /.well-known/t3/environment -> serverVersion).
# Usage: scripts/sync-contracts.sh v0.1.12-nightly.20261122.5085 [path-to-t3code]
set -euo pipefail
tag="${1:?tag required, e.g. v0.1.12-nightly.20261122.5085}"
repo="${2:-$HOME/code/t3code}"
out="$(cd "$(dirname "$0")/.." && pwd)/vendor/contracts"
git -C "$repo" fetch --tags --quiet origin || true
rm -rf "$out" && mkdir -p "$out"
git -C "$repo" archive "$tag" packages/contracts/src | tar -x -C "$out" --strip-components=3
find "$out" -name '*.test.ts' -delete
echo "$tag" > "$out/VERSION"
echo "synced contracts @ $tag -> $out"
