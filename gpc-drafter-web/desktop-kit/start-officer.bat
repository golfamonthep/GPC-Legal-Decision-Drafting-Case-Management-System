@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0\.."
set "APP_DIR=%CD%"
set "KIT_DIR=%APP_DIR%\desktop-kit"
set "APP_URL=http://127.0.0.1:3010"
set "WORKER_URL=http://127.0.0.1:4325"
set "LOCAL_OFFICER_MODE=1"
set "LOCAL_OCR_WORKER_URL=http://127.0.0.1:4325"

if not exist "%APP_DIR%\data" mkdir "%APP_DIR%\data"

if not exist "%APP_DIR%\.next\BUILD_ID" (
  echo [แจ้งเตือน] ยังไม่ได้คอมไพล์โปรแกรม กำลังบิลด์ครั้งแรก...
  call npm.cmd run build
  if errorlevel 1 (
    echo [ผิดพลาด] ไม่สามารถบิลด์โปรแกรมได้ กรุณารัน desktop-kit\install-officer.bat ก่อน
    pause
    exit /b 1
  )
)

rem Discover Python BEFORE any parenthesized block (fixes GPC-16 delayed expansion & quoted paths)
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

rem 1) Check port 4325 ownership & start Warm OpenThai 2.2.1 OCR Worker (GPC-16 & GPC-17)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port = 4325; " ^
  "$conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; " ^
  "if ($conn) { " ^
  "  try { " ^
  "    $r = Invoke-RestMethod -Uri 'http://127.0.0.1:4325/health' -TimeoutSec 2; " ^
  "    if ($r.ok -and $r.engine -match 'OpenThai') { exit 10 } else { exit 20 } " ^
  "  } catch { exit 20 } " ^
  "} else { exit 0 }"
set "W_STAT=%ERRORLEVEL%"

if "%W_STAT%"=="20" (
  echo [ผิดพลาด] พอร์ต 4325 ถูกใช้งานโดยโปรแกรมอื่นอยู่ ระบบจะไม่ปิดโปรแกรมนั้น กรุณาตรวจสอบก่อนเปิดใหม่
  pause
  exit /b 1
)

if "%W_STAT%"=="0" (
  if defined PY_EXE (
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "$env:PYTHONUTF8='1'; " ^
      "$p = Start-Process -FilePath $env:PY_EXE -ArgumentList @((Join-Path $env:KIT_DIR 'ocr_worker.py')) -WorkingDirectory $env:APP_DIR -WindowStyle Minimized -PassThru; " ^
      "$pidPath = Join-Path $env:APP_DIR 'data\runtime-pids.json'; " ^
      "$obj = if (Test-Path $pidPath) { try { Get-Content $pidPath -Raw | ConvertFrom-Json } catch { @{} } } else { @{} }; " ^
      "$ht = @{ workerPid = $p.Id; workerStarted = (Get-Date).ToString('o'); appDir = $env:APP_DIR }; " ^
      "if ($obj.webPid) { $ht.webPid = $obj.webPid; $ht.webStarted = $obj.webStarted }; " ^
      "$utf8 = New-Object System.Text.UTF8Encoding($false); " ^
      "[System.IO.File]::WriteAllText($pidPath, ($ht | ConvertTo-Json), $utf8)"
  ) else (
    echo [คำเตือน] ไม่พบ Python บนเครื่อง (จะใช้งานได้เฉพาะ PDF ดิจิทัล)
  )
)

rem 2) Check port 3010 ownership & start Next.js strictly bound to 127.0.0.1 (GPC-15 & GPC-17)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port = 3010; " ^
  "$conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; " ^
  "if ($conn) { " ^
  "  try { " ^
  "    $r = Invoke-RestMethod -Uri 'http://127.0.0.1:3010/api/health' -TimeoutSec 2; " ^
  "    if ($r.ok -and $r.localOfficerMode -eq $true) { exit 10 } else { exit 20 } " ^
  "  } catch { exit 20 } " ^
  "} else { exit 0 }"
set "S_STAT=%ERRORLEVEL%"

if "%S_STAT%"=="20" (
  echo [ผิดพลาด] พอร์ต 3010 ถูกใช้งานโดยโปรแกรมอื่นอยู่ ระบบจะไม่ปิดโปรแกรมนั้น กรุณาปิดโปรแกรมที่ชนพอร์ต 3010 ก่อน
  pause
  exit /b 1
)

if "%S_STAT%"=="0" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$env:LOCAL_OFFICER_MODE='1'; " ^
    "$env:LOCAL_OCR_WORKER_URL='http://127.0.0.1:4325'; " ^
    "$p = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', 'npm.cmd run start:officer') -WorkingDirectory $env:APP_DIR -WindowStyle Minimized -PassThru; " ^
    "$pidPath = Join-Path $env:APP_DIR 'data\runtime-pids.json'; " ^
    "$obj = if (Test-Path $pidPath) { try { Get-Content $pidPath -Raw | ConvertFrom-Json } catch { @{} } } else { @{} }; " ^
    "$ht = @{ webPid = $p.Id; webStarted = (Get-Date).ToString('o'); appDir = $env:APP_DIR }; " ^
    "if ($obj.workerPid) { $ht.workerPid = $obj.workerPid; $ht.workerStarted = $obj.workerStarted }; " ^
    "$utf8 = New-Object System.Text.UTF8Encoding($false); " ^
    "[System.IO.File]::WriteAllText($pidPath, ($ht | ConvertTo-Json), $utf8)"
)

rem 3) Wait until local server responds ok=true and localOfficerMode=true (max 30s — GPC-17: do NOT open blank window on failure!)
set "READY=0"
set /a WAIT_COUNT=0
:wait_loop
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:3010/api/health' -TimeoutSec 2; if ($r.ok -and $r.localOfficerMode -eq $true) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 (
  set "READY=1"
  goto open_window
)
set /a WAIT_COUNT+=1
if !WAIT_COUNT! GEQ 30 goto start_failed
timeout /t 1 /nobreak >nul
goto wait_loop

:start_failed
echo [ผิดพลาด] เซิร์ฟเวอร์โปรแกรมบน 127.0.0.1:3010 ไม่ตอบสนองภายใน 30 วินาที
echo กรุณาตรวจสอบหน้าต่างย่อของเซิร์ฟเวอร์ หรือรัน desktop-kit\install-officer.bat ใหม่
pause
exit /b 1

:open_window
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
