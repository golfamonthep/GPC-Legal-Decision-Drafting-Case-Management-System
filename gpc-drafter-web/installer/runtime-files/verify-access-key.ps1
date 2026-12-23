param(
    [ValidateSet("Verify", "Activate")]
    [string]$Mode = "Verify",
    [Parameter(Mandatory = $true)]
    [string]$VaultPath,
    [Parameter(Mandatory = $true)]
    [string]$AccessKey,
    [string]$OfficerNameFile = "",
    [string]$ConfigOutPath = ""
)

$ErrorActionPreference = "Stop"

function Convert-HexToBytes([string]$Hex) {
    if (-not $Hex -or ($Hex.Length % 2) -ne 0) { return $null }
    $len = $Hex.Length / 2
    $bytes = New-Object byte[] $len
    for ($i = 0; $i -lt $len; $i++) {
        $bytes[$i] = [Convert]::ToByte($Hex.Substring($i * 2, 2), 16)
    }
    return $bytes
}

function Compare-BytesConstantTime([byte[]]$A, [byte[]]$B) {
    if ($null -eq $A -or $null -eq $B -or $A.Length -ne $B.Length) { return $false }
    $diff = 0
    for ($i = 0; $i -lt $A.Length; $i++) {
        $diff = $diff -bor ($A[$i] -bxor $B[$i])
    }
    return ($diff -eq 0)
}

function Try-UnlockEntry($Entry, [byte[]]$KeyBytes, [int]$Iterations) {
    try {
        $salt = Convert-HexToBytes ([string]$Entry.salt)
        $iv = Convert-HexToBytes ([string]$Entry.iv)
        $ct = Convert-HexToBytes ([string]$Entry.ciphertext)
        $expectedMac = Convert-HexToBytes ([string]$Entry.mac)
        if ($null -eq $salt -or $salt.Length -ne 16) { return $null }
        if ($null -eq $iv -or $iv.Length -ne 16) { return $null }
        if ($null -eq $expectedMac -or $expectedMac.Length -ne 32) { return $null }
        if ($null -eq $ct -or $ct.Length -eq 0) { return $null }

        $kdf = [System.Security.Cryptography.Rfc2898DeriveBytes]::new(
            $KeyBytes,
            $salt,
            $Iterations,
            [System.Security.Cryptography.HashAlgorithmName]::SHA256
        )
        try {
            $dk = $kdf.GetBytes(64)
        } finally {
            $kdf.Dispose()
        }

        $encKey = New-Object byte[] 32
        $macKey = New-Object byte[] 32
        [Array]::Copy($dk, 0, $encKey, 0, 32)
        [Array]::Copy($dk, 32, $macKey, 0, 32)

        # Encrypt-then-MAC: verify HMAC-SHA256 BEFORE decrypting
        $macInput = "v1|$($Entry.keyId)|$($Entry.salt)|$($Entry.iv)|$($Entry.ciphertext)"
        $hmac = [System.Security.Cryptography.HMACSHA256]::new($macKey)
        try {
            $actualMac = $hmac.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($macInput))
        } finally {
            $hmac.Dispose()
        }
        if (-not (Compare-BytesConstantTime $actualMac $expectedMac)) {
            return $null
        }

        $aes = [System.Security.Cryptography.Aes]::Create()
        try {
            $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
            $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
            $aes.Key = $encKey
            $aes.IV = $iv
            $dec = $aes.CreateDecryptor()
            try {
                $plainBytes = $dec.TransformFinalBlock($ct, 0, $ct.Length)
            } finally {
                $dec.Dispose()
            }
        } finally {
            $aes.Dispose()
        }

        $plainJson = [System.Text.Encoding]::UTF8.GetString($plainBytes)
        $payload = $plainJson | ConvertFrom-Json
        if (-not $payload.keyId -or -not $payload.syncToken) { return $null }
        $expectedPrefix = "v2.$($payload.keyId)."
        if (-not ([string]$payload.syncToken).StartsWith($expectedPrefix)) { return $null }
        return $payload
    } catch {
        return $null
    }
}

if (-not (Test-Path $VaultPath)) {
    Write-Output "VAULT_MISSING"
    exit 3
}

$normKey = ([string]$AccessKey).Trim().ToUpperInvariant() -replace "\s+", ""
if ($normKey -notmatch "^[A-Z0-9-]{8,64}$") {
    Write-Output "INVALID_FORMAT"
    exit 2
}

$vaultRaw = [System.IO.File]::ReadAllText($VaultPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
$vault = $vaultRaw | ConvertFrom-Json
if (-not $vault -or $vault.version -ne 1 -or -not $vault.entries) {
    Write-Output "VAULT_INVALID"
    exit 3
}

$iterations = [int]$vault.iterations
if ($iterations -lt 10000 -or $iterations -gt 500000) { $iterations = 100000 }
$keyBytes = [System.Text.Encoding]::UTF8.GetBytes($normKey)

# Hint-first ordering: check entry whose keyId matches prefix of typed key first (~80ms)
$parts = $normKey -split "-"
$hintPrefix = if ($parts.Length -ge 2) { "$($parts[0])-$($parts[1])" } else { "" }
$ordered = @($vault.entries | Sort-Object { if (([string]$_.keyId).ToUpperInvariant() -eq $hintPrefix) { 0 } else { 1 } })

$unlocked = $null
foreach ($entry in $ordered) {
    $unlocked = Try-UnlockEntry $entry $keyBytes $iterations
    if ($null -ne $unlocked) { break }
}

if ($null -eq $unlocked) {
    Write-Output "INVALID"
    exit 2
}

if ($Mode -eq "Verify") {
    Write-Output "OK|$($unlocked.keyId)"
    exit 0
}

# Activate mode: write officer-config.json (UTF-8 no BOM) with decrypted per-officer seat token
if (-not $ConfigOutPath) {
    Write-Output "MISSING_CONFIG_PATH"
    exit 4
}

$officerName = ""
if ($OfficerNameFile -and (Test-Path $OfficerNameFile)) {
    $officerName = [System.IO.File]::ReadAllText($OfficerNameFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF).Trim()
}

$existingPortalUrl = ""
if (Test-Path $ConfigOutPath) {
    try {
        $oldRaw = [System.IO.File]::ReadAllText($ConfigOutPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
        $oldCfg = $oldRaw | ConvertFrom-Json
        if (-not $officerName -and $oldCfg.officerName) {
            $officerName = ([string]$oldCfg.officerName).Trim()
        }
        if ($oldCfg.portalUrl -and ([string]$oldCfg.portalUrl).StartsWith("https://")) {
            $existingPortalUrl = ([string]$oldCfg.portalUrl).Trim()
        }
    } catch {
        # Ignore malformed legacy config and recreate cleanly
    }
}

if (-not $officerName) { $officerName = "นิติกร ก.พ.ค.ตร." }
$portalUrl = if ($unlocked.portalUrl) { [string]$unlocked.portalUrl } elseif ($existingPortalUrl) { $existingPortalUrl } else { "https://gpc-drafter-web.vercel.app" }

$cfgObj = [ordered]@{
    officerName = $officerName
    portalUrl = $portalUrl
    syncToken = [string]$unlocked.syncToken
    accessKeyId = [string]$unlocked.keyId
    activatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
    autoSyncOnDraft = $true
}

$parentDir = Split-Path -Parent $ConfigOutPath
if ($parentDir) { New-Item -ItemType Directory -Force -Path $parentDir | Out-Null }
$jsonOut = ($cfgObj | ConvertTo-Json -Depth 4) + "`r`n"
[System.IO.File]::WriteAllText($ConfigOutPath, $jsonOut, [System.Text.UTF8Encoding]::new($false))
Write-Output "ACTIVATED|$($unlocked.keyId)"
exit 0
