# Safe PID & Command-Line Ownership Verified Stopper for GPC Drafter (GPC-17)
$ErrorActionPreference = "SilentlyContinue"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = Join-Path $RootDir "app"
$PidsFile = Join-Path $AppDir "data\runtime-pids.json"

function Stop-OwnedProcess([int]$TargetPid, [string]$ExpectedPattern) {
    if ($TargetPid -le 0) { return }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$TargetPid" -ErrorAction SilentlyContinue
    if (-not $p) { return }
    $cmd = [string]$p.CommandLine
    $exe = [string]$p.ExecutablePath
    if (($cmd -match $ExpectedPattern) -or ($exe -like "$RootDir*")) {
        Stop-Process -Id $TargetPid -Force -ErrorAction SilentlyContinue
    }
}

# 1. Stop recorded PIDs first
if (Test-Path $PidsFile) {
    try {
        $raw = [System.IO.File]::ReadAllText($PidsFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
        $meta = $raw | ConvertFrom-Json
        Stop-OwnedProcess ([int]$meta.webPid) "server\.js|next|gpc-drafter"
        Stop-OwnedProcess ([int]$meta.ocrPid) "ocr_worker\.py"
    } catch { }
    Remove-Item $PidsFile -Force -ErrorAction SilentlyContinue
}

# 2. Check ports 3010 and 4325 ONLY if owned by our GPC-Drafter installation directory or script
foreach ($entry in @(@{ Port = 3010; Pattern = "server\.js|gpc-drafter" }, @{ Port = 4325; Pattern = "ocr_worker\.py" })) {
    $conns = Get-NetTCPConnection -LocalPort $entry.Port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        Stop-OwnedProcess ([int]$c.OwningProcess) $entry.Pattern
    }
}
