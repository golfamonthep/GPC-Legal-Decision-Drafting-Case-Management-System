@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0\.."
set "APP_DIR=%CD%"

rem GPC-17: Stop ONLY processes owned by gpc-drafter-web / ocr_worker.py (never kill unrelated apps by port!)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$appDir = $env:APP_DIR; " ^
  "$pidPath = Join-Path $appDir 'data\runtime-pids.json'; " ^
  "$stopped = 0; " ^
  "function Stop-OwnedProcess([int]$procId) { " ^
  "  if ($procId -le 0) { return $false }; " ^
  "  $wmi = Get-CimInstance Win32_Process -Filter \"ProcessId=$procId\" -ErrorAction SilentlyContinue; " ^
  "  if (-not $wmi) { return $false }; " ^
  "  $cmd = [string]$wmi.CommandLine; " ^
  "  if ($cmd -match 'ocr_worker\.py' -or $cmd -match 'gpc-drafter-web' -or $cmd -match 'start:officer' -or $cmd -match 'next.*3010') { " ^
  "    $children = Get-CimInstance Win32_Process -Filter \"ParentProcessId=$procId\" -ErrorAction SilentlyContinue; " ^
  "    foreach ($ch in $children) { Stop-Process -Id $ch.ProcessId -Force -ErrorAction SilentlyContinue }; " ^
  "    Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue; " ^
  "    return $true; " ^
  "  }; " ^
  "  return $false; " ^
  "}; " ^
  "if (Test-Path $pidPath) { " ^
  "  try { " ^
  "    $info = Get-Content $pidPath -Raw | ConvertFrom-Json; " ^
  "    if ($info.webPid -and (Stop-OwnedProcess ([int]$info.webPid))) { $stopped++ }; " ^
  "    if ($info.workerPid -and (Stop-OwnedProcess ([int]$info.workerPid))) { $stopped++ }; " ^
  "  } catch {}; " ^
  "  Remove-Item -Force -ErrorAction SilentlyContinue $pidPath; " ^
  "}; " ^
  "foreach ($port in @(3010, 4325)) { " ^
  "  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue; " ^
  "  foreach ($c in $conns) { if (Stop-OwnedProcess ([int]$c.OwningProcess)) { $stopped++ } } " ^
  "}; " ^
  "if ('%~1' -ne 'silent') { Write-Output \"หยุดบริการของโปรแกรม ก.พ.ค.ตร. เรียบร้อย ($stopped โปรเซส)\" }"

if /i not "%~1"=="silent" (
  timeout /t 2 /nobreak >nul
)
endlocal
