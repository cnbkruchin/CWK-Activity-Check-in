# ติดตั้งระบบ CWK Activity Check-in

<walkthrough-tutorial-duration duration="20"></walkthrough-tutorial-duration>

ติดตั้งระบบบันทึกการเข้าร่วมกิจกรรม โรงเรียนจุนวิทยาคม ลงโปรเจกต์ Firebase ที่สร้างไว้แล้ว
ใช้คำสั่งเดียว ไม่ต้องตอบคำถาม

กด **Start** เพื่อเริ่ม

## เลือกโปรเจกต์ Firebase

<walkthrough-project-setup billing="true"></walkthrough-project-setup>

เลือกโปรเจกต์ Firebase ที่สร้างไว้แล้ว (ต้องเปิดแพ็กเกจ **Blaze** แล้ว)

ถ้ายังไม่ได้เปิด Blaze ตัวติดตั้งจะแสดงลิงก์ให้เปิด แล้วรอให้กด Enter เพื่อทำต่อ

## ติดตั้ง

กดไอคอน **Copy to Cloud Shell** ที่มุมขวาของคำสั่ง แล้วกด Enter ในหน้าต่าง terminal ด้านล่าง

```bash
bash install.sh --project {{project-id}} --auto
```

ตัวติดตั้งจะทำให้ทั้งหมด (ประมาณ 15–20 นาที)

- ใช้ฐานข้อมูล Firestore / Realtime Database / Storage ที่มีอยู่แล้ว และสร้างเฉพาะส่วนที่ยังไม่มี
- ตั้ง secret ของ QR, App Check, การแจ้งเตือนค่าใช้จ่ายรายเดือน และเปิดการเข้าสู่ระบบด้วย Google
- deploy Cloud Functions, Security Rules และหน้าเว็บ

ผู้ดูแลระบบคนแรกคือบัญชี Google ที่ใช้อยู่ในหน้านี้ (ถ้าต้องการบัญชีอื่น เพิ่ม `--admin อีเมล` ท้ายคำสั่ง)

## เข้าใช้ระบบ

เมื่อขึ้น **ติดตั้งเสร็จแล้ว**

1. เปิดลิงก์ `https://{{project-id}}.web.app`
2. กลุ่ม **ผู้ดูแลระบบ** → **เข้าสู่ระบบด้วย Google** ด้วยบัญชีผู้ดูแลระบบ
3. ทำในเว็บตามลำดับ: **ตั้งค่า** → **ภาคเรียน** → **ครู** → **นักเรียน** (นำเข้า Excel)

อัปเดตเป็นเวอร์ชันใหม่ภายหลัง: รันคำสั่งเดิมได้เลย ข้อมูลและบัตร QR เดิมใช้ได้ต่อ

<walkthrough-conclusion-trophy></walkthrough-conclusion-trophy>
