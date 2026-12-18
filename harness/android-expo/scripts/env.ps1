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
# [3C] npm debug logs and any accidental global prefix stay in the harness, never in the user profile.
$env:npm_config_logs_dir = Join-Path $tmp 'npm-logs'
$env:npm_config_prefix = Join-Path $tmp 'npm-prefix'
New-Item -ItemType Directory -Force -Path $env:npm_config_logs_dir, $env:npm_config_prefix | Out-Null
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
  # Stage 3B: native builds. Everything Gradle, AGP, Kotlin and the JVM write goes under <h>.
  $env:GRADLE_USER_HOME = Join-Path $harness '.gradle-home'
  $env:ANDROID_USER_HOME = Join-Path $harness '.android-user'
  New-Item -ItemType Directory -Force -Path $env:GRADLE_USER_HOME, $env:ANDROID_USER_HOME | Out-Null
  # Explicit, read-only toolchain locations (the machine's existing installs; never modified).
  # Override with PTE_JAVA_HOME / PTE_ANDROID_HOME if they live elsewhere.
  $jdk = if ($env:PTE_JAVA_HOME) { $env:PTE_JAVA_HOME } else { [Environment]::GetEnvironmentVariable('JAVA_HOME', 'Machine') }
  $sdk = if ($env:PTE_ANDROID_HOME) { $env:PTE_ANDROID_HOME } else { [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User') }
  if (-not $jdk -or -not (Test-Path (Join-Path $jdk 'bin\java.exe'))) { throw "JDK not found (set PTE_JAVA_HOME)" }
  if (-not $sdk -or -not (Test-Path (Join-Path $sdk 'platforms'))) { throw "Android SDK not found (set PTE_ANDROID_HOME)" }
  $env:JAVA_HOME = $jdk.TrimEnd('\')
  $env:ANDROID_HOME = $sdk.TrimEnd('\')
  $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
  # JVM temp files (java.io.tmpdir follows TMP on Windows; set explicitly as well).
  $env:GRADLE_OPTS = "-Djava.io.tmpdir=$tmp"
  # No inherited JVM options from the user environment.
  Remove-Item Env:JAVA_TOOL_OPTIONS, Env:_JAVA_OPTIONS, Env:JDK_JAVA_OPTIONS -ErrorAction SilentlyContinue
  $env:Path = "$($env:JAVA_HOME)\bin;$($env:Path)"
}

Write-Host "PTE harness environment set for this process (harness: $harness)"
