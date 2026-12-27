# โฮสต์เว็บแอปบน GitHub Pages

> วิธีที่ง่ายที่สุดคือใช้ Firebase Hosting ผ่าน [ติดตั้งแบบง่าย](00-ติดตั้งแบบง่าย.md) (คำสั่งเดียว) คู่มือนี้สำหรับกรณีที่ต้องการให้หน้าเว็บอยู่บน GitHub Pages โดยเฉพาะ ซึ่งมีขั้นตอนเพิ่มประมาณ 6 ขั้น

ใช้ GitHub Pages โฮสต์ **หน้าเว็บ (PWA)** แทน Firebase Hosting ส่วน **backend ยังอยู่บน Firebase** ทั้งหมด (Cloud Functions, Firestore, Realtime Database, Storage, Authentication, App Check, Cloud Messaging) จึงยังต้องทำขั้นที่ 2–6 ของ [คู่มือติดตั้ง](01-คู่มือติดตั้ง.md) ให้ครบ

```
ผู้ใช้ ──► https://cnbkruchin.github.io/CWK-Activity-Check-in/   (GitHub Pages: ไฟล์ PWA)
              │
              └──► Firebase (asia-southeast1): Functions · Firestore · RTDB · Storage · Auth
```

เมื่อติดตั้ง workflow แล้ว ทุกครั้งที่ push ขึ้น branch `main` GitHub Actions จะ lint, typecheck, รัน unit test, build PWA แล้ว deploy ให้อัตโนมัติ (ต้นแบบอยู่ที่ [deploy/github-pages-workflow.yml](../deploy/github-pages-workflow.yml))

---

## 0. เงื่อนไขของ GitHub Pages

| สถานะ repository | ใช้ GitHub Pages ได้หรือไม่ |
| --- | --- |
| Public | ได้ ฟรี |
| Private + บัญชี GitHub Free | **ไม่ได้** ต้องเปลี่ยน repo เป็น Public หรืออัปเกรดแพ็กเกจ |
| Private + GitHub Pro / Team / Enterprise | ได้ (เว็บที่เผยแพร่ยังเปิดได้ทุกคนบนอินเทอร์เน็ต ซึ่งระบบนี้ต้องการอยู่แล้ว) |

ถ้าเลือกเปลี่ยนเป็น Public: โค้ดใน repo **ไม่มีความลับ** (secret อยู่ใน Secret Manager, ค่าของโปรเจกต์จริงอยู่ใน Repository variables และไฟล์ `.env` บนเครื่องที่ถูก `.gitignore` ไว้) แต่ให้ตรวจประวัติ commit อีกครั้งว่าไม่เคย commit ไฟล์ `.env.production.local`, `functions/.env.<project-id>` หรือ `.secret.local`

---

## 1. เปิด GitHub Pages และติดตั้ง workflow

1. GitHub → repository → **Settings → Pages**
2. **Build and deployment → Source**: เลือก **GitHub Actions**
3. ติดตั้งไฟล์ workflow ที่ `.github/workflows/deploy-pages.yml` (ไฟล์ในโฟลเดอร์นี้ต้องเพิ่มด้วยบัญชี GitHub ของคุณเอง) เลือกวิธีใดวิธีหนึ่ง
   - **บนเว็บ GitHub**: เปิดไฟล์ [deploy/github-pages-workflow.yml](../deploy/github-pages-workflow.yml) → คัดลอกเนื้อหา → กลับไปหน้า repo → **Add file → Create new file** → ตั้งชื่อ `.github/workflows/deploy-pages.yml` → วางเนื้อหา → **Commit changes** เข้า `main`
   - **บนเครื่อง**:

     ```bash
     mkdir -p .github/workflows
     cp deploy/github-pages-workflow.yml .github/workflows/deploy-pages.yml
     git add .github/workflows/deploy-pages.yml
     git commit -m "Add GitHub Pages deploy workflow"
     git push
     ```

## 2. ตั้ง Repository variables (ค่า Firebase ของเว็บ)

### วิธีง่าย: คำสั่งเดียวบน Cloud Shell (แนะนำ)

หลังรันคำสั่งติดตั้งบน Cloud Shell แล้ว (ตัวติดตั้งเก็บค่า Firebase ของเว็บไว้ให้) วางคำสั่งนี้ใน Cloud Shell ของโปรเจกต์เดิม:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/cnbkruchin/CWK-Activity-Check-in/main/scripts/pages-setup.sh)
```

สคริปต์จะ (1) อ่านค่า Firebase ของเว็บ (2) ให้เข้าสู่ระบบ GitHub ครั้งเดียว — แสดงรหัส 8 ตัว ให้เปิด <https://github.com/login/device> ใส่รหัสแล้วกด **Authorize** ด้วยบัญชีเจ้าของ repo (3) ตั้ง Variables ทั้งหมดในตารางด้านล่าง (`VITE_FIREBASE_AUTH_DOMAIN` = `<project-id>.firebaseapp.com`) (4) เพิ่ม `cnbkruchin.github.io` ใน Firebase Authentication → Authorized domains และสั่ง build/deploy GitHub Pages ใหม่

### ตั้งเองทีละตัว

GitHub → **Settings → Secrets and variables → Actions → แท็บ Variables → New repository variable** (ต้องเป็นแท็บ **Variables** ส่วน **Repository variables** ไม่ใช่ Secrets หรือ Environment variables)

| ชื่อ | ค่า | จำเป็น |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | จาก Firebase Console → Project settings → Your apps (Web) | ✅ |
| `VITE_FIREBASE_AUTH_DOMAIN` | **`<project-id>.firebaseapp.com`** (ห้ามใช้ github.io ดูหัวข้อ 4) | ✅ |
| `VITE_FIREBASE_PROJECT_ID` | Project ID | ✅ |
| `VITE_FIREBASE_STORAGE_BUCKET` | เช่น `<project-id>.firebasestorage.app` | ✅ |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | | ✅ |
| `VITE_FIREBASE_APP_ID` | | ✅ |
| `VITE_FIREBASE_DATABASE_URL` | เช่น `https://<project-id>-default-rtdb.asia-southeast1.firebasedatabase.app` | ✅ |
| `VITE_RECAPTCHA_ENTERPRISE_KEY` | site key ของ App Check | แนะนำ (จำเป็นถ้าบังคับ App Check) |
| `VITE_FCM_VAPID_KEY` | Web Push key pair | แนะนำ (สำหรับการแจ้งเตือน) |
| `PAGES_BASE_PATH` | เว้นไว้ = `/<ชื่อ repo>/` · ตั้งเป็น `/` เมื่อใช้โดเมนของโรงเรียน | ไม่บังคับ |

> ค่าเหล่านี้เป็นค่าสาธารณะ (จะอยู่ในไฟล์ JavaScript ที่เบราว์เซอร์โหลดอยู่แล้ว) จึงเก็บเป็น *Variables* ไม่ใช่ *Secrets* ความปลอดภัยของข้อมูลมาจาก Security Rules, App Check และ Cloud Functions

ตั้งผ่านคำสั่งก็ได้ (ต้องติดตั้ง GitHub CLI และ `gh auth login`):

```bash
gh variable set VITE_FIREBASE_API_KEY --body "..." --repo cnbkruchin/CWK-Activity-Check-in
# ทำซ้ำกับตัวแปรอื่นในตาราง
```

## 3. ตั้งค่าฝั่ง Firebase ให้รู้จักโดเมน GitHub Pages

1. **Authentication → Settings → Authorized domains → Add domain**: `cnbkruchin.github.io`
2. **reCAPTCHA Enterprise** (คีย์ของ App Check): <https://console.cloud.google.com/security/recaptcha> → เลือกคีย์ → **Edit** → Domains เพิ่ม `cnbkruchin.github.io`
3. **Cloud Functions**: แก้ `functions/.env.<project-id>` ให้ `APP_URL` เป็นที่อยู่ของ GitHub Pages (ใช้สร้างลิงก์ใน QR หมุน และลิงก์ในการแจ้งเตือน)

   ```dotenv
   APP_URL=https://cnbkruchin.github.io/CWK-Activity-Check-in
   BOOTSTRAP_ADMIN_EMAIL=<Gmail ของผู้ดูแลระบบคนแรก>
   ENFORCE_APP_CHECK=true
   ```

4. Deploy เฉพาะ backend (ไม่ต้องใช้ Firebase Hosting):

   ```bash
   npm run deploy:backend      # = firebase deploy --only functions,firestore,database,storage
   ```

## 4. การเข้าสู่ระบบด้วย Google บน GitHub Pages

Firebase Authentication ต้องมีหน้า `/__/auth/handler` ซึ่ง Firebase Hosting สร้างให้อัตโนมัติ แต่ GitHub Pages ไม่มี จึงต้อง

- ตั้ง `VITE_FIREBASE_AUTH_DOMAIN` เป็น `<project-id>.firebaseapp.com` (หน้า handler ของ Firebase ยังใช้งานได้แม้ไม่ได้ deploy Hosting)
- แอปจะใช้การเข้าสู่ระบบแบบ **popup** เสมอเมื่อโดเมนของแอปไม่ตรงกับ authDomain

ผลที่ตามมา: บน iPhone ที่ติดตั้งแอปลงหน้าจอโฮม popup ของ Google อาจเปิดในหน้าต่างซ้อนแล้วกลับเข้าแอปไม่ได้ในบางรุ่น iOS ถ้าเกิดขึ้น ให้นักเรียนใช้ **รหัสประจำตัว + วันเกิด** แทน (เข้าบัญชีเดียวกัน) หรือเข้าสู่ระบบด้วย Google ผ่าน Safari ปกติก่อนแล้วค่อยใช้งาน ส่วนครูใช้ **อีเมล + รหัสผ่าน** ได้

## 5. Deploy

- Merge งานเข้า branch `main` → GitHub Actions จะ deploy ให้อัตโนมัติ
- หรือเปิด **Actions → Deploy PWA to GitHub Pages → Run workflow** (เลือก branch `main`)
- เมื่อเสร็จ แอปอยู่ที่ <https://cnbkruchin.github.io/CWK-Activity-Check-in/>

> environment `github-pages` อนุญาตให้ deploy จาก branch หลักเท่านั้น (ค่าเริ่มต้นของ GitHub) การ run จาก branch อื่นจะหยุดที่ขั้น Deploy

ตรวจหลัง deploy:

1. เปิดหน้าเว็บ → ขึ้นหน้าเข้าสู่ระบบพร้อมโลโก้
2. เปิดลิงก์ตรง เช่น `.../CWK-Activity-Check-in/kiosk` → ต้องเปิดหน้า iPad ได้ (ไม่ใช่หน้า 404 ของ GitHub)
3. เข้าสู่ระบบด้วยรหัส + วันเกิด และด้วย Google
4. ติดตั้งลงหน้าจอหลัก แล้วปิดเน็ตเปิดแอปใหม่ → ต้องเปิดได้ (ออฟไลน์)

## 6. ใช้โดเมนของโรงเรียน (ไม่บังคับ)

ตัวอย่าง `checkin.<โดเมนโรงเรียน>`

1. DNS ของโรงเรียน: เพิ่ม `CNAME checkin → cnbkruchin.github.io`
2. GitHub → Settings → Pages → **Custom domain** ใส่ `checkin.<โดเมนโรงเรียน>` แล้วติ๊ก **Enforce HTTPS**
3. ตั้ง Repository variable `PAGES_BASE_PATH` = `/`
4. เพิ่มโดเมนใหม่ใน Authorized domains ของ Firebase และใน reCAPTCHA key
5. แก้ `APP_URL=https://checkin.<โดเมนโรงเรียน>` แล้ว `npm run deploy:backend`
6. Run workflow ใหม่ (ที่อยู่ของแอปเปลี่ยน ผู้ใช้ต้องติดตั้งลงหน้าจอหลักใหม่)

## 7. ความแตกต่างจาก Firebase Hosting

| เรื่อง | Firebase Hosting | GitHub Pages |
| --- | --- | --- |
| ลิงก์ตรง (เช่น `/s/history`, `/q/<token>`) | rewrite ไป `index.html` | ใช้ `404.html` (สำเนาของ `index.html`) แอปทำงานปกติ แต่ HTTP status ของการโหลดครั้งแรกเป็น 404 |
| Security headers (X-Frame-Options, Permissions-Policy) | ตั้งใน `firebase.json` | ตั้งไม่ได้ (HTTPS และ HSTS ของ github.io มีให้อยู่แล้ว) |
| Cache | กำหนดเองรายไฟล์ | 10 นาทีทุกไฟล์ (ไฟล์ใน `assets/` มี hash ในชื่อ จึงไม่มีปัญหาเวอร์ชันเก่า) |
| Google Sign-In แบบ redirect บน iPhone | ใช้ได้ (authDomain โดเมนเดียวกัน) | ใช้ popup (หัวข้อ 4) |
| ขนาด/ปริมาณ | ตามโควตา Firebase | เว็บไม่เกิน 1 GB, แบนด์วิดท์แนะนำไม่เกิน 100 GB/เดือน (เพียงพอสำหรับ 1,200 คน เพราะ Service Worker แคชไฟล์ไว้ในเครื่อง) |

ถ้าต้องการกลับไปใช้ Firebase Hosting: `npx firebase deploy --only hosting` (build ปกติใช้ base path `/`)

## 8. แก้ปัญหา

| อาการ | วิธีแก้ |
| --- | --- |
| ไม่มี workflow ในแท็บ Actions | ยังไม่ได้คัดลอกไฟล์ไปที่ `.github/workflows/deploy-pages.yml` (หัวข้อ 1 ข้อ 3) |
| Workflow ล้มที่ขั้น “ตรวจค่าที่จำเป็น” | ตั้ง Repository variables ให้ครบตามหัวข้อ 2 |
| Workflow ล้มที่ขั้น Deploy ว่า Pages ยังไม่เปิด | ทำหัวข้อ 1 (Source: GitHub Actions) และตรวจเงื่อนไขหัวข้อ 0 |
| หน้าเว็บขาว ไฟล์ JS ขึ้น 404 | base path ไม่ตรงกับที่อยู่จริง ตรวจ `PAGES_BASE_PATH` (ว่าง = `/<ชื่อ repo>/`, โดเมนของตนเอง = `/`) |
| “ยังไม่ได้ตั้งค่า Firebase” | Repository variables ไม่ครบหรือสะกดผิด แล้ว run workflow ใหม่ |
| Google Sign-In ขึ้น `auth/unauthorized-domain` | เพิ่ม `cnbkruchin.github.io` ใน Authorized domains |
| ทุกคำขอขึ้น 401 / App Check | เพิ่ม `cnbkruchin.github.io` ในโดเมนของ reCAPTCHA key |
| นักเรียนเข้าสู่ระบบด้วยรหัสประจำตัวแล้วขึ้น “เกิดข้อผิดพลาดภายในระบบ” | ทำขั้น “ให้สิทธิ์ออก token เข้าสู่ระบบ” ใน[คู่มือติดตั้งหัวข้อ 7](01-คู่มือติดตั้ง.md#7-deploy) |
| QR บนจอพาไปที่อยู่ผิด | ตรวจ `APP_URL` ใน `functions/.env.<project-id>` แล้ว `npm run deploy:backend` |
