@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0\.."
set "APP_DIR=%CD%"
set "KIT_DIR=%APP_DIR%\desktop-kit"
for %%I in ("%APP_DIR%\..") do set "ROOT_DIR=%%~fI"

echo ====================================================================
echo   ติดตั้งโปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (สำหรับเครื่องนิติกร)
echo   - ใช้งานเฉพาะบนเครื่องนี้ (127.0.0.1) ไม่ต้องมีรหัสผ่าน
echo   - รัน OpenThai 2.2.1 OCR ออฟไลน์ฟรีบนเครื่อง (Warm RAM)
echo   - ส่งงานขึ้นเว็บส่วนตัว พล.ต.อ.วิเชียร พจน์โพธิ์ศรี ได้ในคลิกเดียว
echo ====================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ผิดพลาด] ไม่พบ Node.js ในเครื่อง กรุณาติดตั้ง Node.js LTS จาก https://nodejs.org ก่อนครับ
  pause
  exit /b 1
)

rem 1) Verify required sibling folders (scripts/ and tools/openthai2-ocr-text/) for offline OCR (GPC-16)
set "MISSING_FILES="
for %%F in (
  "%ROOT_DIR%\scripts\ocr_processor.py"
  "%ROOT_DIR%\tools\openthai2-ocr-text\det.onnx"
  "%ROOT_DIR%\tools\openthai2-ocr-text\rec.onnx"
  "%ROOT_DIR%\tools\openthai2-ocr-text\rec2.onnx"
  "%ROOT_DIR%\tools\openthai2-ocr-text\judge9.onnx"
  "%ROOT_DIR%\tools\openthai2-ocr-text\runtime\line_engine.py"
) do (
  if not exist "%%~F" (
    echo [ขาดไฟล์ OCR] %%~F
    set "MISSING_FILES=1"
  )
)
if defined MISSING_FILES (
  echo [ผิดพลาด] ชุดไฟล์ติดตั้งไม่ครบ ต้องมีโฟลเดอร์ gpc-drafter-web, scripts และ tools\openthai2-ocr-text ครบทั้ง ๓ โฟลเดอร์
  pause
  exit /b 1
)

rem 2) Locate Python safely with quoted paths (handles spaces/Thai paths — GPC-16)
set "PY_EXE="
for %%P in (
  "%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
  "%LOCALAPPDATA%\Programs\Python\Python313\python.exe"
  "C:\Python311\python.exe"
  "C:\Python312\python.exe"
) do (
  if not defined PY_EXE (
    if exist "%%~P" set "PY_EXE=%%~P"
  )
)
if not defined PY_EXE (
  where python >nul 2>&1 && set "PY_EXE=python"
)

if not defined PY_EXE (
  echo [ผิดพลาด] ไม่พบ Python 3.11+ ในเครื่อง — กรุณาติดตั้ง Python 3.11+ ก่อนติดตั้ง OpenThai 2.2 OCR
  pause
  exit /b 1
)

echo [1/4] ติดตั้งแพ็กเกจ OpenThai 2.2.1 OCR รวม pyclipper บน Python ("!PY_EXE!")...
"!PY_EXE!" -m pip install --quiet --disable-pip-version-check onnxruntime opencv-python-headless numpy pillow pypdfium2 pyclipper
if errorlevel 1 (
  echo [ผิดพลาด] ติดตั้งแพ็กเกจ Python ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่
  pause
  exit /b 1
)

"!PY_EXE!" -c "import onnxruntime, cv2, numpy, PIL, pypdfium2, pyclipper; print('OCR_DEPS_OK')"
if errorlevel 1 (
  echo [ผิดพลาด] ตรวจสอบการ import แพ็กเกจ Python OCR ไม่ผ่าน
  pause
  exit /b 1
)

echo.
set "CFG_PATH=%APP_DIR%\data\officer-config.json"
set "KEEP_EXISTING="
if exist "%CFG_PATH%" (
  set /p "KEEP_EXISTING=พบไฟล์ตั้งค่าเครื่องเดิมอยู่แล้ว ต้องการใช้ค่าเดิมต่อหรือไม่? (Y=ใช้ค่าเดิม / N=ตั้งค่าใหม่): "
)

if /i not "!KEEP_EXISTING!"=="Y" (
  set "OFFICER_NAME_INPUT="
  set /p "OFFICER_NAME_INPUT=กรอกชื่อนิติกรเจ้าของเครื่อง (เช่น พ.ต.ท. สมชาย ใจดี): "
  if "!OFFICER_NAME_INPUT!"=="" set "OFFICER_NAME_INPUT=นิติกร ก.พ.ค.ตร."

  set "PORTAL_URL_INPUT=https://gpc-drafter-web.vercel.app"
  set "SYNC_TOKEN_INPUT="
  set /p "SYNC_TOKEN_INPUT=วางรหัสเชื่อมต่อส่งงาน (Sync Token) จากผู้ดูแลระบบ (เว้นว่างไว้ใส่ทีหลังได้): "

  echo.
  echo [2/4] บันทึกค่าตั้งต้นเครื่องนิติกรแบบ UTF-8 ไม่มี BOM...
  if not exist "%APP_DIR%\data" mkdir "%APP_DIR%\data"
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$utf8NoBom = New-Object System.Text.UTF8Encoding($false); " ^
    "$envText = \"LOCAL_OFFICER_MODE=1`r`nOFFICER_NAME=$($env:OFFICER_NAME_INPUT)`r`nPORTAL_SYNC_URL=$($env:PORTAL_URL_INPUT)`r`nPORTAL_SYNC_TOKEN=$($env:SYNC_TOKEN_INPUT)`r`nLOCAL_OCR_WORKER_URL=http://127.0.0.1:4325`r`n\"; " ^
    "[System.IO.File]::WriteAllText((Join-Path $env:APP_DIR '.env.local'), $envText, $utf8NoBom); " ^
    "$cfg = [ordered]@{ officerName = $env:OFFICER_NAME_INPUT; portalUrl = $env:PORTAL_URL_INPUT; syncToken = $env:SYNC_TOKEN_INPUT; autoSyncOnDraft = $false }; " ^
    "[System.IO.File]::WriteAllText((Join-Path $env:APP_DIR 'data\officer-config.json'), ($cfg | ConvertTo-Json -Depth 4), $utf8NoBom)"
  if errorlevel 1 (
    echo [ผิดพลาด] บันทึกไฟล์ตั้งค่าไม่สำเร็จ
    pause
    exit /b 1
  )
) else (
  echo [2/4] คงไฟล์ตั้งค่าเครื่องเดิมไว้ตามต้องการ
)

echo.
echo [3/4] ติดตั้งและคอมไพล์ตัวโปรแกรม (รอสักครู่)...
call npm.cmd install --no-audit --no-fund
if errorlevel 1 (
  echo [ผิดพลาด] npm install ไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต
  pause
  exit /b 1
)
call npm.cmd run build
if errorlevel 1 (
  echo [ผิดพลาด] npm run build ไม่สำเร็จ
  pause
  exit /b 1
)

echo.
echo [4/4] สร้างไอคอนลัดบนหน้าจอ Desktop...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$desktop = [Environment]::GetFolderPath('Desktop'); " ^
  "$lnkPath = Join-Path $desktop 'ระบบร่างคำวินิจฉัย ก.พ.ค.ตร..lnk'; " ^
  "$sc = $ws.CreateShortcut($lnkPath); " ^
  "$sc.TargetPath = Join-Path $env:KIT_DIR 'start-officer.bat'; " ^
  "$sc.WorkingDirectory = $env:APP_DIR; " ^
  "$sc.WindowStyle = 7; " ^
  "$sc.Description = 'โปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (เครื่องนิติกร)'; " ^
  "$sc.Save()"

echo.
echo ====================================================================
echo   ติดตั้งเสร็จสมบูรณ์!
echo   - กดไอคอน "ระบบร่างคำวินิจฉัย ก.พ.ค.ตร." บนหน้าจอ Desktop เพื่อเปิดใช้งานได้ทันที
echo   - หากต้องการเปลี่ยนชื่อ/ใส่ Sync Token ภายหลัง กดปุ่มชื่อนิติกรมุมขวาบนของโปรแกรม
echo ====================================================================
echo.
set "LAUNCH_NOW="
set /p "LAUNCH_NOW=ต้องการเปิดโปรแกรมตอนนี้เลยหรือไม่? (Y/N): "
if /i "!LAUNCH_NOW!"=="Y" call "%KIT_DIR%\start-officer.bat"
endlocal
