@echo off
chcp 65001 >nul
powershell -NoProfile -Command ^
  "foreach ($port in @(3010, 4325)) { " ^
  "  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue; " ^
  "  foreach ($c in $conns) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue } " ^
  "}"
if /i not "%~1"=="silent" (
  echo หยุดโปรแกรมจัดทำฉบับร่างคำวินิจฉัย (พอร์ต 3010 และ 4325) เรียบร้อยแล้ว
  timeout /t 2 /nobreak >nul
)
