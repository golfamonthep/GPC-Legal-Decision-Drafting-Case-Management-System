@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0\.."
set "APP_DIR=%CD%"
set "KIT_DIR=%APP_DIR%\desktop-kit"

echo ====================================================================
echo   อัปเดตโปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (ปลอดภัย + ตรวจทุกขั้น)
echo ====================================================================
echo.

rem GPC-18: Verify git tracking BEFORE stopping services
where git >nul 2>&1
if errorlevel 1 (
  echo [ผิดพลาด] ไม่พบคำสั่ง git ในเครื่อง ไม่สามารถอัปเดตอัตโนมัติได้ (กรุณาติดตั้งรุ่นใหม่จากผู้ดูแลระบบ)
  pause
  exit /b 1
)
git ls-files --error-unmatch package.json >nul 2>&1
if errorlevel 1 (
  echo [ผิดพลาด] โฟลเดอร์นี้ไม่ได้ติดตั้งผ่าน Git จึงไม่สามารถรัน git pull ได้อย่างปลอดภัย
  pause
  exit /b 1
)

for /f %%H in ('git rev-parse HEAD') do set "PREV_HEAD=%%H"

echo [1/6] หยุดบริการของโปรแกรมก่อนสำรองข้อมูล (ป้องกันการเขียนค้างระหว่างสำรอง)...
call "%KIT_DIR%\stop-officer.bat" silent
timeout /t 2 /nobreak >nul

echo.
echo [2/6] สำรองฐานข้อมูลและตรวจสอบความถูกต้องของไฟล์สำรอง...
if not exist "%APP_DIR%\data\backups" mkdir "%APP_DIR%\data\backups"
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%T"
if exist "%APP_DIR%\data\drafter-store.json" (
  set "BAK_FILE=%APP_DIR%\data\backups\drafter-store_!STAMP!.json"
  copy /y "%APP_DIR%\data\drafter-store.json" "!BAK_FILE!" >nul
  if errorlevel 1 (
    echo [ผิดพลาด] สำรองฐานข้อมูลไม่สำเร็จ หยุดการอัปเดตเพื่อความปลอดภัย
    pause
    exit /b 1
  )
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$obj = Get-Content -Path $env:BAK_FILE -Raw -Encoding UTF8 | ConvertFrom-Json; " ^
    "if ($null -eq $obj.cases) { throw 'invalid backup structure' }; " ^
    "$cnt = ($obj.cases.PSObject.Properties | Measure-Object).Count; " ^
    "Write-Output \"       สำรองและตรวจสอบ drafter-store_!STAMP!.json ผ่าน (พบ $cnt สำนวน)\""
  if errorlevel 1 (
    echo [ผิดพลาด] ไฟล์สำรองอ่านคืนไม่ได้ หยุดการอัปเดตเพื่อความปลอดภัย
    pause
    exit /b 1
  )
)
if exist "%APP_DIR%\data\officer-config.json" (
  copy /y "%APP_DIR%\data\officer-config.json" "%APP_DIR%\data\backups\officer-config_!STAMP!.json" >nul
  if errorlevel 1 (
    echo [ผิดพลาด] สำรอง officer-config.json ไม่สำเร็จ
    pause
    exit /b 1
  )
)

echo.
echo [3/6] ดึงเวอร์ชันล่าสุดจาก GitHub (git pull --ff-only)...
git pull --ff-only
if errorlevel 1 (
  echo [ผิดพลาด] ดึงโค้ดล่าสุดไม่สำเร็จ (ข้อมูลเดิมและรุ่นเดิมยังคงใช้งานได้ปกติ)
  pause
  exit /b 1
)

echo.
echo [4/6] ติดตั้งแพ็กเกจ (npm install)...
call npm.cmd install --no-audit --no-fund
if errorlevel 1 (
  echo [ผิดพลาด] npm install ไม่สำเร็จ กำลังย้อนกลับรุ่นเดิม...
  git reset --hard !PREV_HEAD! >nul 2>&1
  pause
  exit /b 1
)

echo.
echo [5/6] คอมไพล์โปรแกรมรุ่นใหม่ (npm run build)...
call npm.cmd run build
if errorlevel 1 (
  echo [ผิดพลาด] คอมไพล์รุ่นใหม่ไม่ผ่าน (สำนวนของคุณยังปลอดภัยใน data\backups\)
  pause
  exit /b 1
)

echo.
echo [6/6] เปิดโปรแกรมรุ่นใหม่และยืนยันเลขเวอร์ชัน...
call "%KIT_DIR%\start-officer.bat"
if errorlevel 1 (
  echo [ผิดพลาด] เปิดโปรแกรมรุ่นใหม่ไม่สำเร็จ กรุณาตรวจสอบข้อผิดพลาด
  pause
  exit /b 1
)
powershell -NoProfile -Command ^
  "$r = Invoke-RestMethod -Uri 'http://127.0.0.1:3010/api/health' -TimeoutSec 5; " ^
  "Write-Output \"อัปเดตเสร็จสมบูรณ์! รุ่นที่กำลังทำงาน: v$($r.appVersion) (localOfficerMode=$($r.localOfficerMode))\""
timeout /t 4 /nobreak >nul
endlocal
