# Stage 3C S1 device preflight. Read-only on the device. Run only after the owner has confirmed in
# chat that the phone is available and no other development session needs it.
#
#   pwsh -NoProfile -File scripts/device/s1-preflight.ps1 -Session <S> -OwnerConfirmed -List
#       lists attached devices (adb devices -l); records nothing about the device yet
#   pwsh -NoProfile -File scripts/device/s1-preflight.ps1 -Session <S> -OwnerConfirmed -Serial <serial>
#       verifies the device is the expected test phone (.local/device-expected.json), records device facts and original values, chooses the
#       Metro port, and stops (exit 3) if the harness is already installed
#
# Listings that could reveal personal data (file names in /sdcard/Download) are kept in the
# gitignored local folder; the committed journal records only their hash, count and any pte-* names.
param(
  [Parameter(Mandatory)][string]$Session,
  [switch]$OwnerConfirmed,
  [switch]$List,
  [string]$Serial
)
. (Join-Path $PSScriptRoot 's1-lib.ps1')
if (-not $OwnerConfirmed) { throw 'the owner must confirm device availability first (-OwnerConfirmed)' }
$safe = Join-Path $PSScriptRoot 'adb-safe.ps1'
Assert-S1SessionOpen $Session
$st = Read-S1State $Session
$dir = Get-S1Dir $Session
$localDir = Split-Path (Get-S1LocalPath $Session)

if (-not $st.flags.deviceAccessConfirmedByOwner) {
  $st.flags.deviceAccessConfirmedByOwner = $true
  $st.flags.deviceAccessConfirmedAt = (Get-Date).ToUniversalTime().ToString('o')
  $st.status = 'device-preflight'
  Write-S1State $st
  Add-S1Op $Session @{ event = 'owner-confirmed-device-access' }
}

function Invoke-Safe { $o = & pwsh -NoProfile -File $safe $Session @args; if ($LASTEXITCODE -ne 0) { throw "adb-safe failed ($LASTEXITCODE): $($args -join ' ')`n$o" }; $o }

if ($List -or -not $Serial) {
  Invoke-Safe devices -l
  return
}

# ---- identify the device ----
$devs = @(Invoke-Safe devices -l | Where-Object { $_ -match '^\S+\s+device\b' })
$line = @($devs | Where-Object { ($_ -split '\s+')[0] -eq $Serial })
if ($line.Count -ne 1) { throw "serial not attached in 'device' state" }
$local = Read-S1Local $Session
if ($local.serial -and $local.serial -ne $Serial) { throw 'a different serial is already recorded for this session' }
$local.serial = $Serial; Write-S1Local $Session $local

function P([string]$prop) { ((Invoke-Safe shell getprop $prop) -join '').Trim() }
$device = [ordered]@{
  serial = Get-S1MaskedSerial $Serial
  manufacturer = P 'ro.product.manufacturer'
  model = P 'ro.product.model'
  marketName = (P 'ro.product.marketname')
  vendorMarketName = (P 'ro.vendor.oplus.market.name')
  androidRelease = P 'ro.build.version.release'
  sdk = P 'ro.build.version.sdk'
  buildDisplayId = P 'ro.build.display.id'
  securityPatch = P 'ro.build.version.security_patch'
  abi = P 'ro.product.cpu.abi'
}
# The model is private, so it is kept in .local, which Git ignores. Without that file no phone is accepted.
$expected = Get-Content (Join-Path $S1Worktree '.local/device-expected.json') -Raw -ErrorAction Stop | ConvertFrom-Json
if (-not $expected.manufacturer -or -not $expected.marketName) { throw '.local/device-expected.json does not name the expected phone' }
$isExpectedPhone = $device.manufacturer -match $expected.manufacturer -and ("$($device.marketName) $($device.vendorMarketName)" -match $expected.marketName)
if (-not $isExpectedPhone) {
  $st = Read-S1State $Session; $st.device = $device; Write-S1State $st
  throw "device does not identify as the expected test phone (manufacturer '$($device.manufacturer)', market name '$($device.marketName)' / '$($device.vendorMarketName)'): STOP and ask the owner"
}

# ---- original values (read-only) ----
# Checked queries: a failed query stops preflight; it is never read as "not installed" or "free".
$ctx = New-S1Context $Session
$installed = Test-S1PackageInstalled $ctx
$tmpList = Invoke-Safe shell ls -la /data/local/tmp
$dlList = Invoke-Safe shell ls -la /sdcard/Download
$dlFile = Join-Path $localDir 'preflight-sdcard-download.txt'; $dlList | Set-Content -LiteralPath $dlFile -Encoding utf8
$tmpFile = Join-Path $localDir 'preflight-data-local-tmp.txt'; $tmpList | Set-Content -LiteralPath $tmpFile -Encoding utf8
$pteNames = @(($tmpList + $dlList) | Where-Object { $_ -match '\bpte-' })
$reverse = (Get-S1ReverseList $ctx) -join ' / '

$original = [ordered]@{
  fontScale = ((Invoke-Safe shell settings get system font_scale) -join '').Trim()
  navigationMode = ((Invoke-Safe shell settings get secure navigation_mode) -join '').Trim()
  defaultInputMethod = ((Invoke-Safe shell settings get secure default_input_method) -join '').Trim()
  wmSize = (Invoke-Safe shell wm size) -join ' / '
  wmDensity = (Invoke-Safe shell wm density) -join ' / '
  harnessInstalled = $installed
  appLocales = if ($installed) { Get-S1AppLocales $ctx } else { '(harness not installed: no per-app locale exists)' }
  reverseList = if ($reverse) { $reverse } else { '(empty)' }
  dataLocalTmp = "{0} entries, sha256 {1} (listing kept locally)" -f @($tmpList).Count, (Get-FileHash $tmpFile -Algorithm SHA256).Hash.ToLower()
  sdcardDownload = "{0} entries, sha256 {1} (listing kept locally)" -f @($dlList).Count, (Get-FileHash $dlFile -Algorithm SHA256).Hash.ToLower()
  existingPteNames = if ($pteNames.Count) { $pteNames -join ' / ' } else { '(none)' }
  thermal = ((Invoke-Safe shell dumpsys thermalservice) | Select-String 'Thermal Status' | Select-Object -First 1).Line.Trim()
  battery = ((Invoke-Safe shell dumpsys battery) | Select-String '^\s*(level|AC powered|USB powered|status):' | ForEach-Object { $_.Line.Trim() }) -join ', '
  resumedActivity = (((Invoke-Safe shell dumpsys activity activities) | Select-String 'mResumedActivity|topResumedActivity' | Select-Object -First 1).Line).Trim()
}

# ---- command verification against this adb and this device ----
$ev = Join-Path $dir 'evidence'
& $local.adbPath help 2>&1 | Set-Content -LiteralPath (Join-Path $ev 'adb-help.txt') -Encoding utf8
# 'cmd locale help' prints its help and exits 255 on the test phone; accept it only if the help text is there.
$lh = & pwsh -NoProfile -File $safe $Session shell cmd locale help
if (($lh -join ' ') -notmatch 'set-app-locales <PACKAGE_NAME>') { throw "cmd locale help returned no help text (exit $LASTEXITCODE)" }
$lh | Set-Content -LiteralPath (Join-Path $ev 'device-cmd-locale-help.txt') -Encoding utf8
Invoke-Safe shell toybox | Set-Content -LiteralPath (Join-Path $ev 'device-toybox.txt') -Encoding utf8

# ---- Metro port: first free in 8090-8099 on the computer and in the device reverse list ----
$port = $null
foreach ($p in 8090..8099) {
  $hostBusy = [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)
  if (-not $hostBusy -and $reverse -notmatch "tcp:$p\b") { $port = $p; break }
}

$st = Read-S1State $Session
$st.device = $device
$st.original = $original
$st.metroPortCandidate = $port
$st.flags.harnessInstalledBefore = $installed
$st.status = if ($installed) { 'stopped-harness-preinstalled' } else { 'active' }
Write-S1State $st
Add-S1Op $Session @{ event = 'preflight'; device = $device; original = $original; metroPort = $port }
$st | Select-Object -Property device, original, metroPortCandidate | ConvertTo-Json -Depth 4
if ($installed) { Write-Error 'The harness package is already installed on the device. STOP: nothing replaced or cleared. If the owner has approved it, s1-adopt.ps1 checks whether it is the exact recorded S1 build.' -ErrorAction Continue; exit 3 }
