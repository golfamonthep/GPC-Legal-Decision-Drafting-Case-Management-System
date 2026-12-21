@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0\.."
set "APP_DIR=%CD%"
set "KIT_DIR=%APP_DIR%\desktop-kit"

echo ====================================================================
echo   ติดตั้งโปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (สำหรับเครื่องนิติกร)
echo   - ใช้งานบนเครื่อง 100%% ไม่ต้องมีรหัสผ่าน
echo   - รัน OpenThai 2.2.1 OCR ออฟไลน์ฟรีบนเครื่อง (เร็วพิเศษใน RAM)
echo   - ส่งงานขึ้นเว็บส่วนตัว พล.ต.อ.วิเชียร พจน์โพธิ์ศรี ได้ในคลิกเดียว
echo ====================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ผิดพลาด] ไม่พบ Node.js ในเครื่อง กรุณาติดตั้ง Node.js LTS จาก https://nodejs.org ก่อนครับ
  pause
  exit /b 1
)

set "PY_EXE="
for %%P in (
  "%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
  "%LOCALAPPDATA%\Programs\Python\Python313\python.exe"
  "C:\Python311\python.exe"
  "C:\Python312\python.exe"
) do (
  if not defined PY_EXE if exist %%~P set "PY_EXE=%%~P"
)
if not defined PY_EXE (
  where python >nul 2>&1 && set "PY_EXE=python"
)

if not defined PY_EXE (
  echo [คำเตือน] ไม่พบ Python ในเครื่อง — PDF ดิจิทัลใช้งานได้ แต่หากจะสแกน OpenThai 2.2 OCR ต้องติดตั้ง Python 3.11+
) else (
  echo [1/4] ตรวจสอบแพ็กเกจ OpenThai 2.2.1 OCR บน Python ^(%PY_EXE%^)...
  "%PY_EXE%" -m pip install --quiet --disable-pip-version-check onnxruntime opencv-python-headless numpy pillow pypdfium2
)

echo.
set "OFFICER_NAME_INPUT="
set /p "OFFICER_NAME_INPUT=กรอกชื่อนิติกรเจ้าของเครื่อง (เช่น พ.ต.ท. สมชาย ใจดี): "
if "!OFFICER_NAME_INPUT!"=="" set "OFFICER_NAME_INPUT=นิติกร ก.พ.ค.ตร."

set "PORTAL_URL_INPUT=https://gpc-drafter-web.vercel.app"
set "SYNC_TOKEN_INPUT="
set /p "SYNC_TOKEN_INPUT=วางรหัสเชื่อมต่อส่งงาน (Sync Token) จากผู้ดูแลระบบ (เว้นว่างไว้ใส่ทีหลังได้): "

echo.
echo [2/4] บันทึกค่าตั้งต้นเครื่องนิติกร (.env.local)...
(
  echo LOCAL_OFFICER_MODE=1
  echo OFFICER_NAME=!OFFICER_NAME_INPUT!
  echo PORTAL_SYNC_URL=!PORTAL_URL_INPUT!
  echo PORTAL_SYNC_TOKEN=!SYNC_TOKEN_INPUT!
  echo LOCAL_OCR_WORKER_URL=http://127.0.0.1:4325
) > "%APP_DIR%\.env.local"

if not exist "%APP_DIR%\data" mkdir "%APP_DIR%\data"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$cfg = @{ officerName = $env:OFFICER_NAME_INPUT; portalUrl = $env:PORTAL_URL_INPUT; syncToken = $env:SYNC_TOKEN_INPUT; autoSyncOnDraft = $false }; " ^
  "$cfg | ConvertTo-Json | Set-Content -Path (Join-Path $env:APP_DIR 'data\officer-config.json') -Encoding UTF8"

echo.
echo [3/4] ติดตั้งและคอมไพล์ตัวโปรแกรม (รอสักครู่)...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo [ผิดพลาด] npm install ไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต
  pause
  exit /b 1
)
call npm run build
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
