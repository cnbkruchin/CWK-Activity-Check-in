# CWK Activity Check-in

ระบบบันทึกการเข้าร่วมกิจกรรมนักเรียน งานกิจการนักเรียน **โรงเรียนจุนวิทยาคม จ.พะเยา**
PWA + Firebase · ยืนยันตัวตน 3 ชั้น **QR + ใบหน้า + GPS** · คำนวณชั่วโมงสาธารณประโยชน์ · ตัดสินผ่าน/ไม่ผ่านพร้อมเหตุผล · คะแนนเชิงบวก · รายงาน PDF/Excel แยกห้อง
**ผู้ใช้ 6 กลุ่ม** นักเรียน / ครูที่ปรึกษา / ครูผู้รับผิดชอบกิจกรรม / ฝ่ายกิจการนักเรียน / ผู้บริหาร / ผู้ดูแลระบบ แยกหน้าเข้าสู่ระบบ หน้าแรก และเมนูของแต่ละกลุ่ม · เปิดแอปได้ทันทีแม้ออฟไลน์ และอัปเดตเวอร์ชันเอง
กลุ่มนักเรียนตั้งล่วงหน้า (ทุกคน / ระดับชั้น / ห้อง / รายบุคคล) · ครูผู้รับผิดชอบหลายคนต่อกิจกรรม · รายงานสารสนเทศผู้บริหาร A4 · Dashboard สำหรับจอ LED
ประกวดดีเด่น 4 กลุ่ม (ห้องเรียน / นักเรียน / ครูที่ปรึกษา / ครูผู้จัดกิจกรรม) · คะแนนห้องแบบเรียลไทม์ · เกียรติบัตรมี QR ตรวจสอบ พร้อมทะเบียนคุม

## ติดตั้งด้วยคำสั่งเดียว (แนะนำ)

ใช้กับโปรเจกต์ Firebase ที่สร้างไว้แล้ว (เปิดแพ็กเกจ Blaze แล้ว) เปิด [Cloud Shell](https://console.cloud.google.com/?cloudshell=true) ของโปรเจกต์ แล้ววางคำสั่งนี้:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/cnbkruchin/CWK-Activity-Check-in/main/cloudshell.sh)
```

ไม่มีคำถาม: ตัวติดตั้งหาโปรเจกต์เอง ใช้ฐานข้อมูลที่มีอยู่ (ข้อมูลเดิมไม่ถูกลบ) สร้างส่วนที่ยังไม่มี ตั้ง secret, App Check, Budget alert, เปิด Google Sign-In และ deploy ทั้งระบบ ได้เว็บที่ `https://<project-id>.web.app` ใน 15–20 นาที · อัปเดตเวอร์ชันใช้คำสั่งเดิม

หรือกดปุ่มนี้เพื่อเปิด Cloud Shell พร้อมคำแนะนำภาษาไทยและเลือกโปรเจกต์จากรายการ:

[![Open in Cloud Shell](https://gstatic.com/cloudssh/images/open-btn.svg)](https://shell.cloud.google.com/cloudshell/open?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2Fcnbkruchin%2FCWK-Activity-Check-in&cloudshell_git_branch=main&cloudshell_tutorial=docs%2Fcloudshell-tutorial.md)

ทั้งสองวิธีต้องให้ repository เป็น Public และโค้ดอยู่ที่ branch `main` (กรณี Private ดู [docs/00-ติดตั้งแบบง่าย.md](docs/00-ติดตั้งแบบง่าย.md#repository-แบบ-private))

## เอกสาร

| เอกสาร | เนื้อหา |
| --- | --- |
| [docs/00-ติดตั้งแบบง่าย.md](docs/00-ติดตั้งแบบง่าย.md) | **ติดตั้ง/อัปเดตด้วยคำสั่งเดียวบน Google Cloud Shell (แนะนำ)** |
| [docs/01-คู่มือติดตั้ง.md](docs/01-คู่มือติดตั้ง.md) | ติดตั้งเองทีละขั้น (สำหรับแก้ปัญหา): สร้างโปรเจกต์ เปิด Blaze ตั้ง Budget alert ตั้งค่าบริการ deploy เพิ่มบัญชีโรงเรียนเป็น Owner คนที่สอง |
| [docs/02-คู่มือผู้ใช้.md](docs/02-คู่มือผู้ใช้.md) | คู่มือแยกตามบทบาท: นักเรียน ครูที่ปรึกษา ครูผู้รับผิดชอบกิจกรรม ฝ่ายกิจการฯ ผู้บริหาร ผู้ดูแลระบบ iPad |
| [docs/03-แบบฟอร์มความยินยอมผู้ปกครอง.md](docs/03-แบบฟอร์มความยินยอมผู้ปกครอง.md) | ข้อความอ้างอิงของหนังสือขออนุญาตผู้ปกครอง (ฉบับแจกจริงพิมพ์จากเมนู **หนังสือขออนุญาต**) |
| [docs/04-data-dictionary.md](docs/04-data-dictionary.md) | โครงสร้างข้อมูล Firestore / Realtime Database / Storage ทุกฟิลด์ |
| [docs/05-ตารางสิทธิ์.md](docs/05-ตารางสิทธิ์.md) | Permission matrix ตามบทบาท และการบังคับใช้ใน Security Rules / Cloud Functions |
| [docs/06-การทดสอบและเกณฑ์ยอมรับงาน.md](docs/06-การทดสอบและเกณฑ์ยอมรับงาน.md) | ชุดทดสอบทั้งหมด และการตรวจเกณฑ์ยอมรับงานทีละข้อ |
| [docs/07-โฮสต์บน-GitHub-Pages.md](docs/07-โฮสต์บน-GitHub-Pages.md) | โฮสต์หน้าเว็บบน GitHub Pages (deploy อัตโนมัติด้วย GitHub Actions) โดย backend ยังอยู่บน Firebase |

## เวอร์ชัน

เลขเวอร์ชันตาม [Semantic Versioning](https://semver.org/) · ประวัติการปรับปรุงทุกรุ่นอยู่ใน [CHANGELOG.md](CHANGELOG.md) และในหน้า **เวอร์ชันของระบบ** ของเว็บ
ทุกครั้งที่แก้ระบบ: เพิ่มรุ่นใหม่บนสุดของ `web/src/releases.json` แล้วรัน `npm run release` (ดู [docs/01 ข้อ 10](docs/01-คู่มือติดตั้ง.md#10-สำรองข้อมูล-ติดตาม-และอัปเดตระบบ))

## การโฮสต์

| ทางเลือก | หน้าเว็บ (PWA) | Backend | คำสั่ง/ขั้นตอน |
| --- | --- | --- | --- |
| **Firebase Hosting (แนะนำ)** | `https://<project-id>.web.app` | Firebase | คำสั่งเดียวบน Cloud Shell (ติดตั้งและอัปเดต) |
| GitHub Pages | `https://cnbkruchin.github.io/CWK-Activity-Check-in/` | Firebase | ติดตั้ง backend ด้วยคำสั่งเดียวก่อน แล้วรัน `bash <(curl -fsSL https://raw.githubusercontent.com/cnbkruchin/CWK-Activity-Check-in/main/scripts/pages-setup.sh)` บน Cloud Shell เพื่อตั้งค่าและ deploy (ดู [docs/07](docs/07-โฮสต์บน-GitHub-Pages.md)) |

## โครงสร้างโปรเจกต์

```
├── cloudshell.sh                     คำสั่งเดียวบน Cloud Shell: ดึงโค้ด แล้วเรียก install.sh --auto
├── install.sh, scripts/install.mjs   ตัวติดตั้งอัตโนมัติ (ทดสอบ: scripts/install.test.mjs)
├── scripts/release.mjs               ปรับเลขเวอร์ชันและ CHANGELOG.md ให้ตรงกับ web/src/releases.json
├── scripts/pages-setup.sh           คำสั่งเดียวบน Cloud Shell: ตั้ง Variables ของ GitHub Pages + Authorized domain แล้วสั่ง deploy
├── docs/cloudshell-tutorial.md       คำแนะนำทีละขั้นที่แสดงใน Cloud Shell (ปุ่ม Open in Cloud Shell)
├── deploy/github-pages-workflow.yml  ต้นแบบ GitHub Actions: ตรวจโค้ด build และ deploy PWA ขึ้น GitHub Pages
├── firebase.json, .firebaserc        การตั้งค่า Firebase (Hosting, Functions, Emulator)
├── firestore.rules                   Security Rules ของ Firestore
├── firestore.indexes.json            ดัชนี Firestore
├── database.rules.json               Rules ของ Realtime Database (presence)
├── storage.rules                     Rules ของ Cloud Storage
├── functions/                        Cloud Functions (Node.js 22, TypeScript)
│   ├── src/handlers/                 Callable / Scheduled / Trigger แยกตามเรื่อง
│   ├── src/lib/                      ตรรกะหลัก (สูตร iPad, ผ่าน/ไม่ผ่าน, QR HMAC, ช่วงเวลา, ใบหน้า ฯลฯ)
│   ├── assets/fonts/                 TH Sarabun New (ฝังใน PDF รายงานประจำวัน)
│   └── test/unit/                    Unit tests (vitest)
├── web/                              PWA (Vite + Vue 3 + Workbox)
│   ├── src/views/{student,teacher,admin,kiosk}/
│   ├── src/lib/                      Firebase, session/presence, ใบหน้า, รายงาน PDF/Excel, kiosk IndexedDB
│   └── src/sw.js                     Service Worker (precache, แคชโมเดลใบหน้า, Web Push)
├── tests/                            ทดสอบบน Emulator: Security Rules + Cloud Functions
├── seed/seed.mjs                     ข้อมูลตัวอย่าง (32 ห้อง 1,200 คน) สำหรับ Emulator
└── docs/                             เอกสารภาษาไทย
```

## เริ่มใช้งานบนเครื่อง (Emulator)

ต้องมี Node.js 22 และ Java 21 ขึ้นไป (สำหรับ Firebase Emulator)

```bash
npm run setup          # ติดตั้ง dependencies ทุกส่วน
npm run emulators      # เปิด Firebase Emulator (Auth, Firestore, RTDB, Storage, Functions)
npm run seed           # (อีกหน้าต่าง) ใส่ข้อมูลตัวอย่าง
npm --prefix web run dev   # เปิดแอปที่ http://127.0.0.1:5173
```

บัญชีตัวอย่างหลังรัน seed (รหัสผ่าน `cwk-demo-2569`): `admin@demo-cwk.test`, `affairs@demo-cwk.test`, `director@demo-cwk.test`, `owner@demo-cwk.test`, `hr-m1-1@demo-cwk.test`
นักเรียน: รหัส 10001–11200 (seed พิมพ์วันเกิดตัวอย่างไว้ท้ายผลลัพธ์ · ห้อง ม.1/1 มีเลขบัตรประชาชนสาธิตสำหรับทดลองเข้าด้วยรหัส + เลขบัตร) · PIN iPad ของทุกกิจกรรม `135790`

> หากเครื่องใช้ HTTP proxy ให้ปิดตัวแปร `HTTPS_PROXY` ขณะรัน Emulator เพราะ Firebase CLI ส่งคำขอไปยัง Emulator ผ่าน proxy

## คำสั่งตรวจสอบก่อนส่งมอบ

```bash
npm run lint           # ESLint ทั้งโปรเจกต์ (TS + Vue + JS)
npm run typecheck      # TypeScript ของ Cloud Functions
npm run test:unit      # สูตร iPad, เกณฑ์ผ่าน/ไม่ผ่าน, QR, ช่วงเวลา, ใบหน้า, วันเกิด
npm run test:emulator  # Security Rules + Cloud Functions บน Emulator
npm run build          # build Functions และ PWA
```

## หมายเหตุการออกแบบ (ส่วนที่ต่างจากพรอมต์ต้นฉบับ)

- **Node.js 22** แทน Node.js 20: Node.js 20 สิ้นสุดระยะสนับสนุน (EOL) 30 เม.ย. 2569 จึงใช้ Node.js 22 LTS ที่ Cloud Functions รองรับ
- **แฮชวันเกิดและเลขบัตรประชาชนเก็บแยกใน `studentSecrets`** (ไม่อยู่ใน `students` และไม่เก็บเลขบัตรจริง) เพราะ Firestore อ่านได้ทั้งเอกสาร หากอยู่ใน `students` ครูทุกคนจะอ่านแฮชได้ ซึ่งเดาวันเกิดย้อนกลับได้ง่าย
- **ชั่วโมงสาธารณประโยชน์คิดตามสัดส่วนชั่วโมงอบรม** (ตั้งแต่เวอร์ชัน 1.10.0) แทนการรวมชั่วโมงเทียบกับชั่วโมงที่กำหนดโดยตรง เพราะไม่รู้จำนวนกิจกรรมล่วงหน้า · ระหว่างภาคเป็นผลถึงตอนนี้ และมีสถานะ "ยังไม่มีผล" (`in_progress`) เพิ่มจาก 4 สถานะในพรอมต์
- **เช็กเอาต์ในช่วงเวลาเช็กเอาต์ถือว่าอยู่จนจบกิจกรรม** (ตั้งปิดได้ในหน้าตั้งค่า) มิฉะนั้นกิจกรรม 1 ชั่วโมงที่เปิดเช็กเอาต์ก่อนจบ 15 นาทีจะได้เพียง 75% และไม่มีใครผ่านเกณฑ์ 80%
- **ไม่เก็บภาพขณะเช็กอินเลย** (เก็บเฉพาะ descriptor) จึงไม่มีภาพที่ต้องลบหลัง 30 วัน ภาพเดียวที่เก็บคือภาพย่อตอนลงทะเบียนให้ครูตรวจ ซึ่งลบเมื่อถอนความยินยอม จบการศึกษา หรือย้ายออก
- **SheetJS ใช้แพ็กเกจ `xlsx@0.18.5` จาก npm** (เวอร์ชันล่าสุดบน npm) ใช้อ่านเฉพาะไฟล์รายชื่อที่ผู้ดูแลระบบนำเข้าเอง หากต้องการเวอร์ชันใหม่กว่าให้เปลี่ยนเป็น `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` ใน `web/package.json`
- **โลโก้เก็บเป็น data URL ขนาดเล็กในหน้าตั้งค่า** เพื่อให้ฝังในรายงาน PDF ได้ทันทีโดยไม่ต้องตั้งค่า CORS ของ Storage
