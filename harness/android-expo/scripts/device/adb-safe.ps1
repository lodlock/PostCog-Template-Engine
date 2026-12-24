# Guarded adb for Stage 3C. Every device command of the session goes through this script:
#
#   pwsh -NoProfile -File scripts/device/adb-safe.ps1 <session> [--pte-out <file>] [--pte-log <file>] <adb args...>
#
#   --pte-out <file>  binary-safe capture of stdout (cmd.exe raw redirection); exec-out only
#   --pte-log <file>  also save text output to this file
#   Both must name a new file inside this session's own artifacts or evidence folder.
#
# Guarantees:
#   - the adb server on 5037 must still be the recorded process (PID, executable, start time);
#     only that executable is used; the server is never started, stopped or reconfigured;
#   - -s <confirmed serial> is injected into every device command;
#   - shell and exec-out commands must match an explicit ALLOWLIST of S1 command forms; shell
#     operators and compound commands are rejected outright;
#   - every device-changing command is journaled as an INTENT (with its restoration and how to
#     verify it) before it runs, and its outcome is reconciled against actual device state after;
#     an interruption in between leaves a 'pending' entry that s1-recover.ps1 reconciles;
#   - internal queries check exit status and output format; a failed query stops the command
#     (exit 93) and is never read as "absent";
#   - touch and key input is sent only while the harness has window focus (exit 94 otherwise);
#   - push sources must be session-registered computer files; pull sources must be session-owned
#     device files;
#   - a harness that this session did not install may be replaced only under the installedReplacement
#     rule (exact build, data preserved by s1-adopt.ps1 unless the owner waived that for the exact
#     installed release build, install -r); its data is never cleared;
#   - an install is checked again against approved-builds.json; closed sessions are refused.
# Exit codes: 91 server changed, 92 refused by policy, 93 query failed, 94 harness not in front,
# 95 outcome could not be determined (left pending), 96 closed session,
# 99 simulated interruption (self-test only).
# No param() block: adb options must not bind to script parameters.

. (Join-Path $PSScriptRoot 's1-lib.ps1')
$argv = [System.Collections.Generic.List[string]]::new(); foreach ($a in $args) { $argv.Add([string]$a) }
if ($argv.Count -lt 2) { throw 'usage: adb-safe.ps1 <session> [--pte-out f] [--pte-log f] <adb args>' }
$Session = $argv[0]; $argv.RemoveAt(0)
$outFile = $null; $logFile = $null
while ($argv.Count -gt 0 -and $argv[0].StartsWith('--pte-')) {
  switch ($argv[0]) {
    '--pte-out' { $outFile = [IO.Path]::GetFullPath($argv[1]); $argv.RemoveRange(0, 2) }
    '--pte-log' { $logFile = [IO.Path]::GetFullPath($argv[1]); $argv.RemoveRange(0, 2) }
    default { throw "unknown option $($argv[0])" }
  }
}
if (Test-S1SessionClosed $Session) { Write-Error "adb-safe REFUSED: session $Session is closed evidence" -ErrorAction Continue; exit 96 }
$sessionDirs = @((Join-Path $S1Harness "artifacts\s1-sessions\$Session\"), (Join-Path $S1Root "$Session\evidence\"))
foreach ($f in @($outFile, $logFile) | Where-Object { $_ }) {
  if (-not ($sessionDirs | Where-Object { $f.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })) { Write-Error "adb-safe REFUSED: output file outside this session's folders: $f" -ErrorAction Continue; exit 92 }
  if (Test-Path -LiteralPath $f) { Write-Error "adb-safe REFUSED: output file exists, evidence is never overwritten: $f" -ErrorAction Continue; exit 92 }
  New-Item -ItemType Directory -Force -Path (Split-Path $f) | Out-Null
}
$pkg = $S1Package
$S = $Session

function Deny([string]$why) {
  Add-S1Op $Session @{ event = 'refused'; argv = ($argv -join ' '); reason = $why }
  Write-Error "adb-safe REFUSED: $why" -ErrorAction Continue
  exit 92
}
function Fail-Query([string]$why) {
  Add-S1Op $Session @{ event = 'query-failed'; argv = ($argv -join ' '); reason = $why }
  Write-Error "adb-safe STOPPED: $why" -ErrorAction Continue
  exit 93
}

# ---- 1. context and server identity ----
try { $ctx = New-S1Context $Session } catch {
  Add-S1Op $Session @{ event = 'server-mismatch'; reason = $_.Exception.Message }
  Write-Error "$($_.Exception.Message). STOP: do not start, restart or kill it." -ErrorAction Continue
  exit 91
}
$st = $ctx.st
$policyTest = $ctx.policyTest
if ($policyTest) { $st.flags.deviceAccessConfirmedByOwner = $true }
$adb = $ctx.adb
foreach ($n in 'ADB_SERVER_SOCKET', 'ANDROID_ADB_SERVER_PORT', 'ANDROID_ADB_SERVER_ADDRESS', 'ANDROID_SERIAL') { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }

# ---- 2. policy ----
if ($argv[0] -in '-s', '-t', '-d', '-e', '-H', '-P', '-L', '-a') { Deny 'device and server selection options are set by the wrapper only' }
$cmd = $argv[0]
$rest = @($argv | Select-Object -Skip 1)
$needsSerial = $cmd -notin 'version', 'devices'
if ($cmd -notin 'version', 'devices', 'shell', 'exec-out', 'install', 'push', 'pull', 'reverse', 'logcat', 'get-state') { Deny "adb '$cmd' is outside the S1 policy" }
if ($needsSerial -and -not $ctx.serial) { Deny 'no confirmed device serial yet (run s1-preflight.ps1 after the owner confirms)' }
if ($needsSerial -and -not $st.flags.deviceAccessConfirmedByOwner) { Deny 'owner has not confirmed device access' }
if ($outFile -and $cmd -ne 'exec-out') { Deny '--pte-out is for exec-out only' }
if ($cmd -eq 'devices' -and ($rest | Where-Object { $_ -ne '-l' })) { Deny 'devices takes only -l' }

$P = [regex]::Escape($pkg)
$SE = [regex]::Escape($S)
$sess = "/(?:data/local/tmp|sdcard/Download)/pte-[A-Za-z0-9._-]*$SE[A-Za-z0-9._-]*"
# Explicit S1 shell command forms (full-line matches on the normalised command).
$rules = @(
  @('read', "getprop(?: [A-Za-z0-9._-]+)?"),
  @('read', "pidof $P"),
  @('read', "pm list packages(?: $P)?"),
  @('read', "pm path $P"),
  @('read', "dumpsys (?:package $P|thermalservice|battery|window(?: windows| displays)?|activity activities|activity top|input_method|meminfo $P|gfxinfo $P|display)"),
  @('transient', "dumpsys gfxinfo $P reset"),
  @('read', "settings get (?:system|secure|global) [A-Za-z0-9._]+"),
  @('read', "wm (?:size|density)"),
  @('read', "cmd locale (?:help|get-app-locales $P)"),
  @('mut-locale', "cmd locale set-app-locales $P(?: --locales (?<loc>[A-Za-z0-9,-]+))?"),   # no --locales: clear (form checked against 'cmd locale help' in preflight)
  @('read', "ls(?: -[la]{1,2})? (?:/data/local/tmp|/sdcard/Download)"),
  @('read', "toybox"),
  @('read-owned', "(?:sha256sum|stat -c %s) (?<path>$sess)"),
  @('transient', "am start(?: -W)? -n $P/[A-Za-z0-9._]+"),
  @('transient', "am (?:force-stop|kill) $P"),
  @('input', "input(?: touchscreen)? (?:tap \d+ \d+|swipe \d+ \d+ \d+ \d+(?: \d+)?|motionevent (?:DOWN|MOVE|UP) \d+ \d+)"),
  @('input', "input keyevent (?:3|4|61|66|67|111|KEYCODE_(?:BACK|HOME|TAB|ENTER|DEL|ESCAPE|DPAD_(?:UP|DOWN|LEFT|RIGHT)))"),
  @('input', "input text [A-Za-z0-9.,%@:+_-]+"),
  @('input-cancel', "input(?: touchscreen)? motionevent CANCEL \d+ \d+"),
  @('read', "screencap -p"),
  @('mut-screenrecord', "screenrecord(?: --time-limit \d+)?(?: --bit-rate \d+)? (?<path>$sess\.mp4)"),
  @('read', "uiautomator dump /dev/tty"),
  @('mut-rm', "rm (?<path>$sess)"),
  @('mut-pmclear', "pm clear $P"),
  @('read', "run-as $P (?:sha256sum|cat) files/SQLite/$S1DataName"),
  @('read', "run-as $P (?:ls(?: -[la]{1,2})?(?: (?:files|files/SQLite|databases|shared_prefs)/?)?|sha256sum files/SQLite/pte-transfer\.db|stat -c %s files/SQLite/pte-transfer\.db|cat files/SQLite/pte-transfer\.db|toybox --help|id|ps -A -o PID,NAME)"),
  @('mut-sandbox-mkdir', "run-as $P mkdir -p files/SQLite"),
  @('mut-sandbox-cp', "run-as $P cp (?<src>/data/local/tmp/pte-transfer-$SE\.db) files/SQLite/pte-transfer\.db"),
  @('transient', "run-as $P kill -9 \d+")
)

$intents = @()        # @{ id; kind } of modifications written before execution
$restoreIds = @()     # modifications moved to restore-pending before execution
$inputCheck = $false

function Invoke-Checked([scriptblock]$Query) { try { & $Query } catch { Fail-Query $_.Exception.Message } }

switch ($cmd) {
  { $_ -in 'shell', 'exec-out' } {
    $raw = ($rest -join ' ')
    if ($raw -match '[\r\n\t\f\v]') { Deny 'control characters are not allowed in shell commands' }
    $line = ($raw -replace ' +', ' ').Trim()
    if ($line -match '[;&|<>`$\\''"(){}*?!~#\r\n]') { Deny "shell operators, quoting and compound commands are not allowed: $line" }
    $hit = $null
    foreach ($r in $rules) { if ($line -match ('^' + $r[1] + '$')) { $hit = $r[0]; break } }
    if (-not $hit) { Deny "not an allowed S1 shell command form: $line" }
    if ($outFile -and $line -notmatch "^(screencap -p|uiautomator dump /dev/tty|run-as $P cat files/SQLite/$S1DataName)$") { Deny '--pte-out is only for screencap, uiautomator dump and harness database copies' }
    $mPath = $Matches['path']; $mLoc = [string]$Matches['loc']; $mSrc = $Matches['src']
    # Until an existing harness has been replaced under the rule, only read it, stop it or copy its data.
    $foreign = $st.flags.harnessInstalledBefore -and -not $st.flags.harnessInstalledBySession
    if ($foreign -and ($hit -in 'input', 'mut-locale', 'mut-pmclear', 'mut-sandbox-mkdir', 'mut-sandbox-cp' -or ($hit -eq 'transient' -and $line -ne "am force-stop $pkg"))) { Deny 'the installed harness is not from this session: it may only be read or stopped' }
    switch ($hit) {
      'read-owned' { if ((Get-S1OwnedFiles $st) -notcontains $mPath) { Deny "$mPath is not a session-owned device file" } }
      'input' { $inputCheck = $true }
      'mut-screenrecord' {
        if (Invoke-Checked { Test-S1DeviceFile $ctx $mPath }) { Deny "$mPath already exists on the device: not ours, STOP" }
        $intents += , @{ kind = 'device-file'; d = "screenrecord to $mPath"; r = "adb-safe.ps1 $S shell rm $mPath"; v = [ordered]@{ type = 'device-file'; path = $mPath } }
      }
      'mut-rm' {
        $own = @($st.modifications | Where-Object { $_.kind -eq 'device-file' -and $_.state -eq 'applied' -and $_.verify.path -eq $mPath })
        if ($own.Count -ne 1) { Deny "rm of ${mPath}: not a confirmed session-owned device file" }
        $restoreIds += $own[0].id
      }
      'mut-locale' {
        if (-not $st.flags.harnessInstalledBySession) { Deny 'per-app locale: the harness was not installed by this session' }
        $current = Invoke-Checked { Get-S1AppLocales $ctx }
        $baseline = $st.flags.appLocaleBaseline
        $applied = @($st.modifications | Where-Object { $_.kind -eq 'app-locale' -and $_.state -eq 'applied' })
        if ($null -ne $baseline -and $applied.Count -and $mLoc -eq $baseline) { $restoreIds += @($applied | ForEach-Object { $_.id }) }
        else {
          if ($null -eq $baseline) { $baseline = $current; $st.flags.appLocaleBaseline = $current }
          $intents += , @{ kind = 'app-locale'; d = "per-app locale $current -> $mLoc"; r = "cmd locale set-app-locales $pkg$(if ($baseline) { " --locales $baseline" })"; v = [ordered]@{ type = 'app-locale'; value = $mLoc; original = $baseline } }
        }
      }
      'mut-pmclear' {
        if ($st.flags.harnessInstalledBefore) { Deny 'pm clear: the harness held data from before this session; clearing it needs the owner''s separate authorization' }
        if (-not $st.flags.recoveryCopyVerified) { Deny 'pm clear requires a verified recovery copy (flag recoveryCopyVerified)' }
        if (-not $st.flags.harnessHasOnlySessionData) { Deny 'pm clear requires flag harnessHasOnlySessionData' }
        if (-not $st.flags.harnessInstalledBySession) { Deny 'pm clear: the harness was not installed by this session' }
        if (-not (Invoke-Checked { Test-S1SandboxFile $ctx 'files/SQLite/pte-transfer.db' })) { Deny 'pm clear: the exported transfer database is not present in the harness, so the clear could not be verified' }
        $intents += , @{ kind = 'pm-clear'; d = "pm clear $pkg (session test data; verified copy in localFiles)"; r = 'irreversible by design; data restored by the P09 transfer import'; v = [ordered]@{ type = 'pm-clear'; path = 'files/SQLite/pte-transfer.db' } }
      }
      'mut-sandbox-mkdir' { $intents += , @{ kind = 'sandbox-write'; d = 'mkdir files/SQLite inside the harness'; r = 'none needed (harness data only)'; v = [ordered]@{ type = 'sandbox-file'; path = 'files/SQLite' } } }
      'mut-sandbox-cp' {
        if ((Get-S1OwnedFiles $st) -notcontains $mSrc) { Deny "cp source $mSrc is not a confirmed session-owned device file" }
        $intents += , @{ kind = 'sandbox-write'; d = "copy $mSrc into harness files/SQLite/pte-transfer.db"; r = 'none needed (harness data only)'; v = [ordered]@{ type = 'sandbox-file'; path = 'files/SQLite/pte-transfer.db' } }
      }
    }
  }
  'install' {
    $apk = [IO.Path]::GetFullPath($rest[-1])
    $match = @($st.apks.Values | Where-Object { [IO.Path]::GetFullPath((Join-Path $S1Harness $_.file)) -eq $apk })
    if ($match.Count -ne 1) { Deny "install: $apk is not one of the recorded APKs" }
    foreach ($o in @($rest | Select-Object -First ($rest.Count - 1))) { if ($o -ne '-r') { Deny "install option $o is not allowed" } }
    $h = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLower()
    if ($h -ne $match[0].sha256) { Deny "install: $apk SHA-256 $h differs from recorded $($match[0].sha256)" }
    $registry = Read-S1Registry
    if (-not $policyTest) { try { Assert-S1RegistryCommitted $S1Worktree } catch { Deny "install: $($_.Exception.Message)" } }
    if (-not (Test-S1ApkApproved $registry $st.buildId $h)) { Deny "install: APK $h is not an approved APK of build '$($st.buildId)' in approved-builds.json" }
    if ($null -eq $st.flags.harnessInstalledBefore) { Deny 'install: preflight has not recorded whether the harness was installed before' }
    if ($st.flags.harnessInstalledBefore -and -not $st.flags.harnessInstalledBySession) {
      # The narrow exception. Everything is checked again now, on the device, not taken from the journal.
      if ($rest.Count -ne 2 -or $rest[0] -ne '-r') { Deny 'the harness was installed before this session: only an in-place install -r can replace it' }
      if (-not $st.installedHarness -or ($st.installedHarness.dataPreserved -ne $true -and $st.installedHarness.dataCopyWaived -ne $true)) { Deny 'the harness was installed before this session: STOP before replacing it (s1-adopt.ps1 has not verified it and preserved its data)' }
      $identity = Invoke-Checked { Get-S1InstalledIdentity $ctx }
      $why = @(Get-S1ReplacementProblems $registry $identity $st.buildId $h)
      if ($why.Count) { Deny "the installed harness may not be replaced: $($why -join '; ')" }
      if ($st.installedHarness.dataPreserved -ne $true) {
        if (-not (Test-S1DataCopyWaived $registry $identity.sha256)) { Deny 'the harness data was not preserved and the owner has not waived that for this build' }
      } else {
      foreach ($n in $st.installedHarness.data.Keys) {
        $f = Join-Path $S1Harness "$($st.installedHarness.folder)\$n"
        if (-not (Test-Path -LiteralPath $f) -or (Get-S1Sha $f) -ne $st.installedHarness.data[$n]) { Deny "the preserved copy of $n is missing or changed" }
      }
      $now = Invoke-Checked { Get-S1HarnessData $ctx }
      if (-not (Test-S1SameData $now $st.installedHarness.data)) { Deny 'the harness data changed since it was preserved: run s1-adopt.ps1 again' }
      }
      $adopting = $true
    }
    $installed = Invoke-Checked { Test-S1PackageInstalled $ctx }
    if ($installed -and $st.flags.harnessInstalledBySession) {
      $cur = Invoke-Checked { Get-S1InstalledApkSha $ctx }
      if (@($st.apks.Values | Where-Object { $_.sha256 -eq $cur }).Count -lt 1) { Deny "the installed harness ($cur) is no longer a build of this session: STOP before replacing it" }
    }
    if ($installed -and -not $adopting -and -not $st.flags.harnessInstalledBySession) { Deny 'the harness is installed but not by this session: STOP before replacing it' }
    $intents += , @{ kind = 'install'; d = "install $($match[0].variant) APK $h$(if ($installed) { $(if ($adopting) { ' (in place, over the recorded S1 build)' } else { ' (replacing the session build)' }) })"; r = 'kept installed between sessions by owner policy; uninstall only with explicit approval'; v = [ordered]@{ type = 'install'; sha256 = $h } }
  }
  'push' {
    if ($rest.Count -ne 2) { Deny 'push takes exactly <local> <remote>' }
    $src = [IO.Path]::GetFullPath($rest[0]); $remote = $rest[1]
    $reg = @($st.localFiles | Where-Object { $_.path -eq (ConvertTo-S1PortablePath $src) })
    if ($reg.Count -ne 1 -or -not $src.StartsWith((Join-Path $S1Harness 'artifacts\') , [StringComparison]::OrdinalIgnoreCase)) { Deny "push source must be a session-registered file under harness artifacts (got $src)" }
    $h = (Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash.ToLower()
    if ($h -ne $reg[0].sha256) { Deny "push source $src changed since it was registered" }
    if ($remote -notmatch "^/data/local/tmp/pte-[A-Za-z0-9._-]*$SE[A-Za-z0-9._-]*$") { Deny "push destination must be /data/local/tmp/pte-*<session>* (got $remote)" }
    if (Invoke-Checked { Test-S1DeviceFile $ctx $remote }) { Deny "$remote already exists on the device: not ours, STOP" }
    $intents += , @{ kind = 'device-file'; d = "push $(ConvertTo-S1PortablePath $src) to $remote"; r = "adb-safe.ps1 $S shell rm $remote"; v = [ordered]@{ type = 'device-file'; path = $remote; sha256 = $h } }
  }
  'pull' {
    if ($rest.Count -ne 2) { Deny 'pull takes exactly <remote> <local>' }
    if ((Get-S1OwnedFiles $st) -notcontains $rest[0]) { Deny "pull source must be a confirmed session-owned device file (got $($rest[0]))" }
    $dst = [IO.Path]::GetFullPath($rest[1])
    $okDst = @((Join-Path $S1Harness "artifacts\s1-sessions\$S\"), (Join-Path $S1Root "$S\evidence\")) | Where-Object { $dst.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) }
    if (-not $okDst) { Deny 'pull destination must be the session artifacts or evidence folder' }
  }
  'reverse' {
    $port = $st.metroPortCandidate
    if ($rest.Count -eq 1 -and $rest[0] -eq '--list') { }
    elseif ($port -and $rest.Count -eq 2 -and $rest[0] -eq "tcp:$port" -and $rest[1] -eq "tcp:$port") {
      $list = Invoke-Checked { Get-S1ReverseList $ctx }
      if (@($list) -match "\stcp:$port\s") { Deny "reverse tcp:$port already exists: not ours, STOP" }
      $argv = [System.Collections.Generic.List[string]]::new([string[]]@('reverse', '--no-rebind', "tcp:$port", "tcp:$port"))
      $intents += , @{ kind = 'reverse'; d = "adb reverse tcp:$port tcp:$port"; r = "adb-safe.ps1 $S reverse --remove tcp:$port"; v = [ordered]@{ type = 'reverse'; port = $port } }
    }
    elseif ($port -and $rest.Count -eq 2 -and $rest[0] -eq '--remove' -and $rest[1] -eq "tcp:$port") {
      $owned = @($st.modifications | Where-Object { $_.kind -eq 'reverse' -and $_.state -eq 'applied' })
      if ($owned.Count -ne 1) { Deny "reverse --remove tcp:${port}: no confirmed session-owned mapping" }
      $restoreIds += $owned[0].id
    }
    else { Deny "reverse: only --list, tcp:<chosen port> tcp:<chosen port>, or --remove tcp:<chosen port> (chosen port: $port)" }
  }
  'logcat' {
    if ($rest -notcontains '-d') { Deny 'logcat must use -d (dump and exit)' }
    for ($i = 0; $i -lt $rest.Count; $i++) {
      $t = $rest[$i]
      if ($t -in '-d', '-s') { continue }
      if ($t -eq '-v' -and $rest[$i + 1] -in 'threadtime', 'time', 'brief', 'epoch', 'uid', 'long') { $i++; continue }
      if ($t -eq '-t' -and $rest[$i + 1] -match '^\d+$') { $i++; continue }
      if ($t -eq '-b' -and $rest[$i + 1] -in 'main', 'system', 'crash', 'events') { $i++; continue }
      if ($t -match '^--pid=\d+$' -or $t -match '^[A-Za-z0-9_*.-]+:[VDIWEFS]$') { continue }
      Deny "logcat argument not allowed: $t"
    }
  }
}

# ---- 3. foreground check before input ----
if ($inputCheck) {
  $focus = Invoke-Checked { Get-S1Focus $ctx }
  if (-not $focus.ok) {
    Add-S1Op $Session @{ event = 'foreground-check-failed'; argv = ($argv -join ' '); focus = $focus.line }
    Write-Error "adb-safe STOPPED: the harness does not have focus ($($focus.line)). Another app or a system dialog is in front." -ErrorAction Continue
    exit 94
  }
}

if ($policyTest -and $env:PTE_ADB_SAFE_SIMULATE_INTERRUPT -ne '1') { "ALLOWED: $($argv -join ' ')"; exit 0 }

# ---- 4. journal intent BEFORE executing ----
$ids = @()
if ($intents.Count -or $restoreIds.Count) {
  foreach ($i in $intents) { $ids += Add-S1Intent $st $i.kind $i.d $i.r $i.v }
  foreach ($r in $restoreIds) { Set-S1ModState $st $r 'restore-pending' "restoration intent: $($argv -join ' ')" }
  Write-S1State $st
}
Add-S1Op $Session @{ event = 'adb-intent'; argv = ($argv -join ' '); intents = $ids; restoring = $restoreIds }
if ($policyTest) { exit 99 }   # simulated interruption between intent and execution

# ---- 5. run ----
$full = @(if ($needsSerial) { @('-s', $ctx.serial) }) + @($argv)
if ($outFile) {
  & cmd.exe /d /c "`"$adb`" $($full -join ' ') > `"$outFile`""
  $code = $LASTEXITCODE
} else {
  $text = & $adb @full 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  $text
  if ($logFile) { $text | Set-Content -LiteralPath $logFile -Encoding utf8 }
}
$op = [ordered]@{ event = 'adb'; argv = ($argv -join ' '); exit = $code }
if ($outFile) { $op.outFile = ConvertTo-S1PortablePath $outFile; $op.outSha256 = (Get-FileHash -LiteralPath $outFile -Algorithm SHA256).Hash.ToLower(); $op.outSize = (Get-Item $outFile).Length }
if ($logFile) { $op.logFile = ConvertTo-S1PortablePath $logFile }
Add-S1Op $Session $op

# ---- 6. reconcile the outcome against actual state ----
if ($ids.Count -or $restoreIds.Count) {
  $ctx2 = New-S1Context $Session -SkipServerCheck
  $res = Resolve-S1Pending $ctx2
  # A confirmed install (APK hash on the device matches) makes the harness session-owned.
  if (@($ctx2.st.modifications | Where-Object { $_.kind -eq 'install' -and $_.state -eq 'applied' }).Count) { $ctx2.st.flags.harnessInstalledBySession = $true }
  Write-S1State $ctx2.st
  Add-S1Op $Session @{ event = 'reconcile'; results = @($res) }
  $undecided = @($ctx2.st.modifications | Where-Object { $_.id -in ($ids + $restoreIds) -and $_.state -in 'pending', 'restore-pending' })
  if ($undecided.Count) { Write-Error "adb-safe: outcome undetermined for $($undecided.id -join ', '); left pending for reconciliation" -ErrorAction Continue; exit 95 }
}
exit $code
