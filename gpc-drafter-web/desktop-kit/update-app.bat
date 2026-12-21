@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0\.."
set "APP_DIR=%CD%"
set "KIT_DIR=%APP_DIR%\desktop-kit"

echo ====================================================================
echo   อัปเดตโปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
echo ====================================================================
echo.

echo [1/5] สำรองฐานข้อมูลสำนวนในเครื่องก่อนอัปเดต...
if not exist "%APP_DIR%\data\backups" mkdir "%APP_DIR%\data\backups"
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%T"
if exist "%APP_DIR%\data\drafter-store.json" (
  copy /y "%APP_DIR%\data\drafter-store.json" "%APP_DIR%\data\backups\drafter-store_!STAMP!.json" >nul
  echo       สำรอง drafter-store_!STAMP!.json เรียบร้อย
)
if exist "%APP_DIR%\data\officer-config.json" (
  copy /y "%APP_DIR%\data\officer-config.json" "%APP_DIR%\data\backups\officer-config_!STAMP!.json" >nul
)

echo.
echo [2/5] หยุดเซิร์ฟเวอร์เดิมชั่วคราว (พอร์ต 3010 และ 4325)...
call "%KIT_DIR%\stop-officer.bat" silent
timeout /t 2 /nobreak >nul

echo.
echo [3/5] ดึงเวอร์ชันล่าสุดผ่านอินเทอร์เน็ต (git pull)...
where git >nul 2>&1
if errorlevel 1 (
  echo [คำเตือน] ไม่พบคำสั่ง git ในเครื่อง — ข้ามขั้นตอน git pull
) else (
  git pull --ff-only
  if errorlevel 1 (
    echo [คำเตือน] git pull แจ้งเตือน — ลองดึงซ้ำหรือตรวจสอบการเชื่อมต่อเน็ต
  )
)

echo.
echo [4/5] ติดตั้งแพ็กเกจและคอมไพล์โปรแกรมใหม่...
call npm install --no-audit --no-fund
call npm run build
if errorlevel 1 (
  echo [ผิดพลาด] บิลด์รุ่นใหม่ไม่สำเร็จ (ข้อมูลสำนวนของคุณยังปลอดภัยใน data\backups\)
  pause
  exit /b 1
)

echo.
echo [5/5] เปิดโปรแกรมเวอร์ชันล่าสุด...
call "%KIT_DIR%\start-officer.bat"
echo อัปเดตเสร็จสมบูรณ์!
timeout /t 3 /nobreak >nul
endlocal
