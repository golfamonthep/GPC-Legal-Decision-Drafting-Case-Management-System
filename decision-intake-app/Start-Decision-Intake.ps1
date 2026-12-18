$ErrorActionPreference = "Stop"
$AppRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$Port = if ($env:GPC_INTAKE_PORT) { [int]$env:GPC_INTAKE_PORT } else { 4320 }
$HostAddr = if ($env:GPC_INTAKE_HOST) { $env:GPC_INTAKE_HOST } else { "127.0.0.1" }
$Url = "http://${HostAddr}:${Port}"

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  โปรแกรมสนับสนุนนิติกร จัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร." -ForegroundColor Cyan
Write-Host "  ออฟไลน์ 100% | OpenThai 2.2 OCR | SQLite | Word 18 pt" -ForegroundColor Gray
Write-Host "=================================================================" -ForegroundColor Cyan

# Check if already running
try {
    $resp = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2 -ErrorAction Stop
    if ($resp.ok) {
        Write-Host "ระบบเปิดทำงานอยู่แล้วที่ $Url — กำลังเปิดหน้าเว็บ..." -ForegroundColor Green
        Start-Process $Url
        exit 0
    }
} catch {
    # Not running yet; start fresh
}

Set-Location $AppRoot
$env:PYTHONUTF8 = "1"
$env:GPC_INTAKE_HOST = $HostAddr
$env:GPC_INTAKE_PORT = "$Port"

Write-Host "กำลังเริ่มเซิร์ฟเวอร์ในเครื่องที่ $Url ..." -ForegroundColor Yellow
$proc = Start-Process -FilePath "python" -ArgumentList "-m", "app.server" -WorkingDirectory $AppRoot -PassThru -NoNewWindow

# Wait until ready (max 15s)
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $h = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 1 -ErrorAction Stop
        if ($h.ok) {
            $ready = $true
            break
        }
    } catch {}
}

if ($ready) {
    Write-Host "พร้อมใช้งานแล้ว! เปิดเบราว์เซอร์ที่ $Url" -ForegroundColor Green
    Write-Host "(ปิดหน้าต่างนี้เมื่อเลิกใช้งานโปรแกรม ข้อมูลทั้งหมดบันทึกอัตโนมัติใน data\decision_intake.db)" -ForegroundColor Gray
    Start-Process $Url
    Wait-Process -Id $proc.Id
} else {
    Write-Host "ไม่สามารถเริ่มเซิร์ฟเวอร์ได้ กรุณาตรวจสอบ Python 3.11 ในเครื่อง" -ForegroundColor Red
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    Read-Host "กด Enter เพื่อปิด"
    exit 1
}
