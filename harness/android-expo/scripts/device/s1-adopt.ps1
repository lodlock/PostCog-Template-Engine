# Prepares the one approved replacement of a harness that this session did not install: the exact
# build that the last session left on the phone (installedReplacement in approved-builds.json). Run after preflight has
# stopped with exit 3, and only once the owner has approved physical testing. It installs nothing.
#
#   pwsh -NoProfile -File scripts/device/s1-adopt.ps1 -Session <S>          # verify, preserve the data
#   pwsh -NoProfile -File scripts/device/s1-adopt.ps1 -Session <S> -Check   # after installing the debug APK in
#                                                                             # place, before starting it: data unchanged?
#
# Verifies package, APK SHA-256, version and signing certificate against the rule, stops the harness, copies
# its databases to the session's local folder, and verifies every copy. The data on the phone is only read.
# If the owner waived the copy for that exact release build (dataCopyWaiver), the data step is skipped and recorded so.
# adb-safe.ps1 repeats the identity and data checks itself before it allows install -r.
# Exit codes: 3 not the expected harness, or data not preserved: STOP and ask the owner.
param([Parameter(Mandatory)][string]$Session, [switch]$Check)
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$safe = Join-Path $PSScriptRoot 'adb-safe.ps1'
Assert-S1SessionOpen $Session
function Stop-Adopt([string]$why) {
  Add-S1Op $Session @{ event = 'adopt-stopped'; reason = $why }
  Write-Error "STOP: $why. Nothing was installed, cleared or removed." -ErrorAction Continue
  exit 3
}
$ctx = New-S1Context $Session
$st = $ctx.st
if (-not $ctx.policyTest) {
  if (-not $st.flags.deviceAccessConfirmedByOwner) { throw 'owner has not confirmed device access' }
  Assert-S1RegistryCommitted $S1Worktree
}

if ($Check) {
  if (-not $st.installedHarness) { throw 'nothing was adopted in this session' }
  if ($st.installedHarness.dataCopyWaived) { throw 'the data copy was waived: there is no preserved copy to compare with' }
  try { $now = Get-S1HarnessData $ctx } catch { Stop-Adopt "the data cannot be read ($($_.Exception.Message)); a release build does not allow run-as" }
  if (-not (Test-S1SameData $now $st.installedHarness.data)) { Stop-Adopt 'the harness data differs from the preserved copy' }
  Add-S1Op $Session @{ event = 'adopt-check'; result = 'data unchanged'; files = $now }
  "Harness data on the phone equals the preserved copy ($($now.Count) files)."
  exit 0
}

if ($st.flags.harnessInstalledBefore -ne $true) { throw 'preflight did not find an existing harness: nothing to adopt' }
if ($st.flags.harnessInstalledBySession) { throw 'the harness was already replaced by this session' }

# 1. Exactly the recorded build? Both approved APKs must be valid targets.
$registry = Read-S1Registry
try { $id = Get-S1InstalledIdentity $ctx } catch { Stop-Adopt $_.Exception.Message }
foreach ($a in $st.apks.Values) {
  $why = @(Get-S1ReplacementProblems $registry $id $st.buildId $a.sha256)
  if ($why.Count) { Stop-Adopt "the installed harness is not the recorded S1 build ($($a.variant)): $($why -join '; ')" }
}

# 2. Stop it so the databases are at rest, then copy and compare.
& pwsh -NoProfile -File $safe $Session shell am force-stop $S1Package | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Adopt "force-stop failed ($LASTEXITCODE)" }
if (Test-S1DataCopyWaived $registry $id.sha256) {
  $st = Read-S1State $Session
  $st.installedHarness = [ordered]@{ identity = $id; rule = $registry.installedReplacement.installed.recordedBy; verifiedAt = (Get-Date).ToUniversalTime().ToString('o'); dataPreserved = $false; dataCopyWaived = $true }
  $st.status = 'active'
  Write-S1State $st
  Add-S1Op $Session @{ event = 'adopt'; identity = $id; data = 'not copied: waived by the owner' }
  'Recorded build confirmed; its data was NOT copied (waived by the owner). An in-place install -r of an approved APK is now possible.'
  exit 0
}
try { $before = Get-S1HarnessData $ctx } catch { Stop-Adopt $_.Exception.Message }
$folder = "artifacts\s1-sessions\$Session\installed-data-$((Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ'))"
$dir = Join-Path $S1Harness $folder
New-Item -ItemType Directory -Path $dir | Out-Null
foreach ($n in $before.Keys) {
  $f = Join-Path $dir $n
  if ($ctx.policyTest) { Copy-Item -LiteralPath (Join-Path $env:PTE_ADB_SAFE_FAKE_datadir $n) -Destination $f }
  else { & pwsh -NoProfile -File $safe $Session --pte-out $f exec-out run-as $S1Package cat "files/SQLite/$n" | Out-Null; if ($LASTEXITCODE -ne 0) { Stop-Adopt "copying $n failed ($LASTEXITCODE)" } }
  if ((Get-S1Sha $f) -ne $before[$n]) { Stop-Adopt "the copy of $n differs from the file on the phone" }
  if ($n.EndsWith('.db') -and [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($f)[0..14]) -ne 'SQLite format 3') { Stop-Adopt "$n is not a SQLite database" }
}
try { $after = Get-S1HarnessData $ctx } catch { Stop-Adopt $_.Exception.Message }
if (-not (Test-S1SameData $before $after)) { Stop-Adopt 'the harness data changed while it was being copied' }

# 3. Record. This alone allows nothing: adb-safe checks everything again.
$st = Read-S1State $Session
$st.installedHarness = [ordered]@{ identity = $id; rule = $registry.installedReplacement.installed.recordedBy; verifiedAt = (Get-Date).ToUniversalTime().ToString('o'); folder = $folder; data = $before; dataPreserved = $true }
$st.status = 'active'
Write-S1State $st
Add-S1Op $Session @{ event = 'adopt'; identity = $id; folder = $folder; data = $before }
"Recorded S1 build confirmed; $($before.Count) data files preserved in $folder. An in-place install -r of an approved APK is now possible."
