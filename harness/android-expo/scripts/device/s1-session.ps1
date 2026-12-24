# Stage 3C S1 session journal commands. Run from any shell:
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 init [-Build <id>] [-AcceptSourceDrift]
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 test   -Session <S> -Id SL02 -Status pass -Config release -Notes "..." [-Evidence a,b]
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 note   -Session <S> -Notes "..."
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 flag   -Session <S> -Name <flag> -Value <true|false|text>
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 local-file -Session <S> -Path <file> -Notes "..."
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 metro-start -Session <S> -Port <p>
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 metro-stop  -Session <S>
#   pwsh -NoProfile -File scripts/device/s1-session.ps1 render -Session <S>
# init works only in the canonical main checkout and only with a build that approved-builds.json marks as
# approved (default: its 'current' build). -AcceptSourceDrift, for the release APK only, records that the
# source has moved on since the build; the results then describe the build commit, not HEAD.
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
  [string[]]$Items,
  [string]$Build,
  [switch]$AcceptSourceDrift,
  [ValidateSet('release', 'debug')][string]$Config
)
. (Join-Path $PSScriptRoot 's1-lib.ps1')

if ($Command -ne 'init') { Assert-S1SessionOpen $Session }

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
  R2 = 'Correction R2: focused field stays visible above the keyboard, also after rotation (Standalone, Hosted, Narrow, Checks)'
  SL14 = 'Slider: unfilled track outline visible in light and dark'
  M01 = 'Floating menu: opens, closes with Back and by tapping outside, stays usable with the keyboard open'
  M02 = 'Floating menu: button drags, stays on screen after rotation'
  M03 = 'Floating menu: transparency 0 to 90 percent, button still visible and usable'
  R1 = 'Correction R1: button rows are compact and the module fills the rest'
}

switch ($Command) {
  'init' {
    $sid = 's1-{0}-{1}' -f (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmZ'), ([Guid]::NewGuid().ToString('N').Substring(0, 4))
    $dir = Join-Path $S1Root $sid
    if (Test-Path -LiteralPath $dir) { throw "session directory exists: $dir" }
    if (Test-Path -LiteralPath (Split-Path (Get-S1LocalPath $sid))) { throw "local session folder exists for $sid" }

    # 1. Canonical repository, committed registry.
    $registry = Read-S1Registry
    $repo = Assert-S1Repository $S1Worktree $registry
    if (Test-S1PolicyMode) { Write-Host 'policy self-test: registry commit check skipped' } else { Assert-S1RegistryCommitted $S1Worktree }
    $head = $repo.head

    # 2. Approved build: authorization, recorded build commit, SHA-256, size, source comparison.
    $bld = Resolve-S1Build $S1Worktree $S1Harness $registry $Build $head
    $apks = $bld.apks
    if ($bld.drift.Count -and -not $AcceptSourceDrift) {
      throw "PROVENANCE: the source no longer matches build $($bld.id): $($bld.drift -join ', '). The APK is unchanged, but it does not represent this checkout. Ask the owner; -AcceptSourceDrift records the difference."
    }

    # 3. The running adb server and the exact executable that owns it (no adb server contact).
    $srv = Get-S1ServerIdentity
    if (-not $srv) { throw 'no adb server is listening on 5037: STOP (never start one)' }
    if ($srv.error) { throw $srv.error }
    $verOut = if (Test-S1PolicyMode) { 'Android Debug Bridge version 0.0.0', 'Version 0.0.0-policytest' } else { & $srv.path version }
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
      commit = $head; buildId = $bld.id; buildCommit = $bld.buildCommit; sourceDrift = @($bld.drift); package = $S1Package
      apks = $apks; adb = $adb; device = $null; original = $null
      metroPortCandidate = $null
      modifications = @(); localFiles = @(); processes = @()
      flags = [ordered]@{
        deviceAccessConfirmedByOwner = $false; harnessInstalledBefore = $null; harnessInstalledBySession = $false
        recoveryCopyVerified = $false; harnessHasOnlySessionData = $false; appLocaleBaseline = $null
      }
      envBaseline = [ordered]@{ file = 'artifacts/s1-sessions/' + $sid + '/env-before.json'; sha256 = (Get-FileHash $snap -Algorithm SHA256).Hash.ToLower(); knownPackagesSha256 = $kp.sha256; knownPackagesSize = $kp.size }
      tests = [ordered]@{}
      remaining = @('Owner confirms the phone is available and no other development session needs it', 'Device preflight (s1-preflight.ps1)', 'Release APK tests F01-F03', 'Functional F10-F71', 'Slider SL01-SL13', 'Persistence P01-P09', 'End-of-session restoration and verification', 'S1 report')
    }
    foreach ($t in $S1Tests.Keys) { $state.tests[$t] = [ordered]@{ title = $S1Tests[$t]; status = 'not-executed'; config = $null; at = $null; notes = ''; evidence = @() } }
    New-Item -ItemType File -Path (Join-Path $dir 'operations.jsonl') | Out-Null
    Write-S1State $state
    Add-S1Op $sid @{ event = 'init'; commit = $head; buildId = $bld.id; buildCommit = $bld.buildCommit; sourceDrift = @($bld.drift); apks = $apks; adb = $adb }
    Write-Output $sid
  }
  'test' {
    $st = Read-S1State $Session
    if (-not $st.tests.Contains($Id)) { throw "unknown test id $Id" }
    if ($Status -in 'pass', 'fail') {
      if (-not $Config) { throw 'a pass or fail needs -Config release or -Config debug: which build was tested' }
      if (-not $st.apks.Contains($Config)) { throw "$Config is not an approved APK of this session" }
      $st.tests[$Id].config = "$Config $($st.apks[$Config].sha256.Substring(0, 12))"
    }
    $st.tests[$Id].status = $Status; $st.tests[$Id].at = (Get-Date).ToUniversalTime().ToString('o')
    if ($Notes) { $st.tests[$Id].notes = $Notes }
    if ($Evidence) { $st.tests[$Id].evidence = @($Evidence) }
    Write-S1State $st
    Add-S1Op $Session @{ event = 'test'; id = $Id; status = $Status; config = $st.tests[$Id].config; notes = $Notes; evidence = $Evidence }
  }
  'note' { Add-S1Op $Session @{ event = 'note'; notes = $Notes }; Write-S1State (Read-S1State $Session) }
  'flag' {
    $st = Read-S1State $Session
    $val = switch ($Value) { 'true' { $true } 'false' { $false } default { $Value } }
    if ($Name -like 'harnessInstalled*') { throw "$Name is recorded by preflight and adb-safe only" }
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
    # The debug APK holds no JavaScript: prove what Metro would serve before starting it.
    if (-not $st.apks.Contains('debug')) { throw 'the debug APK is not approved for this session' }
    $js = & pwsh -NoProfile -File (Join-Path $S1Harness 'scripts\verify-debug-js.ps1') -Quick 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Metro refused: $($js | Select-Object -Last 3)" }
    Add-S1Op $Session @{ event = 'debug-js-verified'; buildCommit = $st.buildCommit; result = "$($js | Select-Object -Last 1)" }
    if ($Port -ne $st.metroPortCandidate) { throw "port $Port is not the port chosen in preflight ($($st.metroPortCandidate))" }
    if (@($st.modifications | Where-Object { $_.kind -eq 'host-process' -and $_.state -in 'pending', 'applied', 'restore-pending' }).Count) { throw 'a session Metro is already recorded (reconcile or stop it first)' }
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "port $Port is in use on the computer" }
    $ctx = New-S1Context $Session
    $rev = Get-S1ReverseList $ctx   # throws if the query fails; never read as "free"
    if (@($rev) -match "\stcp:$Port\s") { throw "device reverse mapping for tcp:$Port already exists: not ours, STOP" }
    $logOut = Join-Path (Split-Path (Get-S1LocalPath $Session)) "metro-$Port.out.log"
    $logErr = Join-Path (Split-Path (Get-S1LocalPath $Session)) "metro-$Port.err.log"
    # Intent first: if the session is interrupted after this point, recovery finds the process by
    # its command line (this harness's pte.ps1 and the port) and stops only that.
    $id = Add-S1Intent $st 'host-process' "Metro (pte.ps1 expo start --dev-client --port $Port)" "s1-session.ps1 metro-stop -Session $Session" ([ordered]@{ type = 'host-process'; port = $Port })
    Write-S1State $st
    Add-S1Op $Session @{ event = 'metro-intent'; id = $id; port = $Port }
    $env:CI = '1'
    $p = Start-Process -FilePath (Get-Command pwsh).Source -PassThru -WindowStyle Hidden -WorkingDirectory $S1Harness `
      -RedirectStandardOutput $logOut -RedirectStandardError $logErr `
      -ArgumentList @('-NoProfile', '-File', (Join-Path $S1Harness 'scripts\pte.ps1'), 'expo', 'start', '--dev-client', '--port', "$Port", '--offline')
    $st = Read-S1State $Session
    $st.processes = @($st.processes) + @([ordered]@{ role = 'metro'; pid = $p.Id; startUtc = $p.StartTime.ToUniversalTime().ToString('o'); exe = 'pwsh scripts/pte.ps1 expo start'; port = $Port; stopped = $false })
    Set-S1ModState $st $id 'applied' "wrapper PID $($p.Id)"
    Write-S1State $st
    Add-S1Op $Session @{ event = 'metro-start'; id = $id; pid = $p.Id; port = $Port }
    Write-Output "metro wrapper pid $($p.Id); logs $logOut"
  }
  'metro-stop' {
    $st = Read-S1State $Session
    $mods = @($st.modifications | Where-Object { $_.kind -eq 'host-process' -and $_.state -in 'pending', 'applied', 'restore-pending' })
    foreach ($m in $mods) { Set-S1ModState $st $m.id 'restore-pending' 'stop intent' }
    Write-S1State $st
    foreach ($m in $mods) {
      $port = $m.verify.port
      $targets = @()
      foreach ($pr in @($st.processes | Where-Object { $_.role -eq 'metro' -and $_.port -eq $port -and -not $_.stopped })) {
        $live = Get-Process -Id $pr.pid -ErrorAction SilentlyContinue
        if ($live -and (Test-S1SameInstant $live.StartTime $pr.startUtc)) { $targets += $pr.pid }
        $pr.stopped = $true
      }
      # Also a wrapper started after the intent but before its PID was recorded (interrupted start).
      $targets += @(Find-S1MetroProcess $port | ForEach-Object { [int]$_.ProcessId })
      foreach ($t in ($targets | Sort-Object -Unique)) { & taskkill.exe /PID $t /T /F | Out-Null }
      Start-Sleep -Milliseconds 500
      $still = (Find-S1MetroProcess $port).Count
      Set-S1ModState $st $m.id $(if ($still) { 'restore-pending' } else { 'restored' }) "stopped PIDs: $($targets -join ',')"
      Add-S1Op $Session @{ event = 'metro-stop'; id = $m.id; pids = $targets; stillRunning = $still }
    }
    Write-S1State $st
  }
  'render' { Write-S1State (Read-S1State $Session) }
}
