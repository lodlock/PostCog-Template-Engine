# Offline tests for s1-provenance.ps1 (repository, build approval, APK and source checks). Uses a
# throwaway Git repository with fake APKs under <h>/.tmp, removed afterwards, then checks the real
# approved build read-only. No device, no adb.
#   pwsh -NoProfile -File scripts/device/test-s1-provenance.ps1
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$root = Join-Path $S1Harness ".tmp\provenance-test-$([Guid]::NewGuid().ToString('N').Substring(0,6))"
$repo = Join-Path $root 'repo'; $har = Join-Path $repo 'h'
$script:fail = 0; $script:count = 0
function Check([string]$label, [string]$want, [scriptblock]$run) {
  $script:count++
  $got = try { & $run | Out-Null; 'ok' } catch { $_.Exception.Message }
  $ok = if ($want -eq 'ok') { $got -eq 'ok' } else { $got -match $want }
  if (-not $ok) { $script:fail++ }
  "{0} {1}{2}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $label, $(if (-not $ok) { "  -> $got" })
}
function G { git -C $repo -c user.name=test -c user.email=test@invalid -c commit.gpgsign=false -c core.autocrlf=false -c core.hooksPath=/dev/null @args 2>$null }
function New-Commit([string]$file, [string]$text) {
  $p = Join-Path $repo $file; New-Item -ItemType Directory -Force (Split-Path $p) | Out-Null
  Set-Content -LiteralPath $p -Value $text; G add -A | Out-Null; G commit -q -m $file | Out-Null; (G rev-parse HEAD).Trim()
}
function Copy-Registry { $reg | ConvertTo-Json -Depth 10 | ConvertFrom-Json -AsHashtable }
function Resolve($r, [string]$id) { Resolve-S1Build $repo $har $r $id (G rev-parse HEAD).Trim() }
function Assert-Drift($r, [int]$n) { $d = @((Resolve $r).drift); if ($d.Count -ne $n) { throw "drift: $($d -join ', ')" } }

try {
  New-Item -ItemType Directory -Force $repo, (Join-Path $har 'art') | Out-Null
  git init -q -b main --object-format=sha256 $repo
  $first = New-Commit '.gitignore' 'h/art/'
  $build = New-Commit 'src/a.ts' 'one'
  $apk = Join-Path $har 'art\r.apk'; Set-Content $apk 'corrected'; $sha = Get-S1Sha $apk; "$sha  r.apk" | Set-Content "$apk.sha256"
  $dapk = Join-Path $har 'art\d.apk'; Set-Content $dapk 'debug'; $dsha = Get-S1Sha $dapk; "$dsha  d.apk" | Set-Content "$dapk.sha256"
  $auth = @{ by = 'owner'; date = '2026-01-01'; scope = 's' }
  $old = Join-Path $har 'art\o.apk'; Set-Content $old 'original'; $oldSha = Get-S1Sha $old
  $report = Join-Path $har 'art\report.json'
  function Write-Report([string]$commit, [bool]$dirty = $false) {
    @{ provenance = @{ sourceCommit = $commit; workingTreeDirty = $dirty; packedFromCommit = 'p' }; apks = @{ release = @{ sha256 = $sha; bundleSha256 = 'js' }; debug = @{ sha256 = $dsha } }; problems = @() } | ConvertTo-Json -Depth 5 | Set-Content $report
    Get-S1Sha $report
  }
  $reg = @{
    repository = @{ branch = 'main'; rootCommit = $first }; current = 'new'; apkInputs = @('src'); closedSessions = @()
    builds = @(
      @{ id = 'new'; status = 'approved'; buildCommit = $build; packedFromCommit = 'p'
        provenanceReport = @{ file = 'art/report.json'; sha256 = (Write-Report $build) }
        apks = @{ release = @{ approved = $true; authorization = $auth; javascript = 'embedded'; bundleSha256 = 'js'; file = 'art/r.apk'; sha256 = $sha; size = (Get-Item $apk).Length }; debug = @{ approved = $false; javascript = 'metro'; file = 'art/d.apk'; sha256 = $dsha; size = (Get-Item $dapk).Length } } }
      @{ id = 'old'; status = 'historical'; buildCommit = $build; apks = @{ release = @{ approved = $false; file = 'art/o.apk'; sha256 = $oldSha; size = 1 } } }
    )
  }

  '== repository =='
  Check 'canonical main checkout' 'ok' { Assert-S1Repository $repo $reg }
  Check 'subfolder is not the root' 'not the root' { Assert-S1Repository $har $reg }
  Check 'another repository' 'not the PTE repository' { $r = Copy-Registry; $r.repository.rootCommit = 'a' * 64; Assert-S1Repository $repo $r }
  G checkout -q -b other | Out-Null
  Check 'another branch' "wrong branch 'other'" { Assert-S1Repository $repo $reg }
  G checkout -q main | Out-Null; $wt = Join-Path $root 'wt'; G worktree add -q --detach $wt | Out-Null
  Check 'linked worktree' 'linked worktree' { Assert-S1Repository $wt $reg }

  '== approval and APK =='
  Check 'approved build resolves' 'ok' { $b = Resolve $reg; if (@($b.apks.Keys) -join ',' -ne 'release') { throw "apks $($b.apks.Keys)" }; if ($b.drift.Count) { throw 'drift' } }
  Check 'historical build' 'not approved' { Resolve $reg 'old' }
  Check 'unlisted new build' "owner's authorization" { Resolve $reg 'fresh' }
  Check 'approved without authorization' 'no owner authorization' { $r = Copy-Registry; $r.builds[0].apks.release.Remove('authorization'); Resolve $r }
  Check 'debug approved separately' 'ok' { $r = Copy-Registry; $r.builds[0].apks.debug.approved = $true; $r.builds[0].apks.debug.authorization = $auth; $b = Resolve $r; if (@($b.apks.Keys) -join ',' -ne 'release,debug' -or $b.apks.debug.javascript -ne 'metro' -or $b.apks.release.javascript -ne 'embedded') { throw 'configurations' } }
  Check 'debug approved without its own authorization' 'debug APK .* no owner authorization' { $r = Copy-Registry; $r.builds[0].apks.debug.approved = $true; Resolve $r }
  Check 'debug claiming embedded JavaScript' 'where the debug APK gets' { $r = Copy-Registry; $r.builds[0].apks.debug.approved = $true; $r.builds[0].apks.debug.authorization = $auth; $r.builds[0].apks.debug.javascript = 'embedded'; Resolve $r }
  Check 'another embedded bundle' 'another embedded JavaScript' { $r = Copy-Registry; $r.builds[0].apks.release.bundleSha256 = 'x'; Resolve $r }
  Check 'no approved APK in the build' 'no approved APK' { $r = Copy-Registry; $r.builds[0].apks.release.approved = $false; Resolve $r }
  Check 'unknown build commit' 'does not exist' { $r = Copy-Registry; $r.builds[0].buildCommit = 'b' * 64; Resolve $r }
  Check 'cleaned history: the new id of the build commit is used' 'ok' { $r = Copy-Registry; $r.builds[0].historyCommit = $r.builds[0].buildCommit; $x = Resolve $r; if ($x.drift.Count) { throw 'drift' } }
  Check 'cleaned history: unknown new id' 'does not exist' { $r = Copy-Registry; $r.builds[0].historyCommit = 'b' * 64; Resolve $r }
  Check 'report names another build commit' 'report records build commit' { $r = Copy-Registry; $r.builds[0].buildCommit = $first; Resolve $r }
  Check 'report changed' 'missing or changed' { $r = Copy-Registry; $r.builds[0].provenanceReport.sha256 = 'c' * 64; Resolve $r }
  Check 'built from a dirty tree' 'uncommitted changes' { $r = Copy-Registry; $r.builds[0].provenanceReport.sha256 = Write-Report $build $true; Resolve $r }
  Write-Report $build | Out-Null
  Set-Content $apk 'original'
  Check 'original APK under the corrected name' 'APK mismatch' { Resolve $reg }
  Set-Content $apk 'corrected'
  Check 'install check: approved hash' 'ok' { if (-not (Test-S1ApkApproved $reg 'new' $sha)) { throw 'refused' } }
  Check 'install check: original, no build, unapproved variant' 'ok' { if ((Test-S1ApkApproved $reg 'new' $oldSha) -or (Test-S1ApkApproved $reg 'old' $oldSha) -or (Test-S1ApkApproved $reg '' $sha) -or (Test-S1ApkApproved $reg 'new' $dsha)) { throw 'accepted' } }

  '== source comparison =='
  New-Commit 'docs/x.md' 'text' | Out-Null
  Check 'documentation commit: no drift' 'ok' { Assert-Drift $reg 0 }
  Set-Content (Join-Path $repo 'src\new.ts') 'x'
  Check 'untracked source file: drift' 'ok' { Assert-Drift $reg 1 }
  Remove-Item (Join-Path $repo 'src\new.ts'); Set-Content (Join-Path $repo 'src\a.ts') 'two'
  Check 'uncommitted source change: drift' 'ok' { Assert-Drift $reg 1 }
  G commit -q -am change | Out-Null
  Check 'newer source, build commit still an ancestor: drift' 'ok' { Assert-Drift $reg 1 }

  '== registry must be committed =='
  $rf = Join-Path $repo 'reg.json'; Set-Content $rf '{}'
  Check 'untracked registry' 'not tracked' { Assert-S1RegistryCommitted $repo $rf }
  New-Commit 'reg.json' '{}' | Out-Null
  Check 'committed registry' 'ok' { Assert-S1RegistryCommitted $repo $rf }
  Set-Content $rf '{"x":1}'
  Check 'edited registry' 'uncommitted changes' { Assert-S1RegistryCommitted $repo $rf }

  '== the real repository and build (read-only) =='
  $real = Read-S1Registry
  Check 'canonical checkout' 'ok' { $script:rr = Assert-S1Repository $S1Worktree $real }
  Check 'approved build verifies' 'ok' { $script:rb = Resolve-S1Build $S1Worktree $S1Harness $real '' (git -C $S1Worktree rev-parse HEAD).Trim() }
  Check 'release configuration: corrected APK, embedded JavaScript' 'ok' { if ($rb.apks.release.sha256 -ne 'a044fb715fb558d2f60e4cb1a1f8262b694ca32e63eceb3026eca5254d87fe95' -or $rb.apks.release.javascript -ne 'embedded') { throw 'wrong' } }
  Check 'debug configuration: approved APK, JavaScript from Metro' 'ok' { if ($rb.apks.debug.sha256 -ne 'a209c85539442b40fcf0886d9ff84f588025c4d4a544f169162098ddb46623b7' -or $rb.apks.debug.javascript -ne 'metro' -or $rb.apks.Count -ne 2) { throw 'wrong' } }
  Check 'original release is not approved under any build' 'ok' { foreach ($b in $real.builds) { if (Test-S1ApkApproved $real $b.id '3e8b1d10eb4bea076a312a03185ea5a4197be60067af4f999e9e9f88fd247dd8') { throw $b.id } } }
  Check 'PTE archives are those of the build' 'ok' { Assert-S1PackedArchives $S1Harness $real $real.current }
  Check 'a different archive hash is refused' 'not a PTE archive' { $r = Read-S1Registry; $k = @($r.builds[0].packedArchives.Keys)[0]; $r.builds[0].packedArchives[$k] = 'd' * 64; Assert-S1PackedArchives $S1Harness $r $r.current }
  Check 'follow-up checklist: every item and every blocked or failed S1 test is still listed' 'ok' {
    $src = Get-Content (Join-Path $PSScriptRoot 's1-session.ps1') -Raw
    $have = @([regex]::Matches($src, '(?m)^  ([A-Z]{1,2}\d{1,2}) = ''') | ForEach-Object { $_.Groups[1].Value })
    $md = Get-Content (Join-Path $S1Worktree '.local\docs\stage3\s1\S1_REMEDIATION_REPORT.md') -Raw
    $rows = [regex]::Match($md, '(?s)## Physical checklist(.*?)\n## ').Groups[1].Value
    $need = @([regex]::Matches($rows, '(?m)^\| ([^|]+) \|') | ForEach-Object { $_.Groups[1].Value -split ', ' } | Where-Object { $_ -notin 'Test', '---' } | ForEach-Object { switch ($_) { 'Keyboard' { 'R2' } 'Layout' { 'R1' } default { $_ } } })
    $old = Get-Content (Join-Path $S1Worktree ".local\docs\stage3\s1\sessions\$($real.closedSessions[0])\state.json") -Raw | ConvertFrom-Json -AsHashtable
    $blocked = @($old.tests.GetEnumerator() | Where-Object { $_.Value.status -in 'blocked', 'failed', 'fail' } | ForEach-Object Key)
    $lost = @(@($need) + $blocked + @(1..9 | ForEach-Object { "P0$_" }) | Where-Object { $_ -notin $have })
    if ($need.Count -lt 17 -or $blocked.Count -ne 16 -or $lost.Count) { throw "checklist $($need.Count), blocked $($blocked.Count), missing: $($lost -join ', ')" }
  }
  Check 'source at this checkout matches the build commit' 'ok' { if ($rb.drift.Count) { throw ($rb.drift -join ', ') } }
  Check 'original S1 build is refused' 'not approved' { Resolve-S1Build $S1Worktree $S1Harness $real 's1-2bbc4a321097' (git -C $S1Worktree rev-parse HEAD).Trim() }
} finally {
  if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
"{0} cases, {1} failures" -f $count, $fail
exit [int]($fail -gt 0)
