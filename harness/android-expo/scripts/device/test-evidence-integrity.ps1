# Offline test: evidence survives Git unchanged, and the recorded evidence is intact.
#   pwsh -NoProfile -File scripts/device/test-evidence-integrity.ps1
#
#   1. New session evidence, written with every kind of line ending, is committed in a throwaway
#      repository with this repository's .gitattributes and checked out again under each core.autocrlf
#      setting. The bytes must not change. Without .gitattributes they must change (control).
#   2. The first S1 session is still exactly what was committed, and its 11 converted text files still have
#      their byte-exact originals.
#   3. Every file in preserved-artifacts.sha256 has its recorded size and SHA-256.
$ErrorActionPreference = 'Stop'
$h = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$repo = (Resolve-Path (Join-Path $h '..\..')).Path
$root = Join-Path $h ".tmp\evidence-test-$([Guid]::NewGuid().ToString('N').Substring(0,6))"
$fail = 0; $count = 0
function Report([bool]$ok, [string]$label, [string]$detail) { $script:count++; if (-not $ok) { $script:fail++ }; "{0} {1}{2}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $label, $(if (-not $ok) { "  -> $detail" }) }
function Sha([string]$f) { (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLower() }
$new = 'docs/stage3/s1/sessions/s1-20270101T0000Z-ffff'
$u = [Text.Encoding]::UTF8
$samples = [ordered]@{
  "$new/state.json" = $u.GetBytes("{`r`n  `"a`": 1`r`n}`r`n")
  "$new/operations.jsonl" = $u.GetBytes("{`"a`":1}`n{`"b`":2}`n")
  "$new/journal.md" = $u.GetBytes("mixed`r`nlines`nand`rlone CR")
  "$new/evidence/logcat.txt" = $u.GetBytes("no newline at the end`r`nlast")
  "$new/evidence/bom.txt" = [byte[]](0xEF, 0xBB, 0xBF) + $u.GetBytes("bom`r`n")
  "$new/evidence/utf16.txt" = [Text.Encoding]::Unicode.GetPreamble() + [Text.Encoding]::Unicode.GetBytes("wide`r`n")
  "$new/evidence/shot.png" = [byte[]](0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0x0D, 0x0A)
}
$lf = 'docs/stage3/preserved-artifacts.sha256', 'harness/android-expo/package-lock.json', 'harness/android-expo/vendor/pte/manifest.json'

# Commits the samples with the given line-ending setting; returns the files that a new checkout changes.
function Get-Changed([string]$commitCrlf, [string]$checkoutCrlf, [bool]$attributes) {
  $n = [Guid]::NewGuid().ToString('N').Substring(0, 6); $a = Join-Path $root "a$n"; $b = Join-Path $root "b$n"
  git init -q --object-format=sha256 -b main $a
  if ($attributes) { Copy-Item (Join-Path $repo '.gitattributes') $a }
  foreach ($k in $samples.Keys) { $f = Join-Path $a $k; New-Item -ItemType Directory -Force (Split-Path $f) | Out-Null; [IO.File]::WriteAllBytes($f, $samples[$k]) }
  foreach ($k in $lf) { $f = Join-Path $a $k; New-Item -ItemType Directory -Force (Split-Path $f) | Out-Null; [IO.File]::WriteAllBytes($f, $u.GetBytes("x`r`ny`r`n")) }
  $c = @('-c', 'user.name=test', '-c', 'user.email=test@invalid', '-c', 'commit.gpgsign=false', '-c', 'core.safecrlf=false', '-c', 'core.hooksPath=/dev/null')
  git -C $a @c -c core.autocrlf=$commitCrlf add -A 2>$null; git -C $a @c -c core.autocrlf=$commitCrlf commit -q -m evidence
  git clone -q -c core.autocrlf=$checkoutCrlf $a $b 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'clone failed' }
  foreach ($k in $samples.Keys) { if ([Convert]::ToHexString([IO.File]::ReadAllBytes((Join-Path $b $k))) -ne [Convert]::ToHexString($samples[$k])) { $k } }
  if ($attributes) { foreach ($k in $lf) { if ([IO.File]::ReadAllBytes((Join-Path $b $k)) -contains 13) { "$k (CR)" } } }
}
try {
  '== new evidence through commit and checkout =='
  foreach ($x in 'true', 'false', 'input') { foreach ($y in 'true', 'false', 'input') {
    $d = @(Get-Changed $x $y $true); Report (-not $d.Count) "bytes unchanged, hash-sensitive files LF (commit autocrlf=$x, checkout $y)" ($d -join ', ')
  } }
  $d = @(Get-Changed 'true' 'true' $false); Report ($d.Count -gt 0) 'control: without .gitattributes the bytes do change' 'the test would not notice a conversion'

  '== this repository =='
  $attr = git -C $repo check-attr text -- "$new/state.json" "$new/evidence/x.txt"
  Report (@($attr | Where-Object { $_ -match ': text: unset$' }).Count -eq 2) 'future sessions are covered' "$attr"
  $old = 'docs/stage3/s1/sessions/s1-20261219T0230Z-a4dd'; $seal = '228f67b08eba14029b48cd329d1bdaed32e4bd4607f489ce712e85e0e9525182'
  # Screenshots left Git because the public repository must not hold them; the preserved list below covers them.
  $media = '\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|mkv)$'
  $tree = { param($c) @(git -C $repo ls-tree -r $c -- $old | Where-Object { $_ -notmatch $media }) -join "`n" }
  $now = & $tree 'HEAD'; Report ($now -and $now -ceq (& $tree $seal)) 'S1 session: committed text content unchanged' 'tree differs'
  $pub = @(git -C $repo ls-files -- 'docs/stage3/s1/sessions' | Where-Object { $_ -match $media }); Report (-not $pub.Count) 'no phone screenshot or recording is tracked' ($pub -join ', ')
  git -C $repo check-ignore -q --no-index "$new/evidence/x.png"; Report ($LASTEXITCODE -eq 0) 'new screenshots are ignored' 'not ignored'
  Report (-not (git -C $repo status --porcelain -- $old $lf)) 'S1 session and hash-sensitive files: working copy clean' "$(git -C $repo status --porcelain -- $old $lf)"
  foreach ($k in $lf) { Report (-not ([IO.File]::ReadAllBytes((Join-Path $repo $k)) -contains 13)) "LF here: $k" 'has CR' }

  '== preserved files =='
  $entries = @(Get-Content (Join-Path $repo 'docs/stage3/preserved-artifacts.sha256') | Where-Object { $_ } | ForEach-Object { $x = $_ -split '\s+', 3; [pscustomobject]@{ sha = $x[0]; size = [long]$x[1]; path = $x[2] } })
  $bad = @($entries | ForEach-Object -ThrottleLimit 6 -Parallel {
      $f = Join-Path $using:repo $_.path
      if (-not (Test-Path -LiteralPath $f) -or (Get-Item -LiteralPath $f).Length -ne $_.size -or (Get-FileHash -LiteralPath $f).Hash -ne $_.sha) { $_.path }
    })
  Report ($entries.Count -ge 327 -and -not $bad.Count) "all $($entries.Count) preserved files match" ($bad -join ', ')
  $prefix = 'harness/android-expo/artifacts/provenance/stage3-worktree/original-bytes/'
  $orig = 0; foreach ($f in git -C $repo ls-files -- $old) {
    $e = $entries | Where-Object { $_.path -eq "$prefix$f" }
    if (-not $e) { continue }
    if ((git -C $repo cat-file -s ":$f") -ne $e.size) { $orig++ }
  }
  Report ($orig -eq 11) 'the 11 converted S1 text files have their original bytes preserved' "found $orig"
} finally { if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force } }
"{0} cases, {1} failures" -f $count, $fail
exit [int]($fail -gt 0)
