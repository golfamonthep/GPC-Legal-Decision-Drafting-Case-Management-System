# GPC Drafter Atomic 1-Click OTA Updater (SHA-256 Verified · Automatic Rollback · Preserves data/, .env.local, access-vault.json)
param(
    [Parameter(Mandatory = $true)]
    [string]$JobFile,
    [switch]$NoRelaunch
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = Join-Path $RootDir "app"
$DataDir = Join-Path $AppDir "data"
$LogDir = Join-Path $DataDir "logs"
$LogFile = Join-Path $LogDir "ota-update.log"
$StatusFile = Join-Path $DataDir "ota-status.json"
$StopScript = Join-Path $RootDir "stop-gpc.ps1"
$StartScript = Join-Path $RootDir "start-gpc.ps1"
$TmpRoot = Join-Path $RootDir "ota-tmp"
$ZipPath = Join-Path $TmpRoot "update.zip"
$ExtractDir = Join-Path $TmpRoot "extracted"
$PrevBackupDir = Join-Path $RootDir "app.prev-ota"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-OtaLog([string]$Msg) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Msg"
    try {
        [System.IO.File]::AppendAllText($LogFile, "$line`r`n", [System.Text.UTF8Encoding]::new($false))
    } catch { }
}

function Write-OtaStatus([string]$State, [string]$Version, [string]$Detail = "") {
    try {
        $obj = [ordered]@{
            state = $State
            targetVersion = $Version
            detail = $Detail
            updatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
        } | ConvertTo-Json
        [System.IO.File]::WriteAllText($StatusFile, $obj, [System.Text.UTF8Encoding]::new($false))
    } catch { }
}

function Show-ErrorNotice([string]$Msg) {
    try {
        Add-Type -AssemblyName PresentationFramework -ErrorAction SilentlyContinue
        [System.Windows.MessageBox]::Show($Msg, "อัปเดตระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.", "OK", "Error") | Out-Null
    } catch { }
}

if (-not (Test-Path $JobFile)) {
    Write-OtaLog "ERROR: Job file not found: $JobFile"
    exit 1
}

$jobRaw = [System.IO.File]::ReadAllText($JobFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
$job = $jobRaw | ConvertFrom-Json
$targetVersion = [string]$job.version
$expectedSha = ([string]$job.sha256).Trim().ToLowerInvariant()
$downloadUrl = [string]$job.downloadUrl

if (-not $targetVersion -or $expectedSha -notmatch "^[a-f0-9]{64}$" -or (-not ($downloadUrl.StartsWith("https://") -or $downloadUrl.StartsWith("http://127.0.0.1")))) {
    Write-OtaLog "ERROR: Invalid OTA job payload"
    Write-OtaStatus "failed" $targetVersion "ข้อมูลชุดอัปเดตไม่ถูกต้อง"
    exit 1
}

Write-OtaLog "=== Starting OTA Update -> v$targetVersion ==="
Write-OtaStatus "downloading" $targetVersion "กำลังดาวน์โหลดชุดอัปเดต v$targetVersion..."

try {
    # 1. Clean temporary staging folder
    if (Test-Path $TmpRoot) { Remove-Item $TmpRoot -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $TmpRoot | Out-Null

    # 2. Download bundle BEFORE stopping the running app (zero downtime if network drops!)
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
    $wc = New-Object System.Net.WebClient
    try {
        $wc.DownloadFile($downloadUrl, $ZipPath)
    } finally {
        $wc.Dispose()
    }
    Write-OtaLog "Downloaded $([math]::Round((Get-Item $ZipPath).Length / 1MB, 2)) MB"

    # 3. Verify cryptographic SHA-256 BEFORE touching anything
    Write-OtaStatus "verifying" $targetVersion "กำลังตรวจสอบลายเซ็น SHA-256..."
    $actualSha = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualSha -ne $expectedSha) {
        throw "SHA-256 mismatch! expected=$expectedSha actual=$actualSha"
    }
    Write-OtaLog "SHA-256 verified OK ($actualSha)"

    # 4. Extract & validate required Next.js standalone structure BEFORE stopping the app
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($ZipPath, $ExtractDir)

    foreach ($reqRel in @("server.js", "package.json", ".next\BUILD_ID")) {
        if (-not (Test-Path (Join-Path $ExtractDir $reqRel))) {
            throw "Incomplete OTA bundle: missing $reqRel"
        }
    }

    # Safety scrub: OTA zip MUST NEVER overwrite user data, .env.local, or access-vault.json
    foreach ($protected in @("data", ".env", ".env.local", "access-vault.json")) {
        $pPath = Join-Path $ExtractDir $protected
        if (Test-Path $pPath) {
            Remove-Item $pPath -Recurse -Force
        }
    }

    # Copy preserved runtime config & encrypted vault into staged folder
    foreach ($keepFile in @(".env.local", "access-vault.json")) {
        $srcKeep = Join-Path $AppDir $keepFile
        if (Test-Path $srcKeep) {
            Copy-Item -Force -Path $srcKeep -Destination (Join-Path $ExtractDir $keepFile)
        }
    }

    # 5. Stop running local server cleanly (releases file locks inside app\)
    Write-OtaStatus "backing_up" $targetVersion "กำลังสำรองข้อมูลและหยุดโปรแกรมชั่วคราว..."
    Start-Sleep -Milliseconds 600
    if (Test-Path $StopScript) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File $StopScript
    }
    Start-Sleep -Milliseconds 1200

    # 6. Backup officer database & config before atomic swap
    $BackupDir = Join-Path $DataDir ("backups\pre-ota-v$targetVersion-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
    New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
    foreach ($bf in @("drafter-store.json", "officer-config.json", "pending-deletes.json")) {
        $srcB = Join-Path $DataDir $bf
        if (Test-Path $srcB) {
            Copy-Item -Force -Path $srcB -Destination (Join-Path $BackupDir $bf)
        }
    }
    Write-OtaLog "Backed up data files to $BackupDir"

    # 7. Atomic Swap (Move data/ into extracted/, rename app -> app.prev-ota, rename extracted -> app)
    Write-OtaStatus "swapping" $targetVersion "กำลังติดตั้งรุ่น v$targetVersion..."
    if (Test-Path $PrevBackupDir) {
        Remove-Item $PrevBackupDir -Recurse -Force -ErrorAction SilentlyContinue
    }

    $movedData = $false
    $renamedOld = $false
    try {
        # Retry loop in case Windows antivirus briefly holds a lock after node.exe exits
        $swapped = $false
        for ($attempt = 1; $attempt -le 8; $attempt++) {
            try {
                Move-Item -Path $AppDir -Destination $PrevBackupDir -Force
                $renamedOld = $true
                Move-Item -Path (Join-Path $PrevBackupDir "data") -Destination (Join-Path $ExtractDir "data") -Force
                $movedData = $true
                Move-Item -Path $ExtractDir -Destination $AppDir -Force
                $swapped = $true
                break
            } catch {
                Write-OtaLog "Swap attempt $attempt delayed: $($_.Exception.Message)"
                if ($movedData -and $renamedOld -and (Test-Path (Join-Path $ExtractDir "data")) -and (-not (Test-Path (Join-Path $PrevBackupDir "data")))) {
                    Move-Item -Path (Join-Path $ExtractDir "data") -Destination (Join-Path $PrevBackupDir "data") -Force -ErrorAction SilentlyContinue
                    $movedData = $false
                }
                if ($renamedOld -and (-not (Test-Path $AppDir)) -and (Test-Path $PrevBackupDir)) {
                    Move-Item -Path $PrevBackupDir -Destination $AppDir -Force -ErrorAction SilentlyContinue
                    $renamedOld = $false
                }
                Start-Sleep -Milliseconds 1000
            }
        }
        if (-not $swapped) {
            throw "ไม่สามารถสลับโฟลเดอร์โปรแกรมได้ (อาจมีไฟล์ถูกใช้งานอยู่)"
        }
    } catch {
        # Guaranteed rollback to previous working version
        Write-OtaLog "ROLLBACK triggered: $($_.Exception.Message)"
        if ($movedData -and (Test-Path (Join-Path $ExtractDir "data")) -and (Test-Path $PrevBackupDir)) {
            Move-Item -Path (Join-Path $ExtractDir "data") -Destination (Join-Path $PrevBackupDir "data") -Force -ErrorAction SilentlyContinue
        }
        if ($renamedOld -and (-not (Test-Path $AppDir)) -and (Test-Path $PrevBackupDir)) {
            Move-Item -Path $PrevBackupDir -Destination $AppDir -Force -ErrorAction SilentlyContinue
        }
        throw
    }

    # Cleanup previous backup, temp zip, and pending job file
    Remove-Item $PrevBackupDir -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $TmpRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $JobFile -Force -ErrorAction SilentlyContinue

    Write-OtaLog "SUCCESS: Updated cleanly to v$targetVersion"
    Write-OtaStatus "completed" $targetVersion "อัปเดตเป็นรุ่น v$targetVersion เรียบร้อยแล้ว"

    # 8. Relaunch local server cleanly
    if (-not $NoRelaunch -and (Test-Path $StartScript)) {
        Start-Process -FilePath "powershell.exe" `
            -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$StartScript`"" `
            -WorkingDirectory $RootDir `
            -WindowStyle Hidden
    }
    exit 0
} catch {
    $errMsg = $_.Exception.Message
    Write-OtaLog "FAILED: $errMsg"
    Write-OtaStatus "failed" $targetVersion $errMsg
    Remove-Item $TmpRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $JobFile -Force -ErrorAction SilentlyContinue

    # Restart previous working version if it was stopped
    if (-not $NoRelaunch -and (Test-Path $StartScript)) {
        Start-Process -FilePath "powershell.exe" `
            -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$StartScript`"" `
            -WorkingDirectory $RootDir `
            -WindowStyle Hidden
    }
    if (-not $NoRelaunch) {
        Show-ErrorNotice "อัปเดตเป็นรุ่น v$targetVersion ไม่สำเร็จ (ระบบย้อนกลับรุ่นเดิมให้ปลอดภัยแล้ว):`n$errMsg"
    }
    exit 1
}
