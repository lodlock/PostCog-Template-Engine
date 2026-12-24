# Shared helpers for the Stage 3C device session journal. Dot-source only.
# The journal lives in .local/docs/stage3/s1/sessions/<session>/ in the main checkout, which Git ignores:
#   state.json        current state (original values, modifications, device files, tests)
#   operations.jsonl  append-only log of every adb command and session event
#   journal.md        human-readable view, regenerated after every change
#   evidence/         logcat excerpts, screenshots, dumps
# state.json is replaced atomically (write to a temporary file, then rename), so an interruption
# leaves either the old or the new state, never a partial file.
# Sessions listed as closed in approved-builds.json are evidence: every write to them throws.

$ErrorActionPreference = 'Stop'
$S1Harness = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$S1Worktree = (Resolve-Path (Join-Path $S1Harness '..\..')).Path
# PTE_S1_ROOT redirects the journal for the wrapper's own policy self-test only.
$S1Root = if ($env:PTE_S1_ROOT) { $env:PTE_S1_ROOT } else { Join-Path $S1Worktree '.local\docs\stage3\s1\sessions' }
$S1Package = 'com.postcog.pte.harness'
. (Join-Path $PSScriptRoot 's1-provenance.ps1')

# Machine- and device-identifying values (the full adb path, the device serial) are kept out of
# the committed journal, in the gitignored artifacts folder. The committed state records the adb
# path with %ProgramData%/%USERPROFILE% placeholders and only a masked serial.
function Get-S1LocalPath([string]$Session) { Join-Path $S1Harness "artifacts\s1-sessions\$Session\local.json" }
function Read-S1Local([string]$Session) {
  $p = Get-S1LocalPath $Session
  if (-not (Test-Path -LiteralPath $p)) { throw "local session file missing: $p" }
  Get-Content -LiteralPath $p -Raw | ConvertFrom-Json -AsHashtable
}
function Write-S1Local([string]$Session, $Local) {
  Assert-S1SessionOpen $Session
  $p = Get-S1LocalPath $Session
  New-Item -ItemType Directory -Force -Path (Split-Path $p) | Out-Null
  $Local | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$p.tmp" -Encoding utf8
  Move-Item -LiteralPath "$p.tmp" -Destination $p -Force
}
function ConvertTo-S1PortablePath([string]$Path) {
  $Path.Replace($env:ProgramData, '%ProgramData%').Replace([Environment]::GetFolderPath('UserProfile'), '%USERPROFILE%').Replace($S1Worktree, '<repo>')
}
function Get-S1MaskedSerial([string]$Serial) {
  $h = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($Serial))).Substring(0, 8).ToLower()
  "{0}…{1} (sha256:{2})" -f $Serial.Substring(0, [Math]::Min(2, $Serial.Length)), $Serial.Substring([Math]::Max(0, $Serial.Length - 2)), $h
}

function Get-S1Dir([string]$Session) {
  if ($Session -notmatch '^s1-\d{8}T\d{4}Z-[0-9a-f]{4}$') { throw "invalid session id '$Session'" }
  $d = Join-Path $S1Root $Session
  if (-not (Test-Path -LiteralPath (Join-Path $d 'state.json'))) { throw "no journal for session $Session at $d" }
  $d
}

function Read-S1State([string]$Session) {
  Get-Content -LiteralPath (Join-Path (Get-S1Dir $Session) 'state.json') -Raw | ConvertFrom-Json -AsHashtable
}

function Write-S1State($State) {
  Assert-S1SessionOpen $State.session
  $d = Join-Path $S1Root $State.session
  $State.updatedAt = (Get-Date).ToUniversalTime().ToString('o')
  $tmp = Join-Path $d 'state.json.tmp'
  $State | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $tmp -Encoding utf8
  Move-Item -LiteralPath $tmp -Destination (Join-Path $d 'state.json') -Force
  Write-S1Markdown $State
}

function Add-S1Op([string]$Session, $Op) {
  Assert-S1SessionOpen $Session
  $o = [ordered]@{ at = (Get-Date).ToUniversalTime().ToString('o') }
  foreach ($k in $Op.Keys) { $o[$k] = $Op[$k] }
  $Op = $o
  $line = $Op | ConvertTo-Json -Depth 8 -Compress
  Add-Content -LiteralPath (Join-Path $S1Root "$Session\operations.jsonl") -Value $line -Encoding utf8
}

# Modifications are journaled as an INTENT before the device command runs, and their outcome
# afterwards. state: pending (intent written, outcome unknown), applied, not-applied,
# restore-pending (restoration intent written, outcome unknown), restored.
# `verify` says how the actual device or computer state can be checked, so an interrupted
# operation is reconciled against reality (Resolve-S1Pending) instead of being assumed.
function Add-S1Intent($State, [string]$Kind, [string]$Description, [string]$Restore, $Verify) {
  $id = 'm{0:d3}' -f (@($State.modifications).Count + 1)
  $State.modifications = @($State.modifications) + @([ordered]@{
    id = $id; kind = $Kind; state = 'pending'; description = $Description; restore = $Restore; verify = $Verify
    intentAt = (Get-Date).ToUniversalTime().ToString('o'); appliedAt = $null; restoreIntentAt = $null; restoredAt = $null; note = ''
  })
  $id
}
function Get-S1Mod($State, [string]$Id) { @($State.modifications | Where-Object { $_.id -eq $Id })[0] }
function Set-S1ModState($State, [string]$Id, [string]$NewState, [string]$Note) {
  $m = Get-S1Mod $State $Id
  if (-not $m) { throw "no modification $Id" }
  $now = (Get-Date).ToUniversalTime().ToString('o')
  $m.state = $NewState
  switch ($NewState) { 'applied' { $m.appliedAt = $now } 'restore-pending' { $m.restoreIntentAt = $now } 'restored' { $m.restoredAt = $now } }
  if ($Note) { $m.note = (("$($m.note) " + $Note).Trim()) }
}
# Device files this session created and that are confirmed present (applied).
function Get-S1OwnedFiles($State, [string[]]$States = @('applied')) {
  @($State.modifications | Where-Object { $_.kind -eq 'device-file' -and $_.state -in $States } | ForEach-Object { $_.verify.path })
}

# ---- device queries (internal, read-only) ----
# Every query checks its exit status and output format. A failed or unrecognised query throws
# 'S1QUERY: ...'; it is never read as "absent package", "absent file" or "free mapping".
# Policy self-test: PTE_ADB_SAFE_FAKE_<key> = '<exit>;<line>|<line>' or 'fail' fakes a query.
function New-S1Context([string]$Session, [switch]$SkipServerCheck) {
  $st = Read-S1State $Session
  $local = Read-S1Local $Session
  $policyTest = Test-S1PolicyMode
  if (-not $SkipServerCheck) {
    $srv = Get-S1ServerIdentity
    if (-not $srv -or $srv.error -or $srv.pid -ne $st.adb.pid -or $srv.path -ne $local.adbPath -or -not (Test-S1SameInstant $srv.startUtc $st.adb.startUtc)) {
      throw "S1SERVER: adb server on 5037 is not the recorded one (found: $($srv | ConvertTo-Json -Compress))"
    }
  }
  if ($policyTest) { $local.serial = 'POLICYTEST' }
  @{ session = $Session; adb = $local.adbPath; serial = $local.serial; policyTest = $policyTest; st = $st }
}
function Invoke-S1Query($Ctx, [string]$Key, [string[]]$AdbArgs) {
  if ($Ctx.policyTest) {
    $v = [Environment]::GetEnvironmentVariable("PTE_ADB_SAFE_FAKE_$Key")
    if (-not $v) { $v = $script:S1FakeDefaults[$Key] }
    if ($v -eq 'fail') { $v = '255;error: device offline' }
    $code, $body = $v -split ';', 2
    return @{ code = [int]$code; out = @(if ($body) { $body -split '\|' }) }
  }
  if (-not $Ctx.serial) { throw 'S1QUERY: no confirmed serial' }
  $out = & $Ctx.adb -s $Ctx.serial @AdbArgs 2>&1 | ForEach-Object { "$_" }
  @{ code = $LASTEXITCODE; out = @($out | Where-Object { $_ -ne '' }) }
}
$script:S1FakeDefaults = @{
  exists = '1;ls: x: No such file or directory'; sandbox = '1;ls: x: No such file or directory'
  pkg = '0;'; reverse = '0;'; locale = '0;Locales for com.postcog.pte.harness for user 0 are []'
  focus = '0;  mCurrentFocus=Window{1a2b u0 com.postcog.pte.harness/com.postcog.pte.harness.MainActivity}|  Window #7 Window{d6 u0 NotificationShade}:|    mHasSurface=false isReadyForDisplay()=false|    isVisible=false|  Window #8 Window{f4 u0 StatusBar}:|    isVisible=true'
  pkgdump = '0;  Package [com.postcog.pte.harness] (1a2b3c):|    versionCode=1 minSdk=27 targetSdk=36|    versionName=0.1.0|    signatures=PackageSignatures{9c1f version:2, signatures:[51ed3f60], past signatures:[]}'
  datals = '0;'; datasha = '0;'
  apkpath = '0;package:/data/app/~~x/com.postcog.pte.harness-y/base.apk'; apksha = '0;0000 /data/app/x/base.apk'
}
function Test-S1DeviceFile($Ctx, [string]$Path) {
  $q = Invoke-S1Query $Ctx 'exists' @('shell', 'ls', '-d', $Path)
  if ($q.code -eq 0 -and ($q.out -join '').Trim() -eq $Path) { return $true }
  if ($q.code -eq 1 -and ($q.out -join ' ') -match 'No such file or directory') { return $false }
  throw "S1QUERY: cannot determine whether $Path exists (exit $($q.code): $($q.out -join ' / '))"
}
function Test-S1SandboxFile($Ctx, [string]$Path) {
  $q = Invoke-S1Query $Ctx 'sandbox' @('shell', 'run-as', $S1Package, 'ls', '-d', $Path)
  if ($q.code -eq 0 -and ($q.out -join '').Trim() -eq $Path) { return $true }
  if ($q.code -eq 1 -and ($q.out -join ' ') -match 'No such file or directory') { return $false }
  throw "S1QUERY: cannot determine whether harness file $Path exists (exit $($q.code): $($q.out -join ' / '))"
}
function Test-S1PackageInstalled($Ctx) {
  $q = Invoke-S1Query $Ctx 'pkg' @('shell', 'pm', 'list', 'packages', $S1Package)
  if ($q.code -ne 0 -or @($q.out | Where-Object { $_ -notmatch '^package:\S+$' }).Count) { throw "S1QUERY: pm list packages failed or unrecognised (exit $($q.code): $($q.out -join ' / '))" }
  [bool](@($q.out) -contains "package:$S1Package")
}
function Get-S1InstalledApkSha($Ctx) {
  $q = Invoke-S1Query $Ctx 'apkpath' @('shell', 'pm', 'path', $S1Package)
  $paths = @($q.out | Where-Object { $_ -match '^package:(/\S+\.apk)$' } | ForEach-Object { $_ -replace '^package:', '' })
  if ($q.code -ne 0 -or $paths.Count -ne 1) { throw "S1QUERY: pm path failed or not a single APK (exit $($q.code): $($q.out -join ' / '))" }
  $h = Invoke-S1Query $Ctx 'apksha' @('shell', 'sha256sum', $paths[0])
  if ($h.code -ne 0 -or ($h.out -join '') -notmatch '^([0-9a-f]{64})\s') { throw "S1QUERY: sha256sum of installed APK failed (exit $($h.code))" }
  $Matches[1]
}
# Who is installed: APK hash, version and signing certificate. The certificate SHA-256 is not printed
# by the package manager; its Java hash code is, and an identical APK hash implies an identical
# certificate anyway. Anything missing or unrecognised throws, so an unknown format means STOP.
function Get-S1InstalledIdentity($Ctx) {
  if (-not (Test-S1PackageInstalled $Ctx)) { throw "S1QUERY: $S1Package is not installed" }
  $sha = Get-S1InstalledApkSha $Ctx
  $q = Invoke-S1Query $Ctx 'pkgdump' @('shell', 'dumpsys', 'package', $S1Package)
  $t = $q.out -join "`n"
  $blocks = @([regex]::Matches($t, '(?m)^\s*Package \[([^\]]+)\] \('))
  if ($q.code -ne 0 -or $blocks.Count -ne 1) { throw "S1QUERY: dumpsys package failed or does not describe exactly one package (exit $($q.code))" }
  $t = $t.Substring($blocks[0].Index)
  $vc = [regex]::Match($t, '(?m)^\s*versionCode=(\d+)\b'); $vn = [regex]::Match($t, '(?m)^\s*versionName=(\S+)\s*$')
  $sg = [regex]::Match($t, '(?m)^\s*signatures=PackageSignatures\{\S+ version:\d+, signatures:\[([0-9a-f]+)\], past signatures:\[\]\}')
  if (-not $vc.Success -or -not $vn.Success -or -not $sg.Success) { throw 'S1QUERY: version or single signing certificate not found in dumpsys package' }
  [ordered]@{ package = $blocks[0].Groups[1].Value; sha256 = $sha; versionCode = $vc.Groups[1].Value; versionName = $vn.Groups[1].Value; signerCertHashCode = $sg.Groups[1].Value }
}
# The harness databases as name -> SHA-256. Throws on any file it does not know: that file could not be
# preserved. Needs the debug build installed (run-as).
$S1DataName = 'pte-(?:atomic|single-writer|transfer)\.db(?:-wal|-shm|-journal)?'
function Get-S1HarnessData($Ctx) {
  $q = Invoke-S1Query $Ctx 'datals' @('shell', 'run-as', $S1Package, 'ls', 'files/SQLite')
  if ($q.code -eq 1 -and ($q.out -join ' ') -match 'No such file or directory') { return [ordered]@{} }
  if ($q.code -ne 0) { throw "S1QUERY: cannot list the harness data (exit $($q.code): $($q.out -join ' / '))" }
  $names = @($q.out | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Sort-Object)
  $odd = @($names | Where-Object { $_ -notmatch "^$S1DataName$" })
  if ($odd.Count) { throw "S1QUERY: unknown files in the harness data, cannot preserve them: $($odd -join ', ')" }
  $data = [ordered]@{}
  foreach ($n in $names) {
    $h = Invoke-S1Query $Ctx 'datasha' @('shell', 'run-as', $S1Package, 'sha256sum', "files/SQLite/$n")
    $m = @($h.out | Where-Object { $_ -match "^([0-9a-f]{64})\s+files/SQLite/$([regex]::Escape($n))$" })
    if ($h.code -ne 0 -or $m.Count -ne 1) { throw "S1QUERY: cannot hash harness file $n (exit $($h.code))" }
    $data[$n] = $m[0].Substring(0, 64)
  }
  $data
}
function Test-S1SameData($a, $b) { $f = { param($d) (@($d.Keys | Sort-Object | ForEach-Object { "$_=$($d[$_])" }) -join '|') }; (& $f $a) -ceq (& $f $b) }
function Get-S1ReverseList($Ctx) {
  $q = Invoke-S1Query $Ctx 'reverse' @('reverse', '--list')
  if ($q.code -ne 0 -or @($q.out | Where-Object { $_ -notmatch '^\S+\s+\S+:\S+\s+\S+:\S+$' }).Count) { throw "S1QUERY: reverse --list failed or unrecognised (exit $($q.code): $($q.out -join ' / '))" }
  @($q.out)
}
function Get-S1AppLocales($Ctx) {
  $q = Invoke-S1Query $Ctx 'locale' @('shell', 'cmd', 'locale', 'get-app-locales', $S1Package)
  if ($q.code -ne 0 -or ($q.out -join ' ') -notmatch 'Locales for .* are \[(.*)\]') { throw "S1QUERY: get-app-locales failed or unrecognised (exit $($q.code): $($q.out -join ' / '))" }
  $Matches[1]
}
# The focused window, from dumpsys window. Returns @{ ok; line } where ok means the harness has focus.
# Input may be sent only if the harness has focus AND nothing of the notification shade is on screen.
# A pop-up (heads-up) notification lies above the harness without taking focus, so a tap near the top
# would open that notification's app.
function Get-S1Focus($Ctx) {
  $q = Invoke-S1Query $Ctx 'focus' @('shell', 'dumpsys', 'window')
  $line = @($q.out | Where-Object { $_ -match '^\s*mCurrentFocus=' })
  if ($q.code -ne 0 -or $line.Count -lt 1) { throw "S1QUERY: dumpsys window failed or has no mCurrentFocus (exit $($q.code))" }
  $l = $line[0].Trim()
  if ($l -notmatch "^mCurrentFocus=Window\{\S+ u\d+ $([regex]::Escape($S1Package))/[\w.]+\}$") { return @{ ok = $false; line = $l } }
  $inShade = $false; $vis = @()
  foreach ($o in $q.out) {
    if ($o -match '^\s*Window #\d+ Window\{') { $inShade = $o -match '\bNotificationShade\}' }
    elseif ($inShade -and $o -match '^\s*isVisible=(true|false)\s*$') { $vis += $Matches[1] }
  }
  if ($vis.Count -ne 1) { throw 'S1QUERY: dumpsys window does not say whether the notification shade is visible' }
  @{ ok = ($vis[0] -eq 'false'); line = $(if ($vis[0] -eq 'false') { $l } else { 'a notification or the shade is on screen over the harness' }) }
}
function Find-S1MetroProcess([int]$Port) {
  @(Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" -ErrorAction SilentlyContinue | Where-Object {
      $_.CommandLine -and $_.CommandLine.Contains((Join-Path $S1Harness 'scripts\pte.ps1')) -and $_.CommandLine -match "expo start --dev-client --port $Port\b" })
}

# Reconcile every pending operation against actual state. Updates $Ctx.st in place and returns
# one line per decision. A query that cannot decide leaves the operation pending.
function Resolve-S1Pending($Ctx) {
  $st = $Ctx.st
  $log = [System.Collections.Generic.List[string]]::new()
  foreach ($m in @($st.modifications | Where-Object { $_.state -in 'pending', 'restore-pending' })) {
    $v = $m.verify
    try {
      $present = switch ($v.type) {
        'device-file' { Test-S1DeviceFile $Ctx $v.path }
        'sandbox-file' { Test-S1SandboxFile $Ctx $v.path }
        'reverse' { [bool](@(Get-S1ReverseList $Ctx) -match "\stcp:$($v.port)\s") }
        'install' { (Test-S1PackageInstalled $Ctx) -and ((Get-S1InstalledApkSha $Ctx) -eq $v.sha256) }
        'app-locale' { (Get-S1AppLocales $Ctx) -eq $v.value }
        'pm-clear' { -not (Test-S1SandboxFile $Ctx $v.path) }
        'host-process' { (Find-S1MetroProcess $v.port).Count -gt 0 }
        default { throw "S1QUERY: no verification for $($v.type)" }
      }
      if ($m.state -eq 'pending') { $new = if ($present) { 'applied' } else { 'not-applied' } }
      else {
        $new = switch ($v.type) {
          'app-locale' { if ((Get-S1AppLocales $Ctx) -eq $v.original) { 'restored' } else { 'applied' } }
          default { if ($present) { 'applied' } else { 'restored' } }
        }
      }
      Set-S1ModState $st $m.id $new "reconciled from $($m.state) against actual state"
      $log.Add("$($m.id) $($m.kind): $($m.state) -> $new")
    } catch {
      $log.Add("$($m.id) $($m.kind): still $($m.state) (cannot decide: $($_.Exception.Message))")
    }
  }
  $log
}

function Test-S1PolicyMode { $env:PTE_ADB_SAFE_POLICY_TEST -eq '1' -and [bool]$env:PTE_S1_ROOT }
function Get-S1ServerIdentity {
  # Policy self-test: a fixed stand-in, so the test needs no adb server and runs no adb executable.
  if (Test-S1PolicyMode) {
    return [ordered]@{ pid = $(if ($env:PTE_ADB_SAFE_FAKE_server) { [int]$env:PTE_ADB_SAFE_FAKE_server } else { 1 }); path = (Join-Path $PSHOME 'pwsh.exe'); startUtc = '2026-01-01T00:00:00.0000000Z' }
  }
  $c = @(Get-NetTCPConnection -LocalPort 5037 -State Listen -ErrorAction SilentlyContinue)
  if ($c.Count -eq 0) { return $null }
  $ownerPids = @($c.OwningProcess | Sort-Object -Unique)
  if ($ownerPids.Count -ne 1) { return [ordered]@{ error = "several owners on 5037: $($ownerPids -join ',')" } }
  $p = Get-Process -Id $ownerPids[0]
  [ordered]@{ pid = $p.Id; path = $p.Path; startUtc = $p.StartTime.ToUniversalTime().ToString('o') }
}

# ConvertFrom-Json turns ISO timestamps into DateTime; compare instants, never strings.
function Test-S1SameInstant($a, $b) {
  if ($null -eq $a -or $null -eq $b) { return $false }
  ([datetime]$a).ToUniversalTime().Ticks -eq ([datetime]$b).ToUniversalTime().Ticks
}

function Format-S1Table($rows, [string[]]$cols) {
  if (-not $rows -or @($rows).Count -eq 0) { return "_none_`n" }
  $out = '| ' + ($cols -join ' | ') + " |`n|" + (($cols | ForEach-Object { '---' }) -join '|') + "|`n"
  foreach ($r in $rows) { $out += '| ' + (($cols | ForEach-Object { ("$($r[$_])" -replace '\|', '\|' -replace "`r?`n", ' ') }) -join ' | ') + " |`n" }
  $out
}

function Write-S1Markdown($State) {
  $d = Join-Path $S1Root $State.session
  $md = @"
# Stage 3C S1 session journal: $($State.session)

Generated from ``state.json`` after every change; ``operations.jsonl`` is the append-only command log.
Status: **$($State.status)**. Last update: $($State.updatedAt).

## Recovery (if the agent session is interrupted)

See [RECOVERY.md](../../RECOVERY.md). In short, from the harness directory:

``````powershell
pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session $($State.session)          # dry run: lists what would be undone
pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session $($State.session) -Apply   # undoes only what this journal records
``````

## Build under test

$(Format-S1Table @($State.apks.Values) @('variant','javascript','file','sha256','size','scope'))
Approved build: ``$($State.buildId)``, built from commit ``$($State.buildCommit)``.
Checkout at session start: ``$($State.commit)``. APK inputs that differ from the build commit: $(if (@($State.sourceDrift).Count) { @($State.sourceDrift) -join ', ' } else { 'none' }).

## adb server (must not change)

$(Format-S1Table @($State.adb) @('path','version','pid','startUtc','sha256'))

## Device

$(if ($State.device) { Format-S1Table @($State.device) @($State.device.Keys) } else { "_not yet recorded (pre-device)_`n" })

## Original values (recorded before any change)

$(if ($State.original) { ($State.original.GetEnumerator() | ForEach-Object { "- **$($_.Key)**: ``$((("$($_.Value)") -replace "`r?`n", ' / '))``" }) -join "`n" } else { '_not yet recorded_' })

## Modifications and their restoration

$(Format-S1Table $State.modifications @('id','kind','state','description','restore','intentAt','appliedAt','restoredAt','note'))
States: pending = intent journaled, outcome not yet confirmed; restore-pending = restoration intent journaled. Recovery reconciles both against the device.

## Session-owned device files

$(Format-S1Table @($State.modifications | Where-Object { $_.kind -eq 'device-file' } | ForEach-Object { [ordered]@{ path = $_.verify.path; sha256 = $_.verify.sha256; state = $_.state } }) @('path','sha256','state'))
## Session-owned computer files (retained through Stage 3C)

$(Format-S1Table $State.localFiles @('path','sha256','size','note'))
## Session-owned processes

$(Format-S1Table $State.processes @('role','pid','startUtc','exe','port','stopped'))
## Flags

$(($State.flags.GetEnumerator() | ForEach-Object { "- $($_.Key): ``$($_.Value)``" }) -join "`n")

## Tests

$(Format-S1Table ($State.tests.GetEnumerator() | Sort-Object Key | ForEach-Object { [ordered]@{ id = $_.Key; status = $_.Value.status; config = $_.Value.config; at = $_.Value.at; notes = $_.Value.notes; evidence = $_.Value.evidence } }) @('id','status','config','at','notes','evidence'))
Status values: pass, fail, blocked, not-applicable, not-executed.

## Remaining work

$((@($State.remaining) | ForEach-Object { "- $_" }) -join "`n")
"@
  Set-Content -LiteralPath (Join-Path $d 'journal.md') -Value $md -Encoding utf8
}
