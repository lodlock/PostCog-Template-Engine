# Stage 3C S1 session journal commands. Run from any shell:
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 init
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 test   -Session <S> -Id SL02 -Status pass -Notes "..." [-Evidence a,b]
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 note   -Session <S> -Notes "..."
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 flag   -Session <S> -Name <flag> -Value <true|false|text>
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 local-file -Session <S> -Path <file> -Notes "..."
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 metro-start -Session <S> -Port <p>
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 metro-stop  -Session <S>
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 render -Session <S>
# Device facts are recorded by s1-preflight.ps1, and every adb command goes through adb-safe.ps1.
param(
  [Parameter(Mandatory, Position = 0)][ValidateSet('init', 'test', 'note', 'flag', 'local-file', 'metro-start', 'metro-stop', 'render', 'remaining')][string]$Command,
  [string]$Session,
  [string]$Id,
  [ValidateSet('pass', 'fail', 'blocked', 'not-applicable', 'not-executed', 'in-progress')][string]$Status,
  [string]$Notes,
  [string[]]$Evidence,
  [string]$Name,
  [string]$Value,
  [string]$Path,
  [int]$Port,
  [string[]]$Items
)
. (Join-Path $PSScriptRoot 's1-lib.ps1')

# Checkpoints from the Stage 3B record; the APKs must match these exactly.
$BuildCommit = '2bbc4a321097227a07f71ca7c041e31e025f780c91c8c8e2b4d121aaefbfb77b'
$Expected = [ordered]@{
  release = @{ file = 'artifacts\apk\pte-harness-release-2bbc4a321097.apk'; sha256 = '3e8b1d10eb4bea076a312a03185ea5a4197be60067af4f999e9e9f88fd247dd8'; size = 22878056 }
  debug   = @{ file = 'artifacts\apk\pte-harness-debug-2bbc4a321097.apk'; sha256 = 'a2d847a114e32d040e18b41b7f8d43d66599d42dbf954aac95275bb467ad5c77'; size = 65557505 }
}

$S1Tests = [ordered]@{
  F01 = 'Release APK: standalone start without Metro'
  F02 = 'Release APK: embedded Hermes bytecode executes (HermesInternal present, no Metro)'
  F03 = 'Release APK: console.log measurement lines reach logcat (ReactNativeJS)'
  F10 = 'Standalone presentation renders and edits'
  F11 = 'Hosted presentation renders inside host chrome'
  F12 = 'Both scrollMode values'
  F20 = 'Keyboard: host avoidance works, PTE does not interfere'
  F21 = 'Scrolling and taps with the keyboard open'
  F22 = 'Focus restoration (confirmation close, host dialog, revealNodeIds, background/resume)'
  F30 = 'Confirmation cancellation dispatches nothing'
  F31 = 'Back reaches host BackHandler; PTE does not intercept; Back cancels open confirmation'
  F32 = 'Back at root: OS behaviour observed and recorded with navigation mode'
  F40 = 'Numeric fields: drafts, invalid input, commit'
  F41 = 'Sensitive fields: masking, no echo in logs'
  F50 = 'Degraded state banner'
  F51 = 'Unavailable state banner'
  F52 = 'Error boundary'
  F60 = 'Narrow layouts 320 and 360 dp'
  F61 = 'Content insets with edge-to-edge'
  F70 = 'Theme change keeps drafts'
  F71 = 'Presentation-level change keeps drafts'
  SL01 = 'Slider: tap-to-position'
  SL02 = 'Slider: drag full range, quantized at steps 1, 0.5, 5'
  SL03 = 'Slider: one onChange commit per gesture'
  SL04 = 'Slider: vertical scroll starting on slider scrolls, value unchanged'
  SL05 = 'Slider: horizontal drag inside ScrollView captured, no scroll while dragging'
  SL06 = 'Slider: cancel by Back edge swipe restores value, no commit'
  SL07 = 'Slider: cancel by Home restores value, no commit'
  SL08 = 'Slider: cancel by notification shade restores value, no commit'
  SL09 = 'Slider: dragging off the track keeps tracking until release'
  SL10 = 'Slider: disabled does not move'
  SL11 = 'Slider: read-only does not move'
  SL12 = 'Slider: touch slop and jitter, no accidental jump when a scroll starts on the track'
  SL13 = 'Slider: RTL with per-app ar-EG locale (restored afterwards)'
  P01 = 'Persistence: saved revision, theme and density survive background process death (am kill)'
  P02 = 'Persistence: same after force-stop'
  P03 = 'Persistence: kill -9 during write burst leaves old or new record, never a mixture'
  P04 = 'Persistence: atomic adapter REVISION_CONFLICT and reload offer'
  P05 = 'Persistence: single-writer adapter last-write-wins reproduced'
  P06 = 'Persistence: profile switch during queued write gives STALE_PROFILE'
  P07 = 'Persistence: profile isolation'
  P08 = 'Persistence: export/import round trip between profiles'
  P09 = 'Persistence: fresh-install transfer round trip (verified copy, pm clear harness only, restore, import)'
}

switch ($Command) {
  'init' {
    $sid = 's1-{0}-{1}' -f (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmZ'), ([Guid]::NewGuid().ToString('N').Substring(0, 4))
    $dir = Join-Path $S1Root $sid
    if (Test-Path -LiteralPath $dir) { throw "session directory exists: $dir" }

    # 1. Build checkpoint is an ancestor of HEAD.
    Push-Location $S1Worktree
    try {
      $head = (git rev-parse HEAD).Trim()
      git merge-base --is-ancestor $BuildCommit $head; if ($LASTEXITCODE -ne 0) { throw "build commit $BuildCommit is not an ancestor of HEAD $head" }
      $branch = (git rev-parse --abbrev-ref HEAD).Trim()
      if ($branch -ne 'stage3-native-validation') { throw "wrong branch $branch" }
    } finally { Pop-Location }

    # 2. Full SHA-256 and size of both APKs against the recorded values and the .sha256 files.
    $apks = [ordered]@{}
    foreach ($v in $Expected.Keys) {
      $e = $Expected[$v]; $f = Join-Path $S1Harness $e.file
      $h = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLower()
      $len = (Get-Item -LiteralPath $f).Length
      $side = ((Get-Content -LiteralPath "$f.sha256" -Raw).Trim() -split '\s+')[0].ToLower()
      if ($h -ne $e.sha256 -or $side -ne $e.sha256 -or $len -ne $e.size) { throw "$v APK mismatch: sha256 $h (sidecar $side), size $len" }
      $apks[$v] = [ordered]@{ variant = $v; file = $e.file.Replace('\', '/'); sha256 = $h; size = $len; verifiedAt = (Get-Date).ToUniversalTime().ToString('o') }
    }

    # 3. The running adb server and the exact executable that owns it (no adb server contact).
    $srv = Get-S1ServerIdentity
    if (-not $srv) { throw 'no adb server is listening on 5037: STOP (never start one)' }
    if ($srv.error) { throw $srv.error }
    $verOut = & $srv.path version
    $ver = ($verOut | Select-String '^Version (\S+)').Matches[0].Groups[1].Value
    $adb = [ordered]@{
      path = ConvertTo-S1PortablePath $srv.path; version = $ver; pid = $srv.pid; startUtc = $srv.startUtc
      sha256 = (Get-FileHash -LiteralPath $srv.path -Algorithm SHA256).Hash.ToLower()
      protocol = (($verOut | Select-String 'version (\d+\.\d+\.\d+)$').Matches[0].Groups[1].Value)
    }

    New-Item -ItemType Directory -Force -Path $dir, (Join-Path $dir 'evidence') | Out-Null
    Write-S1Local $sid ([ordered]@{ adbPath = $srv.path; serial = $null })

    # 4. Shared-environment baseline (names, sizes, mtimes, small-file hashes), kept locally.
    $snapDir = Split-Path (Get-S1LocalPath $sid)
    $snap = Join-Path $snapDir 'env-before.json'
    & pwsh -NoProfile -File (Join-Path $S1Harness 'scripts\env-snapshot.ps1') -Out $snap | Out-Null
    $kp = ((Get-Content $snap -Raw | ConvertFrom-Json).locations.androidSdk | Where-Object path -eq '.knownPackages')

    $state = [ordered]@{
      session = $sid; status = 'pre-device'; createdAt = (Get-Date).ToUniversalTime().ToString('o'); updatedAt = $null
      commit = $head; buildCommit = $BuildCommit; package = $S1Package
      apks = $apks; adb = $adb; device = $null; original = $null
      metroPortCandidate = $null
      modifications = @(); deviceFiles = @(); localFiles = @(); processes = @()
      flags = [ordered]@{
        deviceAccessConfirmedByOwner = $false; harnessInstalledBefore = $null; harnessInstalledBySession = $false
        recoveryCopyVerified = $false; harnessHasOnlySessionData = $false
      }
      envBaseline = [ordered]@{ file = 'artifacts/s1-sessions/' + $sid + '/env-before.json'; sha256 = (Get-FileHash $snap -Algorithm SHA256).Hash.ToLower(); knownPackagesSha256 = $kp.sha256; knownPackagesSize = $kp.size }
      tests = [ordered]@{}
      remaining = @('Owner confirms the phone is available and no other development session needs it', 'Device preflight (s1-preflight.ps1)', 'Release APK tests F01-F03', 'Functional F10-F71', 'Slider SL01-SL13', 'Persistence P01-P09', 'End-of-session restoration and verification', 'S1 report')
    }
    foreach ($t in $S1Tests.Keys) { $state.tests[$t] = [ordered]@{ title = $S1Tests[$t]; status = 'not-executed'; at = $null; notes = ''; evidence = @() } }
    New-Item -ItemType File -Path (Join-Path $dir 'operations.jsonl') | Out-Null
    Write-S1State $state
    Add-S1Op $sid @{ event = 'init'; commit = $head; apks = $apks; adb = $adb }
    Write-Output $sid
  }
  'test' {
    $st = Read-S1State $Session
    if (-not $st.tests.Contains($Id)) { throw "unknown test id $Id" }
    $st.tests[$Id].status = $Status; $st.tests[$Id].at = (Get-Date).ToUniversalTime().ToString('o')
    if ($Notes) { $st.tests[$Id].notes = $Notes }
    if ($Evidence) { $st.tests[$Id].evidence = @($Evidence) }
    Write-S1State $st
    Add-S1Op $Session @{ event = 'test'; id = $Id; status = $Status; notes = $Notes; evidence = $Evidence }
  }
  'note' { Add-S1Op $Session @{ event = 'note'; notes = $Notes }; Write-S1State (Read-S1State $Session) }
  'flag' {
    $st = Read-S1State $Session
    $val = switch ($Value) { 'true' { $true } 'false' { $false } default { $Value } }
    if ($Name -eq 'harnessInstalledBefore' -and $null -ne $st.flags.harnessInstalledBefore) { throw 'harnessInstalledBefore is recorded once, by preflight' }
    $st.flags[$Name] = $val
    Write-S1State $st
    Add-S1Op $Session @{ event = 'flag'; name = $Name; value = $val; notes = $Notes }
  }
  'remaining' { $st = Read-S1State $Session; $st.remaining = @($Items); Write-S1State $st; Add-S1Op $Session @{ event = 'remaining'; items = $Items } }
  'local-file' {
    $st = Read-S1State $Session
    $full = (Resolve-Path -LiteralPath $Path).Path
    $st.localFiles = @($st.localFiles) + @([ordered]@{ path = ConvertTo-S1PortablePath $full; sha256 = (Get-FileHash -LiteralPath $full -Algorithm SHA256).Hash.ToLower(); size = (Get-Item $full).Length; note = $Notes })
    Write-S1State $st
    Add-S1Op $Session @{ event = 'local-file'; path = (ConvertTo-S1PortablePath $full); notes = $Notes }
  }
  'metro-start' {
    $st = Read-S1State $Session
    if (-not $st.flags.deviceAccessConfirmedByOwner) { throw 'owner has not confirmed device access' }
    if (@($st.processes | Where-Object { $_.role -eq 'metro' -and -not $_.stopped }).Count) { throw 'a session Metro is already running' }
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "port $Port is in use on the computer" }
    $rev = & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'adb-safe.ps1') $Session reverse --list
    if ($LASTEXITCODE -ne 0) { throw 'reverse --list failed' }
    if ($rev -match "tcp:$Port\b") { throw "device reverse mapping for tcp:$Port already exists: not ours, STOP" }
    $logOut = Join-Path (Split-Path (Get-S1LocalPath $Session)) "metro-$Port.out.log"
    $logErr = Join-Path (Split-Path (Get-S1LocalPath $Session)) "metro-$Port.err.log"
    $env:CI = '1'
    $p = Start-Process -FilePath (Get-Command pwsh).Source -PassThru -WindowStyle Hidden -WorkingDirectory $S1Harness `
      -RedirectStandardOutput $logOut -RedirectStandardError $logErr `
      -ArgumentList @('-NoProfile', '-File', (Join-Path $S1Harness 'scripts\pte.ps1'), 'expo', 'start', '--dev-client', '--port', "$Port", '--offline')
    $st.processes = @($st.processes) + @([ordered]@{ role = 'metro'; pid = $p.Id; startUtc = $p.StartTime.ToUniversalTime().ToString('o'); exe = 'pwsh scripts/pte.ps1 expo start'; port = $Port; stopped = $false })
    Add-S1Modification $st 'host-process' "Metro (expo start --dev-client --port $Port) wrapper PID $($p.Id)" "s1-session.ps1 metro-stop -Session $Session" | Out-Null
    Write-S1State $st
    Add-S1Op $Session @{ event = 'metro-start'; pid = $p.Id; port = $Port }
    Write-Output "metro wrapper pid $($p.Id); logs $logOut"
  }
  'metro-stop' {
    $st = Read-S1State $Session
    foreach ($pr in @($st.processes | Where-Object { $_.role -eq 'metro' -and -not $_.stopped })) {
      $live = Get-Process -Id $pr.pid -ErrorAction SilentlyContinue
      if ($live -and (Test-S1SameInstant $live.StartTime $pr.startUtc)) {
        # The recorded wrapper and its descendants only (taskkill /T walks this PID's tree).
        & taskkill.exe /PID $pr.pid /T /F | Out-Null
      }
      $pr.stopped = $true
      foreach ($m in $st.modifications) { if ($m.kind -eq 'host-process' -and $m.description -match "PID $($pr.pid)\b") { $m.restored = $true; $m.restoredAt = (Get-Date).ToUniversalTime().ToString('o') } }
      Add-S1Op $Session @{ event = 'metro-stop'; pid = $pr.pid; wasRunning = [bool]$live }
    }
    Write-S1State $st
  }
  'render' { Write-S1State (Read-S1State $Session) }
}
