# Offline regression tests for adb-safe.ps1 and s1-recover.ps1. Touches no device and runs no adb
# device command: the wrapper runs in policy-test mode against a throwaway journal under <h>/.tmp
# (removed afterwards), and the adb server identity and device query results are faked with
# PTE_ADB_SAFE_FAKE_<key>. No adb executable is started.
#   pwsh -NoProfile -File scripts/device/test-adb-safe-policy.ps1
$ErrorActionPreference = 'Stop'
$h = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$root = Join-Path $h ".tmp\adb-safe-policy-test-$([Guid]::NewGuid().ToString('N').Substring(0,6))"
New-Item -ItemType Directory -Force -Path $root | Out-Null
$env:PTE_S1_ROOT = $root
$env:PTE_ADB_SAFE_POLICY_TEST = '1'
$sid = (& pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') init | Select-Object -Last 1).Trim()
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$pkg = 'com.postcog.pte.harness'
$rel = Join-Path $h 'artifacts\apk\pte-harness-release-053f9cafca38.apk'   # approved
$dbg = Join-Path $h 'artifacts\apk\pte-harness-debug-053f9cafca38.apk'      # approved
$orig = Join-Path $h 'artifacts\apk\pte-harness-release-2bbc4a321097.apk'  # original S1 build
$old = Join-Path $h 'artifacts\apk\pte-harness-release-9e1667eca699.apk'
$sessArt = Join-Path $h "artifacts\s1-sessions\$sid"
$export = Join-Path $sessArt "pte-transfer-$sid.db"
Set-Content -LiteralPath $export -Value 'SQLite format 3 (test fixture)' -Encoding ascii
$owned = "/data/local/tmp/pte-transfer-$sid.db"

function Set-Fixture([scriptblock]$Change) { $s = Read-S1State $sid; & $Change $s; Write-S1State $s }
Set-Fixture {
  param($s)
  $s.flags.harnessInstalledBefore = $false; $s.metroPortCandidate = 8090
  $id = Add-S1Intent $s 'device-file' "push to $owned" 'rm' ([ordered]@{ type = 'device-file'; path = $owned; sha256 = 'x' })
  Set-S1ModState $s $id 'applied' 'fixture'
  $s.localFiles = @([ordered]@{ path = (ConvertTo-S1PortablePath $export); sha256 = (Get-FileHash $export -Algorithm SHA256).Hash.ToLower(); size = 1; note = 'fixture' })
}

$fail = 0; $count = 0
$closed = @((Read-S1Registry).closedSessions)[0]
$closedDirs = @((Join-Path $S1Worktree ".local\docs\stage3\s1\sessions\$closed"), (Join-Path $h "artifacts\s1-sessions\$closed"))
function Get-ClosedHash { (@($closedDirs | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -File } | Sort-Object FullName | ForEach-Object { "$($_.FullName) $((Get-FileHash -LiteralPath $_.FullName).Hash)" }) -join "`n") }
$closedBefore = Get-ClosedHash
function Clear-Fakes { Get-ChildItem Env: | Where-Object Name -like 'PTE_ADB_SAFE_FAKE_*' | ForEach-Object { Remove-Item "Env:$($_.Name)" } }
function Test-Case([string]$want, [string[]]$a, [hashtable]$fakes = @{}, [string]$label = '', [string]$session = $sid) {
  Clear-Fakes
  foreach ($k in $fakes.Keys) { Set-Item "Env:PTE_ADB_SAFE_FAKE_$k" $fakes[$k] }
  $out = & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'adb-safe.ps1') $session @a 2>&1
  $code = $LASTEXITCODE
  $got = switch ($code) { 0 { 'allow' } 91 { 'server' } 96 { 'closed' } 92 { 'deny' } 93 { 'query-fail' } 94 { 'not-front' } 99 { 'interrupted' } default { "exit$code" } }
  $script:count++
  $ok = $got -eq $want; if (-not $ok) { $script:fail++ }
  "{0} {1,-11} {2}{3}{4}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $want, ($a -join ' ').Replace($h, '<h>'), $(if ($label) { "  [$label]" }), $(if (-not $ok) { "  -> $got : $(($out | Select-Object -Last 1))" })
  Clear-Fakes
}
$otherFocus = '0;  mCurrentFocus=Window{9f u0 com.android.systemui/com.android.systemui.NotificationShade}'
$dialogFocus = '0;  mCurrentFocus=Window{9f u0 Application Not Responding: com.postcog.pte.harness}'

"== allowed S1 forms =="
Test-Case allow @('devices', '-l')
Test-Case allow @('shell', 'getprop', 'ro.product.model')
Test-Case allow @('shell', 'am', 'start', '-W', '-n', "$pkg/.MainActivity")
Test-Case allow @('shell', 'am', 'force-stop', $pkg)
Test-Case allow @('shell', 'am', 'kill', $pkg)
Test-Case allow @('shell', 'input', 'swipe', '100', '900', '800', '900', '600')
Test-Case allow @('shell', 'input', 'motionevent', 'DOWN', '540', '1200')
Test-Case allow @('shell', 'input', 'keyevent', '4')
Test-Case allow @('shell', 'input', 'text', '12.5')
Test-Case allow @('shell', 'run-as', $pkg, 'ls', '-l', 'files/SQLite/')
Test-Case allow @('shell', 'run-as', $pkg, 'sha256sum', 'files/SQLite/pte-transfer.db')
Test-Case allow @('shell', 'run-as', $pkg, 'mkdir', '-p', 'files/SQLite')
Test-Case allow @('--pte-out', (Join-Path $sessArt 'copy.db'), 'exec-out', 'run-as', $pkg, 'cat', 'files/SQLite/pte-transfer.db')
Test-Case allow @('--pte-out', (Join-Path $sessArt 'shot.png'), 'exec-out', 'screencap', '-p')
Test-Case allow @('exec-out', 'uiautomator', 'dump', '/dev/tty')
Test-Case allow @('shell', 'dumpsys', 'gfxinfo', $pkg, 'reset')
Test-Case allow @('shell', 'sha256sum', $owned)
Test-Case allow @('shell', 'rm', $owned)
Test-Case allow @('shell', 'screenrecord', '--time-limit', '30', "/sdcard/Download/pte-$sid-sl02.mp4")
Test-Case allow @('install', $rel)
Test-Case allow @('install', $dbg)
Test-Case allow @('push', $export, "/data/local/tmp/pte-transfer-$sid-2.db")
Test-Case allow @('pull', $owned, (Join-Path $sessArt 'pulled.db'))
Test-Case allow @('reverse', '--list')
Test-Case allow @('reverse', 'tcp:8090', 'tcp:8090')
Test-Case allow @('logcat', '-d', '-v', 'threadtime', '-s', 'ReactNativeJS:V')
Test-Case allow @('logcat', '-d', '--pid=1234', '-v', 'threadtime')

"== refused: server, device selection, non-S1 adb commands =="
foreach ($a in @(@('kill-server'), @('start-server'), @('reconnect'), @('uninstall', $pkg), @('-s', 'OTHER', 'shell', 'ls'), @('forward', 'tcp:1', 'tcp:1'), @('root'), @('reboot'), @('devices', '-x'))) { Test-Case deny $a }

"== refused: shell operators and compound commands =="
Test-Case deny @('shell', 'ls', '/data/local/tmp;', 'rm', '-rf', '/sdcard')
Test-Case deny @('shell', 'ls /data/local/tmp && rm x')
Test-Case deny @('shell', 'getprop', '|', 'grep', 'model')
Test-Case deny @('shell', 'echo', '$(id)')
Test-Case deny @('shell', 'run-as', $pkg, 'sh', '-c', '"mkdir -p files/SQLite && cp a b"')
Test-Case deny @('shell', 'echo', 'x', '>', '/sdcard/Download/x')
Test-Case deny @('shell', 'ls', '/sdcard/*')
Test-Case deny @('shell', "getprop`nreboot")

"== refused: commands outside the allowlist =="
foreach ($a in @(
    @('shell', 'settings', 'put', 'system', 'font_scale', '1.3'), @('shell', 'settings', 'put', 'global', 'x', '1'), @('shell', 'wm', 'size', '720x1280'),
    @('shell', 'pm', 'clear', 'com.lodnarb.app'), @('shell', 'pm', 'clear', $pkg), @('shell', 'pm', 'uninstall', $pkg), @('shell', 'am', 'force-stop', 'com.other.app'),
    @('shell', 'am', 'start', '-a', 'android.settings.SETTINGS'), @('shell', 'run-as', 'com.other.app', 'ls'), @('shell', 'cmd', 'locale', 'set-app-locales', 'com.other.app', '--locales', 'it-IT'),
    @('shell', 'rm', '/sdcard/Download/somefile.pdf'), @('shell', 'rm', '-rf', $owned), @('shell', 'cat', '/sdcard/Download/x'), @('shell', 'ls', '/sdcard/DCIM'),
    @('shell', 'cp', '/a', '/sdcard/Download/b'), @('shell', 'kill', '1234'), @('shell', 'input', 'keyevent', '26'), @('shell', 'screencap', '/sdcard/Download/shot.png'),
    @('exec-out', 'uiautomator', 'dump'), @('shell', 'setprop', 'x', 'y'), @('shell', 'svc', 'wifi', 'disable'), @('shell', 'logcat', '-c'),
    @('shell', 'sha256sum', "/data/local/tmp/pte-other-$sid.db"),
    @('--pte-out', (Join-Path $sessArt 'x.txt'), 'shell', 'getprop'), @('--pte-out', (Join-Path $sessArt 'x.txt'), 'exec-out', 'getprop'),
    @('logcat', '-c'), @('logcat', '-d', '-c'), @('logcat'), @('logcat', '-d', '-G', '16M'), @('logcat', '-d', '-f', '/sdcard/x')
  )) { Test-Case deny $a }

"== refused: install, push and pull sources =="
Test-Case deny @('install', $old)
Test-Case deny @('install', $orig) @{} 'original S1 APK is not in this session'
Set-Fixture { param($s) $s.apks.tampered = [ordered]@{ variant = 'release'; file = 'artifacts/apk/pte-harness-release-2bbc4a321097.apk'; sha256 = (Get-FileHash $orig).Hash.ToLower(); size = 1 } }
Test-Case deny @('install', $orig) @{} 'in the session state, but not approved in the registry'
Set-Fixture { param($s) $s.apks.Remove('tampered') }
Test-Case deny @('install', '-d', $rel)
Test-Case deny @('push', $rel, "/data/local/tmp/pte-$sid.apk") @{} 'APK is not a registered push source'
Test-Case deny @('push', (Join-Path $h 'package.json'), "/data/local/tmp/pte-$sid.json") @{} 'unregistered source'
Test-Case deny @('push', $export, '/sdcard/Download/x.db')
Test-Case deny @('push', $export, '/data/local/tmp/pte-transfer.db') @{} 'no session id in name'
Test-Case deny @('push', $export, "/data/local/tmp/pte-transfer-$sid-3.db") @{ exists = "0;/data/local/tmp/pte-transfer-$sid-3.db" } 'destination exists'
Test-Case deny @('pull', '/sdcard/Download/somefile.pdf', (Join-Path $sessArt 'x.pdf')) @{} 'not session-owned'
Test-Case deny @('pull', "/data/local/tmp/pte-transfer-$sid-2.db", (Join-Path $sessArt 'x.db')) @{} 'not confirmed applied'
Test-Case deny @('pull', $owned, (Join-Path $h 'pulled.db')) @{} 'destination outside session folders'
Test-Case deny @('reverse', '--remove-all')
Test-Case deny @('reverse', 'tcp:8081', 'tcp:8081')
Test-Case deny @('reverse', '--remove', 'tcp:8090') @{} 'no confirmed mapping'
Test-Case deny @('reverse', 'tcp:8090', 'tcp:8090') @{ reverse = '0;POLICYTEST tcp:8090 tcp:8090' } 'mapping exists, not ours'

"== server identity, closed sessions, evidence is never overwritten =="
Test-Case server @('shell', 'getprop') @{ server = '2' } 'another adb server process'
Test-Case closed @('shell', 'getprop') @{} 'closed session' $closed
Set-Content -LiteralPath (Join-Path $sessArt 'exists.png') -Value 'x'
Test-Case deny @('--pte-out', (Join-Path $sessArt 'exists.png'), 'exec-out', 'screencap', '-p') @{} 'output exists'
Test-Case deny @('--pte-out', (Join-Path $closedDirs[0] 'evidence\new.png'), 'exec-out', 'screencap', '-p') @{} 'output in another session'
Test-Case deny @('--pte-log', (Join-Path $h 'artifacts\reports\x.txt'), 'shell', 'getprop') @{} 'output outside the session'
function Test-Refused([string]$label, [int]$code, [scriptblock]$run) {
  $script:count++; $o = & $run 2>&1; $c = $LASTEXITCODE
  $ok = $c -eq $code -and ("$o" -match 'closed evidence|finished evidence'); if (-not $ok) { $script:fail++ }
  "{0} refused     {1}{2}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $label, $(if (-not $ok) { "  -> exit $c : $o" })
}
$count++; $o = pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') flag -Session $sid -Name harnessInstalledBySession -Value true 2>&1
$ok = $LASTEXITCODE -ne 0 -and "$o" -match 'recorded by preflight'; if (-not $ok) { $fail++ }; "{0} refused     install flags cannot be set by hand" -f $(if ($ok) { 'ok  ' } else { 'FAIL' })
$count++; $o = pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') test -Session $sid -Id F01 -Status pass 2>&1
$ok = $LASTEXITCODE -ne 0 -and "$o" -match 'needs -Config'; if (-not $ok) { $fail++ }; "{0} refused     a result without its configuration" -f $(if ($ok) { 'ok  ' } else { 'FAIL' })
pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') test -Session $sid -Id F01 -Status pass -Config debug
$count++; $ok = (Read-S1State $sid).tests.F01.config -eq 'debug a209c8553944'; if (-not $ok) { $fail++ }; "{0} recorded    result names its configuration and APK" -f $(if ($ok) { 'ok  ' } else { 'FAIL' })
Test-Refused 'note on a closed session' 1 { pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') note -Session $closed -Notes x }
Test-Refused 'preflight on a closed session' 1 { pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-preflight.ps1') -Session $closed -OwnerConfirmed -List }
Test-Refused 'recovery of a closed session' 96 { pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-recover.ps1') -Session $closed }

"== foreground check before input =="
Test-Case not-front @('shell', 'input', 'tap', '540', '1200') @{ focus = $otherFocus } 'notification shade in front'
Test-Case not-front @('shell', 'input', 'keyevent', '4') @{ focus = '0;  mCurrentFocus=Window{1 u0 com.lodnarb.app/com.lodnarb.app.MainActivity}' } 'another app in front'
Test-Case not-front @('shell', 'input', 'swipe', '1', '2', '3', '4') @{ focus = $dialogFocus } 'system dialog'
$harnessFocus = '0;  mCurrentFocus=Window{1 u0 com.postcog.pte.harness/com.postcog.pte.harness.MainActivity}'
Test-Case not-front @('shell', 'input', 'tap', '180', '253') @{ focus = "$harnessFocus|  Window #7 Window{d6 u0 NotificationShade}:|    isVisible=true|  Window #8 Window{f4 u0 StatusBar}:|    isVisible=true" } 'pop-up notification over the focused harness'
Test-Case allow @('shell', 'input', 'tap', '180', '253') @{ focus = "$harnessFocus|  Window #7 Window{d6 u0 NotificationShade}:|    isVisible=false|  Window #8 Window{f4 u0 StatusBar}:|    isVisible=true" } 'no notification'
Test-Case query-fail @('shell', 'input', 'tap', '180', '253') @{ focus = $harnessFocus } 'notification state unknown'
Test-Case allow @('shell', 'input', 'motionevent', 'CANCEL', '540', '1200') @{ focus = $otherFocus } 'cancel needs no focus'

"== failed or unrecognised internal queries stop the command (never read as absent/free) =="
Test-Case query-fail @('install', $rel) @{ pkg = 'fail' } 'pm list fails'
Test-Case query-fail @('install', $rel) @{ pkg = '0;Error: could not access the Package Manager' } 'pm list garbage'
Test-Case query-fail @('push', $export, "/data/local/tmp/pte-transfer-$sid-4.db") @{ exists = 'fail' } 'ls fails'
Test-Case query-fail @('push', $export, "/data/local/tmp/pte-transfer-$sid-4.db") @{ exists = '1;ls: permission denied' } 'ls ambiguous'
Test-Case query-fail @('shell', 'screenrecord', "/sdcard/Download/pte-$sid-x.mp4") @{ exists = 'fail' } 'ls fails'
Test-Case query-fail @('reverse', 'tcp:8090', 'tcp:8090') @{ reverse = 'fail' } 'reverse list fails'
Test-Case query-fail @('reverse', 'tcp:8090', 'tcp:8090') @{ reverse = '0;error: closed' } 'reverse list garbage'
Test-Case query-fail @('shell', 'input', 'tap', '1', '2') @{ focus = 'fail' } 'dumpsys window fails'
Test-Case query-fail @('shell', 'input', 'tap', '1', '2') @{ focus = '0;no focus line' } 'no mCurrentFocus'

"== state-dependent rules =="
Test-Case deny @('shell', 'cmd', 'locale', 'set-app-locales', $pkg, '--locales', 'ar-EG') @{} 'harness not installed by session'
Set-Fixture { param($s) $s.flags.harnessInstalledBySession = $true }
Test-Case allow @('shell', 'cmd', 'locale', 'set-app-locales', $pkg, '--locales', 'ar-EG')
Test-Case query-fail @('shell', 'cmd', 'locale', 'set-app-locales', $pkg, '--locales', 'ar-EG') @{ locale = 'fail' } 'locale query fails'
Test-Case deny @('shell', 'pm', 'clear', $pkg) @{} 'no verified copy'
Set-Fixture { param($s) $s.flags.recoveryCopyVerified = $true; $s.flags.harnessHasOnlySessionData = $true }
Test-Case deny @('shell', 'pm', 'clear', $pkg) @{} 'transfer db absent in harness'
Test-Case query-fail @('shell', 'pm', 'clear', $pkg) @{ sandbox = 'fail' } 'sandbox query fails'
Test-Case allow @('shell', 'pm', 'clear', $pkg) @{ sandbox = '0;files/SQLite/pte-transfer.db' }
Test-Case deny @('shell', 'pm', 'clear', 'com.other.app')
Test-Case allow @('shell', 'run-as', $pkg, 'cp', $owned, 'files/SQLite/pte-transfer.db')
Test-Case deny @('shell', 'run-as', $pkg, 'cp', "/data/local/tmp/pte-transfer-$sid-9.db", 'files/SQLite/pte-transfer.db') @{} 'cp source not owned'
Set-Fixture { param($s) $s.flags.harnessInstalledBefore = $true; $s.flags.harnessInstalledBySession = $false }
Test-Case deny @('install', '-r', $rel) @{} 'harness preinstalled'
Test-Case deny @('shell', 'pm', 'clear', $pkg) @{ sandbox = '0;files/SQLite/pte-transfer.db' } 'not installed by session'
Set-Fixture { param($s) $s.flags.harnessInstalledBefore = $false; $s.flags.harnessInstalledBySession = $true }

"== interrupted operations: intent is journaled before execution, recovery reconciles =="
$env:PTE_ADB_SAFE_SIMULATE_INTERRUPT = '1'
Test-Case interrupted @('reverse', 'tcp:8090', 'tcp:8090')
Test-Case interrupted @('push', $export, "/data/local/tmp/pte-transfer-$sid-5.db")
Test-Case interrupted @('shell', 'cmd', 'locale', 'set-app-locales', $pkg, '--locales', 'ar-EG')
Test-Case interrupted @('shell', 'rm', $owned)
Remove-Item Env:PTE_ADB_SAFE_SIMULATE_INTERRUPT
function Assert-State([string]$label, [string]$key, [string]$want) {
  $script:count++
  $m = (Read-S1State $sid).modifications | Where-Object { "$($_.kind)|$($_.verify.path)$($_.verify.port)$($_.verify.value)" -eq $key }
  $ok = $m -and $m.state -eq $want; if (-not $ok) { $script:fail++ }
  "{0} {1,-11} {2} -> {3}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $want, $label, $(if ($m) { $m.state } else { 'missing' })
}
Assert-State 'reverse intent journaled before execution' 'reverse|8090' 'pending'
Assert-State 'push intent journaled before execution' "device-file|/data/local/tmp/pte-transfer-$sid-5.db" 'pending'
Assert-State 'locale intent journaled before execution' 'app-locale|ar-EG' 'pending'
Assert-State 'rm restoration intent journaled before execution' "device-file|$owned" 'restore-pending'

# Recovery dry run: the reverse rule is present on the device; the pushed file is absent; the
# locale query fails; the removed file is absent.
Clear-Fakes
$env:PTE_ADB_SAFE_FAKE_reverse = '0;POLICYTEST tcp:8090 tcp:8090'
$env:PTE_ADB_SAFE_FAKE_exists = '1;ls: x: No such file or directory'
$env:PTE_ADB_SAFE_FAKE_locale = 'fail'
$rec = & pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-recover.ps1') -Session $sid 2>&1
Clear-Fakes
Assert-State 'recovery: interrupted reverse found on device' 'reverse|8090' 'applied'
Assert-State 'recovery: interrupted push not on device' "device-file|/data/local/tmp/pte-transfer-$sid-5.db" 'not-applied'
Assert-State 'recovery: locale undeterminable stays pending' 'app-locale|ar-EG' 'pending'
Assert-State 'recovery: interrupted rm confirmed by absence' "device-file|$owned" 'restored'
$count++
$planOk = ($rec -match 'remove reverse rule tcp:8090') -and ($rec -match 'Needs a manual check') -and ($rec -match 'app-locale \[pending\]') -and -not ($rec -match "delete session file /data/local/tmp/pte-transfer-$sid-5")
if (-not $planOk) { $fail++ }
"{0} {1,-11} recovery plan removes only the confirmed rule and reports the undecided locale" -f $(if ($planOk) { 'ok  ' } else { 'FAIL' }), 'plan'
if (-not $planOk) { $rec | ForEach-Object { "      $_" } }

# Second reconciliation pass: the locale query now works and shows the change applied.
$env:PTE_ADB_SAFE_FAKE_locale = '0;Locales for com.postcog.pte.harness for user 0 are [ar-EG]'
$env:PTE_ADB_SAFE_FAKE_reverse = '0;POLICYTEST tcp:8090 tcp:8090'
& pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-recover.ps1') -Session $sid 2>&1 | Out-Null
Clear-Fakes
Assert-State 'recovery: locale reconciled once the query works' 'app-locale|ar-EG' 'applied'

$count++
$same = $closedBefore -and $closedBefore -eq (Get-ClosedHash); if (-not $same) { $fail++ }
"{0} unchanged   files of closed session {1}" -f $(if ($same) { 'ok  ' } else { 'FAIL' }), $closed
Remove-Item Env:PTE_ADB_SAFE_POLICY_TEST, Env:PTE_S1_ROOT
Remove-Item -LiteralPath $root -Recurse -Force
Remove-Item -LiteralPath $sessArt -Recurse -Force
"{0} cases, {1} failures" -f $count, $fail
exit [int]($fail -gt 0)
