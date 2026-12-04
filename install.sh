#!/usr/bin/env bash
# ติดตั้งระบบ CWK Activity Check-in ด้วยคำสั่งเดียว (ใช้บน Google Cloud Shell หรือ macOS/Linux)
#   ./install.sh                 ถามทีละข้อ
#   ./install.sh --help          ดูตัวเลือก
set -euo pipefail
cd "$(dirname "$0")"

node_ok() {
  command -v node >/dev/null 2>&1 && node -e '
    const [a, b] = process.versions.node.split(".").map(Number);
    process.exit(a > 22 || (a === 22 && b >= 12) || (a === 20 && b >= 19) ? 0 : 1);'
}

if ! node_ok; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    echo "กำลังเปลี่ยนไปใช้ Node.js 22…"
    # shellcheck disable=SC1091
    . "$NVM_DIR/nvm.sh"
    nvm install 22 >/dev/null
    nvm use 22 >/dev/null
  else
    echo "ต้องติดตั้ง Node.js 22 ก่อน: https://nodejs.org/"
    exit 1
  fi
fi

exec node scripts/install.mjs "$@"
