#!/usr/bin/env bash
set -euo pipefail

version=2.6.4
sha256=df2551f1e95cb7f2a2582643303693faf09d0cda16689d5f9f7b1ff380bdd170
archive="$RUNNER_TEMP/opencode.tar.gz"
dir="$RUNNER_TOOL_CACHE/opencode/$version"
curl --fail --silent --show-error --location --max-time 90 \
  --output "$archive" \
  "https://github.com/anomalyco/opencode/releases/download/v${version}/opencode-linux-x64.tar.gz"
echo "${sha256}  ${archive}" | sha256sum --check -
mkdir -p "$dir"
tar --extract --gzip --file "$archive" --directory "$dir"
echo "$dir" >> "$GITHUB_PATH"
echo "OPENCODE_VERSION=$version" >> "$GITHUB_ENV"
