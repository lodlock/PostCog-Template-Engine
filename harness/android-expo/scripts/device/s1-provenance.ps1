# Repository and build provenance for device sessions. Dot-source only (s1-lib.ps1 does).
#
# Replaces the Stage 3 branch check. Four separate questions, none of which stands in for another:
#   1. Is this the canonical checkout?   main, not a linked worktree, same root commit.
#   2. Is this APK approved?             an owner-authorized entry in the committed approved-builds.json.
#   3. Is it the recorded APK?           SHA-256, size, .sha256 file and the verification report that
#                                        names its build commit.
#   4. Does the source still match it?   the files that go into an APK, compared with the build commit.
# The build commit being an ancestor of HEAD is required, but proves only that the history is
# intact, not that newer source matches the APK; question 4 answers that. Documentation commits
# change none of those files, so they do not invalidate an APK.

$S1RegistryPath = Join-Path $PSScriptRoot 'approved-builds.json'

# The self-tests may read a changed copy of the registry; outside policy-test mode the variable is ignored.
function Read-S1Registry([string]$Path = $(if ((Test-S1PolicyMode) -and $env:PTE_S1_REGISTRY_TEST) { $env:PTE_S1_REGISTRY_TEST } else { $S1RegistryPath })) {
  $r = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json -AsHashtable
  if ($r.format -ne 'pte.approved-builds' -or $r.formatVersion -ne 1) { throw "PROVENANCE: unknown registry format in $Path" }
  $r
}
function Get-S1Sha([string]$File) { (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLower() }

function Assert-S1Repository([string]$Root, $Registry) {
  $top = (git -C $Root rev-parse --path-format=absolute --show-toplevel 2>$null)
  if ($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($top) -ne [IO.Path]::GetFullPath($Root)) { throw "PROVENANCE: $Root is not the root of a Git checkout" }
  $gd = (git -C $Root rev-parse --path-format=absolute --git-dir).Trim(); $cd = (git -C $Root rev-parse --path-format=absolute --git-common-dir).Trim()
  if ($gd -ne $cd) { throw 'PROVENANCE: this is a linked worktree; device sessions run from the canonical main checkout' }
  $branch = (git -C $Root rev-parse --abbrev-ref HEAD).Trim()
  if ($branch -ne $Registry.repository.branch) { throw "PROVENANCE: wrong branch '$branch', expected '$($Registry.repository.branch)'" }
  $head = (git -C $Root rev-parse HEAD).Trim()
  git -C $Root merge-base --is-ancestor $Registry.repository.rootCommit $head 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'PROVENANCE: not the PTE repository (recorded root commit is not in its history)' }
  @{ head = $head; branch = $branch }
}

# An uncommitted edit of the registry cannot authorize anything.
function Assert-S1RegistryCommitted([string]$Root, [string]$Path = $S1RegistryPath) {
  git -C $Root ls-files --error-unmatch -- $Path 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'PROVENANCE: approved-builds.json is not tracked by Git' }
  git -C $Root diff --quiet HEAD -- $Path
  if ($LASTEXITCODE -ne 0) { throw 'PROVENANCE: approved-builds.json has uncommitted changes' }
}

function Test-S1Authorized($Entry) { [bool]($Entry.authorization -and $Entry.authorization.by -eq 'owner' -and $Entry.authorization.date) }

# Files that go into an APK and differ from its build commit: committed, uncommitted or untracked.
function Get-S1SourceDrift([string]$Root, $Registry, [string]$BuildCommit) {
  $spec = @($Registry.apkInputs)
  $a = @(git -C $Root diff --name-only $BuildCommit -- @spec); if ($LASTEXITCODE -ne 0) { throw 'PROVENANCE: git diff failed' }
  $b = @(git -C $Root ls-files --others --exclude-standard -- @spec); if ($LASTEXITCODE -ne 0) { throw 'PROVENANCE: git ls-files failed' }
  @($a + $b | Where-Object { $_ } | Sort-Object -Unique)
}

# Returns the approved APKs of one registry entry, each fully verified. Throws on any mismatch.
function Resolve-S1Build([string]$Root, [string]$Harness, $Registry, [string]$BuildId, [string]$Head) {
  if (-not $BuildId) { $BuildId = $Registry.current }
  $b = @($Registry.builds | Where-Object { $_.id -eq $BuildId })
  if ($b.Count -ne 1) { throw "PROVENANCE: build '$BuildId' is not in approved-builds.json; a new build needs the owner's authorization" }
  $b = $b[0]
  if ($b.status -ne 'approved') { throw "PROVENANCE: build '$BuildId' has status '$($b.status)', not approved" }
  if ($b.buildCommit -notmatch '^[0-9a-f]{64}$') { throw "PROVENANCE: build '$BuildId' has no full build commit" }
  # The history was cleaned of private files on 2026-12-23, which changed commit ids. buildCommit is the id at build time,
  # as the reports and APK names record it; historyCommit is the same commit now.
  $commit = if ($b.historyCommit) { $b.historyCommit } else { $b.buildCommit }
  if ($commit -notmatch '^[0-9a-f]{64}$') { throw "PROVENANCE: build '$BuildId' has no full history commit" }
  git -C $Root cat-file -e "$commit^{commit}" 2>$null
  if ($LASTEXITCODE -ne 0) { throw "PROVENANCE: build commit $commit does not exist here" }
  git -C $Root merge-base --is-ancestor $commit $Head
  if ($LASTEXITCODE -ne 0) { throw "PROVENANCE: build commit $commit is not in the history of HEAD" }

  if (-not $b.provenanceReport) { throw "PROVENANCE: build '$BuildId' has no verification report" }
  $rf = Join-Path $Harness $b.provenanceReport.file
  if (-not (Test-Path -LiteralPath $rf) -or (Get-S1Sha $rf) -ne $b.provenanceReport.sha256) { throw "PROVENANCE: verification report $($b.provenanceReport.file) is missing or changed" }
  $rep = Get-Content -LiteralPath $rf -Raw | ConvertFrom-Json -AsHashtable
  if ($rep.provenance.sourceCommit -ne $b.buildCommit) { throw "PROVENANCE: the report records build commit $($rep.provenance.sourceCommit), the registry $($b.buildCommit)" }
  if ($rep.provenance.workingTreeDirty -ne $false) { throw 'PROVENANCE: the APK was built from a tree with uncommitted changes' }
  if ($rep.provenance.packedFromCommit -ne $b.packedFromCommit) { throw 'PROVENANCE: packed PTE commit differs from the report' }
  if (@($rep.problems).Count) { throw 'PROVENANCE: the verification report lists problems' }

  $apks = [ordered]@{}
  foreach ($v in 'release', 'debug') {
    $e = $b.apks[$v]
    if (-not $e -or $e.approved -ne $true) { continue }
    if (-not (Test-S1Authorized $e)) { throw "PROVENANCE: the $v APK of build '$BuildId' has no owner authorization" }
    if ($e.javascript -ne $(if ($v -eq 'release') { 'embedded' } else { 'metro' })) { throw "PROVENANCE: the registry does not say where the $v APK gets its JavaScript" }
    if ($v -eq 'release' -and $rep.apks.release.bundleSha256 -ne $e.bundleSha256) { throw 'PROVENANCE: the report records another embedded JavaScript bundle' }
    $f = Join-Path $Harness $e.file
    if (-not (Test-Path -LiteralPath $f)) { throw "PROVENANCE: $v APK is missing: $($e.file)" }
    $h = Get-S1Sha $f; $len = (Get-Item -LiteralPath $f).Length
    $side = ((Get-Content -LiteralPath "$f.sha256" -Raw).Trim() -split '\s+')[0].ToLower()
    if ($h -ne $e.sha256 -or $side -ne $e.sha256 -or $len -ne $e.size) { throw "PROVENANCE: $v APK mismatch: sha256 $h (.sha256 file $side), size $len" }
    if ($rep.apks[$v].sha256 -ne $h) { throw "PROVENANCE: the report records another $v APK ($($rep.apks[$v].sha256))" }
    $apks[$v] = [ordered]@{ variant = $v; file = $e.file; sha256 = $h; size = $len; javascript = $e.javascript; scope = $e.authorization.scope; verifiedAt = (Get-Date).ToUniversalTime().ToString('o') }
  }
  if (-not $apks.Count) { throw "PROVENANCE: build '$BuildId' has no approved APK" }
  @{ id = $b.id; buildCommit = $b.buildCommit; historyCommit = $commit; apks = $apks; drift = @(Get-S1SourceDrift $Root $Registry $commit) }
}

# Second check at install time, independent of the session's own state file.
function Test-S1ApkApproved($Registry, [string]$BuildId, [string]$Sha) {
  $b = @($Registry.builds | Where-Object { $BuildId -and $_.id -eq $BuildId -and $_.status -eq 'approved' })
  $b.Count -eq 1 -and @($b[0].apks.Values | Where-Object { $_.approved -eq $true -and (Test-S1Authorized $_) -and $_.sha256 -eq $Sha }).Count -eq 1
}

# The packed PTE archives in the vendor folder must be exactly the ones the approved build used.
function Assert-S1PackedArchives([string]$Harness, $Registry, [string]$BuildId) {
  $want = @($Registry.builds | Where-Object { $_.id -eq $BuildId })[0].packedArchives
  $man = Get-Content -LiteralPath (Join-Path $Harness 'vendor\pte\manifest.json') -Raw | ConvertFrom-Json -AsHashtable
  if (-not $want -or @($man.packages).Count -ne $want.Count) { throw 'PROVENANCE: the vendor manifest does not list the approved PTE packages' }
  foreach ($p in $man.packages) {
    if ($want[$p.file] -ne $p.sha256) { throw "PROVENANCE: $($p.file) is not a PTE archive of build $BuildId" }
    $f = Join-Path $Harness "vendor\pte\$($p.file)"
    if (-not (Test-Path -LiteralPath $f) -or (Get-S1Sha $f) -ne $p.sha256) { throw "PROVENANCE: archive $($p.file) is missing or changed" }
  }
}

# Narrow exception to "never replace a harness this session did not install". Returns the reasons
# why it does NOT apply; an empty list means it applies. $Identity comes from Get-S1InstalledIdentity.
function Get-S1ReplacementProblems($Registry, $Identity, [string]$TargetBuild, [string]$TargetSha) {
  $r = $Registry.installedReplacement
  if (-not $r) { return @('no replacement rule in approved-builds.json') }
  $why = @()
  if (-not (Test-S1Authorized $r)) { $why += 'the replacement rule has no owner authorization' }
  if ($r.installed.package -ne 'com.postcog.pte.harness') { $why += 'the rule names another package' }
  $src = @($Registry.builds | Where-Object { $_.id -eq $r.installed.build })
  if ($src.Count -ne 1 -or $src[0].apks[$r.installed.variant].sha256 -ne $r.installed.sha256) { $why += 'the rule does not match a known build' }
  foreach ($k in 'package', 'sha256', 'versionCode', 'versionName', 'signerCertHashCode') {
    if (-not $r.installed[$k] -or "$($Identity[$k])" -cne "$($r.installed[$k])") { $why += "installed $k is '$($Identity[$k])', expected '$($r.installed[$k])'" }
  }
  $t = @($Registry.builds | Where-Object { $_.id -eq $TargetBuild })
  $okTarget = $TargetBuild -eq $r.target.build -and $t.Count -eq 1 -and @($r.target.variants | Where-Object { $t[0].apks[$_].sha256 -eq $TargetSha }).Count -eq 1
  if (-not $okTarget -or -not (Test-S1ApkApproved $Registry $TargetBuild $TargetSha)) { $why += "the new APK $TargetSha is not a target of the rule" }
  $why
}

# The owner may waive the data copy, only for one exact installed release build (its data cannot be read).
function Test-S1DataCopyWaived($Registry, [string]$InstalledSha) {
  $r = $Registry.installedReplacement; $w = $r.dataCopyWaiver
  [bool]($w -and $w.by -eq 'owner' -and $w.date -and $InstalledSha -and $r.installed.variant -eq 'release' -and $w.installedSha256 -ceq $InstalledSha -and $r.installed.sha256 -ceq $InstalledSha)
}

# Finished sessions are evidence. Nothing may write to their journal or local folder again.
function Test-S1SessionClosed([string]$Session) { @((Read-S1Registry).closedSessions) -contains $Session }
function Assert-S1SessionOpen([string]$Session) {
  if (Test-S1SessionClosed $Session) { throw "S1CLOSED: session $Session is finished evidence and cannot be changed; start a new one with s1-session.ps1 init" }
}
