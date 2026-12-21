# ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.

ระบบสนับสนุนนิติกร ก.พ.ค.ตร. ในการจัดทำฉบับร่างคำวินิจฉัยจากไฟล์ PDF ๖ กล่องตามลำดับเวลา ตรวจอักขระและตัวเลขห้ามผิด นำเข้าต่อท้ายฉบับร่างโดยไม่ทับส่วนที่ล็อกแก้ และส่งออกเป็น Microsoft Word (`.docx`) มาตรฐาน `TH SarabunPSK` ๑๘ pt พร้อมตราครุฑ

## สองโหมดการทำงานในโค้ดเบสเดียว
1. **โหมดเครื่องนิติกร (`LOCAL_OFFICER_MODE=1` · เฉพาะ `127.0.0.1:3010`)**:
   - ติดตั้งบนคอมพิวเตอร์/โน้ตบุ๊กของนิติกรเองผ่าน `desktop-kit\install-officer.bat` (ต้องมีโฟลเดอร์ `gpc-drafter-web\`, `scripts\` และ `tools\openthai2-ocr-text\` ครบ)
   - ไม่ต้องใส่รหัสผ่านบนเครื่องเจ้าของ (ผูกเฉพาะ loopback `127.0.0.1` และบังคับปิดโหมดนี้บน Vercel เสมอ)
   - รัน **OpenThai 2.2.1 OCR Warm Worker** (`127.0.0.1:4325`) ออฟไลน์ในเครื่องฟรี ๐ บาท และส่งสำนวนล่าสุดขึ้นเว็บส่วนตัว พล.ต.อ. ด้วยปุ่มเดียวผ่าน `PORTAL_SYNC_TOKEN`
2. **โหมดเว็บไซต์ส่วนตัวบน Vercel (`https://gpc-drafter-web.vercel.app`)**:
   - ล็อกรหัสผ่านเสมอ จำกัดสิทธิ์สูงสุด **๑๐ บัญชี** (`scrypt` + salt, `HttpOnly` HMAC-SHA256 cookie, Rate Limit ๘ ครั้ง/๑๕ นาที, Optimistic Locking `409`)
   - ตั้งค่า Environment Variables บน Vercel: `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` *(ควรตั้งรหัสผ่านแข็งแรงและเปลี่ยนจากค่าตั้งต้นทันที)*, `MAX_USERS=10`, `PORTAL_SYNC_TOKEN`, และ `BLOB_READ_WRITE_TOKEN` หรือ `DATABASE_URL`

## การทดสอบและตรวจสอบโค้ด
> ชุดทดสอบ `npm test` แยกสร้างโฟลเดอร์ชั่วคราวใน `os.tmpdir()` อัตโนมัติและปิดการเชื่อมต่อคลาวด์ ไม่แตะต้องไฟล์ `data/drafter-store.json` จริง

```powershell
npm test          # รันชุดทดสอบอัตโนมัติใน temp dir แยกอิสระ
npm run lint      # ตรวจ static analysis / TypeScript
npm run typecheck # ตรวจ TypeScript
npm run build     # ทดสอบ build สำหรับ production
```
