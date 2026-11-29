#!/usr/bin/env bash
# Copies T3's client contracts from a local t3code checkout at a given tag:
#   vendor/contracts  <- packages/contracts/src
#   vendor/client     <- the thread stream reducer chain (pure files), imports rewritten
# Match the tag to the server's version (GET /.well-known/t3/environment -> serverVersion).
# Usage: scripts/sync-contracts.sh v0.1.12-nightly.20261122.5085 [path-to-t3code]
set -euo pipefail
tag="${1:?tag required, e.g. v0.1.12-nightly.20261122.5085}"
repo="${2:-$HOME/code/t3code}"
root="$(cd "$(dirname "$0")/.." && pwd)"
contracts="$root/vendor/contracts"
client="$root/vendor/client"

git -C "$repo" fetch --tags --quiet origin || true

rm -rf "$contracts" && mkdir -p "$contracts"
git -C "$repo" archive "$tag" packages/contracts/src | tar -x -C "$contracts" --strip-components=3
find "$contracts" -name '*.test.ts' -delete
printf '{ "type": "module" }\n' > "$contracts/package.json"
echo "$tag" > "$contracts/VERSION"

# Reducer chain. threadPullRequests.ts is a hand-written shim kept across syncs.
files=(
  packages/client-runtime/src/state/threadStream.ts
  packages/client-runtime/src/state/orchestrationV2Projection.ts
  packages/client-runtime/src/state/threadHistoryMerge.ts
  packages/shared/src/orchestrationV2BoundedSnapshot.ts
  packages/shared/src/orchestrationV2DedupedBodies.ts
  packages/shared/src/orchestrationV2Timeline.ts
)
mkdir -p "$client"
find "$client" -name '*.ts' ! -name 'threadPullRequests.ts' -delete
for f in "${files[@]}"; do
  git -C "$repo" show "$tag:$f" | sed -E \
    -e 's#"@t3tools/contracts"#"../contracts/index.ts"#' \
    -e 's#"@t3tools/shared/([A-Za-z0-9]+)"#"./\1.ts"#' \
    -e 's#"\.\./threadPullRequests\.ts"#"./threadPullRequests.ts"#' \
    > "$client/$(basename "$f")"
done
printf '{ "type": "module" }\n' > "$client/package.json"
echo "$tag" > "$client/VERSION"

# The vendored schemas must run on the same effect version as the server.
want_effect="$(git -C "$repo" show "$tag:pnpm-workspace.yaml" | sed -nE 's/^  effect: ([0-9][^ ]*)$/\1/p' | head -1)"
have_effect="$(node -p "require('$root/package.json').dependencies.effect")"
if [ -n "$want_effect" ] && [ "$want_effect" != "$have_effect" ]; then
  echo "warning: server uses effect $want_effect, package.json has $have_effect. Run: pnpm add effect@$want_effect" >&2
fi

# Fail loudly if the chain grew an import we don't vendor.
if rg -n 'from "@t3tools/' "$client"; then
  echo "error: vendor/client has unvendored @t3tools imports (see above)" >&2
  exit 1
fi
echo "synced contracts and client reducer @ $tag"
