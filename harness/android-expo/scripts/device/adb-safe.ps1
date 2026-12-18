# Guarded adb for Stage 3C. Every device command of the session goes through this script:
#
#   pwsh -NoProfile -File scripts/device/adb-safe.ps1 <session> [--pte-out <file>] [--pte-log <file>] <adb args...>
#
#   --pte-out <file>  binary-safe capture of stdout (cmd.exe raw redirection), e.g. exec-out screencap -p
#   --pte-log <file>  also save text output to this file (inside the worktree)
#
# Before each command it checks that the adb server on 5037 is still the recorded process (PID,
# executable, start time) and uses only that executable. It never starts, stops or reconfigures
# the server. It injects -s <confirmed serial> into every device command, refuses commands outside
# the S1 policy, and journals every command (operations.jsonl) and every change with its
# restoration (state.json). No param() block: adb options must not bind to script parameters.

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
foreach ($f in @($outFile, $logFile) | Where-Object { $_ }) {
  if (-not $f.StartsWith($S1Worktree + '\', [StringComparison]::OrdinalIgnoreCase)) { throw "output file outside the worktree: $f" }
  New-Item -ItemType Directory -Force -Path (Split-Path $f) | Out-Null
}

$st = Read-S1State $Session
$local = Read-S1Local $Session
$pkg = $S1Package
# Policy self-test (PTE_ADB_SAFE_POLICY_TEST=1 with PTE_S1_ROOT set): a fake serial, no device
# queries, and nothing is executed; prints ALLOWED or exits 92 with the refusal.
$policyTest = $env:PTE_ADB_SAFE_POLICY_TEST -eq '1' -and $env:PTE_S1_ROOT
if ($policyTest) { $local.serial = 'POLICYTEST'; $st.flags.deviceAccessConfirmedByOwner = $true }

function Deny([string]$why) {
  Add-S1Op $Session @{ event = 'refused'; argv = @($argv); reason = $why }
  Write-Error "adb-safe REFUSED: $why" -ErrorAction Continue
  exit 92
}

# ---- 1. the server must be the recorded one ----
$srv = Get-S1ServerIdentity
if (-not $srv -or $srv.error -or $srv.pid -ne $st.adb.pid -or $srv.path -ne $local.adbPath -or -not (Test-S1SameInstant $srv.startUtc $st.adb.startUtc)) {
  Add-S1Op $Session @{ event = 'server-mismatch'; found = $srv }
  Write-Error "adb server on 5037 is not the recorded one (found: $($srv | ConvertTo-Json -Compress)). STOP: do not start, restart or kill it." -ErrorAction Continue
  exit 91
}
$adb = $local.adbPath
foreach ($n in 'ADB_SERVER_SOCKET', 'ANDROID_ADB_SERVER_PORT', 'ANDROID_ADB_SERVER_ADDRESS', 'ANDROID_SERIAL') { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }

# ---- 2. policy ----
if ($argv[0] -in '-s', '-t', '-d', '-e', '-H', '-P', '-L', '-a') { Deny 'device and server selection options are set by the wrapper only' }
$cmd = $argv[0]
$rest = @($argv | Select-Object -Skip 1)
$needsSerial = $cmd -notin 'version', 'devices'
$allowedTop = 'version', 'devices', 'shell', 'exec-out', 'install', 'push', 'pull', 'reverse', 'logcat', 'get-state', 'get-serialno'
if ($cmd -notin $allowedTop) { Deny "adb '$cmd' is outside the S1 policy" }
if ($needsSerial -and -not $local.serial) { Deny 'no confirmed device serial yet (run s1-preflight.ps1 after the owner confirms)' }
if ($needsSerial -and -not $st.flags.deviceAccessConfirmedByOwner) { Deny 'owner has not confirmed device access' }

$S = $Session
$sessionDevicePath = "^/(data/local/tmp|sdcard/Download)/pte-[A-Za-z0-9._-]*$([regex]::Escape($S))[A-Za-z0-9._-]*$"
$post = @()   # actions to journal after a successful run

function Test-DeviceAbsent([string]$path) {
  if ($policyTest) { return $true }
  $o = & $adb -s $local.serial shell "ls $path 2>/dev/null || echo __ABSENT__"
  return ($o -join "`n") -match '__ABSENT__'
}

switch ($cmd) {
  { $_ -in 'shell', 'exec-out' } {
    $line = ($rest -join ' ')
    $inRunAs = $line -match "^\s*run-as\s+$([regex]::Escape($pkg))(\s|$)"
    $deny = @(
      '\bsettings\s+(put|delete|reset)\b', '\bsetprop\b', '\bwm\s+(size|density)\s+\S', '\bwm\s+(overscan|user-rotation|fixed-to-user-rotation)\b',
      '\bsvc\b', '\breboot\b', '\bcmd\s+(wifi|bluetooth_manager|connectivity|power|overlay|statusbar|device_config|uimode|display)\b',
      '\bpm\s+(uninstall|disable|enable|hide|unhide|grant|revoke|set-|reset-|trim-caches|install|suspend|default-state)', '\bcmd\s+package\s+(uninstall|install|clear|compile|set-|reset-)',
      '\bappops\s+(set|reset)\b', '\bmonkey\b', '\bam\s+(stack|task|display|set-|clear-|broadcast|switch-user|stop-user|compat)\b',
      '\bcontent\s+(insert|update|delete|call)\b', '\blogcat\b.*\s(-c|--clear|-G|-P|--prune)\b', '\binput\s+keyevent\s+(26|223|224|276|KEYCODE_POWER|KEYCODE_SLEEP|KEYCODE_SOFT_SLEEP)\b',
      '\bdumpsys\s+\S+\s+--reset\b', '\bsu\b', '\bpkill\b', '\bkillall\b'
    )
    foreach ($re in $deny) { if ($line -match $re) { Deny "shell command matches denied pattern $re" } }
    if ($line -match '(?<!\bam\s)\bkill\b' -and -not $inRunAs) { Deny 'kill is allowed only inside run-as for the harness' }
    if ($line -match '\bam\s+start\b' -and $line -notmatch "\s-n\s+$([regex]::Escape($pkg))/") { Deny 'am start may launch only the harness component (-n <package>/<activity>)' }
    foreach ($m in [regex]::Matches($line, '\b(am\s+(?:force-stop|kill|crash|start(?:\s+-\S+)*\s+-n)|pm\s+clear|run-as|cmd\s+locale\s+set-app-locales|dumpsys\s+gfxinfo)\s+(?:--user\s+\d+\s+)?(\S+)')) {
      $target = $m.Groups[2].Value -replace '/.*$', ''
      if ($target -ne $pkg) { Deny "'$($m.Groups[1].Value)' may target only $pkg (got $target)" }
    }
    if (-not $inRunAs) {
      if ($line -match '(^|[^2])>|\b(cp|mv|dd|tee|touch|mkdir|chmod|chown|ln)\b') { Deny 'file writes are allowed only inside run-as for the harness, or through adb push' }
      foreach ($m in [regex]::Matches($line, '\brm\s+(-\S+\s+)?(\S+)')) {
        if ($m.Groups[1].Value) { Deny 'rm options are not allowed' }
        $p = $m.Groups[2].Value
        $owned = @($st.deviceFiles | Where-Object { $_.path -eq $p -and -not $_.removed })
        if ($owned.Count -ne 1) { Deny "rm of ${p}: not a session-owned device file" }
        $post += , @{ kind = 'rm'; path = $p }
      }
    }
    if ($line -match '\buiautomator\s+dump\b' -and $line -notmatch '\buiautomator\s+dump\s+/dev/(tty|stdout)\b') { Deny 'uiautomator dump must write to /dev/tty' }
    foreach ($m in [regex]::Matches($line, '\b(screencap|screenrecord)\b((?:\s+-{1,2}[\w-]+(?:\s+\d+)?)*)\s+(/\S+)')) {
      $p = $m.Groups[3].Value
      if ($p -notmatch $sessionDevicePath) { Deny "$($m.Groups[1].Value) output must be a session-named path (got $p)" }
      if (-not (Test-DeviceAbsent $p)) { Deny "$p already exists on the device: not ours, STOP" }
      $post += , @{ kind = 'device-file'; path = $p }
    }
    if ($line -match '\bpm\s+clear\b') {
      if (-not $st.flags.recoveryCopyVerified) { Deny 'pm clear requires a verified recovery copy (flag recoveryCopyVerified)' }
      if (-not $st.flags.harnessHasOnlySessionData) { Deny 'pm clear requires flag harnessHasOnlySessionData' }
      if (-not $st.flags.harnessInstalledBySession) { Deny 'pm clear: the harness was not installed by this session' }
      $post += , @{ kind = 'mod'; m = 'pm-clear'; d = "pm clear $pkg (harness data; recovery copy recorded in localFiles)"; r = 'irreversible by design; data restored by the P09 transfer import' }
    }
    if ($line -match "\bcmd\s+locale\s+set-app-locales\s+$([regex]::Escape($pkg))") {
      $orig = $st.original.appLocales
      $post += , @{ kind = 'mod'; m = 'app-locale'; d = "per-app locale: $line"; r = "restore recorded per-app locale '$orig' (cmd locale set-app-locales $pkg --locales <recorded>, or the clear form from 'cmd locale help')" }
    }
  }
  'install' {
    $apk = [IO.Path]::GetFullPath($rest[-1])
    $match = @($st.apks.Values | Where-Object { [IO.Path]::GetFullPath((Join-Path $S1Harness $_.file)) -eq $apk })
    if ($match.Count -ne 1) { Deny "install: $apk is not one of the recorded APKs" }
    $h = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLower()
    if ($h -ne $match[0].sha256) { Deny "install: $apk SHA-256 $h differs from recorded $($match[0].sha256)" }
    foreach ($o in @($rest | Select-Object -First ($rest.Count - 1))) { if ($o -notin '-r') { Deny "install option $o is not allowed" } }
    if ($null -eq $st.flags.harnessInstalledBefore) { Deny 'install: preflight has not recorded whether the harness was installed before' }
    $installed = if ($policyTest) { $false } else { (& $adb -s $local.serial shell pm list packages $pkg) -match "^package:$([regex]::Escape($pkg))$" }
    if ($installed -and -not $st.flags.harnessInstalledBySession) { Deny "the harness is installed but not by this session: STOP before replacing it" }
    if ($st.flags.harnessInstalledBefore) { Deny 'the harness was installed before this session: STOP before replacing it' }
    $post += , @{ kind = 'install'; variant = $match[0].variant; sha256 = $h; replaced = [bool]$installed }
  }
  'push' {
    if ($rest.Count -ne 2) { Deny 'push takes exactly <local> <remote>' }
    $remote = $rest[1]
    if ($remote -notmatch '^/data/local/tmp/pte-[A-Za-z0-9._-]+$' -or $remote -notmatch [regex]::Escape($S)) { Deny "push destination must be /data/local/tmp/pte-*<session>* (got $remote)" }
    if (-not (Test-DeviceAbsent $remote)) { Deny "$remote already exists on the device: not ours, STOP" }
    $post += , @{ kind = 'device-file'; path = $remote; sha256 = (Get-FileHash -LiteralPath $rest[0] -Algorithm SHA256).Hash.ToLower() }
  }
  'pull' {
    if ($rest.Count -ne 2) { Deny 'pull takes exactly <remote> <local>' }
    $dst = [IO.Path]::GetFullPath($rest[1])
    if (-not $dst.StartsWith($S1Worktree + '\', [StringComparison]::OrdinalIgnoreCase)) { Deny 'pull destination must be inside the worktree' }
  }
  'reverse' {
    $port = $st.metroPortCandidate
    $list = if ($policyTest) { '' } else { (& $adb -s $local.serial reverse --list) -join "`n" }
    if ($rest.Count -eq 1 -and $rest[0] -eq '--list') { }
    elseif ($rest.Count -eq 2 -and $rest[0] -eq "tcp:$port" -and $rest[1] -eq "tcp:$port" -and $port) {
      if ($list -match "tcp:$port\b") { Deny "reverse tcp:$port already exists: not ours, STOP" }
      $rest = @('--no-rebind') + $rest; $argv = [System.Collections.Generic.List[string]]::new([string[]](@('reverse') + $rest))
      $post += , @{ kind = 'mod'; m = 'reverse'; d = "adb reverse tcp:$port tcp:$port"; r = "adb -s <serial> reverse --remove tcp:$port" }
    }
    elseif ($rest.Count -eq 2 -and $rest[0] -eq '--remove' -and $rest[1] -eq "tcp:$port") {
      $owned = @($st.modifications | Where-Object { $_.kind -eq 'reverse' -and -not $_.restored })
      if ($owned.Count -ne 1) { Deny "reverse --remove tcp:${port}: no unrestored session-owned mapping" }
      $post += , @{ kind = 'restore'; id = $owned[0].id }
    }
    else { Deny "reverse: only --list, tcp:<chosen port> tcp:<chosen port>, or --remove tcp:<chosen port> (chosen port: $port)" }
  }
  'logcat' {
    if ($rest -notcontains '-d') { Deny 'logcat must use -d (dump and exit)' }
    if ($rest | Where-Object { $_ -in '-c', '--clear', '-G', '-P', '--prune', '-f', '--file', '-r', '-n' }) { Deny 'logcat option not allowed' }
  }
}

if ($policyTest) { "ALLOWED: $($argv -join ' ')"; exit 0 }

# ---- 3. run ----
$full = @(if ($needsSerial) { @('-s', $local.serial) }) + @($argv)
$display = ($argv -join ' ')
if ($outFile) {
  $q = ($full | ForEach-Object { if ($_ -match '[\s&|<>^"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' '
  & cmd.exe /d /c "`"$adb`" $q > `"$outFile`""
  $code = $LASTEXITCODE
  $text = $null
} else {
  $text = & $adb @full 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  $text
  if ($logFile) { $text | Set-Content -LiteralPath $logFile -Encoding utf8 }
}

$op = [ordered]@{ event = 'adb'; argv = $display; exit = $code }
if ($outFile) { $op.outFile = ConvertTo-S1PortablePath $outFile; $op.outSha256 = (Get-FileHash -LiteralPath $outFile -Algorithm SHA256).Hash.ToLower(); $op.outSize = (Get-Item $outFile).Length }
if ($logFile) { $op.logFile = ConvertTo-S1PortablePath $logFile }
Add-S1Op $Session $op
if ($code -ne 0) { exit $code }

# ---- 4. journal changes ----
if ($post.Count) {
  $st = Read-S1State $Session
  $now = (Get-Date).ToUniversalTime().ToString('o')
  foreach ($p in $post) {
    switch ($p.kind) {
      'device-file' { $st.deviceFiles = @($st.deviceFiles) + @([ordered]@{ path = $p.path; createdAt = $now; sha256 = $p.sha256; removed = $false }); Add-S1Modification $st 'device-file' "created $($p.path)" "adb-safe.ps1 $S shell rm $($p.path)" | Out-Null }
      'rm' {
        foreach ($f in $st.deviceFiles) { if ($f.path -eq $p.path) { $f.removed = $true } }
        foreach ($m in $st.modifications) { if ($m.kind -eq 'device-file' -and $m.description -eq "created $($p.path)") { $m.restored = $true; $m.restoredAt = $now } }
      }
      'install' {
        $st.flags.harnessInstalledBySession = $true
        Add-S1Modification $st 'install' "installed $($p.variant) APK $($p.sha256)$(if ($p.replaced) { ' (replacing the session build)' })" 'kept installed between sessions by owner policy; uninstall only with explicit approval' | Out-Null
      }
      'mod' { Add-S1Modification $st $p.m $p.d $p.r | Out-Null }
      'restore' { foreach ($m in $st.modifications) { if ($m.id -eq $p.id) { $m.restored = $true; $m.restoredAt = $now } } }
    }
  }
  Write-S1State $st
}
exit 0
