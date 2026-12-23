# GPC Drafter Standalone Launcher (Bundled Node 22 + Bundled Python 3.11 + OpenThai 2.2.1)
$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = Join-Path $RootDir "app"
$DataDir = Join-Path $AppDir "data"
$NodeExe = Join-Path $RootDir "runtime\node\node.exe"
$PythonExe = Join-Path $RootDir "runtime\python\python.exe"
$ServerJs = Join-Path $AppDir "server.js"
$OcrWorkerPy = Join-Path $AppDir "desktop-kit\ocr_worker.py"
$PidsFile = Join-Path $DataDir "runtime-pids.json"
$LogDir = Join-Path $DataDir "logs"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Show-ErrorDialog([string]$Message) {
    try {
        Add-Type -AssemblyName PresentationFramework -ErrorAction SilentlyContinue
        [System.Windows.MessageBox]::Show($Message, "ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.", "OK", "Error") | Out-Null
    } catch {
        Write-Error $Message
    }
}

function Load-DotEnvFile([string]$EnvPath) {
    if (-not (Test-Path $EnvPath)) { return }
    $lines = [System.IO.File]::ReadAllLines($EnvPath, [System.Text.Encoding]::UTF8)
    foreach ($raw in $lines) {
        $line = $raw.Trim()
        if (-not $line -or $line.StartsWith("#")) { continue }
        $idx = $line.IndexOf("=")
        if ($idx -lt 1) { continue }
        $k = $line.Substring(0, $idx).Trim()
        $v = $line.Substring($idx + 1).Trim()
        if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
            $v = $v.Substring(1, $v.Length - 2)
        }
        [System.Environment]::SetEnvironmentVariable($k, $v, "Process")
    }
}

function Test-HttpOk([string]$Url, [int]$TimeoutSec = 2) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec $TimeoutSec
        return ($r.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Open-AppWindow([string]$Url) {
    $browsers = @(
        "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "C:\Program Files\Google\Chrome\Application\chrome.exe",
        "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
    )
    foreach ($b in $browsers) {
        if (Test-Path $b) {
            Start-Process -FilePath $b -ArgumentList "--app=$Url"
            return
        }
    }
    Start-Process $Url
}

# Verify bundled binaries exist
if (-not (Test-Path $NodeExe) -or -not (Test-Path $ServerJs)) {
    Show-ErrorDialog "ไม่พบไฟล์รันไทม์หลัก (node.exe หรือ server.js) กรุณารันตัวติดตั้งใหม่อีกครั้ง"
    exit 1
}

# Load .env.local into this process and enforce packaged desktop activation guard
Load-DotEnvFile (Join-Path $AppDir ".env.local")
$env:LOCAL_OFFICER_MODE = "1"
$env:GPC_REQUIRE_ACTIVATION = "1"
$env:HOSTNAME = "127.0.0.1"
$env:PORT = "3010"
$env:LOCAL_OCR_WORKER_URL = "http://127.0.0.1:4325"
$env:GPC_OCR_PORT = "4325"
$env:GPC_BUNDLED_PYTHON = $PythonExe
$env:NODE_ENV = "production"

# Clean PYTHONPATH/PYTHONHOME so external system Python never interferes with embedded Python
$env:PYTHONPATH = ""
$env:PYTHONHOME = ""

# If the app is already running cleanly, open window immediately WITHOUT overwriting runtime-pids.json with zeros!
if (Test-HttpOk "http://127.0.0.1:3010/api/health" 1) {
    Open-AppWindow "http://127.0.0.1:3010"
    exit 0
}

$ocrPid = 0
$webPid = 0

# 1. Start Warm OpenThai 2.2.1 OCR Worker if not already healthy
if (-not (Test-HttpOk "http://127.0.0.1:4325/health" 1)) {
    if ((Test-Path $PythonExe) -and (Test-Path $OcrWorkerPy)) {
        $ocrOut = Join-Path $LogDir "ocr-worker.log"
        $ocrErr = Join-Path $LogDir "ocr-worker.err.log"
        $ocrProc = Start-Process -FilePath $PythonExe `
            -ArgumentList "`"$OcrWorkerPy`"" `
            -WorkingDirectory $AppDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $ocrOut `
            -RedirectStandardError $ocrErr `
            -PassThru
        $ocrPid = $ocrProc.Id
    }
}

# 2. Start Next.js Standalone Server if not already healthy
if (-not (Test-HttpOk "http://127.0.0.1:3010/api/health" 1)) {
    # Verify port 3010 is not held by an unrelated app
    $existing3010 = Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($existing3010) {
        $procInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$($existing3010.OwningProcess)" -ErrorAction SilentlyContinue
        $cmdLine = [string]$procInfo.CommandLine
        if ($cmdLine -notmatch "server\.js|next|gpc-drafter") {
            Show-ErrorDialog "พอร์ต 3010 ถูกใช้งานโดยโปรแกรมอื่น ($($procInfo.Name) PID $($existing3010.OwningProcess)) กรุณาปิดโปรแกรมดังกล่าวก่อนเปิดใช้งาน"
            exit 1
        }
    } else {
        $webOut = Join-Path $LogDir "web-server.log"
        $webErr = Join-Path $LogDir "web-server.err.log"
        $webProc = Start-Process -FilePath $NodeExe `
            -ArgumentList "`"$ServerJs`"" `
            -WorkingDirectory $AppDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $webOut `
            -RedirectStandardError $webErr `
            -PassThru
        $webPid = $webProc.Id
    }
}

# Record PIDs (UTF-8 no BOM) ONLY when we actually started new child processes (GPC-17)
if ($ocrPid -gt 0 -or $webPid -gt 0) {
    $pidObj = @{
        ocrPid = $ocrPid
        webPid = $webPid
        appDir = $AppDir
        startedAt = (Get-Date).ToString("o")
    } | ConvertTo-Json
    [System.IO.File]::WriteAllText($PidsFile, $pidObj, [System.Text.UTF8Encoding]::new($false))
}

# Wait up to 25 seconds for local web app to become ready
$ready = $false
for ($i = 0; $i -lt 50; $i++) {
    if (Test-HttpOk "http://127.0.0.1:3010/api/health" 1) {
        $ready = $true
        break
    }
    Start-Sleep -Milliseconds 500
}

if (-not $ready) {
    Show-ErrorDialog "ไม่สามารถเริ่มต้นโปรแกรมได้ภายใน 25 วินาที กรุณาตรวจสอบไฟล์บันทึกที่ $LogDir"
    exit 1
}

# Wait briefly (up to 6s) for Warm OpenThai 2.2.1 OCR Worker so initial badge shows "(เร็วพิเศษ)" immediately
if ($ocrPid -gt 0) {
    for ($j = 0; $j -lt 12; $j++) {
        if (Test-HttpOk "http://127.0.0.1:4325/health" 1) { break }
        Start-Sleep -Milliseconds 500
    }
}

Open-AppWindow "http://127.0.0.1:3010"
