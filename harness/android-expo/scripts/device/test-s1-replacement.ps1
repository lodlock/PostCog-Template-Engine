# Offline tests of the one exception to "never replace a harness this session did not install"
# (installedReplacement in approved-builds.json, s1-adopt.ps1, the install rule in adb-safe.ps1).
# Policy mode: throwaway journal, faked device answers, no adb, no device.
#   pwsh -NoProfile -File scripts/device/test-s1-replacement.ps1
$ErrorActionPreference = 'Stop'
$h = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$root = Join-Path $h ".tmp\replacement-test-$([Guid]::NewGuid().ToString('N').Substring(0,6))"
New-Item -ItemType Directory -Force -Path $root, "$root\phone" | Out-Null
$env:PTE_S1_ROOT = $root; $env:PTE_ADB_SAFE_POLICY_TEST = '1'
# Main part: a registry copy whose rule covers a debug build, whose data must be copied. The real rule has its own part.
$regCopy = "$root\registry.json"; $rj = Get-Content (Join-Path $PSScriptRoot 'approved-builds.json') -Raw | ConvertFrom-Json -AsHashtable
$rj.installedReplacement.Remove('dataCopyWaiver'); $ri = $rj.installedReplacement.installed
$ri.build = 's1-2bbc4a321097'; $ri.variant = 'debug'; $ri.sha256 = 'a2d847a114e32d040e18b41b7f8d43d66599d42dbf954aac95275bb467ad5c77'
$rj | ConvertTo-Json -Depth 20 | Set-Content $regCopy; $env:PTE_S1_REGISTRY_TEST = $regCopy
$sid = (& pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') init | Select-Object -Last 1).Trim()
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$sessArt = Join-Path $h "artifacts\s1-sessions\$sid"
$pkg = 'com.postcog.pte.harness'
$rel = Join-Path $h 'artifacts\apk\pte-harness-release-053f9cafca38.apk'; $dbg = Join-Path $h 'artifacts\apk\pte-harness-debug-053f9cafca38.apk'
$orig = Join-Path $h 'artifacts\apk\pte-harness-release-2bbc4a321097.apk'
$S1Sha = 'a2d847a114e32d040e18b41b7f8d43d66599d42dbf954aac95275bb467ad5c77'
$origSha = '3e8b1d10eb4bea076a312a03185ea5a4197be60067af4f999e9e9f88fd247dd8'
$fail = 0; $count = 0
function Report([bool]$ok, [string]$label, [string]$detail) { $script:count++; if (-not $ok) { $script:fail++ }; "{0} {1}{2}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $label, $(if (-not $ok) { "  -> $detail" }) }
function Set-Fixture([scriptblock]$Change) { $s = Read-S1State $sid; & $Change $s; Write-S1State $s }

# What the phone answers when the recorded S1 build is installed.
$db = "$root\phone\pte-atomic.db"; [IO.File]::WriteAllBytes($db, [Text.Encoding]::ASCII.GetBytes("SQLite format 3`0 fixture"))
$dbSha = Get-S1Sha $db
$dump = '0;Activity Resolver Table:|  Package [com.postcog.pte.harness] (1a2b3c):|    versionCode=1 minSdk=27 targetSdk=36|    versionName=0.1.0|    signatures=PackageSignatures{9c1f version:2, signatures:[51ed3f60], past signatures:[]}'
$good = @{ pkg = "0;package:$pkg"; apksha = "0;$S1Sha  /data/app/x/base.apk"; pkgdump = $dump; datals = '0;pte-atomic.db'; datasha = "0;$dbSha  files/SQLite/pte-atomic.db"; datadir = "$root\phone" }
# PowerShell colours and wraps error text for the console; both are undone before matching.
function Invoke-With([hashtable]$over, [scriptblock]$run) {
  $f = $good.Clone(); foreach ($k in $over.Keys) { $f[$k] = $over[$k] }
  foreach ($k in $f.Keys) { Set-Item "Env:PTE_ADB_SAFE_FAKE_$k" $f[$k] }
  try { $o = & $run 2>&1; $c = $LASTEXITCODE; $txt = ("$o" -replace '\x1b\[[0-9;]*m', '') -replace '\s*\n?\s*\|\s+', ' ' -replace '\s+', ' '; @{ code = $c; out = $txt } } finally { foreach ($k in $f.Keys) { Remove-Item "Env:PTE_ADB_SAFE_FAKE_$k" } }
}
function Adb([string]$want, [string[]]$a, [string]$label, [hashtable]$over = @{}, [string]$match = '.') {
  $r = Invoke-With $over { pwsh -NoProfile -File (Join-Path $PSScriptRoot 'adb-safe.ps1') $sid @a }
  $code = @{ allow = 0; deny = 92; 'query-fail' = 93 }[$want]
  Report ($r.code -eq $code -and $r.out -match $match) "$want  $label" "exit $($r.code): $($r.out)"
}
function Adopt([int]$code, [string]$label, [hashtable]$over = @{}, [string]$match = '.', [string[]]$opt = @()) {
  $r = Invoke-With $over { pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-adopt.ps1') -Session $sid @opt }
  Report ($r.code -eq $code -and $r.out -match $match) "adopt $(if ($code) { 'stops' } else { 'ok' })  $label" "exit $($r.code): $($r.out)"
}
try {
  Set-Fixture { param($s) $s.flags.harnessInstalledBefore = $true; $s.metroPortCandidate = 8090 }

  '== before adoption: nothing changes the installed harness =='
  Adb deny @('install', '-r', $rel) 'install, not adopted' @{} 'has not verified it'
  Adb deny @('install', '-r', $dbg) 'the debug APK, not adopted' @{} 'has not verified it'
  Adb deny @('shell', 'am', 'start', '-n', "$pkg/.MainActivity") 'start it' @{} 'read or stopped'
  Adb deny @('shell', 'input', 'tap', '1', '2') 'touch input' @{} 'read or stopped'
  Adb deny @('shell', 'run-as', $pkg, 'mkdir', '-p', 'files/SQLite') 'write its data' @{} 'read or stopped'
  Adb deny @('shell', 'run-as', $pkg, 'cat', 'files/other.txt') 'read other files'
  Adb allow @('shell', 'am', 'force-stop', $pkg) 'stop it'
  Adb allow @('shell', 'run-as', $pkg, 'sha256sum', 'files/SQLite/pte-atomic.db-wal') 'hash its database'

  '== adoption stops on anything but the recorded build =='
  Adopt 3 'another APK' @{ apksha = "0;$('1' * 64)  /data/app/x/base.apk" } 'installed sha256'
  Adopt 3 'the original release APK' @{ apksha = "0;$origSha  /data/app/x/base.apk" } 'installed sha256'
  Adopt 3 'another version code' @{ pkgdump = $dump.Replace('versionCode=1 ', 'versionCode=2 ') } 'installed versionCode'
  Adopt 3 'another version name' @{ pkgdump = $dump.Replace('versionName=0.1.0', 'versionName=0.1.1') } 'installed versionName'
  Adopt 3 'another signing certificate' @{ pkgdump = $dump.Replace('[51ed3f60]', '[deadbeef]') } 'installed signerCertHashCode'
  Adopt 3 'two signing certificates' @{ pkgdump = $dump.Replace('[51ed3f60]', '[51ed3f60, deadbeef]') } 'signing certificate not found'
  Adopt 3 'certificate history' @{ pkgdump = $dump.Replace('past signatures:[]', 'past signatures:[deadbeef]') } 'signing certificate not found'
  Adopt 3 'another package in the answer' @{ pkgdump = $dump.Replace("[$pkg]", '[com.lodnarb.app]') } 'installed package'
  Adopt 3 'similarly named package only' @{ pkg = "0;package:$pkg.other" } 'is not installed'
  Adopt 3 'split APKs' @{ apkpath = '0;package:/data/app/a/base.apk|package:/data/app/a/split.apk' } 'not a single APK'
  Adopt 3 'version query fails' @{ pkgdump = 'fail' } 'S1QUERY'
  Adopt 3 'APK hash query fails' @{ apksha = 'fail' } 'S1QUERY'

  '== adoption stops if the data cannot be preserved =='
  Adopt 3 'data not readable (release build)' @{ datals = '1;run-as: package not debuggable' } 'cannot list the harness data'
  Adopt 3 'unknown data file' @{ datals = '0;pte-atomic.db|notes.txt' } 'unknown files'
  Adopt 3 'copy differs from the phone' @{ datasha = "0;$('2' * 64)  files/SQLite/pte-atomic.db" } 'differs from the file on the phone'
  Report ($null -eq (Read-S1State $sid).installedHarness) 'no failed attempt left an adoption record' ''
  Adb deny @('install', '-r', $rel) 'install after failed adoptions' @{} 'has not verified it'

  '== the recorded S1 build with its data preserved =='
  Adopt 0 'recorded build' @{} 'data files preserved'
  $st = Read-S1State $sid; $copy = Join-Path $h "$($st.installedHarness.folder)\pte-atomic.db"
  Report ((Get-S1Sha $copy) -eq $dbSha) 'preserved copy equals the phone file' ''
  Adopt 0 'data check: unchanged' @{} 'equals the preserved copy' @('-Check')
  Adopt 3 'data check: changed' @{ datasha = "0;$('3' * 64)  files/SQLite/pte-atomic.db" } 'differs from the preserved' @('-Check')
  Adb allow @('install', '-r', $rel) 'corrected release, in place'
  Adb allow @('install', '-r', $dbg) 'approved debug, in place'

  '== still refused after adoption =='
  Adb deny @('install', $rel) 'without -r' @{} 'in-place'
  Adb deny @('install', '-r', '-d', $rel) 'extra option'
  Adb deny @('install', '-r', $orig) 'original release APK'
  Adb deny @('uninstall', $pkg) 'uninstall'
  Adb deny @('shell', 'pm', 'uninstall', $pkg) 'uninstall through pm'
  Adb deny @('shell', 'pm', 'clear', $pkg) 'clear data'
  Adb deny @('install', '-r', $rel) 'installed build changed since' @{ apksha = "0;$('1' * 64)  /data/app/x/base.apk" } 'may not be replaced'
  Adb deny @('install', '-r', $rel) 'certificate changed since' @{ pkgdump = $dump.Replace('51ed3f60', 'deadbeef') } 'may not be replaced'
  Adb deny @('install', '-r', $rel) 'data changed since' @{ datasha = "0;$('3' * 64)  files/SQLite/pte-atomic.db" } 'data changed'
  Adb query-fail @('install', '-r', $rel) 'identity query fails' @{ pkgdump = 'fail' }
  Adb query-fail @('install', '-r', $rel) 'harness gone' @{ pkg = '0;' }
  Set-Content -LiteralPath $copy 'x'
  Adb deny @('install', '-r', $rel) 'preserved copy damaged' @{} 'missing or changed'
  Copy-Item $db $copy -Force

  '== the rule itself =='
  $reg = Read-S1Registry; $id = [ordered]@{ package = $pkg; sha256 = $S1Sha; versionCode = '1'; versionName = '0.1.0'; signerCertHashCode = '51ed3f60' }
  $relSha = Get-S1Sha $rel; $cur = $reg.current
  function Why([scriptblock]$change, [string]$build = $cur, [string]$sha = $relSha) { $r = Read-S1Registry; $i = [ordered]@{}; foreach ($k in $id.Keys) { $i[$k] = $id[$k] }; & $change $r $i; (Get-S1ReplacementProblems $r $i $build $sha) -join '; ' }
  function Rule([string]$label, [string]$got, [string]$want) { Report ($(if ($want) { $got -match $want } else { -not $got })) $label $got }
  Rule 'applies to the recorded build' (Why {}) ''
  Rule 'not to another package' (Why { param($r, $i) $i.package = 'com.lodnarb.app' }) 'installed package'
  Rule 'not to another package even if the rule is edited' (Why { param($r, $i) $i.package = $r.installedReplacement.installed.package = 'com.lodnarb.app' }) 'names another package'
  Rule 'not to an unknown build even if the rule is edited' (Why { param($r, $i) $i.sha256 = $r.installedReplacement.installed.sha256 = '1' * 64 }) 'does not match a known build'
  Rule 'not without owner authorization' (Why { param($r) $r.installedReplacement.Remove('authorization') }) 'no owner authorization'
  Rule 'not without the rule' (Why { param($r) $r.Remove('installedReplacement') }) 'no replacement rule'
  Rule 'not to install the original release' (Why {} $cur $origSha) 'not a target'
  Rule 'not to install a historical build' (Why {} 's1-2bbc4a321097' $S1Sha) 'not a target'
  Rule 'not to install an unknown build' (Why {} 'fresh' ('4' * 64)) 'not a target'

  '== the real rule: release build, data copy waived by the owner =='
  Remove-Item Env:PTE_S1_REGISTRY_TEST
  Set-Fixture { param($s) $s.installedHarness = $null }
  $followSha = '980988a4623ac64366b227feaacd375c743f0308e8b198a30a2d9f0850e643c7'
  $on = @{ apksha = "0;$followSha  /data/app/x/base.apk"; datals = '1;run-as: package not debuggable' }
  Adb deny @('install', '-r', $rel) 'install, not adopted' $on 'has not verified it'
  Adopt 3 'the S1 debug build is no longer covered' @{} 'installed sha256'
  Adopt 0 'follow-up release build, data not readable' $on 'waived by the owner'
  Adb allow @('install', '-r', $rel) 'new release, in place' $on
  Adb deny @('install', $rel) 'without -r' $on 'in-place'
  Adb deny @('shell', 'pm', 'clear', $pkg) 'clear data' $on
  Adb deny @('install', '-r', $rel) 'installed build changed since' @{ apksha = "0;$('1' * 64)  /data/app/x/base.apk" } 'may not be replaced'
  function Waived([scriptblock]$change, [string]$sha = $followSha) { $r = Read-S1Registry; & $change $r.installedReplacement; Test-S1DataCopyWaived $r $sha }
  Report (Waived {}) 'waiver applies to the recorded release build' ''
  Report (-not (Waived {} $S1Sha)) 'waiver not for another build' ''
  Report (-not (Waived { param($r) $r.dataCopyWaiver.by = 'agent' })) 'waiver not without the owner' ''
  Report (-not (Waived { param($r) $r.installed.variant = 'debug' })) 'waiver not for a debug build' ''
  $env:PTE_S1_REGISTRY_TEST = $regCopy
  Adb deny @('install', '-r', $rel) 'waiver withdrawn' @{} 'has not waived'

  '== after the replacement: ordinary session rules =='
  Set-Fixture { param($s) $s.flags.harnessInstalledBySession = $true }
  Adb allow @('install', '-r', $dbg) 'switch to the debug APK' @{ apksha = "0;$relSha  /data/app/x/base.apk" }
  Adb deny @('install', '-r', $dbg) 'someone else replaced it meanwhile' @{ apksha = "0;$('1' * 64)  /data/app/x/base.apk" } 'no longer a build of this session'
  Set-Fixture { param($s) $s.flags.recoveryCopyVerified = $true; $s.flags.harnessHasOnlySessionData = $true }
  Adb deny @('shell', 'pm', 'clear', $pkg) 'clear data that predates the session' @{ sandbox = '0;files/SQLite/pte-transfer.db' } 'separate authorization'
} finally {
  Remove-Item Env:PTE_ADB_SAFE_POLICY_TEST, Env:PTE_S1_ROOT, Env:PTE_S1_REGISTRY_TEST -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $root -Recurse -Force
  if ($sid -match '^s1-\d{8}T\d{4}Z-[0-9a-f]{4}$' -and (Test-Path -LiteralPath $sessArt)) { Remove-Item -LiteralPath $sessArt -Recurse -Force }
}
"{0} cases, {1} failures" -f $count, $fail
exit [int]($fail -gt 0)
