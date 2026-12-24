# Proves which JavaScript the debug configuration runs. The approved debug APK holds none of the PTE or
# harness code and is byte-identical to the S1 debug APK, so its hash says nothing about the fixes.
#
#   pwsh -NoProfile -File scripts/verify-debug-js.ps1 [-Quick]
#
#   1. source: every file that goes into the build equals the approved build commit;
#   2. packages: the PTE archives are the ones recorded for that build, and node_modules holds exactly them;
#   3. resolution: Metro's settings admit only the harness and its node_modules;
#   4. (not with -Quick) a development bundle is made with the harness's Metro configuration, without a server or
#      device, and every module's source text is compared with the commit and the installed packages.
# s1-session.ps1 metro-start runs 1 to 3 every time and refuses to start Metro if one fails.
param([switch]$Quick)
. (Join-Path $PSScriptRoot 'device\s1-lib.ps1')
$reg = Read-S1Registry
$repo = Assert-S1Repository $S1Worktree $reg
$b = Resolve-S1Build $S1Worktree $S1Harness $reg '' $repo.head
if (-not $b.apks.Contains('debug')) { throw 'PROVENANCE: the current build has no approved debug APK' }
if ($b.drift.Count) { throw "PROVENANCE: Metro would serve source that differs from build $($b.id): $($b.drift -join ', ')" }
"ok   source equals $($b.buildCommit)"
Assert-S1PackedArchives $S1Harness $reg $b.id
"ok   PTE archives are those of build $($b.id)"
$pte = Join-Path $PSScriptRoot 'pte.ps1'
function Invoke-Node([string]$what) {
  $o = & pwsh -NoProfile -File $pte node @args 2>&1
  if ($LASTEXITCODE -ne 0) { $o | Select-Object -Last 20; throw "PROVENANCE: $what failed" }
  "ok   $what"
}
Invoke-Node 'installed packages equal the archives' scripts/verify-packed-install.cjs
Invoke-Node 'Metro resolves only the harness and its node_modules' scripts/verify-metro-config.cjs
if (-not $Quick) {
  $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd\tHHmmss\z')
  Invoke-Node 'development bundle: module graph' scripts/verify-bundle.cjs --dev --report "debug-js-graph-$stamp"
  Invoke-Node 'development bundle: source text equals commit and packages' scripts/verify-js-sources.cjs --map .tmp/bundle-dev/index.android.bundle.map --commit $b.historyCommit --report "debug-js-sources-$stamp"
}
"PTE_DEBUG_JS ok: $($b.buildCommit)$(if ($Quick) { ' (quick)' })"
