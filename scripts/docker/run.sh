#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
usage(){ echo "Usage: $0 WORKTREE EXPECTED_HEAD_TREE_SHA256 OUTPUT_DIRECTORY [focused|full|matrix|browser CHECK...]" >&2; exit 2; }
[[ $# -ge 3 ]] || usage
worktree="$(cd "$1" && pwd)"; expected="$2"; output="$3"; shift 3
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || usage
actual="$(git -C "$worktree" rev-parse 'HEAD^{tree}')"
[[ "$actual" == "$expected" ]] || { echo "Tree mismatch: $actual != $expected" >&2; exit 1; }
git -C "$worktree" diff --quiet HEAD -- || { echo "Commit local tracked edits before testing an exact snapshot" >&2; exit 1; }
command -v docker >/dev/null || { echo "Docker CLI unavailable; no image built or test run" >&2; exit 127; }
docker info >/dev/null || { echo "Docker daemon unavailable" >&2; exit 1; }
mkdir -p "$output"; output="$(cd "$output" && pwd)"
scratch="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/context/vendor"
git -C "$worktree" archive --format=tar HEAD > "$scratch/source.tar"
for f in package.json package-lock.json scripts/fidelity-requirements.txt; do
  git -C "$worktree" show "HEAD:$f" > "$scratch/context/${f##*/}"
done
git -C "$worktree" archive --format=tar HEAD vendor | tar -xf - -C "$scratch/context"
cp "$here"/{Dockerfile,entrypoint.sh,docx-native.sh} "$scratch/context/"
# Build only from committed dependency inputs + harness, not the entire repository.
# Cache Docker layers keyed by exact manifests; npm never substitutes versions.
platform="${DOCKER_PLATFORM:-linux/amd64}"
docker build --platform "$platform" \
  --build-arg "NODE_IMAGE=${NODE_IMAGE:-node:24-bookworm-slim}" \
  --build-arg "OS_IMAGE=${OS_IMAGE:-debian:trixie}" \
  --tag "resume-ai-local:${actual:0:16}" "$scratch/context"
if [[ $# == 0 ]]; then set -- focused; fi
printf '%s\n' "$actual" > "$output/source-tree.txt"
docker image inspect "resume-ai-local:${actual:0:16}" --format '{{.Id}}' > "$output/image-id.txt"
docker run --platform "$platform" --rm --init --network none --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --shm-size 1g \
  --mount "type=bind,source=$scratch/source.tar,target=/input/source.tar,readonly" \
  --mount "type=bind,source=$output,target=/results" \
  "resume-ai-local:${actual:0:16}" "$@" 2>&1 | tee "$output/test.log"
