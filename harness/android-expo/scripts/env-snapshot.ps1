# Read-only snapshot of shared locations that Stage 3B must not change.
# Usage: pwsh -File scripts/env-snapshot.ps1 -Out <absolute json path>
# Records only names, sizes and modification times (never file contents) so that a later snapshot
# can be compared. Does not read ~/.gradle/gradle.properties.
param([Parameter(Mandatory)][string]$Out)

$ErrorActionPreference = 'Stop'
$userHome = [Environment]::GetFolderPath('UserProfile')
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User') }
$jdk = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'Machine')
$sysTemp = [Environment]::GetEnvironmentVariable('TEMP', 'User')

function Get-Entries([string]$dir, [int]$depth) {
  if (-not (Test-Path -LiteralPath $dir)) { return @() }
  Get-ChildItem -LiteralPath $dir -Force -Recurse -Depth $depth -ErrorAction SilentlyContinue |
    ForEach-Object {
      [ordered]@{
        path = $_.FullName.Substring($dir.Length).TrimStart('\')
        dir = $_.PSIsContainer
        size = if ($_.PSIsContainer) { $null } else { $_.Length }
        mtime = $_.LastWriteTimeUtc.ToString('o')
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
