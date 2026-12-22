# รายงานสรุปโครงการและคู่มือตรวจสอบงาน (Audit Handoff Brief)
**โครงการ**: ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (`gpc-drafter-web` `v1.2.0` — ปิดข้อบกพร่อง Audit ครบ 27 ข้อ + แยกคอมโพเนนต์ย่อยเรียบร้อย)
**วันที่อัปเดตล่าสุด**: 22 ธันวาคม 2569 (2026-12-22)

---

## ๑. ข้อมูลอ้างอิงโครงการและตำแหน่งไฟล์หลัก (Paths & Coordinates)

* **โฟลเดอร์งานหลักบนเครื่อง (Active Workspace)**: `C:\APP\gpc-drafter-web`
* **Clean Git Worktree (สำหรับ Commit/Push ขึ้น GitHub)**: `C:\Users\polic\.codex\worktrees\ai-harness\APP\gpc-drafter-web`
* **โมเดล & สคริปต์ OCR ที่ใช้งานร่วมกันบนเครื่อง**:
  * `C:\APP\scripts\ocr_processor.py`
  * `C:\APP\tools\openthai2-ocr-text\` (`det.onnx`, `rec.onnx`, `rec2.onnx`, `judge9.onnx`, `dewarp/`, `runtime/line_engine.py` — รุ่น `iapp/OpenThai2.2-OCR-Text-20261127` `v2.2.1`)
* **GitHub Repository**: `golfamonthep/GPC-Legal-Decision-Drafting-Case-Management-System`
  * Branch: `main` และ `codex/ai-harness`
* **Vercel Production (เว็บไซต์ส่วนตัว พล.ต.อ.วิเชียร พจน์โพธิ์ศรี)**:
  * URL: `https://gpc-drafter-web.vercel.app`
  * Vercel Project ID: `prj_ekqP7stVhjVprhHrJQpNh7SNuo9m` (`Root Directory = gpc-drafter-web`)
  * Storage: Private Vercel Blob (`gpc-drafter-store`, region `sin1`, path `gpc-drafter/store-v1.json`) พร้อม conditional write (`blobHead()` ETag + `allowOverwrite: true` + `ifMatch` 6x retry) + รองรับ PostgreSQL (`DATABASE_URL`, fail-closed)
* **Tech Stack**:
  * Next.js `16.4.6` (App Router + Webpack + `src/proxy.ts`), React `19.2.4`, TypeScript `5`, Tailwind CSS `4`
  * PDF & Word: `pdfjs-dist@4.10.38`, `docx@9.7.1`, `pizzip@3.2.0` (test)
  * Storage: `@vercel/blob@3.0.0`, `pg@8.22.0`
  * Local OCR Runtime: Python `3.11` (`onnxruntime`, `opencv-python-headless`, `numpy`, `Pillow`, `pypdfium2`, `pyclipper`)

*(หมายเหตุ: มีโปรเจกต์ต้นแบบออฟไลน์ Python รุ่นแรกอยู่ที่ `C:\APP\decision-intake-app` พอร์ต `4320` แยกต่างหาก ไม่เกี่ยวข้องกับรันไทม์ของ `gpc-drafter-web`)*

---

## ๒. ขอบเขตงานและข้อกำหนดทางธุรกิจ (Functional Scope & Hard Guardrails)

### ๒.๑ หน้าที่หลักของระบบ
สนับสนุนนิติกร ก.พ.ค.ตร. นำเข้าไฟล์ PDF เอกสารในสำนวนตามลำดับเวลา ๖ กล่อง:
1. คำร้องทุกข์ (`complaint`)
2. คำแก้คำร้องทุกข์ ครั้งที่ ๑ (`response_1`) — รองรับหลายคู่กรณี
3. คำชี้แจงคำร้องทุกข์ (`explanation`)
4. คำโต้แย้ง/คัดค้านคำแก้คำร้องทุกข์ (`rebuttal_1`)
5. คำแก้คำร้องทุกข์ เพิ่มเติม (`response_next`) — เพิ่มรอบได้ไม่จำกัด
6. คำโต้แย้งฯ เพิ่มเติม (`rebuttal_next`) — เพิ่มรอบได้ไม่จำกัด

ขั้นตอนทำงาน: อัปโหลด PDF (เลือกเฉพาะหน้าที่ต้องการได้) → อ่านข้อความดิจิทัล / สแกนด้วย OpenThai 2.2.1 OCR → วิเคราะห์อักขระและตัวเลขอย่างละเอียดก่อนพรีวิว → นำเข้าต่อท้ายฉบับร่างโดยไม่เขียนทับส่วนที่นิติกรล็อกแก้ (`409 BLOCK_LOCKED` + ปุ่ม `ปลดล็อก`) → ส่งออกไฟล์ Microsoft Word (`.docx`) มาตรฐาน ก.พ.ค.ตร. (`A4`, `TH SarabunPSK` ๑๘ pt, ตราครุฑหน้าแรก, เลขหน้าไทย `w:fmt="thaiNumbers"`, `thaiDistribute`, เลขไทยทั้งฉบับ, กรอบลงนามกรรมการ ๗ ท่าน, ข้อเสนอข้อความกระบวนพิจารณาต้องกดยืนยันก่อนออกใน Word)

### ๒.๒ ข้อห้ามเด็ดขาด
* **ห้ามสร้างหรือแต่งเติมส่วนดุลยพินิจ/คำวินิจฉัยเอง**: ระบบเป็นเครื่องมือสนับสนุนการนำข้อมูลเอกสารเข้าสู่ฉบับร่างเท่านั้น ส่วนดุลยพินิจเว้นโครงหัวข้อว่างไว้ให้นิติกรจัดทำต่อ

### ๒.๓ สถาปัตยกรรม ๒ โหมดในโค้ดเบสเดียว
1. **โหมดโปรแกรมติดตั้งบนเครื่องนิติกร (`LOCAL_OFFICER_MODE=1` บน Windows PC/Laptop, ผูก `127.0.0.1:3010` เท่านั้น)**:
   * **ไม่ต้องกรอกรหัสผ่าน** เมื่อเปิดใช้งานบนเครื่องนิติกร (บังคับ fail-closed ห้ามเปิดโหมดนี้บน Vercel เด็ดขาดแม้เผลอตั้ง `LOCAL_OFFICER_MODE=1` ใน env)
   * เก็บฐานข้อมูลสำนวนในเครื่อง (`data/drafter-store.json` พร้อม lockfile + atomic rename + `.bak` + `StoreCorruptError`) และตั้งค่าเครื่อง (`data/officer-config.json` เขียน UTF-8 no-BOM + strip BOM)
   * รัน **Warm OpenThai 2.2.1 OCR Worker** (`desktop-kit/ocr_worker.py` พอร์ต `127.0.0.1:4325`, Python stdlib ล้วน) โหลด `det.onnx` + `rec.onnx` + `rec2.onnx` + `judge9.onnx` ค้างใน RAM (~0.3–0.45 วินาที/หน้า, ค่า API ๐ บาท)
   * เลือกเฉพาะหน้า PDF ที่ต้องการอ่านได้ก่อนเริ่ม OCR (รองรับทั้งเลขไทย–อารบิก เช่น `2-3, 8` หรือ `๒ - ๓`) และเก็บภาพหน้า PDF เทียบข้างใน IndexedDB ของเบราว์เซอร์
   * กดปุ่ม **`ส่งขึ้นเว็บท่านกรรมการ`** ๑ คลิก เพื่ออัปโหลดสำนวนล่าสุดผ่าน HTTPS (`x-sync-token`, ตรวจขนาด UTF-8 ≤ 4 MB, ตรวจใบตอบรับ JSON จริง `UNVERIFIED_RECEIPT`, กันเขียนทับรุ่นใหม่กว่า `PORTAL_CONFLICT`)
   * ตรวจเช็คและสั่งอัปเดตโปรแกรมผ่านเน็ตได้ในคลิกเดียว (`desktop-kit/update-app.bat` หยุดโปรเซสก่อนสำรอง `data/drafter-store.json` + ตรวจความถูกต้อง JSON + `git pull` + `npm run build`)
2. **โหมดเว็บไซต์ส่วนตัว พล.ต.อ.วิเชียร (`https://gpc-drafter-web.vercel.app`)**:
   * **ล็อกรหัสผ่านเสมอ** (จำกัดบัญชีแข็งสูงสุดไม่เกิน ๑๐ คน `HARD_MAX_USERS_CAP = 10`, `scrypt` + 16-byte salt, HMAC-SHA256 `HttpOnly` cookie, Brute-force rate limit ๘ ครั้ง/๑๕ นาที, ตรวจ `isActive` ทุก API + ล้างคุกกี้เก่าอัตโนมัติบน 401 `/login?expired=1`)
   * แสดงรายชื่อสำนวนล่าสุดที่นิติกรแต่ละท่านส่งเข้ามา พร้อมป้าย **`ส่งโดย: <ชื่อนิติกร> · <วันเวลาล่าสุด>`**
   * คลิกสำนวนที่มีร่างแล้วจะเปิดแท็บ **`๓. ฉบับร่าง & Word`** ทันที และกด **`ส่งออก Word`** ได้ใน ๑ คลิก
   * หน้า **`จัดการระบบ`** (`AdminUsersModal.tsx`) มี ๓ แท็บ: รายชื่อบัญชี (≤ ๑๐ คน), **`เชื่อมเครื่องนิติกร`** (แสดง URL + คัดลอก Sync Token), และประวัติการใช้งาน (`Audit Log`)

### ๒.๔ ข้อกำหนด UI และอัตลักษณ์
* ธีมสีขาว–แดงเลือดหมูตำรวจ (`#7B1120`), ข้อความกระชับมาตรฐานมืออาชีพ
* ปุ่ม **`+ เปิดงานใหม่`** มีจุดเดียวที่แถบซ้าย
* บล็อกรูปตัดพื้นหลังโปร่งใส **พล.ต.อ.วิเชียร พจน์โพธิ์ศรี** (`public/wichian-portrait.png`) เป็นแถบแดงเข้ม (`#660C18`) ตัวอักษรขาวอยู่ล่างสุด (`<footer>`) จุดเดียว พร้อมโลโก้ ก.พ.ค.ตร. โปร่งใส (`public/kpkt-logo.png`)

---

## ๓. โครงสร้างโฟลเดอร์และไฟล์ทั้งหมด (Directory Structure)

```text
C:\APP\
├── scripts\
│   └── ocr_processor.py                         # สคริปต์กลาง OpenThai 2.2.1 OCR
├── tools\
│   └── openthai2-ocr-text\                      # โมเดล ONNX OpenThai 2.2.1 (~8 MB: det, rec, rec2, judge9, dewarp, runtime)
└── gpc-drafter-web\                             # โฟลเดอร์หลักของระบบ (Next.js Root Directory บน Vercel)
    ├── .env.example                             # ตัวอย่างตัวแปรแวดล้อม (ห้าม commit .env.local)
    ├── .gitignore                               # กัน node_modules/, .next/, data/, .env.local, __pycache__/, *.pyc
    ├── AUDIT_HANDOFF.md                         # ไฟล์สรุปฉบับนี้
    ├── next.config.ts                           # ตั้งค่า Next.js + security headers
    ├── package.json                             # v1.2.0, scripts: dev / build / start / start:officer / lint / typecheck / test
    ├── postcss.config.mjs                       # Tailwind CSS v4
    ├── tsconfig.json
    ├── README.md
    ├── desktop-kit\                             # ชุดติดตั้งและรันบนเครื่องคอม/โน้ตบุ๊กของนิติกร (Windows)
    │   ├── install-officer.bat                  # ติดตั้งครั้งเดียว: ชื่อนิติกร + Sync Token + pip(pyclipper)/npm/build + UTF-8 no-BOM
    │   ├── start-officer.bat                    # เปิดงานประจำวัน: สตาร์ท Warm OCR (4325) + แอป (127.0.0.1:3010) + บันทึก PID
    │   ├── update-app.bat                       # อัปเดตผ่านเน็ต: หยุดก่อน -> สำรอง+ตรวจ JSON -> git pull -> build -> start
    │   ├── stop-officer.bat                     # ปิดเฉพาะโปรเซสของระบบ (ตรวจ PID และ command-line ownership)
    │   ├── ocr_worker.py                        # Warm OpenThai 2.2.1 HTTP Worker (127.0.0.1:4325, Python stdlib ล้วน)
    │   └── README-OFFICER.md                    # คู่มือย่อ 1 หน้าสำหรับนิติกร
    ├── public\
    │   ├── garuda.png                           # ตราครุฑสำหรับฝังในไฟล์ Word (.docx)
    │   ├── kpkt-logo.png                        # โลโก้ ก.พ.ค.ตร. พื้นหลังโปร่งใส (502x512)
    │   ├── wichian-portrait.png                 # รูป พล.ต.อ.วิเชียร พื้นหลังโปร่งใส (445x920)
    │   └── pdfjs\                               # pdf.worker.min.mjs, cmaps/, standard_fonts/ สำหรับอ่าน PDF ในเบราว์เซอร์
    ├── src\
    │   ├── proxy.ts                             # Next.js 16 Proxy Middleware (ตรวจ HMAC cookie / ข้ามเมื่อ LOCAL_OFFICER_MODE=1)
    │   ├── app\
    │   │   ├── globals.css
    │   │   ├── layout.tsx
    │   │   ├── page.tsx                         # หน้าหลัก (mount DrafterWorkspace)
    │   │   ├── login\page.tsx                   # หน้าล็อกอินสำหรับเว็บส่วนตัว พล.ต.อ.
    │   │   └── api\
    │   │       ├── health\route.ts              # GET สถานะระบบ, appVersion, commitSha, storage, ocr, syncConfigured
    │   │       ├── auth\{login,logout,me}\route.ts
    │   │       ├── users\{route.ts,[id]\route.ts}
    │   │       ├── audit\route.ts
    │   │       ├── cases\{route.ts,[id]\route.ts,[id]\export-docx\route.ts}
    │   │       ├── export-docx\route.ts         # POST สร้าง Word แบบ stateless (กรณี fallback browser_local)
    │   │       ├── ocr\route.ts                 # GET/POST ประมวลผล OCR (Warm Worker -> Local Python -> iApp Cloud API)
    │   │       ├── sync\{push,ping,info}\route.ts
    │   │       └── local\{config,sync,update}\route.ts
    │   ├── components\
    │   │   ├── DrafterWorkspace.tsx             # หน้าจอหลัก 3 แท็บ (รองรับ dirtyBlockIds, sequence/AbortController, Escape)
    │   │   ├── DraftA4Preview.tsx               # พรีวิวกระดาษ A4 มาตรฐาน ก.พ.ค.ตร. (แยกข้อเสนอรอยืนยันจากเนื้อหาจริง)
    │   │   ├── CaseMetaModal.tsx                # Modal เปิดงานใหม่/แก้ไขหัวเรื่อง (role="dialog", htmlFor/id ครบทุกช่อง)
    │   │   ├── SafetyGuardModal.tsx             # Modal เตือนตัวเลขเสี่ยง/ต่างกัน ๑ หลักก่อนนำเข้าหรือส่งออก Word
    │   │   ├── AdminUsersModal.tsx              # Modal จัดการบัญชี <=10 คน + แท็บเชื่อมเครื่องนิติกร + Audit Log
    │   │   ├── OfficerSettingsModal.tsx         # Modal ตั้งค่าเครื่องนิติกร + ทดสอบซิงค์ + ตรวจ/อัปเดตโปรแกรม
    │   │   ├── pdfClientProcessor.ts            # นับหน้า PDF, อ่าน PDF ดิจิทัลด้วย PDF.js, แปลงหน้าสแกนส่ง /api/ocr + IndexedDB previews
    │   │   └── browserCaseOps.ts                # IndexedDB fallback ใช้ตรรกะร่วมกับ server ผ่าน src/lib/caseActions.ts
    │   └── lib\
    │       ├── types.ts                         # TypeScript types + INTAKE_SLOT_CATALOG + DEFAULT_COMMITTEE_MEMBERS (7 ท่าน)
    │       ├── caseActions.ts                   # ตรรกะจัดการสำนวนกลาง (save_and_append_document, unlock_block, confirm_block, delete_document)
    │       ├── auth.ts                          # scrypt password hashing, HMAC-SHA256 session token, HARD_MAX_USERS_CAP = 10
    │       ├── localMode.ts                     # isLocalOfficerMode (fail-closed บน Vercel), strip BOM, compareSemver, MAX_SYNC_PAYLOAD_BYTES
    │       ├── sessionServer.ts                 # getActiveSession (local synthetic session vs verified DB cookie session)
    │       ├── db.ts                            # Persistence 4 ชั้น: PostgreSQL (fail-closed) -> Private Vercel Blob (blobHead ETag + ifMatch) -> Local JSON (lockfile+atomic) -> Browser Local
    │       ├── ocrClient.ts                     # เรียก Warm Worker (4325) -> fallback Python CLI -> Cloud OCR (avg_confidence: null)
    │       ├── proofreader.ts                   # parsePageSelection, cleanDocumentBody, proofreadText, applySafeFixes, reconcileAuditsAfterEdit, detectCrossDocDiscrepancies
    │       ├── draftComposer.ts                 # appendDocumentToDraftPure (ล็อกบล็อก `409`, pendingConfirmation), assembleFullPreviewModel
    │       └── docxExporter.ts                  # buildOfficialDecisionDocxBuffer (A4, TH SarabunPSK 18pt, ตราครุฑ, w:fmt="thaiNumbers")
    └── tests\
        └── drafter.test.ts                      # Unit Tests 10 suites ครอบคลุม GPC-01..GPC-27 (isolated temp dir)
```

---

## ๔. รายการ API Endpoints และขอบเขตความปลอดภัย

| Endpoint | Method | Auth / Trust Boundary | หน้าที่ |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Public | คืนสถานะระบบ, `appVersion`, `commitSha`, `storage`, `ocr`, `syncConfigured` (ไม่คืน secret) |
| `/api/auth/login` | `POST` | Public + Rate Limit (8/15m) | ตรวจสอบรหัสผ่าน (`scrypt`), ออก `HttpOnly` HMAC cookie |
| `/api/auth/logout` | `POST` | Public | ลบ session cookie |
| `/api/auth/me` | `GET` | Session หรือ Local Officer Mode | คืนข้อมูลผู้ใช้, โหมดเครื่องนิติกร, ความสามารถ OCR (ล้าง cookie เมื่อ 401) |
| `/api/users`, `/api/users/[id]` | `GET/POST/PATCH/DELETE` | `ADMIN` Session | จัดการบัญชี ≤ 10 คน (`UserSeatLimitError`, `HARD_MAX_USERS_CAP = 10`) |
| `/api/audit` | `GET` | `ADMIN` Session | ดูประวัติการทำงานและการรับซิงค์จากนิติกร |
| `/api/cases`, `/api/cases/[id]` | `GET/POST/PATCH/DELETE` | Session หรือ Local Officer Mode | จัดการสำนวน, `save_and_append_document`, `unlock_block`, `confirm_block` (Optimistic Lock `409`) |
| `/api/cases/[id]/export-docx` | `GET` | Session หรือ Local Officer Mode | สร้างและดาวน์โหลดไฟล์ Word `.docx` ๑๘ pt พร้อมตราครุฑและเลขหน้าไทย (`mutateCase` ไม่ย้อนรุ่น) |
| `/api/export-docx` | `POST` | Session หรือ Local Officer Mode | สร้าง Word แบบ stateless (fallback `browser_local`) |
| `/api/ocr` | `GET/POST` | Session หรือ Local Officer Mode | สแกน OCR: Warm Worker (`4325`) → Python CLI → iApp Cloud API (รองรับ Local-only strict mode) |
| `/api/sync/push` | `POST` | Header `x-sync-token` (`timingSafeEqual`) | รับสำนวนจากเครื่องนิติกร (UTF-8 ≤ 4 MB, ตรวจ `PORTAL_CONFLICT`, `ifMatch` retry, Audit Log) |
| `/api/sync/ping` | `GET` | Header `x-sync-token` (`timingSafeEqual`) | ทดสอบเชื่อมต่อระหว่างเครื่องนิติกรกับเว็บส่วนตัว |
| `/api/sync/info` | `GET` | `ADMIN` Session Only | คืน Portal URL และ Sync Token สำหรับคัดลอกไปใส่เครื่องนิติกร |
| `/api/local/config` | `GET/PATCH` | `isLocalOfficerMode()` Only (403 on Vercel) | อ่าน/บันทึก `data/officer-config.json` (บังคับ URL `https://` หรือ loopback, strip BOM) |
| `/api/local/sync` | `POST` | `isLocalOfficerMode()` Only (403 on Vercel) | ส่งสำนวน (`caseId`) หรือ `pingOnly` ไปยัง Portal (ตรวจใบตอบรับ JSON จริง `UNVERIFIED_RECEIPT`) |
| `/api/local/update` | `GET/POST` | `isLocalOfficerMode()` Only (403 on Vercel) | เช็คเวอร์ชันด้วย `compareSemver` เทียบ `/api/health` ของเว็บ และเปิดหน้าต่าง `desktop-kit\update-app.bat` |

---

## ๕. ตัวแปรแวดล้อม (Environment Variables — ระบุเฉพาะชื่อคีย์)

* **บน Vercel (`https://gpc-drafter-web.vercel.app`)**:
  * `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `MAX_USERS`, `BLOB_READ_WRITE_TOKEN`, `PORTAL_SYNC_TOKEN`
  * *(ทางเลือกสำหรับขยายระบบในอนาคต)*: `DATABASE_URL`, `IAPP_API_KEY`
* **บนเครื่องนิติกร (`C:\APP\gpc-drafter-web\.env.local`, gitignored)**:
  * `LOCAL_OFFICER_MODE=1`, `OFFICER_NAME`, `PORTAL_SYNC_URL`, `PORTAL_SYNC_TOKEN`, `LOCAL_OCR_WORKER_URL=http://127.0.0.1:4325`

---

## ๖. ผลการทดสอบที่ดำเนินการแล้ว (Verification Evidence — `v1.2.0`)

1. `npm test` (`tests/drafter.test.ts`): **10/10 ผ่าน** ครอบคลุม `GPC-01`–`GPC-27` ใน isolated temp dir ไม่แตะฐานข้อมูลจริง
2. `npm run lint` & `npm run typecheck` (`tsc --noEmit`): **0 errors**
3. `npm run build` (`next build --webpack`): **ผ่านครบ 21 routes + Proxy Middleware**
4. `python -m py_compile desktop-kit/ocr_worker.py`: **0 errors**
5. **Deep DOCX XML Verification**: ตรวจ XML ในไฟล์ `.docx` จริง — A4 (`w:w`/`w:h`), ขอบกระดาษ (`w:pgMar`), `TH SarabunPSK`, `sz=36` (18 pt), `thaiDistribute`, `w:fmt="thaiNumbers"`, ตราครุฑ (`word/media/image1.png`), กรรมการ ๗ ท่านครบ, บล็อก `pendingConfirmation` ไม่หลุดเข้าไฟล์ Word, เลขดำว่างไม่เดาปี `๒๕๖๙`
6. **Windows Desktop-Kit Verification**:
   * Warm OpenThai 2.2.1 OCR Worker (`127.0.0.1:4325`): `judge9=True`, `rec2=True`, อ่านภาษาไทยใน `0.430s` (`conf=0.9749`)
   * `GPC-17` PID Ownership: ทดสอบรันเซิร์ฟเวอร์จำลองอื่นบนพอร์ต `3010` แล้วสั่ง `stop-officer.bat` — โปรเซสอื่นไม่ถูกปิด
   * `GPC-26` UTF-8 No-BOM: ทดสอบเขียนชื่อนิติกรภาษาไทยด้วย PowerShell `UTF8Encoding($false)` — ไม่มี UTF-8 BOM และอ่าน JSON ผ่านครบ
7. **Concurrent Vercel Blob Sync & Browser E2E Verification**:
   * ทดสอบซิงค์พร้อมกัน ๒ สำนวนขึ้น Private Vercel Blob จริง — สำเร็จทั้งคู่ `200 OK` ข้อมูลไม่หาย (`blobHead()` ETag + `allowOverwrite: true` + `ifMatch`)
   * ตรวจ E2E บนเบราว์เซอร์จริงทั้งเครื่องนิติกร (`http://127.0.0.1:3010`) และเว็บส่วนตัว (`https://gpc-drafter-web.vercel.app`) พร้อมลบข้อมูลทดสอบออกทั้งหมด
