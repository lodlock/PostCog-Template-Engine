# Isolated harness command wrapper. Every npm, npx, Expo or node command for the harness goes
# through this script, from any shell:
#
#   pwsh -NoProfile -File harness/android-expo/scripts/pte.ps1 [--pte-cwd <dir>] [--pte-gradle] <npm|npx|expo|node> [args...]
#
# It runs in its own pwsh process, so nothing leaks into the caller. It:
#   1. applies env.ps1 (repository-local npm cache, npm logs, npm prefix, Expo home, TEMP/TMP);
#   2. verifies every isolation variable resolves inside the repository before running anything;
#   3. refuses global installs and npm commands that write user-level configuration or publish;
#   4. runs the tool in an explicit working directory (the harness unless --pte-cwd is given,
#      which must be inside the worktree), teeing output to <h>/.tmp/logs/<utc>-<tool>.log;
#   5. compares the user-level npm log folder, ~/.expo and ~/.npmrc before and after, and exits
#      with code 90 if anything there changed (a tripwire for isolation leaks).
# The script deliberately has no param() block: PowerShell's prefix matching would otherwise bind
# tool options such as -g or -C to wrapper parameters.

$ErrorActionPreference = 'Stop'
$harness = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$worktree = (Resolve-Path (Join-Path $harness '..\..')).Path

# ---- wrapper options (only before the tool name) ----
$cwd = $harness
$gradle = $false
$rest = [System.Collections.Generic.List[string]]::new()
foreach ($a in $args) { $rest.Add([string]$a) }
while ($rest.Count -gt 0 -and $rest[0].StartsWith('--pte-')) {
  switch ($rest[0]) {
    '--pte-cwd' { $cwd = $rest[1]; $rest.RemoveRange(0, 2) }
    '--pte-gradle' { $gradle = $true; $rest.RemoveAt(0) }
    default { throw "pte.ps1: unknown wrapper option $($rest[0])" }
  }
}
if ($rest.Count -eq 0) { throw 'pte.ps1: no tool given (npm, npx, expo or node)' }
$tool = $rest[0]; $rest.RemoveAt(0)
$toolArgs = @($rest)
if ($tool -notin 'npm', 'npx', 'expo', 'node') { throw "pte.ps1: tool '$tool' is not allowed (npm, npx, expo, node)" }

$cwd = (Resolve-Path -LiteralPath $cwd).Path
if (-not ($cwd + '\').StartsWith($worktree + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw "pte.ps1: working directory '$cwd' is outside the worktree"
}

# ---- refuse commands that would write outside the repository ----
$joined = ' ' + ($toolArgs -join ' ') + ' '
if ($joined -match '\s(-g|--global|--location[= ]global|--location[= ]user|--prefix)\b') {
  throw 'pte.ps1: global installs and --prefix are refused'
}
if ($tool -eq 'npm' -and $toolArgs.Count -gt 0) {
  $sub = $toolArgs[0]
  $denied = 'publish', 'unpublish', 'login', 'logout', 'adduser', 'link', 'ln', 'token', 'owner', 'deprecate',
    'dist-tag', 'star', 'unstar', 'access', 'team', 'org', 'hook', 'profile', 'edit', 'set'
  if ($sub -in $denied) { throw "pte.ps1: 'npm $sub' is refused" }
  if ($sub -in 'config', 'c' -and $toolArgs.Count -gt 1 -and $toolArgs[1] -notin 'get', 'list', 'ls') { throw "pte.ps1: 'npm config $($toolArgs[1])' is refused" }
  if ($sub -eq 'cache' -and $toolArgs.Count -gt 1 -and $toolArgs[1] -notin 'ls', 'verify') { throw "pte.ps1: 'npm cache $($toolArgs[1])' is refused" }
}

# ---- apply and verify isolation ----
if ($gradle) { . (Join-Path $PSScriptRoot 'env.ps1') -Gradle 6>$null } else { . (Join-Path $PSScriptRoot 'env.ps1') 6>$null }
$base = if ($worktree -match '[\\/]\.worktrees[\\/][^\\/]+$') { (Resolve-Path (Join-Path $worktree '..\..')).Path } else { $worktree }
function Assert-Inside([string]$name, [string]$root) {
  $v = [Environment]::GetEnvironmentVariable($name)
  if (-not $v) { throw "pte.ps1: isolation variable $name is not set" }
  $full = [IO.Path]::GetFullPath($v)
  if (-not ($full + '\').StartsWith($root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "pte.ps1: isolation variable $name='$full' is outside '$root'"
  }
}
Assert-Inside 'npm_config_cache' $base
Assert-Inside 'npm_config_logs_dir' $harness
Assert-Inside 'npm_config_prefix' $harness
Assert-Inside 'TEMP' $harness
Assert-Inside 'TMP' $harness
Assert-Inside '__UNSAFE_EXPO_HOME_DIRECTORY' $harness
foreach ($kv in @{ EXPO_NO_TELEMETRY = '1'; npm_config_update_notifier = 'false' }.GetEnumerator()) {
  if ([Environment]::GetEnvironmentVariable($kv.Key) -ne $kv.Value) { throw "pte.ps1: $($kv.Key) must be '$($kv.Value)'" }
}
if ($gradle) { Assert-Inside 'GRADLE_USER_HOME' $harness; Assert-Inside 'ANDROID_USER_HOME' $harness }

# ---- tripwire baseline ----
$userHome = [Environment]::GetFolderPath('UserProfile')
$watched = @(
  (Join-Path $env:LOCALAPPDATA 'npm-cache\_logs'),
  (Join-Path $userHome '.expo'),
  (Join-Path $userHome '.npmrc')
)
# Self-test hook: an extra watched path, used only to prove the tripwire fires.
if ($env:PTE_TRIPWIRE_EXTRA) { $watched += $env:PTE_TRIPWIRE_EXTRA }
function Get-Tripwire {
  foreach ($w in $watched) {
    if (Test-Path -LiteralPath $w) {
      Get-ChildItem -LiteralPath $w -Force -Recurse -ErrorAction SilentlyContinue | ForEach-Object { "$($_.FullName)|$($_.Length)|$($_.LastWriteTimeUtc.Ticks)" }
      $i = Get-Item -LiteralPath $w -Force; "$($i.FullName)|$($i.LastWriteTimeUtc.Ticks)"
    } else { "$w|absent" }
  }
}
$before = @(Get-Tripwire)

# ---- run ----
$logDir = Join-Path $harness '.tmp\logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir ("{0}-{1}.log" -f (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ'), $tool)
$exe = if ($tool -eq 'expo') { 'npx' } else { $tool }
$runArgs = @(if ($tool -eq 'expo') { @('expo') + $toolArgs } else { $toolArgs })
$resolved = (Get-Command $exe -CommandType Application | Select-Object -First 1).Source
"# pte.ps1 $(Get-Date -Format o)`n# cwd: $cwd`n# exe: $resolved`n# args: $($runArgs -join ' ')`n# npm_config_cache=$env:npm_config_cache`n# npm_config_logs_dir=$env:npm_config_logs_dir" | Set-Content -LiteralPath $log -Encoding utf8
Push-Location -LiteralPath $cwd
try {
  & $resolved @runArgs 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath $log -Append
  $code = $LASTEXITCODE
} finally { Pop-Location }

$after = @(Get-Tripwire)
$diff = Compare-Object $before $after
if ($diff) {
  $msg = "pte.ps1: ISOLATION TRIPWIRE: user-level npm/Expo locations changed during this command:`n" + ($diff | ForEach-Object { "  $($_.SideIndicator) $($_.InputObject)" } | Out-String)
  Add-Content -LiteralPath $log -Value $msg
  Write-Error $msg -ErrorAction Continue
  exit 90
}
Add-Content -LiteralPath $log -Value "# exit $code"
exit $code
