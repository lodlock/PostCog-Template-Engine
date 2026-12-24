# Offline test: nothing private is in Git, and the preserved artifacts are intact.
#   pwsh -NoProfile -File scripts/device/test-evidence-integrity.ps1
#
#   1. Private material (.local, phone sessions, images) is ignored and untracked, and the privacy hooks are active.
#   2. Files whose hashes are compared keep LF through commit and checkout under each core.autocrlf setting.
#   3. Every file in .local/docs/stage3/preserved-artifacts.sha256 has its recorded size and SHA-256.
$ErrorActionPreference = 'Stop'
$h = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$repo = (Resolve-Path (Join-Path $h '..\..')).Path
$root = Join-Path $h ".tmp\evidence-test-$([Guid]::NewGuid().ToString('N').Substring(0,6))"
$fail = 0; $count = 0
function Report([bool]$ok, [string]$label, [string]$detail) { $script:count++; if (-not $ok) { $script:fail++ }; "{0} {1}{2}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $label, $(if (-not $ok) { "  -> $detail" }) }
$u = [Text.Encoding]::UTF8
$lf = 'harness/android-expo/package-lock.json', 'harness/android-expo/vendor/pte/manifest.json'

# Commits the files with CRLF; returns those that a new checkout does not give LF.
function Get-NotLf([string]$commitCrlf, [string]$checkoutCrlf, [bool]$attributes) {
  $n = [Guid]::NewGuid().ToString('N').Substring(0, 6); $a = Join-Path $root "a$n"; $b = Join-Path $root "b$n"
  git init -q --object-format=sha256 -b main $a
  if ($attributes) { Copy-Item (Join-Path $repo '.gitattributes') $a }
  foreach ($k in $lf) { $f = Join-Path $a $k; New-Item -ItemType Directory -Force (Split-Path $f) | Out-Null; [IO.File]::WriteAllBytes($f, $u.GetBytes("x`r`ny`r`n")) }
  $c = @('-c', 'user.name=test', '-c', 'user.email=test@invalid', '-c', 'commit.gpgsign=false', '-c', 'core.safecrlf=false', '-c', 'core.hooksPath=/dev/null')
  git -C $a @c -c core.autocrlf=$commitCrlf add -A 2>$null; git -C $a @c -c core.autocrlf=$commitCrlf commit -q -m files
  git clone -q -c core.autocrlf=$checkoutCrlf $a $b 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'clone failed' }
  foreach ($k in $lf) { if ([IO.File]::ReadAllBytes((Join-Path $b $k)) -contains 13) { $k } }
}
try {
  '== nothing private in Git =='
  $media = '\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|mkv)$'
  $pub = @(git -C $repo ls-files | Where-Object { $_ -match $media -or $_ -match '(^|/)\.local/|s1/sessions/' }); Report (-not $pub.Count) 'no private file, image or recording is tracked' ($pub -join ', ')
  git -C $repo check-ignore -q --no-index .local/x; Report ($LASTEXITCODE -eq 0) '.local is ignored' 'not ignored'
  Report ((git -C $repo config core.hooksPath) -eq '.githooks') 'the privacy hooks are active' 'run: git config core.hooksPath .githooks'

  '== hash-sensitive files keep LF =='
  foreach ($x in 'true', 'false') { foreach ($y in 'true', 'input') { $d = @(Get-NotLf $x $y $true); Report (-not $d.Count) "LF after checkout (commit autocrlf=$x, checkout $y)" ($d -join ', ') } }
  $d = @(Get-NotLf 'true' 'true' $false); Report ($d.Count -gt 0) 'control: without .gitattributes they do not' 'the test would not notice a conversion'
  foreach ($k in $lf) { Report (-not ([IO.File]::ReadAllBytes((Join-Path $repo $k)) -contains 13)) "LF here: $k" 'has CR' }
  Report (-not (git -C $repo status --porcelain -- $lf)) 'working copy clean' "$(git -C $repo status --porcelain -- $lf)"

  '== preserved files =='
  $entries = @(Get-Content (Join-Path $repo '.local/docs/stage3/preserved-artifacts.sha256') | Where-Object { $_ } | ForEach-Object { $x = $_ -split '\s+', 3; [pscustomobject]@{ sha = $x[0]; size = [long]$x[1]; path = $x[2] } })
  $bad = @($entries | ForEach-Object -ThrottleLimit 6 -Parallel {
      $f = Join-Path $using:repo $_.path
      if (-not (Test-Path -LiteralPath $f) -or (Get-Item -LiteralPath $f).Length -ne $_.size -or (Get-FileHash -LiteralPath $f).Hash -ne $_.sha) { $_.path }
    })
  Report ($entries.Count -ge 459 -and -not $bad.Count) "all $($entries.Count) preserved files match" ($bad -join ', ')
} finally { if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force } }
"{0} cases, {1} failures" -f $count, $fail
exit [int]($fail -gt 0)
