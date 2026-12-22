#!/usr/bin/env bash
# ตั้งค่า GitHub Pages ของ CWK Activity Check-in ด้วยคำสั่งเดียวบน Cloud Shell
#   bash <(curl -fsSL https://raw.githubusercontent.com/cnbkruchin/CWK-Activity-Check-in/main/scripts/pages-setup.sh)
# 1) อ่านค่า Firebase ของเว็บ (จากไฟล์ที่ตัวติดตั้งสร้างไว้ หรือจาก Firebase CLI)
# 2) ตั้ง Repository variables VITE_FIREBASE_* บน GitHub (ต้องเข้าสู่ระบบ GitHub ด้วยบัญชีเจ้าของ repo)
# 3) เพิ่มโดเมน GitHub Pages ใน Firebase Authentication → Authorized domains
# 4) สั่ง build และ deploy GitHub Pages
# ค่าเหล่านี้เป็นค่าสาธารณะของเว็บแอป (ไม่ใช่รหัสลับ) จึงเก็บเป็น Variables
set -uo pipefail
REPO="cnbkruchin/CWK-Activity-Check-in"
PAGES_DOMAIN="cnbkruchin.github.io"
ENV_FILE="${CWK_DIR:-$HOME/CWK-Activity-Check-in}/web/.env.production.local"
NAMES="VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN VITE_FIREBASE_PROJECT_ID VITE_FIREBASE_STORAGE_BUCKET VITE_FIREBASE_MESSAGING_SENDER_ID VITE_FIREBASE_APP_ID VITE_FIREBASE_DATABASE_URL"
OPTIONAL="VITE_RECAPTCHA_ENTERPRISE_KEY VITE_FCM_VAPID_KEY"
declare -A V

echo "== 1/4 อ่านค่า Firebase =="
if [ -f "$ENV_FILE" ]; then
  while IFS= read -r line; do
    V[${line%%=*}]="${line#*=}"
  done < <(grep -E '^VITE_[A-Z_]+=' "$ENV_FILE" | tr -d '\r')
  echo "อ่านจาก $ENV_FILE"
else
  P=$(gcloud config get-value project 2>/dev/null)
  if [ -z "$P" ]; then echo "ไม่พบโปรเจกต์ (รัน: gcloud config set project <project-id>)"; exit 1; fi
  echo "ไม่พบ $ENV_FILE → ดึงจาก Firebase โปรเจกต์ $P"
  APP=$(firebase apps:list WEB --project "$P" --json 2>/dev/null | jq -r '.result[0].appId // empty')
  if [ -z "$APP" ]; then echo "โปรเจกต์นี้ยังไม่มีเว็บแอป กรุณารันคำสั่งติดตั้งก่อน"; exit 1; fi
  CFG=$(firebase apps:sdkconfig WEB "$APP" --project "$P" --json 2>/dev/null | jq -c '.result.sdkConfig // (.result.fileContents | fromjson)')
  V[VITE_FIREBASE_API_KEY]=$(jq -r '.apiKey // empty' <<<"$CFG")
  V[VITE_FIREBASE_PROJECT_ID]=$(jq -r '.projectId // empty' <<<"$CFG")
  V[VITE_FIREBASE_STORAGE_BUCKET]=$(jq -r '.storageBucket // empty' <<<"$CFG")
  V[VITE_FIREBASE_MESSAGING_SENDER_ID]=$(jq -r '.messagingSenderId // empty' <<<"$CFG")
  V[VITE_FIREBASE_APP_ID]=$(jq -r '.appId // empty' <<<"$CFG")
  V[VITE_FIREBASE_DATABASE_URL]=$(jq -r --arg p "$P" '.databaseURL // ("https://" + $p + "-default-rtdb.asia-southeast1.firebasedatabase.app")' <<<"$CFG")
fi
P="${V[VITE_FIREBASE_PROJECT_ID]:-}"
# GitHub Pages ต้องใช้โดเมน firebaseapp.com สำหรับ Google Sign-In
[ -n "$P" ] && V[VITE_FIREBASE_AUTH_DOMAIN]="$P.firebaseapp.com"
missing=""
for k in $NAMES; do
  printf '  %-36s %s\n' "$k" "${V[$k]:-(ว่าง)}"
  [ -z "${V[$k]:-}" ] && missing="$missing $k"
done
if [ -n "$missing" ]; then echo "ยังขาดค่า:$missing — กรุณารันคำสั่งติดตั้งให้สำเร็จก่อน"; exit 1; fi

echo "== 2/4 เข้าสู่ระบบ GitHub =="
if ! command -v gh >/dev/null 2>&1; then
  echo "ติดตั้ง GitHub CLI…"
  { sudo apt-get update -qq && sudo apt-get install -y -qq gh; } >/dev/null 2>&1 || true
fi
if ! command -v gh >/dev/null 2>&1; then
  echo "ติดตั้ง GitHub CLI ไม่ได้ — นำค่าด้านบนไปกรอกเองที่ https://github.com/$REPO/settings/variables/actions"
  exit 1
fi
if ! gh auth status -h github.com >/dev/null 2>&1; then
  echo "จะแสดงรหัส 8 ตัว → เปิด https://github.com/login/device ใส่รหัส แล้วกด Authorize (ใช้บัญชีเจ้าของ repo)"
  gh auth login -h github.com -p https -w || { echo "เข้าสู่ระบบ GitHub ไม่สำเร็จ"; exit 1; }
fi

echo "== 3/4 ตั้ง Repository variables =="
# ใช้ gh api (รองรับ GitHub CLI ทุกเวอร์ชัน) — แก้ตัวแปรเดิมก่อน ถ้ายังไม่มีจึงสร้างใหม่
set_var() {
  gh api -X PATCH "repos/$REPO/actions/variables/$1" -f name="$1" -f value="$2" >/dev/null 2>&1 ||
    gh api -X POST "repos/$REPO/actions/variables" -f name="$1" -f value="$2" >/dev/null 2>&1
}
fail=0
for k in $NAMES $OPTIONAL; do
  v="${V[$k]:-}"
  [ -z "$v" ] && continue
  if set_var "$k" "$v"; then echo "  ✔ $k"; else echo "  ✘ $k"; fail=1; fi
done
[ "$fail" = 1 ] && { echo "ตั้งค่าบางตัวไม่สำเร็จ (บัญชีต้องเป็นเจ้าของ/ผู้ดูแล repo)"; exit 1; }

echo "== 4/4 เพิ่ม $PAGES_DOMAIN ใน Firebase Authentication และเริ่ม build =="
TOKEN=$(gcloud auth print-access-token 2>/dev/null)
API="https://identitytoolkit.googleapis.com/admin/v2/projects/$P/config"
CUR=$(curl -s -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $P" "$API")
if jq -e '.authorizedDomains | type == "array"' >/dev/null 2>&1 <<<"$CUR"; then
  if jq -e --arg d "$PAGES_DOMAIN" '.authorizedDomains | index($d)' >/dev/null <<<"$CUR"; then
    echo "  ✔ มี $PAGES_DOMAIN อยู่แล้ว"
  else
    BODY=$(jq -c --arg d "$PAGES_DOMAIN" '{authorizedDomains: (.authorizedDomains + [$d])}' <<<"$CUR")
    if curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $P" -H "Content-Type: application/json" \
        "$API?updateMask=authorizedDomains" -d "$BODY" | jq -e '.authorizedDomains' >/dev/null; then
      echo "  ✔ เพิ่ม $PAGES_DOMAIN แล้ว"
    else
      echo "  ! เพิ่มอัตโนมัติไม่ได้ — เพิ่มเองที่ Firebase Console → Authentication → Settings → Authorized domains"
    fi
  fi
else
  echo "  ! อ่านค่า Authentication ไม่ได้ — เพิ่ม $PAGES_DOMAIN เองที่ Firebase Console → Authentication → Settings → Authorized domains"
fi
if gh api -X POST "repos/$REPO/actions/workflows/deploy-pages.yml/dispatches" -f ref=main >/dev/null 2>&1; then
  echo "  ✔ เริ่ม build GitHub Pages แล้ว ดูผลที่ https://github.com/$REPO/actions"
else
  echo "  ! เริ่ม build ไม่ได้ — กด Re-run all jobs เองที่ https://github.com/$REPO/actions"
fi
echo "เสร็จแล้ว ✔ เว็บจะอยู่ที่ https://$PAGES_DOMAIN/CWK-Activity-Check-in/ ภายในไม่กี่นาที"
