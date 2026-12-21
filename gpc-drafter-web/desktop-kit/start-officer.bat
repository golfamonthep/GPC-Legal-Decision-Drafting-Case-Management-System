@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0\.."
set "APP_DIR=%CD%"
set "KIT_DIR=%APP_DIR%\desktop-kit"
set "APP_URL=http://127.0.0.1:3010"
set "LOCAL_OFFICER_MODE=1"
set "LOCAL_OCR_WORKER_URL=http://127.0.0.1:4325"

if not exist "%APP_DIR%\.next\BUILD_ID" (
  echo [แจ้งเตือน] ยังไม่ได้คอมไพล์โปรแกรม กำลังบิลด์ครั้งแรก...
  call npm run build
  if errorlevel 1 (
    echo [ผิดพลาด] ไม่สามารถบิลด์โปรแกรมได้ กรุณารัน desktop-kit\install-officer.bat ก่อน
    pause
    exit /b 1
  )
)

rem 1) Start Warm OpenThai 2.2.1 OCR Worker if not already listening on 4325
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:4325/health' -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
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
  if defined PY_EXE (
    start "OpenThai 2.2.1 Warm OCR" /min cmd /c "set PYTHONUTF8=1&& "%PY_EXE%" "%KIT_DIR%\ocr_worker.py""
  )
)

rem 2) Start Next.js local desktop server if not already listening on 3010
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3010/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
  start "GPC Drafter Officer Server" /min cmd /c "cd /d "%APP_DIR%" && set LOCAL_OFFICER_MODE=1&& set LOCAL_OCR_WORKER_URL=http://127.0.0.1:4325&& npm run start"
)

rem 3) Wait until local server responds (max 25s)
set /a WAIT_COUNT=0
:wait_loop
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3010/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 goto open_window
set /a WAIT_COUNT+=1
if !WAIT_COUNT! GEQ 25 goto open_window
timeout /t 1 /nobreak >nul
goto wait_loop

:open_window
rem Open as a clean standalone Desktop App window via Edge or Chrome (fallback to default browser)
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=%APP_URL%
  goto done
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=%APP_URL%
  goto done
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=%APP_URL%
  goto done
)
start "" "%APP_URL%"

:done
endlocal
