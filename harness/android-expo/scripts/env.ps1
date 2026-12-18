# Dot-source in PowerShell:  . harness/android-expo/scripts/env.ps1   (add -Gradle for Stage 3B)
# Sets isolation variables for the CURRENT PowerShell process only. Nothing is written to the
# registry, the user environment or any profile, and nothing persists after the shell closes.
param([switch]$Gradle)

$harness = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$worktree = (Resolve-Path (Join-Path $harness '..\..')).Path
# The npm cache is shared by all PTE worktrees and lives in the base checkout (already used in Stage 2).
$base = if ($worktree -match '[\\/]\.worktrees[\\/][^\\/]+$') { (Resolve-Path (Join-Path $worktree '..\..')).Path } else { $worktree }

$tmp = Join-Path $harness '.tmp'
New-Item -ItemType Directory -Force -Path $tmp, (Join-Path $harness '.expo-home') | Out-Null

$env:npm_config_cache = Join-Path $base '.npm-cache'
$env:npm_config_update_notifier = 'false'
$env:npm_config_fund = 'false'
$env:npm_config_audit = 'false'
$env:EXPO_NO_TELEMETRY = '1'
$env:EXPO_NO_METRO_WORKSPACE_ROOT = '1'
$env:EXPO_OFFLINE = '1'
# Expo CLI home (user settings, state.json); verified against @expo/cli in Stage 3A.
$env:__UNSAFE_EXPO_HOME_DIRECTORY = Join-Path $harness '.expo-home'
$env:TEMP = $tmp
$env:TMP = $tmp

if ($Gradle) {
  # Stage 3B only (not authorized in Stage 3A).
  $env:GRADLE_USER_HOME = Join-Path $harness '.gradle-home'
  $env:ANDROID_USER_HOME = Join-Path $harness '.android-user'
  New-Item -ItemType Directory -Force -Path $env:GRADLE_USER_HOME, $env:ANDROID_USER_HOME | Out-Null
}

Write-Host "PTE harness environment set for this process (harness: $harness)"
