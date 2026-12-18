# Self-test of the adb-safe.ps1 policy. Touches no device and runs no adb device command: the
# wrapper runs in policy-test mode against a throwaway journal under <h>/.tmp, which is removed.
#   pwsh -NoProfile -File scripts/device/test-adb-safe-policy.ps1
$ErrorActionPreference = 'Stop'
$h = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$root = Join-Path $h ".tmp\adb-safe-policy-test-$([Guid]::NewGuid().ToString('N').Substring(0,6))"
New-Item -ItemType Directory -Force -Path $root | Out-Null
$env:PTE_S1_ROOT = $root
$env:PTE_ADB_SAFE_POLICY_TEST = '1'
$sid = (& pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') init | Select-Object -Last 1).Trim()
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$st = Read-S1State $sid
$st.flags.harnessInstalledBefore = $false; $st.metroPortCandidate = 8090
$st.deviceFiles = @([ordered]@{ path = "/data/local/tmp/pte-transfer-$sid.db"; createdAt = 'x'; sha256 = 'x'; removed = $false })
Write-S1State $st
$pkg = 'com.postcog.pte.harness'
$rel = Join-Path $h 'artifacts\apk\pte-harness-release-2bbc4a321097.apk'
$old = Join-Path $h 'artifacts\apk\pte-harness-release-9e1667eca699.apk'

$cases = @(
  @('allow', 'devices', '-l'),
  @('allow', 'shell', 'getprop', 'ro.product.model'),
  @('allow', 'shell', 'am', 'start', '-W', '-n', "$pkg/.MainActivity"),
  @('allow', 'shell', 'am', 'force-stop', $pkg),
  @('allow', 'shell', 'am', 'kill', $pkg),
  @('allow', 'shell', 'input', 'swipe', '100', '900', '800', '900', '600'),
  @('allow', 'shell', 'input', 'keyevent', '4'),
  @('allow', 'shell', 'run-as', $pkg, 'ls', '-l', 'files/SQLite/'),
  @('allow', 'shell', 'run-as', $pkg, 'sh', '-c', 'mkdir -p files/SQLite && cp /data/local/tmp/x files/SQLite/pte-transfer.db'),
  @('allow', 'exec-out', 'screencap', '-p'),
  @('allow', 'exec-out', 'uiautomator', 'dump', '/dev/tty'),
  @('allow', 'shell', 'cmd', 'locale', 'set-app-locales', $pkg, '--locales', 'ar-EG'),
  @('allow', 'shell', 'dumpsys', 'gfxinfo', $pkg, 'reset'),
  @('allow', 'shell', 'rm', "/data/local/tmp/pte-transfer-$sid.db"),
  @('allow', 'shell', 'screenrecord', '--time-limit', '30', "/sdcard/Download/pte-$sid-sl02.mp4"),
  @('allow', 'install', $rel),
  @('allow', 'push', $rel, "/data/local/tmp/pte-transfer-$sid.db"),
  @('allow', 'reverse', '--list'),
  @('allow', 'reverse', 'tcp:8090', 'tcp:8090'),
  @('allow', 'logcat', '-d', '-v', 'threadtime', '-s', 'ReactNativeJS:V'),
  @('deny', 'kill-server'),
  @('deny', 'start-server'),
  @('deny', 'reconnect'),
  @('deny', 'uninstall', $pkg),
  @('deny', '-s', 'OTHER', 'shell', 'ls'),
  @('deny', 'forward', 'tcp:1', 'tcp:1'),
  @('deny', 'reverse', '--remove-all'),
  @('deny', 'reverse', 'tcp:8081', 'tcp:8081'),
  @('deny', 'reverse', '--remove', 'tcp:8090'),
  @('deny', 'logcat', '-c'),
  @('deny', 'logcat', '-d', '-c'),
  @('deny', 'logcat'),
  @('deny', 'shell', 'settings', 'put', 'system', 'font_scale', '1.3'),
  @('deny', 'shell', 'settings', 'put', 'global', 'x', '1'),
  @('deny', 'shell', 'wm', 'size', '720x1280'),
  @('deny', 'shell', 'pm', 'clear', 'com.lodnarb.app'),
  @('deny', 'shell', 'pm', 'clear', $pkg),
  @('deny', 'shell', 'pm', 'uninstall', $pkg),
  @('deny', 'shell', 'am', 'force-stop', 'com.other.app'),
  @('deny', 'shell', 'am', 'start', '-a', 'android.settings.SETTINGS'),
  @('deny', 'shell', 'run-as', 'com.other.app', 'ls'),
  @('deny', 'shell', 'cmd', 'locale', 'set-app-locales', 'com.other.app', '--locales', 'it-IT'),
  @('deny', 'shell', 'rm', '/sdcard/Download/somefile.pdf'),
  @('deny', 'shell', 'rm', '-rf', "/data/local/tmp/pte-transfer-$sid.db"),
  @('deny', 'shell', 'echo', 'x', '>', '/sdcard/Download/x'),
  @('deny', 'shell', 'cp', '/a', '/sdcard/Download/b'),
  @('deny', 'shell', 'kill', '1234'),
  @('deny', 'shell', 'input', 'keyevent', '26'),
  @('deny', 'shell', 'screencap', '/sdcard/Download/shot.png'),
  @('deny', 'exec-out', 'uiautomator', 'dump'),
  @('deny', 'shell', 'setprop', 'x', 'y'),
  @('deny', 'shell', 'svc', 'wifi', 'disable'),
  @('deny', 'install', $old),
  @('deny', 'install', '-d', $rel),
  @('deny', 'push', $rel, '/sdcard/Download/x.apk'),
  @('deny', 'push', $rel, '/data/local/tmp/pte-transfer.db'),
  @('deny', 'root'),
  @('deny', 'reboot')
)
$fail = 0
foreach ($c in $cases) {
  $want = $c[0]; $a = @($c | Select-Object -Skip 1)
  $out = & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'adb-safe.ps1') $sid @a 2>&1
  $got = if ($LASTEXITCODE -eq 0) { 'allow' } elseif ($LASTEXITCODE -eq 92) { 'deny' } else { "exit$LASTEXITCODE" }
  $ok = $got -eq $want
  if (-not $ok) { $fail++ }
  "{0} {1,-5} {2}{3}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $want, ($a -join ' ').Replace($h, '<h>'), $(if (-not $ok) { "  -> $got : $(($out | Select-Object -Last 1))" })
}
# Phase 2: state-dependent rules.
$st = Read-S1State $sid
$st.flags.recoveryCopyVerified = $true; $st.flags.harnessHasOnlySessionData = $true; $st.flags.harnessInstalledBySession = $true
Add-S1Modification $st 'reverse' 'adb reverse tcp:8090 tcp:8090' 'remove' | Out-Null
Write-S1State $st
$phase2 = @(
  @('allow', 'shell', 'pm', 'clear', $pkg),
  @('allow', 'reverse', '--remove', 'tcp:8090'),
  @('deny', 'shell', 'pm', 'clear', 'com.other.app')
)
$phase3 = @(@('deny', 'install', '-r', $rel), @('deny', 'shell', 'pm', 'clear', $pkg))
$all = @($phase2) + @($phase3)
for ($i = 0; $i -lt $all.Count; $i++) {
  $c = $all[$i]
  if ($i -eq $phase2.Count) { $st = Read-S1State $sid; $st.flags.harnessInstalledBefore = $true; $st.flags.harnessInstalledBySession = $false; Write-S1State $st }
  $want = $c[0]; $a = @($c | Select-Object -Skip 1)
  $out = & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'adb-safe.ps1') $sid @a 2>&1
  $got = if ($LASTEXITCODE -eq 0) { 'allow' } elseif ($LASTEXITCODE -eq 92) { 'deny' } else { "exit$LASTEXITCODE" }
  $ok = $got -eq $want; if (-not $ok) { $fail++ }
  "{0} {1,-5} {2} [state]{3}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $want, ($a -join ' ').Replace($h, '<h>'), $(if (-not $ok) { "  -> $got : $(($out | Select-Object -Last 1))" })
}
$cases += $phase2 + $phase3

Remove-Item -LiteralPath $root -Recurse -Force
Remove-Item -LiteralPath (Join-Path $h "artifacts\s1-sessions\$sid") -Recurse -Force
"{0} cases, {1} failures" -f $cases.Count, $fail
exit [int]($fail -gt 0)
