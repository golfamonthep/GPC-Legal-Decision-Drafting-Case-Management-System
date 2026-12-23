<#
.SYNOPSIS
  Builds a 100% self-contained single-file Windows installer (.exe) for GPC Legal Decision Drafter.
  Bundles: Node.js 22 LTS + Python 3.11 Embeddable + OCR wheels + OpenThai 2.2.1 + Pre-built Next.js App.
  Privately injects PORTAL_SYNC_TOKEN from .env.local (NEVER logged and NEVER committed to Git).
#>
param(
    [string]$PortalUrl = "https://gpc-drafter-web.vercel.app",
    [string]$SyncToken = "",
    [string]$OutputExePath = "",
    [int]$KeyCount = 10,
    [switch]$RegenerateKeys
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppRoot = Split-Path -Parent $ScriptDir
$RepoRoot = Split-Path -Parent $AppRoot
$CacheDir = Join-Path $ScriptDir "cache"
$StagingDir = Join-Path $ScriptDir "staging"
$DistDir = Join-Path $ScriptDir "dist"

New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

# Locate Inno Setup 6 Compiler (ISCC.exe)
$Iscc = @(
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "C:\Program Files\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $Iscc) {
    throw "ISCC.exe (Inno Setup 6) not found. Install via: winget install JRSoftware.InnoSetup"
}

# Read package version
$PkgJson = Get-Content (Join-Path $AppRoot "package.json") -Raw | ConvertFrom-Json
$AppVersion = [string]$PkgJson.version
Write-Host "=== Building GPC-Drafter All-in-One Installer v$AppVersion ===" -ForegroundColor Cyan

# Resolve PORTAL_SYNC_TOKEN privately (from param, env, or local .env.local)
if (-not $SyncToken) {
    $SyncToken = [string]$env:PORTAL_SYNC_TOKEN
}
if (-not $SyncToken) {
    foreach ($envCand in @((Join-Path $AppRoot ".env.local"), "C:\APP\gpc-drafter-web\.env.local")) {
        if (Test-Path $envCand) {
            foreach ($line in Get-Content $envCand) {
                if ($line -match "^\s*PORTAL_SYNC_TOKEN\s*=\s*(.+)\s*$") {
                    $SyncToken = $Matches[1].Trim().Trim('"').Trim("'")
                    break
                }
            }
            if ($SyncToken) { break }
        }
    }
}
if (-not $SyncToken) {
    throw "PORTAL_SYNC_TOKEN not found. Pass -SyncToken or set in .env.local so the installer supports zero-config Auto-Sync."
}
Write-Host "[OK] Private PORTAL_SYNC_TOKEN loaded (hidden from logs)" -ForegroundColor Green

# 1. Resolve & download Node.js 22 LTS portable (SHA-256 verified)
$NodeSumsText = (Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt" -TimeoutSec 30).Content
$NodeLine = ($NodeSumsText -split "`n") | Where-Object { $_ -match "win-x64\.zip$" } | Select-Object -First 1
if (-not $NodeLine) { throw "Failed to resolve Node.js 22 win-x64.zip from nodejs.org" }
$Parts = ($NodeLine.Trim() -split "\s+")
$NodeShaExpected = $Parts[0].ToLower()
$NodeZipName = $Parts[1]
$NodeZipPath = Join-Path $CacheDir $NodeZipName

if (-not (Test-Path $NodeZipPath)) {
    Write-Host "[1/7] Downloading $NodeZipName..." -ForegroundColor Yellow
    Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/latest-v22.x/$NodeZipName" -OutFile $NodeZipPath -TimeoutSec 180
}
$NodeShaActual = (Get-FileHash -Path $NodeZipPath -Algorithm SHA256).Hash.ToLower()
if ($NodeShaActual -ne $NodeShaExpected) {
    Remove-Item $NodeZipPath -Force
    throw "Node.js SHA-256 mismatch! Expected $NodeShaExpected got $NodeShaActual"
}
Write-Host "[OK] Verified $NodeZipName (SHA-256 match)" -ForegroundColor Green

# 2. Download Python 3.11.9 Embeddable (amd64)
$PyZipName = "python-3.11.9-embed-amd64.zip"
$PyZipPath = Join-Path $CacheDir $PyZipName
if (-not (Test-Path $PyZipPath)) {
    Write-Host "[2/7] Downloading $PyZipName..." -ForegroundColor Yellow
    Invoke-WebRequest -UseBasicParsing "https://www.python.org/ftp/python/3.11.9/$PyZipName" -OutFile $PyZipPath -TimeoutSec 180
}
Write-Host "[OK] Cached $PyZipName" -ForegroundColor Green

# 3. Reset Staging Directory cleanly
Write-Host "[3/7] Preparing staging directory..." -ForegroundColor Yellow
if (Test-Path $StagingDir) {
    Remove-Item $StagingDir -Recurse -Force
}
$StageNodeDir = Join-Path $StagingDir "runtime\node"
$StagePyDir = Join-Path $StagingDir "runtime\python"
$StageAppDir = Join-Path $StagingDir "app"
$StageScriptsDir = Join-Path $StagingDir "scripts"
$StageToolsDir = Join-Path $StagingDir "tools\openthai2-ocr-text"

New-Item -ItemType Directory -Force -Path $StageNodeDir, $StagePyDir, $StageAppDir, $StageScriptsDir, $StageToolsDir | Out-Null

# Extract Node.exe ONLY from Node 22 LTS zip
$NodeTmp = Join-Path $CacheDir "_node_extract"
if (Test-Path $NodeTmp) { Remove-Item $NodeTmp -Recurse -Force }
Expand-Archive -Path $NodeZipPath -DestinationPath $NodeTmp -Force
$NodeBin = Get-ChildItem $NodeTmp -Recurse -Filter "node.exe" | Select-Object -First 1
if (-not $NodeBin) { throw "node.exe not found inside $NodeZipName" }
Copy-Item $NodeBin.FullName (Join-Path $StageNodeDir "node.exe") -Force
Remove-Item $NodeTmp -Recurse -Force

# Extract Python 3.11.9 Embeddable + enable site-packages + copy VC++ runtime DLLs
Expand-Archive -Path $PyZipPath -DestinationPath $StagePyDir -Force
$PthFile = Join-Path $StagePyDir "python311._pth"
$PthContent = @"
python311.zip
.
Lib\site-packages
import site
"@
[System.IO.File]::WriteAllText($PthFile, $PthContent, [System.Text.UTF8Encoding]::new($false))

# Copy VC++ 2015-2022 runtime DLLs so onnxruntime & node work on fresh Windows 10/11 PCs without Admin rights
foreach ($dll in @("vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll")) {
    $sysDll = Join-Path "C:\Windows\System32" $dll
    if (Test-Path $sysDll) {
        Copy-Item $sysDll (Join-Path $StagePyDir $dll) -Force
        Copy-Item $sysDll (Join-Path $StageNodeDir $dll) -Force
    }
}

# Install Python OCR dependencies into cached site-packages (reused across rebuilds)
$WheelSiteCache = Join-Path $CacheDir "py311-ocr-site-packages"
$SitePkgDir = Join-Path $StagePyDir "Lib\site-packages"
if (-not (Test-Path (Join-Path $WheelSiteCache "onnxruntime"))) {
    Write-Host "[4/7] Installing Python 3.11 OCR wheels (onnxruntime, opencv-headless, numpy, Pillow, pypdfium2, pyclipper)..." -ForegroundColor Yellow
    New-Item -ItemType Directory -Force -Path $WheelSiteCache | Out-Null
    & python -m pip install --upgrade --only-binary=:all: `
        --platform win_amd64 --python-version 3.11 --implementation cp `
        --target $WheelSiteCache `
        onnxruntime opencv-python-headless numpy Pillow pypdfium2 pyclipper
    if ($LASTEXITCODE -ne 0) { throw "pip install for bundled Python 3.11 failed" }
    # Trim test suites and __pycache__ to keep installer compact
    Get-ChildItem $WheelSiteCache -Recurse -Directory -Include "__pycache__", "tests", "test" | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Force -Path $SitePkgDir | Out-Null
robocopy $WheelSiteCache $SitePkgDir /E /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Failed copying cached Python site-packages (exit $LASTEXITCODE)" }
Write-Host "[OK] Bundled Python 3.11 + all 6 OCR libraries ready" -ForegroundColor Green

# Copy OpenThai 2.2.1 OCR models & scripts
$SrcScripts = Join-Path $RepoRoot "scripts\ocr_processor.py"
$SrcTools = Join-Path $RepoRoot "tools\openthai2-ocr-text"
if (-not (Test-Path $SrcTools)) { $SrcTools = "C:\APP\tools\openthai2-ocr-text" }
if (-not (Test-Path $SrcScripts)) { $SrcScripts = "C:\APP\scripts\ocr_processor.py" }
Copy-Item $SrcScripts (Join-Path $StageScriptsDir "ocr_processor.py") -Force
robocopy $SrcTools $StageToolsDir /E /XD __pycache__ /XF *.pyc /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Failed copying OpenThai 2.2.1 models" }

# 5. Isolated Smoke Test of Embedded Python + OpenThai 2.2.1 (proves ZERO host Python dependency!)
Write-Host "[5/7] Smoke-testing isolated embedded Python + OpenThai 2.2.1..." -ForegroundColor Yellow
$SmokePy = @"
import sys
sys.path.insert(0, r'$StageScriptsDir')
import onnxruntime, cv2, numpy, PIL, pypdfium2, pyclipper
from ocr_processor import _build_openthai_ocr
eng = _build_openthai_ocr(threads=2, paragraphs=False, dewarp=False)
assert getattr(eng, 'judge9', None) is not None, 'judge9 missing'
print('EMBEDDED_PY_OK', sys.executable, 'judge9=True')
"@
$prevPyPath = $env:PYTHONPATH
$prevPyHome = $env:PYTHONHOME
$env:PYTHONPATH = ""
$env:PYTHONHOME = ""
try {
    & (Join-Path $StagePyDir "python.exe") -c $SmokePy
    if ($LASTEXITCODE -ne 0) { throw "Isolated embedded Python + OpenThai 2.2.1 smoke test FAILED!" }
} finally {
    $env:PYTHONPATH = $prevPyPath
    $env:PYTHONHOME = $prevPyHome
}

# 6. Build Next.js Standalone Production Bundle
Write-Host "[6/7] Building Next.js standalone production bundle (v$AppVersion)..." -ForegroundColor Yellow
Push-Location $AppRoot
try {
    $env:GPC_STANDALONE_BUILD = "1"
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Next.js standalone build failed" }
} finally {
    Remove-Item Env:\GPC_STANDALONE_BUILD -ErrorAction SilentlyContinue
    Pop-Location
}

$StandaloneDir = Join-Path $AppRoot ".next\standalone"
if (-not (Test-Path (Join-Path $StandaloneDir "server.js"))) {
    throw "Standalone server.js not found at $StandaloneDir"
}
robocopy $StandaloneDir $StageAppDir /E /XD data /XF .env .env.local /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Failed staging standalone server" }

robocopy (Join-Path $AppRoot ".next\static") (Join-Path $StageAppDir ".next\static") /E /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Failed staging .next/static" }

robocopy (Join-Path $AppRoot "public") (Join-Path $StageAppDir "public") /E /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Failed staging public/" }

New-Item -ItemType Directory -Force -Path (Join-Path $StageAppDir "desktop-kit") | Out-Null
Copy-Item (Join-Path $AppRoot "desktop-kit\ocr_worker.py") (Join-Path $StageAppDir "desktop-kit\ocr_worker.py") -Force

# Copy silent launcher & runtime scripts
Copy-Item (Join-Path $ScriptDir "runtime-files\*") $StagingDir -Force

# Generate multi-resolution KPKT Windows Icon (.ico) from public\kpkt-logo.png
$LogoPng = Join-Path $AppRoot "public\kpkt-logo.png"
$IconOut = Join-Path $StagingDir "kpkt-icon.ico"
& (Join-Path $StagePyDir "python.exe") -c "from PIL import Image; im = Image.open(r'$LogoPng').convert('RGBA'); im.save(r'$IconOut', format='ICO', sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])"
if ($LASTEXITCODE -ne 0) { throw "Failed generating kpkt-icon.ico" }

# Seal 10-Officer Cryptographic Access Key Vault (ZERO plaintext secrets inside .exe!)
$PrivateKeysFile = "C:\APP\gpc-drafter-web\installer\private-access-keys.json"
if (-not (Test-Path (Split-Path -Parent $PrivateKeysFile))) {
    $PrivateKeysFile = Join-Path $ScriptDir "private-access-keys.json"
}
$StageVaultPath = Join-Path $StageAppDir "access-vault.json"
$HandoutPath = Join-Path $DistDir "GPC-Access-Keys-10-Officers.md"
$SealScript = Join-Path $ScriptDir "scripts\seal-vault.mjs"
$NodeExeStage = Join-Path $StageNodeDir "node.exe"

$prevSyncTokEnv = $env:PORTAL_SYNC_TOKEN
$env:PORTAL_SYNC_TOKEN = $SyncToken
try {
    $sealArgs = @(
        $SealScript,
        "--keys-file", $PrivateKeysFile,
        "--vault-out", $StageVaultPath,
        "--handout-out", $HandoutPath,
        "--portal-url", $PortalUrl,
        "--app-version", $AppVersion,
        "--count", "$KeyCount"
    )
    if ($RegenerateKeys) { $sealArgs += "--regenerate" }
    & $NodeExeStage @sealArgs
    if ($LASTEXITCODE -ne 0) { throw "Failed sealing Access Key vault" }
} finally {
    if ($null -eq $prevSyncTokEnv) { Remove-Item Env:\PORTAL_SYNC_TOKEN -ErrorAction SilentlyContinue }
    else { $env:PORTAL_SYNC_TOKEN = $prevSyncTokEnv }
}

# Smoke-test verify-access-key.ps1 against freshly sealed vault (valid key = 0, fake key = 2)
$VerifyPs = Join-Path $StagingDir "verify-access-key.ps1"
$FirstKey = ((Get-Content $PrivateKeysFile -Raw | ConvertFrom-Json).keys | Select-Object -First 1).accessKey
$verifyGood = & powershell -NoProfile -ExecutionPolicy Bypass -File $VerifyPs -Mode Verify -VaultPath $StageVaultPath -AccessKey $FirstKey
if ($LASTEXITCODE -ne 0 -or $verifyGood -notmatch "^OK\|GPC-01$") {
    throw "Vault smoke test FAILED for valid key ($verifyGood, exit $LASTEXITCODE)"
}
$verifyBad = & powershell -NoProfile -ExecutionPolicy Bypass -File $VerifyPs -Mode Verify -VaultPath $StageVaultPath -AccessKey "GPC-01-FAKE-9999"
if ($LASTEXITCODE -ne 2) {
    throw "Vault smoke test FAILED: invalid key was not rejected (exit $LASTEXITCODE)"
}
Write-Host "[OK] Verified offline Access Key vault (10 officer seats · PBKDF2-SHA256 + AES-256-CBC + HMAC)" -ForegroundColor Green

# Write non-secret .env.local inside staging\app\ (NO plaintext PORTAL_SYNC_TOKEN bundled!)
$EnvLocalContent = @"
LOCAL_OFFICER_MODE=1
GPC_REQUIRE_ACTIVATION=1
PORTAL_SYNC_URL=$PortalUrl
LOCAL_OCR_WORKER_URL=http://127.0.0.1:4325
"@
[System.IO.File]::WriteAllText((Join-Path $StageAppDir ".env.local"), $EnvLocalContent, [System.Text.UTF8Encoding]::new($false))

# Ensure Inno Setup .iss file has UTF-8 BOM so Thai strings render cleanly in wizard
$IssSrc = Join-Path $ScriptDir "gpc-drafter.iss"
$IssText = [System.IO.File]::ReadAllText($IssSrc, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
[System.IO.File]::WriteAllText($IssSrc, $IssText, [System.Text.UTF8Encoding]::new($true))

# 7. Compile Single-File Windows Installer (.exe) via Inno Setup 6
Write-Host "[7/7] Compiling single-file Windows installer (.exe) with Inno Setup 6..." -ForegroundColor Yellow
& $Iscc "/DAppVersion=$AppVersion" "/DStagingDir=$StagingDir" "/DOutputDir=$DistDir" $IssSrc
if ($LASTEXITCODE -ne 0) { throw "ISCC compilation failed (exit $LASTEXITCODE)" }

$BuiltExe = Join-Path $DistDir "GPC-Drafter-Setup-v$AppVersion.exe"
if (-not (Test-Path $BuiltExe)) { throw "Expected installer not found: $BuiltExe" }

if ($OutputExePath) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $OutputExePath) | Out-Null
    Copy-Item $BuiltExe $OutputExePath -Force
}

$SizeMB = [math]::Round((Get-Item $BuiltExe).Length / 1MB, 2)
$ExeSha = (Get-FileHash -Path $BuiltExe -Algorithm SHA256).Hash
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host " BUILT SINGLE-FILE INSTALLER SUCCESSFULLY!" -ForegroundColor Green
Write-Host " File : $BuiltExe" -ForegroundColor White
Write-Host " Size : $SizeMB MB" -ForegroundColor White
Write-Host " SHA256: $ExeSha" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
