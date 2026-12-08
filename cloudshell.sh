#!/usr/bin/env bash
# ติดตั้ง/อัปเดตระบบ CWK Activity Check-in บน Google Cloud Shell ด้วยคำสั่งเดียว
#
#   bash <(curl -fsSL https://raw.githubusercontent.com/cnbkruchin/CWK-Activity-Check-in/main/cloudshell.sh)
#
# ทำให้ทั้งหมด: ดึงโค้ดล่าสุด → หาโปรเจกต์ Firebase ที่สร้างไว้แล้ว → ตั้งค่าบริการที่ยังไม่มี → deploy
# ส่งตัวเลือกต่อให้ตัวติดตั้งได้ เช่น  bash <(curl …) --project my-project-id
# ตัวแปรที่ตั้งได้: CWK_BRANCH (ค่าเริ่มต้น main), CWK_DIR, GITHUB_TOKEN (กรณี repository เป็น Private)
set -euo pipefail

REPO="${CWK_REPO:-cnbkruchin/CWK-Activity-Check-in}"
BRANCH="${CWK_BRANCH:-main}"
DIR="${CWK_DIR:-$HOME/CWK-Activity-Check-in}"
TOKEN="${GITHUB_TOKEN:-${GH_TOKEN:-}}"
URL="${CWK_GIT_URL:-https://github.com/$REPO.git}"

say() { printf '\n\033[1;35m%s\033[0m\n' "$*"; }

git_auth=()
if [ -n "$TOKEN" ]; then
  # ส่ง token เฉพาะคำสั่งนี้ ไม่บันทึกลงในไฟล์ตั้งค่าของ git
  basic="$(printf 'x-access-token:%s' "$TOKEN" | base64 | tr -d '\n')"
  git_auth=(-c "http.https://github.com/.extraheader=AUTHORIZATION: basic $basic")
fi

say "① ดึงโค้ดระบบ ($REPO@$BRANCH)"
if [ -d "$DIR/.git" ]; then
  git ${git_auth[@]+"${git_auth[@]}"} -C "$DIR" fetch --depth 1 origin "$BRANCH"
  # ไฟล์ค่าที่ตัวติดตั้งสร้าง (.env, firebase.install.json) อยู่ใน .gitignore จึงไม่ถูกลบ
  git -C "$DIR" checkout --force -B "$BRANCH" FETCH_HEAD
else
  if ! git ${git_auth[@]+"${git_auth[@]}"} clone --depth 1 --branch "$BRANCH" "$URL" "$DIR"; then
    echo
    echo "ดึงโค้ดไม่สำเร็จ ถ้า repository เป็น Private ให้สร้าง GitHub token (สิทธิ์ Contents: Read) แล้วรัน:"
    echo "  export GITHUB_TOKEN=<token>"
    echo "  bash <(curl -fsSL -H \"Authorization: Bearer \$GITHUB_TOKEN\" https://raw.githubusercontent.com/$REPO/$BRANCH/cloudshell.sh)"
    exit 1
  fi
fi

say "② ติดตั้งและ deploy (ไม่ต้องตอบคำถาม ประมาณ 15–20 นาที)"
cd "$DIR"
exec bash install.sh --auto "$@"
