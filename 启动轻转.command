#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fileconvert_node_supported() {
  "$1" -e 'const [v,minor]=process.versions.node.split(".").map(Number); process.exit(v>22||v===22&&minor>=13 ? 0 : 1)' >/dev/null 2>&1
}
if ! fileconvert_node_supported node; then
  for nodebin in "$HOME"/.nvm/versions/node/v*/bin/node(NOn); do
    if fileconvert_node_supported "$nodebin"; then
      export PATH="$(dirname "$nodebin"):$PATH"
      break
    fi
  done
fi
if ! fileconvert_node_supported node; then
  echo "Install Node.js 22.13 or later with brew install node."
  echo "请先安装 Node.js 22.13 或更新版本（brew install node）。"
  exit 1
fi
if ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then
  echo "Install FFmpeg with brew install ffmpeg."
  echo "请先安装 FFmpeg（brew install ffmpeg）。"
  exit 1
fi
if [[ ! -f node_modules/esbuild/package.json || ! -f node_modules/sharp/package.json ]]; then
  echo "Installing dependencies for the first run…"
  echo "首次运行，正在准备本地依赖…"
  npm ci --no-fund --no-audit
fi
if [[ "${QZ_NO_OPEN:-0}" = 1 ]]; then
  exec node server.mjs
fi
exec node server.mjs --open
