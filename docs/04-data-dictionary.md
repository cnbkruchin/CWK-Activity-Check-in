# Data Dictionary

ฐานข้อมูลหลักคือ **Cloud Firestore** (`asia-southeast1`) · presence ใช้ **Realtime Database** · ไฟล์ใช้ **Cloud Storage**
เวลาทั้งหมดเป็น Firestore `Timestamp` (UTC) แสดงผลเป็นเวลาประเทศไทยและปี พ.ศ.
คอลัมน์ “เขียนโดย”: **CF** = Cloud Functions เท่านั้น, **Client** = เขียนจากแอปได้ภายใต้ Security Rules

## รหัสอ้างอิงที่ใช้ทั่วระบบ

| รหัส | รูปแบบ | ตัวอย่าง |
| --- | --- | --- |
| `studentId` | ตัวเลข/อักษร 3–15 ตัว | `10001` |
| `classId` | `m<ชั้น>-<ห้อง>` | `m1-1` = ม.1/1 |
| `semesterId` | `<ปี พ.ศ.>-<ภาค>` | `2569-2` |
| `teacherId` | Firestore auto ID | `a1B2c3…` |
| uid นักเรียน | `stu_<studentId>` (เหมือนกันทั้ง Google และรหัส+วันเกิด) | `stu_10001` |
| uid iPad | `kiosk_<kioskId>` | `kiosk_ipad-01` |

## Custom claims (ID token)

| ผู้ใช้ | claims |
| --- | --- |
| นักเรียน | `roles: ["student"]`, `sid`, `classId`, `grade` |
| ผู้สำเร็จการศึกษา | `roles: ["alumni"]`, `sid`, `classId: ""`, `grade` (ชั้นสุดท้าย) — อ่านได้เฉพาะข้อมูลของตน |
| ครู | `roles: [...]` (homeroom, activity_owner, affairs, executive, admin), `tid`, `hc` (ห้องที่ปรึกษา), `admin` (boolean สำหรับ RTDB rules) |
| iPad | `roles: ["kiosk"]`, `kiosk` (kioskId) |

---

## Cloud Firestore

### `settings/app` — ค่าตั้งค่าระบบ (CF: `saveSettings`)

| ฟิลด์ | ชนิด | ค่าเริ่มต้น | ความหมาย |
| --- | --- | --- | --- |
| schoolName, schoolShortName, schoolAddress | string | โรงเรียนจุนวิทยาคม | ข้อมูลโรงเรียน |
| logoUrl | string | "" | โลโก้ (data URL PNG/JPEG ≤ 256 px หรือ https URL) |
| logoPath | string | "" | (ทางเลือก) ตำแหน่งไฟล์ใน Storage `branding/…` |
| themeColor | string | `#5b2a86` | สีธีม |
| qr.rotationSec / qr.graceSec | number | 20 / 40 | รอบหมุน QR และเวลาผ่อนผันหลังหมดรอบ (วินาที) |
| face.threshold / face.kioskThreshold | number | 0.5 / 0.45 | เกณฑ์ระยะ Euclidean (1:1 และ 1:N บน iPad) |
| gps.maxAccuracyM / gps.defaultRadiusM | number | 30 / 30 | ความแม่นยำ GPS สูงสุด และรัศมีเริ่มต้น (ม.) |
| windows.{openBeforeMin, onTimeMin, lateUntilMin, checkoutBeforeEndMin, checkoutAfterEndMin} | number | 30, 10, 30, 15, 30 | ช่วงเวลาเริ่มต้น (นาที) |
| presence.minPercent | number | 80 | ร้อยละเวลาที่ต้องอยู่ร่วม |
| presence.checkoutWindowCountsAsEnd | boolean | true | เช็กเอาต์ในช่วงเช็กเอาต์ถือว่าอยู่จนจบ |
| hoursByGrade | map "1"…"6" → number | 3 ทุกชั้น | ชั่วโมงเริ่มต้นเมื่อสร้างภาคเรียน |
| passPercent / riskMarginHours | number | 80 / 1 | เกณฑ์ผ่านปลายภาค (% ของชั่วโมงอบรมที่ใช้คิด) · ช่วงเสี่ยงใช้เฉพาะภาคเรียนที่คิดแบบ `sum` |
| points.perActivity | number | 5 | คะแนนต่อการเข้าร่วม 1 ครั้ง |
| points.onTimeBonus {enabled, points} | map | false, 1 | โบนัสตรงเวลา |
| points.streakBonus {enabled, streak, points} | map | false, 3, 3 | โบนัสตรงเวลาต่อเนื่อง |
| maxDevicesByRole | map role → number | student 1, homeroom 2, activity_owner 2, affairs 3, executive 3, admin 3 | จำนวนเครื่องพร้อมกัน |
| sessionTtlDays | number | 7 | session ไม่ใช้งานเกินกี่วันหมดอายุ |
| maxKiosks | number | 10 | จำนวน iPad สูงสุด |
| requestLeadDays | number 0–30 | 3 | ครูต้องส่งคำขอจัดกิจกรรมล่วงหน้ากี่วันทำการ (0 = ไม่กำหนด) น้อยกว่านี้ต้องบอกเหตุผล |
| kiosk.{rateFacePerMin, rateQrPerMin, defaultSharePercent, spare, historyMinActivities, utilization} | number | 8, 12, 10, 1, 5, 0.8 | ค่าเริ่มต้นของสูตร iPad |
| behaviorExport.columns.{studentId, fullName, classLabel, number, points, detail, dateRange} | string | ชื่อคอลัมน์ภาษาไทย | การจับคู่คอลัมน์ส่งออกคะแนนพฤติกรรม |
| behaviorExport.sheetName | string | คะแนนพฤติกรรม | ชื่อชีต |
| modules | map รหัสโมดูล → boolean | {} | โมดูลที่เปิด/ปิด ไม่มีรหัส = เปิด: `face`, `kiosk`, `requests`, `leaves`, `followUp`, `merit`, `contest`, `certificates`, `groups`, `led`, `dailyReport`, `behaviorExport` (แก้ด้วย `manageModules` เท่านั้น) |
| consent.{version, title, text} | string | 1.0 / … | ข้อความความยินยอม (เปลี่ยน version = ขอความยินยอมใหม่) |

### `settings/public` — ค่าที่อ่านได้ก่อนเข้าสู่ระบบ (CF)
`schoolName`, `schoolShortName`, `schoolAddress`, `logoUrl`, `themeColor`, `modules`, `updatedAt`

### `settings/consentLetter` — ข้อความในหนังสือขออนุญาตผู้ปกครอง (CF: `saveConsentLetter`)
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| department, phone, docNo, subject | string | ส่วนราชการ โทร. ที่ เรื่อง |
| date | string `YYYY-MM-DD` หรือว่าง | วันที่ในหนังสือ (ว่าง = วันที่พิมพ์) |
| opening, closing | string ≤ 2000 / 1000 | ย่อหน้าเปิด / ปิด (รายการตรงกลางใช้ `settings/app.consent.text`) |
| signerName, signerPosition | string | ผู้ลงนาม |
| thaiDigits | boolean | ใช้เลขไทย |
| garuda | data URL ของ PNG/JPEG ≤ 300,000 ตัวอักษร หรือว่าง | ตราครุฑที่อัปโหลด |
| updatedBy, updatedAt | | |

ยังไม่เคยบันทึก = ใช้ค่าตั้งต้น `DEFAULT_LETTER` ใน `web/src/lib/consentLetter.js`

### `signatures/consentLetter` — ภาพลายเซ็นผู้ลงนามในหนังสือขออนุญาต (CF: `saveConsentLetter`)
`data` (data URL ของ PNG/JPEG ≤ 300,000 ตัวอักษร พื้นโปร่งใส), `updatedBy`, `updatedAt` · แยกจาก `settings/consentLetter` เพราะนักเรียนอ่านเอกสารนั้นได้ · ไม่มีเอกสาร = ไม่มีลายเซ็น

### `students/{studentId}` (CF: `importStudents`, `setStudentStatus` ฯลฯ)

| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| studentId | string | รหัสประจำตัว |
| prefix, firstName, lastName, fullName | string | ชื่อ-สกุล |
| gradeLevel | number 1–6 | ชั้น (ม.) |
| room, number | number | ห้อง, เลขที่ |
| classId | string | `m<ชั้น>-<ห้อง>` |
| schoolEmail, personalEmail | string \| null | อีเมลโรงเรียน / อีเมลส่วนตัวที่ยืนยันแล้ว (มีได้ 1) |
| verifiedEmails | string[] | อีเมลของบัญชีนี้ที่เจ้าของยืนยันแล้ว |
| emailPending | {address, sentAt} \| ไม่มี | อีเมลที่ส่งลิงก์ไปแล้ว รอเจ้าของกด (ยังไม่มีผล) |
| emailSends | {since, count} | จำนวนครั้งที่ส่งลิงก์ในรอบ 24 ชั่วโมง (ไม่เกิน 10) |
| hasNationalId | boolean | นำเข้าเลขบัตรประชาชนแล้ว (เข้าสู่ระบบด้วยรหัส + เลขบัตรได้) — **ไม่เก็บเลขบัตรจริง** |
| boundDeviceId, boundAt | string \| null, Timestamp | เครื่องที่ผูกกับบัญชี |
| faceStatus | `none` \| `pending` \| `approved` \| `rejected` | สถานะใบหน้า |
| faceNote | string \| null | เหตุผลที่ไม่อนุมัติ |
| consent | map \| null | `{version, at, deviceId, guardianConfirmed, declined, withdrawnAt}` |
| status | `active` \| `graduated` \| `transferred` \| `suspended` | สถานะนักเรียน |
| statusReason, statusAt | string, Timestamp | เหตุผล/เวลาเปลี่ยนสถานะ |
| leftYear | number | ปีการศึกษาที่จบหรือย้ายออก |
| accessUntil | Timestamp \| null | ผู้สำเร็จการศึกษาเข้าดูผลได้ถึงวันนี้ (1 ปี) ครบแล้ว `dailyCleanup` ปิดบัญชีและลบแฮชเลขบัตร |
| classHistory | map `y<ปี>` → {classId, gradeLevel, room, number, out?} | ห้องของแต่ละปีการศึกษาที่ผ่านไปแล้ว (`out` = ย้ายออกก่อนจบปี) · คนที่ขึ้นปีใหม่โดยไม่ได้เรียนต่อมี `classId` เป็นค่าว่าง |
| onTimeStreak | number | จำนวนครั้งตรงเวลาต่อเนื่อง (โบนัส) |
| uid | string | `stu_<studentId>` |
| createdAt, updatedAt | Timestamp | |

### `studentSecrets/{studentId}` (CF เท่านั้น ไม่มี client เข้าถึง)
| ฟิลด์ | ความหมาย |
| --- | --- |
| birthDateHash | `s1$<salt base64>$<scrypt hash base64>` (scrypt N=16384, r=8, p=1, salt สุ่มรายคน) |
| nationalIdHash | แฮชเลขบัตรประจำตัวประชาชน 13 หลัก (หรือรหัส G) รูปแบบเดียวกับ `birthDateHash` · ไม่มีถ้ายังไม่นำเข้า · ลบเมื่อจบการศึกษา/ย้ายออก |
| updatedAt | Timestamp |

> แยกจาก `students` เพื่อไม่ให้ผู้ที่อ่าน `students` ได้ (ครู) ได้แฮชไปเดาวันเกิด/เลขบัตร · `importStudents` เขียนแบบ merge (นำเข้าซ้ำโดยไม่มีเลขบัตรจะไม่ลบเลขบัตรเดิม) และคืน `nationalIds` = จำนวนที่ตั้งเลขบัตร · `studentLogin` / `linkPersonalEmail` รับ `{studentId, birthDate}` หรือ `{studentId, nationalId}` นับครั้งผิดรวมกันใน `loginAttempts/sid_<studentId>`

### `teachers/{teacherId}` (CF: `upsertTeacher`, `importTeachers`, `setClassAdvisors`, `resetTeacherPasswords`, `startEmailVerification`, `confirmEmail`)
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| name, email | string | |
| roles | string[] | homeroom, activity_owner, affairs, executive, admin |
| homeroomClasses | string[] | ห้องที่ปรึกษา (ไม่เกิน 6 ห้อง) |
| phone | string \| null | เบอร์โทร (เก็บเฉพาะตัวเลข) เห็นได้เฉพาะครู |
| department, position | string \| null | กลุ่มสาระ/ฝ่าย, ตำแหน่ง |
| maxDevices | number \| null | ตั้งทับจำนวนเครื่องรายบุคคล |
| active | boolean | เปิดใช้งาน |
| authUids | string[] | บัญชี Auth ที่ผูก (Google / อีเมล+รหัสผ่าน) |
| passwordReset | {at, by, temp, setAt} | รีเซ็ตรหัสผ่านครั้งล่าสุด · temp = ยังไม่ได้ตั้งรหัสใหม่แทนรหัสชั่วคราวที่ออกเมื่อ setAt (ms) · **ไม่เก็บรหัสผ่าน** |
| verifiedEmails, emailPending, emailSends | เหมือนของ `students` | การยืนยันอีเมลเข้าสู่ระบบ |
| previousEmails | string[] | อีเมลที่เคยใช้ (ให้นำเข้าไฟล์ Excel เดิมแล้วยังจับคู่กับครูคนเดิมได้) |

### `classes/{classId}` (CF)
`classId`, `gradeLevel`, `room`, `label` (ม.1/1), `homeroomTeachers[]` (teacherId ของครูที่ปรึกษาที่เปิดใช้งาน), `advisors[]` (`{id, name}` ชื่อครูที่ปรึกษาสำหรับแสดงผล เช่น หน้าบัญชีของนักเรียน), `studentCount` (นักเรียนสถานะใช้งาน)
ทั้ง `homeroomTeachers` และ `advisors` คำนวณใหม่จาก `teachers` ทุกครั้งที่ `upsertTeacher`, `importTeachers`, `setClassAdvisors` ทำงาน (ไม่แก้ด้วยมือ)

### `schoolYears/{ปี}` (CF: `startSchoolYear`) — ทะเบียนห้องของปีที่ผ่านไปแล้ว
`year`, `classes` map classId → {count, grade, advisors: [{id, name}]}, `closedAt` · รายชื่อนักเรียนของปีนั้นอ่านจาก `students` ด้วย `classHistory.y<ปี>.classId`

### `yearPlans/{ปีที่กำลังจะจบ}` (CF: `schoolYearPlan`, `startSchoolYear`) — แผนขึ้นปีการศึกษาใหม่
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| from, to, status | number, number, `draft` \| `applying` \| `applied` \| `undoing` | |
| moves, advisors | string (JSON) | เฉพาะรายการที่ผู้ดูแลระบบแก้จากค่าเริ่มต้น: {studentId: {a: `go`/`grad`/`out`/`wait`, c, n}} และ {classId: [teacherId]} |
| term | {startDate, endDate} | ภาคเรียนที่ 1 ของปีใหม่ |
| progress, lockUntil, stepsReady | {done, total}, ms, boolean | ความคืบหน้า กันกดซ้อน และมีรายการให้ทำต่อ/ย้อนกลับ |
| counts, appliedAt, appliedBy, appliedByName | map, Timestamp, string | ผลที่เริ่มใช้ |

`entrants/{studentId}` นักเรียนใหม่ในแผน (มีค่าแฮชวันเกิดและเลขบัตร) และ `steps/{ลำดับ}` รายการแก้ไขพร้อมค่าเดิมสำหรับย้อนกลับ (ลบหลัง 30 วัน) · client อ่านไม่ได้ทั้งสองส่วน

### `semesters/{semesterId}` (CF: `upsertSemester`, `processSemester`)
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| year, term, label | number, number, string | ปีการศึกษา พ.ศ., ภาค, “ภาคเรียนที่ 2/2569” |
| startDate, endDate | string YYYY-MM-DD | |
| requiredHours | map "1"…"6" → number | ชั่วโมงที่กำหนดต่อระดับชั้น |
| passPercent, riskMarginHours | number | |
| hoursRule | `share` \| `sum` | วิธีคิดชั่วโมงสาธารณประโยชน์: `share` ตามสัดส่วนชั่วโมงอบรม · `sum` รวมชั่วโมงตรง ๆ (วิธีเดิมก่อนเวอร์ชัน 1.10.0) · ไม่มีค่านี้: ภาคเรียนที่ปิดแล้ว = `sum` นอกนั้น = `share` |
| status | `active` \| `closed` | ปัจจุบัน / ปิดภาคแล้ว |
| finalizedAt, finalizedBy | Timestamp, teacherId | ประมวลผลปลายภาค |
| frozen | boolean | ขึ้นปีการศึกษาใหม่ไปแล้ว: รายชื่อห้องใช้ตาม `classHistory` ของปีนั้น และตั้งกลับเป็นภาคเรียนปัจจุบันไม่ได้ |

### `activities/{activityId}` (CF: `upsertActivity`, `setActivityStatus`, `extendActivity`, `setKioskOverride`, `purgeActivity`)
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| name, type, description | string | |
| semesterId | string | |
| start, end | Timestamp | เวลาเริ่ม/จบ |
| location | `{lat, lng, name}` | จุดกิจกรรม |
| radiusM | number 20–50 | รัศมีที่อนุญาต |
| modes | ("A"\|"B"\|"C"\|"D")[] | รูปแบบการเช็กอิน |
| hours | number | ชั่วโมงอบรมที่ได้เมื่อผ่านกิจกรรม |
| points | number \| null | คะแนน (null = ค่ากลาง) |
| targetSpec | `{all, grades[], classes[], students[], groups[]}` | กลุ่มเป้าหมายตามที่ครูเลือก (ต้นฉบับ) — `all` ทุกคน, `grades` ทั้งระดับ 1–6, `classes` รายห้อง, `students` รายบุคคล, `groups` รหัสกลุ่มใน `studentGroups` |
| targets | string[] classId | ห้องเป้าหมายที่ขยายจาก `targetSpec` แล้ว (ใช้ตรวจสิทธิ์เช็กอิน/ประมวลผล) |
| targetGrades | number[] | ระดับชั้นของห้องเป้าหมาย (แสดงผล) |
| targetStudents | string[] | นักเรียนรายบุคคลที่ไม่อยู่ในห้องเป้าหมาย (รวมสมาชิกรายบุคคลของกลุ่ม) |
| targetCount | number | จำนวนนักเรียนกลุ่มเป้าหมาย (สถานะใช้งาน) |
| targetLabel | string | คำอธิบายกลุ่มเป้าหมาย เช่น “ม.1 ทั้งระดับ · ม.4/2 · กลุ่ม: นักกีฬา · รายบุคคล 2 คน” |
| targetGroupNames | string[] | ชื่อกลุ่มที่เลือก (แสดงผล) |
| targetsSyncedAt | Timestamp | เวลาที่ระบบขยายกลุ่มเป้าหมายใหม่อัตโนมัติ (หลังนำเข้านักเรียน/แก้กลุ่ม) |
| owners | string[] teacherId (1–10) | ครูผู้รับผิดชอบทุกคน (คนแรก = หลัก) มีสิทธิ์จัดการกิจกรรมเท่ากัน |
| ownerNames | string[] | ชื่อครูผู้รับผิดชอบตามลำดับ `owners` |
| owner, ownerName | teacherId, string | ผู้รับผิดชอบหลัก (`owners[0]`) และชื่อทุกคนคั่นด้วย “, ” (คงไว้เพื่อความเข้ากันได้) |
| status | `draft` \| `published` \| `closed` \| `cancelled` | |
| windows | map | ช่วงเวลา + `extendInMin`, `extendOutMin` |
| windowStart, windowEnd | Timestamp | ช่วงที่เครื่อง iPad ถูกใช้ (ใช้ตรวจเวลาทับกัน) |
| kioskShare | number \| null | สัดส่วนผู้ใช้ iPad (%) ที่ตั้งเอง |
| noPhones | boolean | ห้ามนำมือถือ (iPad 100%) |
| kioskMethod | `face` \| `qr` | วิธีบน iPad |
| kioskSpare | number \| null | เครื่องสำรอง |
| kioskCountAuto | number | จำนวนจากสูตร |
| kioskCountOverride | number \| null | ครูกำหนดเอง |
| assignedKiosks | string[] | เครื่องที่จอง |
| kioskPlan | map | รายละเอียดสูตร (users, rate, nCheckIn, nCheckOut, spare, total, shortage, requiredMinutesWithAvailable, message) |
| countsHours | boolean | ใช้คิดชั่วโมงสาธารณประโยชน์ปลายภาค (ไม่มีค่านี้ = ใช้ · กิจกรรมซ่อม = true เสมอ) |
| isRemedial | boolean | กิจกรรมซ่อม |
| remedialFor | activityId \| null | กิจกรรมซ่อมนี้ซ่อมให้กิจกรรมใด (null = ชั่วโมงซ่อมทั่วไป) |
| photos | string[] | ตำแหน่งรูปใน Storage |
| reportedAt | timestamp | ส่งรายงานผลการจัดกิจกรรมครั้งแรกเมื่อใด (ไม่มี = ยังไม่ส่ง) |
| actual | map | สถิติหลังปิด: checkedIn, checkedOut, completed, onTime, late, kioskUsers, kioskSharePercent, kioskRates, perClass |
| createdBy, createdAt, updatedBy, updatedAt, closedAt, closedBy, cancelledAt, cancelReason | | ถูกลบเมื่อเปิดอีกครั้ง: closedAt, closedBy, cancelledAt, cancelReason |
| reopenedAt, reopenedBy | Timestamp, teacherId | เปิดอีกครั้งล่าสุด (เหตุผลอยู่ใน `auditLogs`) |
| reopenUntil | Timestamp \| null | เปิดอีกครั้งหลังเลยเวลา: เปิดไว้ให้ครูบันทึกแทนถึงเวลานี้ แล้ว `autoCloseActivities` ปิดให้ (null = ปิดตามเวลาปกติ) |
| copiedFrom | activityId | กิจกรรมต้นฉบับ (เมื่อสร้างด้วยการคัดลอก) |
| requestId | requestId | เปิดระบบจากคำขอจัดกิจกรรมใด (ดู `activityRequests`) |
| attendanceClearedAt | Timestamp | ล้างผลการเช็กอินทั้งกิจกรรมครั้งล่าสุด (รายการออฟไลน์ของ iPad ที่บันทึกก่อนเวลานี้ไม่ถูกนำเข้า) |

`purgeActivity` ลบเอกสารกิจกรรมพร้อม subcollection ทั้งหมด `leaves`, `appeals`, `pointsLedger` ของกิจกรรม และไฟล์รูป/ไฟล์แนบ · คะแนนที่ส่งออกแล้วคงรายการเดิม (`revoked`) คู่กับรายการ `reversal` · จำนวนที่ลบอยู่ใน `auditLogs` (`delete_activity`, `clear_attendance`)

### `activityRequests/{auto}` — คำขอจัดกิจกรรมของครู (CF: `saveActivityRequest`, `withdrawActivityRequest`, `reviewActivityRequest`, `upsertActivity`, `purgeActivity`)
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| teacherId, teacherName, department, position | string | ครูผู้ขอ |
| coTeachers, coTeacherNames | string[] (≤ 9) | ครูผู้ร่วมจัด |
| name, objective, locationName | string | ชื่อ วัตถุประสงค์ สถานที่ |
| start, end | Timestamp | วันเวลาที่ขอจัด |
| targetSpec, targets, targetStudents, targetGroupNames, targetLabel, targetCount | | นักเรียนที่เข้าร่วม (ความหมายเหมือน `activities`) |
| needs, needsNote | ("qr"\|"cards"\|"ipad")[], string | สิ่งที่ขอให้เตรียม |
| files | `{path, name}[]` (≤ 3) | ไฟล์แนบใน Storage `activityRequests/` |
| leadDays, late, exceptionReason | number, boolean, string | ส่งล่วงหน้ากี่วันทำการ น้อยกว่าที่กำหนดหรือไม่ และเหตุผลที่ครูแจ้ง |
| semesterId | string | ภาคเรียนของวันที่จัด |
| status | `pending` \| `returned` \| `approved` \| `rejected` \| `withdrawn` | รอพิจารณา / ส่งกลับให้แก้ไข / เปิดระบบแล้ว / ไม่อนุมัติ / ถอนคำขอ |
| rev | number | เพิ่มทุกครั้งที่คำขอเปลี่ยน ใช้กันการพิจารณาข้อมูลชุดเก่า |
| activityId | activityId \| null | กิจกรรมที่เปิดให้ |
| director | `{by, byName, at}` \| null | ผู้ที่ยืนยันว่าผู้อำนวยการอนุญาตแล้ว |
| history | `{at, by, byName, step, note}[]` | ทุกขั้นตอนของคำขอ |
| reviewedBy, reviewerName, reviewedAt, createdAt, updatedAt | | |

#### `activities/{id}/attendance/{studentId}` (CF เท่านั้น)
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| studentId, studentName, classId, number, semesterId | | ข้อมูลอ้างอิง |
| checkInAt, checkOutAt | Timestamp \| null | เวลาเซิร์ฟเวอร์ (คิวออฟไลน์ของ iPad ใช้เวลาเครื่องที่ปรับตามเซิร์ฟเวอร์และติดธง) |
| mode, modeOut | `A`,`B`,`C`,`D`,`M`(ครูบันทึกแทน),`R`(คำร้อง) | วิธีเช็กอิน/เช็กเอาต์ |
| distanceM, distanceOutM, accuracyM | number \| null | ระยะจากจุดกิจกรรม / ความแม่นยำ GPS |
| kioskId, kioskIdOut | string \| null | iPad ที่ใช้ |
| faceScore, faceScoreOut | number \| null | ระยะ Euclidean ที่วัดได้ |
| onTime, late | boolean | |
| presencePercent | number \| null | ร้อยละเวลาที่อยู่ร่วม |
| hoursEarned, pointsEarned | number | |
| recordedBy, recordedByOut | `self` \| teacherId \| `kiosk:<id>` | |
| reason | string \| null | เหตุผล (เช็กอินแทน/คำร้อง) |
| flags | string[] | `shared_device`, `manual`, `backdated` (ครูบันทึกหลังเลยเวลา ใช้เวลาเริ่ม/จบของกิจกรรม), `teacher_scan`, `no_checkout`, `fraud_confirmed`, `offline_sync`, `card_visual_check`, `face_1to1`, `appeal`, `hours_adjusted`, `kiosk_far_from_site` |
| deviceId | string \| null | เครื่องที่ใช้ |
| fraudReason | string \| null | |
| ratedAt | Timestamp | ประเมินกิจกรรมแล้วเมื่อใด (ไม่เก็บจำนวนดาว) |
| merit | map | บันทึกความดี `{type, note, byName}` |

#### `activities/{id}/private/secrets` (CF) — `kioskPin` (PIN เปิดกิจกรรมบน iPad)

#### `activities/{id}/private/outcomes` (CF) — `students` {studentId: ผลที่แจ้งนักเรียนไปแล้ว} ใช้เทียบเพื่อแจ้งเฉพาะคนที่ผลเปลี่ยน, `updatedAt`
#### `activities/{id}/rejections/{auto}` (CF) — `studentId`, `kind`, `code`, `message`, `mode`, `meta`, `at` (ความพยายามที่ถูกปฏิเสธ)
#### `activities/{id}/kioskSites/{kioskId}` (CF) — `lat`, `lng`, `accuracy`, `distanceM`, `at` (พิกัดจุดตั้ง iPad)

**การขยายกลุ่มเป้าหมาย** (`functions/src/lib/targets.ts`): `all` และ `grades` ขยายเป็นห้องที่มีใน `classes` · `groups` ขยายตาม `spec` ของกลุ่ม · รายบุคคลที่อยู่ในห้องเป้าหมายแล้วจะไม่ซ้ำใน `targetStudents` · กิจกรรมที่ยังไม่ปิด (`draft`/`published`) ขยายใหม่อัตโนมัติหลัง `importStudents` และหลังแก้กลุ่มนักเรียน · ฉบับร่างบันทึกได้แม้ยังไม่มีนักเรียน แต่ **เผยแพร่ได้เมื่อมีนักเรียนกลุ่มเป้าหมาย ≥ 1 คน**

### `studentGroups/{groupId}` (CF: `saveStudentGroup`, `deleteStudentGroup`) — กลุ่มนักเรียนที่ตั้งไว้ล่วงหน้า
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| name | string ≤ 80 (ห้ามซ้ำ) | ชื่อกลุ่ม เช่น “นักกีฬาโรงเรียน” |
| description | string ≤ 300 | |
| spec | `{all, grades[], classes[], students[]}` | สมาชิก (กลุ่มอ้างกลุ่มอื่นไม่ได้) |
| label | string | คำอธิบายสมาชิก |
| classCount, studentCount | number | จำนวนห้อง / นักเรียนตอนบันทึก |
| createdBy, createdAt, updatedBy, updatedAt | | |

ลบกลุ่มไม่ได้ถ้ายังมีกิจกรรมที่ยังไม่ปิดใช้กลุ่มนั้น · ครูทุกบทบาทอ่านได้ (เพื่อเลือกเป็นกลุ่มเป้าหมาย) นักเรียนอ่านไม่ได้

### `certificateTemplates/{id}` (CF: `saveCertificateTemplate`, `deleteCertificateTemplate`) — แบบเกียรติบัตร
| ฟิลด์ | ชนิด | ความหมาย |
| --- | --- | --- |
| name | string ≤ 80 (ห้ามซ้ำ) | ชื่อแบบ (มีได้ไม่เกิน 30 แบบ) |
| isDefault | boolean | แบบหลัก มีแบบเดียวเสมอ |
| orientation | `landscape` / `portrait` | แนวกระดาษ A4 |
| background | `{kind: builtin/image, key, fit: stretch/contain}` | ฟอร์มสำเร็จรูป (`gold`, `royal`, `wave`, `simple`, `none`) หรือภาพของโรงเรียน |
| thaiDigits | boolean | ใช้เลขไทย |
| blocks[] | `{id, kind: text/logo/sign, text, x, y, w, size, bold, fit, color, align, visible}` 1–20 รายการ | ข้อความ/โลโก้ ตำแหน่งเป็นพอยท์จากมุมซ้ายบนของ A4 · `fit` = ย่อให้พอดีบรรทัดเดียว |
| createdBy, createdAt, updatedBy, updatedAt | | |

### `certificateImages/{id}` — ภาพฟอร์มของแบบเดียวกัน
`data` (data URL ของ JPEG/PNG ไม่เกิน 1,000,000 ตัวอักษร ยกเว้นการทำดัชนี), `updatedAt` · แยกเก็บเพื่อให้โหลดรายการแบบได้เร็ว · ลบอัตโนมัติเมื่อลบแบบหรือเปลี่ยนไปใช้ฟอร์มสำเร็จรูป

### `certificateSigns/{id}` — ภาพลายเซ็นของแบบเดียวกัน (อ่านได้เฉพาะฝ่ายกิจการฯ และผู้ดูแลระบบ)
`signs` = `{รหัสรายการ: data URL}` ไม่เกิน 3 ภาพ (ยกเว้นการทำดัชนี), `updatedAt` · ผู้รับรางวัลได้ภาพผ่าน `getAwardCertificate` เฉพาะรางวัลที่อนุมัติแล้วของตน

### `settings/awards` — เกณฑ์คะแนนห้องและรางวัล (CF: `saveAwardRules`)
`minActivities`, `steadyPercent`, `minScore`, `weights.{room,student,advisor,organizer}` (แต่ละประเภทรวมได้ 100 · ข้อที่ไม่มีในค่าที่บันทึกไว้ = 0), `quota.{ประเภท} = {scope: class/grade/school, count}`, `titles.{ประเภท}`, `updatedAt`, `updatedBy` · ยังไม่เคยบันทึก = ใช้ค่าเริ่มต้นใน `functions/src/lib/awards.ts`

### `awardScores/{semesterId}_{rooms|teachers|m1…m6}` (CF) — คะแนนและการเสนอชื่อ
คำนวณใหม่พร้อมสรุปภาคเรียน (ทุกคืน เมื่อปิดกิจกรรม ประมวลผล หรือ `refreshAwardScores`) · `rooms` = ทุกห้อง, `m1`…`m6` = นักเรียนของระดับชั้น (`rows[]`), `teachers` = `advisor[]` และ `organizer[]`

| ฟิลด์ | ความหมาย |
| --- | --- |
| semesterId, finalized, activities, updatedAt, rules | ภาคเรียน ปิดภาคแล้วหรือไม่ จำนวนกิจกรรมที่ใช้คิด และเกณฑ์ที่ใช้คิดคะแนนชุดนี้ |
| trackedSince | เวลา (ms) ที่เริ่มนับการประเมิน การเช็กอินของครูที่ปรึกษา และรายงาน (จาก `counters/contest.since`) |
| แถวของห้อง: prevRank | อันดับในชั้นก่อนปิดกิจกรรมล่าสุด (ใช้แสดง ▲▼) |
| แถว: id, name, score, parts | คะแนน 0–100 และร้อยละของแต่ละข้อ (`null` = ยังไม่มีข้อมูล ไม่นำมาคิด) |
| แถว: rank, gradeRank, classRank | อันดับทั้งโรงเรียน ในระดับชั้น ในห้อง (คะแนนเท่ากันได้อันดับเดียวกัน) |
| แถว: proposed, out | ระบบเสนอชื่อหรือไม่ · เหตุที่ไม่เสนอ `few`/`fraud`/`hours`/`low` |

### `awards/{semesterId}_{kind}_{targetId}` (CF: `approveAwards`, `revokeAward`, `setAwardCertificate`) — รางวัลที่อนุมัติแล้ว
`kind` (`room`/`student`/`advisor`/`organizer`), `title`, `targetId`, `name`, `studentId`, `teacherId`, `classId`, `number`, `rooms[]`, `advisors[]`, `position`, `department` (ข้อมูลผู้รับ ณ วันที่อนุมัติ), `semesterId`, `semesterLabel`, `score`, `rank`, `parts`, `proposed`, `note` (เหตุผลเมื่อระบบไม่ได้เสนอ), `certNo`, `templateId` (ว่าง = แบบรางวัลมาตรฐาน), `date`, `code` (รหัสตรวจสอบ = รหัสเอกสารใน `certRegister`), `approvedBy`, `approvedByName`, `approvedAt` · ยกเลิกรางวัล = ลบเอกสาร ข้อมูลเดิมอยู่ใน `auditLogs`

### `certRegister/{รหัสตรวจสอบ}` (CF เท่านั้น) — ทะเบียนคุมเกียรติบัตรดีเด่น
1 รายการต่อ 1 เลขที่ ไม่มีการลบ · รหัสสุ่ม 12 ตัว (60 บิต ไม่มี I L O U)

| ฟิลด์ | ความหมาย |
| --- | --- |
| code, certNo, n, year | รหัสตรวจสอบ เลขที่ (`12/2569`) ลำดับ และปีการศึกษา |
| awardId, semesterId, semesterLabel, kind, title, date | รางวัล ภาคเรียน และวันที่มอบ |
| targetId, name, classId, rooms, advisors, position, department | ผู้รับ ณ วันที่อนุมัติ |
| approvedBy, approvedByName, approvedAt | ผู้อนุมัติ |
| status, revokedAt, revokedByName, revokeReason | `valid` \| `revoked` และการยกเลิก |
| prints, lastPrintAt | จำนวนครั้งที่ออกไฟล์ และครั้งล่าสุด |

บุคคลทั่วไปตรวจทีละใบผ่าน `verifyCertificate` ซึ่งไม่ส่งรหัสนักเรียน ผู้อนุมัติ หรือเหตุผลที่ยกเลิกกลับไป

### `awardBoards/{semesterId}` (CF: `announceAwards`) — ประกาศผลรางวัล
`winners.{room,student,advisor,organizer}[]` = `{name, title, classId, rooms, advisors, department, score}`, `count`, `semesterLabel`, `announcedAt`, `announcedByName` · ไม่มีเอกสาร = ยังไม่ประกาศ · ปรับเองเมื่ออนุมัติหรือยกเลิกรางวัลหลังประกาศ

### `awardOpinions/{semesterId}_{studentId}` (CF: `saveAwardOpinion`) — ความเห็นครูที่ปรึกษา
`semesterId`, `studentId`, `studentName`, `classId`, `opinion` (`support`/`object`), `note` (บังคับเมื่อไม่เห็นด้วย), `by`, `byName`, `at` · นักเรียนอ่านไม่ได้

### `advisorPresence/{activityId}` (CF: `advisorCheckIn`, `setAdvisorPresence`) — ครูที่ปรึกษาที่อยู่ร่วมกิจกรรม
`activityId`, `semesterId`, `people.{teacherId}` = `{name, rooms[], at, by ("self" หรือรหัสครูที่บันทึกให้), byName, distanceM}`

### `activityReports/{activityId}` (CF: `saveActivityReport`) — รายงานผลการจัดกิจกรรม
`result`, `problems`, `suggestions`, `createdAt`, `createdByName`, `updatedAt`, `updatedByName` · เวลาที่ส่งครั้งแรกอยู่ใน `activities.reportedAt` ด้วย

### `activityRatings/{สุ่ม}` และ `ratingSums/{activityId}` (CF: `rateActivity`) — ผลประเมินกิจกรรม
`activityRatings` = `activityId`, `semesterId`, `stars` (1–5), `comment` **ไม่มีชื่อ รหัส หรือเวลาของผู้ประเมิน** · `ratingSums` = `n`, `sum`, `s1`…`s5` · เอกสารการเช็กอินเก็บเพียง `ratedAt` ว่าประเมินแล้ว ไม่เก็บจำนวนดาว · ครูเห็นผลเมื่อมีผู้ประเมิน 5 คนขึ้นไป

### `counters/contest` (CF เท่านั้น)
`since` = เวลาที่คิดคะแนนครั้งแรกหลังอัปเดตเป็น 1.14.0 · `gaps` = ช่วงที่ปิดโมดูลประเมินและรายงานผล `[{from, to}]` (ms) · `pausedAt` = เริ่มปิดเมื่อ (มีเฉพาะระหว่างปิด)

### `counters/awardCert_{ปีการศึกษา}` (CF เท่านั้น)
`n` = เลขที่เกียรติบัตรล่าสุดของปีนั้น ไม่ใช้เลขซ้ำแม้ยกเลิกรางวัล

### `faceProfiles/{studentId}` (CF เท่านั้น)
| ฟิลด์ | ความหมาย |
| --- | --- |
| descriptors | `[{angle: "front"\|"left"\|"right", v: number[128]}]` |
| consent | `{version, deviceId, guardianConfirmed}` |
| status | `pending` \| `approved` |
| thumbPath | `faces/{studentId}/thumb.jpg` |
| approvedBy, approverName, approvedAt, enrolledAt, classId | |

### `leaves/{id}` (Client สร้าง: นักเรียน · CF: อนุมัติ/บันทึกแทน)
`studentId`, `studentName`, `classId`, `activityId`, `activityName`, `semesterId`, `leaveType` (`sick`/`personal`/`official`/`other`), `reason`, `attachmentPath`, `status` (`pending`/`approved`/`rejected`), `createdAt`, `reviewedBy`, `reviewerName`, `reviewedAt`, `reviewNote`, `recordedBy`

### `appeals/{id}` (Client สร้าง: นักเรียน · CF: พิจารณา)
`studentId`, `studentName`, `classId`, `activityId`, `activityName`, `semesterId`, `type` (`missing_checkin`/`missing_checkout`/`wrong_status`/`other`), `detail`, `evidencePath`, `status`, `createdAt`, `decision`, `granted`, `reviewedBy`, `reviewerName`, `reviewedAt`

### `notes/{id}` (Client: ครูที่ปรึกษา)
`studentId`, `classId`, `text`, `by` (teacherId), `byName`, `at`

### `pointsLedger/{id}` (CF)
| ฟิลด์ | ความหมาย |
| --- | --- |
| studentId, classId, semesterId | |
| activityId, activityName | null เมื่อปรับด้วยมือ |
| points | คะแนน (ติดลบได้ เมื่อหักคืน) |
| source | `attendance`, `ontime_bonus`, `streak_bonus`, `merit` (บันทึกความดี), `manual`, `reversal`, `correction` (ส่วนต่างเมื่อแก้คะแนนกิจกรรมหลังส่งออกแล้ว) |
| reason, createdAt, createdBy | ที่มา |
| exportedBatchId, exportedAt | ชุดการส่งออกคะแนนพฤติกรรม (null = ยังไม่ส่ง) |
| reversalOf | อ้างถึงรายการเดิมที่หักคืน |
| revoked | true = รายการที่ส่งออกแล้วและถูกหักคืนไปแล้ว |

รหัสเอกสารของคะแนนจากกิจกรรม: `<activityId>_<studentId>_<source>` (กันบันทึกซ้ำ)

### `results/{semesterId}_{studentId}` (CF)
| ฟิลด์ | ความหมาย |
| --- | --- |
| rule | `share` \| `sum` วิธีคิดที่ใช้ (ดู `semesters.hoursRule`) |
| status, statusLabel | `pass`, `pass_remedial`, `at_risk`, `fail`, `in_progress` |
| requiredHours, awardedHours | ชั่วโมงของชั้น, ชั่วโมงสาธารณประโยชน์ที่ได้รับ (= requiredHours × earnedHours ÷ baseHours) |
| baseHours, thresholdHours, leaveHours | ชั่วโมงอบรมทั้งหมดที่ใช้คิด (ไม่รวมที่ลา), เกณฑ์ (= baseHours × passPercent), ชั่วโมงที่ลา · แบบ `sum`: baseHours = กำหนด − ลา |
| earnedHours, remedialHours, remainingHours, shortHours, percent | ชั่วโมงอบรมที่ผ่าน, ส่วนที่ได้จากการซ่อม, กิจกรรมที่ยังไม่ถึง, ต้องซ่อมอีก, ร้อยละ (ปัดลง) |
| reasons | `[{code: "F1"\|"F2"\|"F3"\|"F4", text, activities[]}]` |
| activities | `[{id, name, start?, hours, earned, state, remedial, counts, remedialFor?, was?, presence?, full?}]` presence = อยู่ร่วมกี่ %, full = เข้าร่วมครบ, was = สถานะก่อนซ่อมผ่าน · state: attended, remedied (ผ่านซ่อมแล้ว), partial, no_checkout, absent, leave, fraud, upcoming |
| points | คะแนนรวมในภาค |
| studentName, classId, classLabel, gradeLevel, number, semesterId, studentId, finalized | |
| computedAt | เวลาที่ผลเปลี่ยนล่าสุด · งานประจำคืนและการประมวลผลทั้งภาคข้ามคนที่ผลเหมือนเดิม (เวลาที่ประมวลผลทั้งโรงเรียนล่าสุดอยู่ที่ `summaries.updatedAt`) |

### `summaries/sem_{semesterId}` (CF) — สรุปสำหรับ Dashboard
`totals` {students, pass, pass_remedial, at_risk, fail, in_progress}, `byGrade`, `byClass` {label, grade, students, สถานะ…, expected, attended, onTime, points, rate}, `activities[]` {id, name, type, date, week, start, hours, isRemedial, countsHours, status, totals {e,a,o,c}, perClass {classId: {e,a,o,c}}}, `participationRate`, `onTimeRate`, `pointsTotal`, `updatedAt`, `finalized` (ปิดภาคเรียนแล้ว)
(e = เป้าหมาย, a = เข้าร่วม, o = ตรงเวลา, c = ได้ชั่วโมง)
นับเฉพาะกิจกรรมที่ปิดแล้วหรือหมดเวลาแล้ว (กิจกรรมที่กำลังดำเนินอยู่ไม่ถูกนับเป็น “ไม่เข้าร่วม”) · ใช้ทั้ง Dashboard, รายงานผู้บริหาร A4 (`/t/executive`) และจอ LED (`/led`)

### `summaries/day_{YYYY-MM-DD}` (CF) — สรุปประจำวัน
`date`, `activities[]`, `totals`, `participationRate`, `onTimeRate`, `pdfPath`, `pdfAt`, `updatedAt`

### `kiosks/{kioskId}` (CF · iPad อัปเดตได้เฉพาะ `stats`)
`name`, `status` (`unpaired`/`active`/`revoked`), `publicKeyJwk` (ECDSA P-256 ใช้ตรวจลายมือชื่อคิว), `deviceLabel`, `pairedAt`, `pairGen` (ครั้งที่จับคู่ เพิ่มทุกครั้งที่จับคู่สำเร็จ — token ของ iPad มี claim `kg` ต้องเท่ากับค่านี้ ทั้ง Cloud Functions และ Security Rules ตรวจ จึงเซสชันจากการจับคู่ครั้งก่อนหลุดทันที), `pairing` {issuedAt, expiresAt, issuedBy} (มีรหัสรอใช้ — ไม่เก็บตัวรหัส), `reactivatedAt`, `revokedAt`, `measuredRate` {face, qr} (คน/นาที ค่าเฉลี่ยถ่วงน้ำหนัก), `measuredSamples`, `stats` {lastSeen, activityId, openedAt, lastSyncAt, ratePerMin, queue, processed, online, mode}

### ข้อมูลที่ client เข้าถึงไม่ได้ (CF เท่านั้น)

| คอลเลกชัน | ข้อมูล |
| --- | --- |
| `kioskSecrets/{kioskId}` | `exitPin` {salt, iterations, hash} (PBKDF2-SHA256) |
| `kioskPairings/{code}` | `kioskId`, `expiresAt`, `issuedBy`, `issuedAt` — ใช้ครั้งเดียว 15 นาที · ออกรหัสใหม่/จับคู่สำเร็จ/ยกเลิกเครื่อง จะลบรหัสอื่นที่ค้างของเครื่องนั้นทั้งหมด (มีรหัสใช้ได้เพียงรหัสเดียวต่อเครื่อง) |
| `kioskItems/{itemId}` | ผลของรายการจาก iPad (กันส่งซ้ำ ลบอัตโนมัติหลัง 30 วัน) |
| `emailIndex/{email}` | `{type: "teacher", teacherId}` หรือ `{type: "student", studentId}` |
| `deviceIndex/{deviceId}` | `studentIds[]` (ติดธงเมื่อเครื่องเดียวใช้หลายรหัส) |
| `loginAttempts/{key}` | `fails`, `lockedUntil` (ล็อก 15 นาทีเมื่อผิด 5 ครั้ง) |
| `fcmTokens/{token}` | `uid`, `topics[]` |

### `deviceRequests/{studentId}` (CF)
`studentId`, `studentName`, `classId`, `fromDeviceId`, `toDeviceId`, `toLabel`, `reason`, `status`, `createdAt`, `reviewedBy`, `reviewerName`, `reviewedAt`, `note`

### `auditLogs/{id}` (CF) — ทุกการแก้ไขโดยครู/ผู้ดูแลระบบ
`at`, `actorUid`, `actorName`, `action`, `target` (path), `reason`, `before`, `after`, `meta`

### `exportBatches/{batchId}` (CF)
`createdAt`, `createdBy`, `createdByName`, `semesterId` / `from` / `to`, `rangeText`, `columns`, `sheetName`, `rows[]` {studentId, fullName, classLabel, classId, number, points, detail, dateRange}, `count`, `entryCount`

---

## Realtime Database

### `/presence/{uid}/{sessionId}`

| ฟิลด์ | ชนิด | เขียนโดย | ความหมาย |
| --- | --- | --- | --- |
| deviceId | string | CF (`registerSession`) | รหัสเครื่อง (สุ่มครั้งแรกเก็บในเครื่อง) |
| label, platform | string | CF | ชื่อเครื่อง เช่น “iPhone · Safari (แอป)” |
| createdAt | number (ms) | CF | |
| lastActive | number (ms) | Client (`onDisconnect`) / CF | ใช้งานล่าสุด (เกิน 7 วันหมดอายุ) |
| online | boolean | Client (`onDisconnect`) | ออนไลน์อยู่หรือไม่ |

session ที่ยังใช้งาน = มี `deviceId` และ `lastActive` ไม่เกิน `sessionTtlDays` · เครื่อง iPad ไม่ลงทะเบียน session

### `/roomLive/{semesterId}/{activityId}` (CF เท่านั้น)
ยอดรายห้องของกิจกรรมที่กำลังจัด ใช้แสดงคะแนนห้องแบบเรียลไทม์ มีแต่จำนวน ไม่มีชื่อหรือรหัสนักเรียน · ลบเมื่อปิดกิจกรรมและคิดคะแนนจริงแล้ว

---

## Cloud Storage

| ตำแหน่ง | เนื้อหา | เขียนโดย |
| --- | --- | --- |
| `faces/{studentId}/thumb.jpg` | ภาพย่อใบหน้าตอนลงทะเบียน (≤120 KB) | CF |
| `leaves/{studentId}/{file}` | ไฟล์แนบใบลา (รูป/PDF ≤5 MB) | นักเรียน |
| `appeals/{studentId}/{file}` | หลักฐานคำร้อง | นักเรียน |
| `activities/{activityId}/photos/{file}` | รูปกิจกรรม (≤10 MB) | ครูผู้รับผิดชอบ/ฝ่ายกิจการฯ |
| `requestUploads/{teacherId}/{file}` | ไฟล์แนบคำขอจัดกิจกรรมที่เพิ่งอัปโหลด (รูป/PDF ≤5 MB) ย้ายไป `activityRequests/` เมื่อส่งคำขอ ที่ไม่ได้ส่งลบเองใน 1 วัน | ครูผู้ขอ |
| `activityRequests/{teacherId}/{file}` | ไฟล์แนบคำขอจัดกิจกรรมที่ส่งแล้ว | CF |
| `reports/daily/{YYYY-MM-DD}.pdf` | รายงานประจำวัน 17:00 น. | CF |
| `branding/{file}` | โลโก้ (ทางเลือก) | ผู้ดูแลระบบ |

## ข้อมูลบน iPad (IndexedDB `cwk-kiosk`)

| key | เนื้อหา |
| --- | --- |
| `signKey` | คู่กุญแจ ECDSA P-256 (private key ส่งออกไม่ได้) |
| `config` | `{kioskId, name, exitPin}` |
| `pkg` + `pkgKey` | แพ็กเกจ descriptor ของกิจกรรม เข้ารหัส AES-GCM 256 (กุญแจใหม่ทุกครั้ง ลบเมื่อปิดกิจกรรม) |
| `queue` (store) | รายการเช็กอินที่ลงเวลาและลายมือชื่อเครื่อง รอส่ง |
