# Read-only snapshot of shared locations that Stage 3B must not change.
# Usage: pwsh -File scripts/env-snapshot.ps1 -Out <absolute json path>
# Records names, sizes and modification times, and [3C] the SHA-256 of small files (<= 64 KiB, for
# example the SDK's .knownPackages index) so that a same-size rewrite is detectable. Contents are
# never stored. Files that may hold secrets are never opened: gradle.properties (signing
# credentials), adb keys, keystores and anything named like a key or credential.
param([Parameter(Mandatory)][string]$Out)

$ErrorActionPreference = 'Stop'
$userHome = [Environment]::GetFolderPath('UserProfile')
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User') }
$jdk = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'Machine')
$sysTemp = [Environment]::GetEnvironmentVariable('TEMP', 'User')

$secretNames = '(?i)^gradle\.properties$|key|credential|secret|token|password|\.(jks|keystore|p12|pfx|pem)$'

function Get-Entries([string]$dir, [int]$depth) {
  if (-not (Test-Path -LiteralPath $dir)) { return @() }
  Get-ChildItem -LiteralPath $dir -Force -Recurse -Depth $depth -ErrorAction SilentlyContinue |
    ForEach-Object {
      [ordered]@{
        path = $_.FullName.Substring($dir.Length).TrimStart('\')
        dir = $_.PSIsContainer
        size = if ($_.PSIsContainer) { $null } else { $_.Length }
        mtime = $_.LastWriteTimeUtc.ToString('o')
        sha256 = if (-not $_.PSIsContainer -and $_.Length -le 65536 -and $_.Name -notmatch $secretNames) {
          (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256 -ErrorAction SilentlyContinue).Hash
        } else { $null }
      }
    }
}

$snapshot = [ordered]@{
  takenAt = (Get-Date).ToUniversalTime().ToString('o')
  locations = [ordered]@{
    userGradle = Get-Entries (Join-Path $userHome '.gradle') 1
    userAndroid = Get-Entries (Join-Path $userHome '.android') 1
    userExpo = Get-Entries (Join-Path $userHome '.expo') 1
    androidSdk = Get-Entries $sdk 1
    jdk = Get-Entries $jdk 0
    npmLogs = Get-Entries (Join-Path $env:LOCALAPPDATA 'npm-cache\_logs') 0
    systemTempTop = Get-Entries $sysTemp 0
  }
  javaProcesses = @(Get-Process -Name java, javaw, cmake, ninja, clang, 'clang++' -ErrorAction SilentlyContinue |
    ForEach-Object { [ordered]@{ id = $_.Id; name = $_.Name; start = $_.StartTime.ToUniversalTime().ToString('o') } })
  freeBytesD = (Get-PSDrive D).Free
}
$snapshot | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $Out -Encoding utf8
Write-Host "snapshot written: $Out"
