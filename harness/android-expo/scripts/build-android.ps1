# Builds one harness APK variant (Stage 3B). Never installs, never runs adb or a device task.
#
#   pwsh -NoProfile -File scripts/build-android.ps1 -Variant debug   [-Offline] [-Workers 2] [-NativeJobs 4]
#   pwsh -NoProfile -File scripts/build-android.ps1 -Variant release [-Offline]
#
# Run `npx expo prebuild --platform android --no-install` (with scripts/env.ps1 -Gradle) first.
# A new APK is not approved for device use: that needs the owner's authorization, recorded in
# scripts/device/approved-builds.json.
# Build debug and release one after the other, never concurrently.
#
# Isolation: GRADLE_USER_HOME, ANDROID_USER_HOME, TEMP/TMP and java.io.tmpdir under <h>; the JDK
# and Android SDK are read only; SDK and JDK auto-download are disabled.
# Resources: this process and every child (Gradle, Kotlin, CMake, Ninja, clang, Node, hermesc) run
# at BelowNormal priority; --max-workers bounds concurrent Gradle tasks; CMake job pools bound
# compiler processes per Ninja invocation; a monitor samples CPU, memory and disk every 15 s and
# stops this build (its own process tree only) if free disk space falls below the 50 GB minimum.
param(
  [Parameter(Mandatory)][ValidateSet('debug', 'release')][string]$Variant,
  [switch]$Offline,
  [ValidateRange(1, 8)][int]$Workers = 2,
  [ValidateRange(1, 16)][int]$NativeJobs = 4,
  [int]$MinFreeGB = 50
)
$ErrorActionPreference = 'Stop'

$harness = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$worktree = (Resolve-Path (Join-Path $harness '..\..')).Path
$logDir = Join-Path $worktree '.audit-logs'
$reportDir = Join-Path $harness 'artifacts\reports'
New-Item -ItemType Directory -Force -Path $logDir, $reportDir | Out-Null
. (Join-Path $PSScriptRoot 'env.ps1') -Gradle

# --- priority: inherited by every child process created after this point --------------------
$self = Get-Process -Id $PID
$self.PriorityClass = 'BelowNormal'

# --- free space -------------------------------------------------------------------------------
$drive = (Get-Item $harness).PSDrive
function Get-FreeGB { [math]::Round((Get-PSDrive $drive.Name).Free / 1GB, 1) }
$freeBefore = Get-FreeGB
if ($freeBefore -lt $MinFreeGB) { throw "Only $freeBefore GB free on $($drive.Name):, below the $MinFreeGB GB minimum." }

# --- repository-local Gradle home properties (no secrets) -------------------------------------
$tmp = Join-Path $harness '.tmp'
$jvmTmp = $tmp -replace '\\', '/'
@"
# Written by scripts/build-android.ps1. Repository-local; contains no credentials.
org.gradle.daemon=false
org.gradle.parallel=false
org.gradle.workers.max=$Workers
org.gradle.caching=false
org.gradle.vfs.watch=false
org.gradle.configuration-cache=false
org.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8 -Djava.io.tmpdir=$jvmTmp
org.gradle.java.installations.auto-download=false
org.gradle.java.installations.auto-detect=false
android.builder.sdkDownload=false
kotlin.compiler.execution.strategy=in-process
kotlin.daemon.enabled=false
"@ | Set-Content -LiteralPath (Join-Path $env:GRADLE_USER_HOME 'gradle.properties') -Encoding ascii

# --- verify the generated project before compiling --------------------------------------------
$android = Join-Path $harness 'android'
if (-not (Test-Path (Join-Path $android 'gradlew.bat'))) { throw 'android/ is missing: run expo prebuild first.' }
$checks = [ordered]@{}
$wrapper = Get-Content (Join-Path $android 'gradle\wrapper\gradle-wrapper.properties') -Raw
$checks.wrapperVersion = $wrapper -match 'distributions/gradle-9\.4\.1-bin\.zip'
$checks.wrapperSha256 = $wrapper -match 'distributionSha256Sum=2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb'
$props = Get-Content (Join-Path $android 'gradle.properties') -Raw
$checks.arm64Only = $props -match '(?m)^reactNativeArchitectures=arm64-v8a\s*$'
$checks.hermes = $props -match '(?m)^hermesEnabled=true\s*$'
$checks.newArch = $props -match '(?m)^newArchEnabled=true\s*$'
$rootGradle = Get-Content (Join-Path $android 'build.gradle') -Raw
$checks.noJitpack = $rootGradle -notmatch 'jitpack'
$appGradle = Get-Content (Join-Path $android 'app\build.gradle') -Raw
$checks.applicationId = $appGradle -match "applicationId 'com\.postcog\.pte\.harness'"
$checks.debugKeystoreOnly = ($appGradle -match "storeFile file\('debug\.keystore'\)") -and ($appGradle -notmatch 'MYAPP_UPLOAD|storeFile file\((?!''debug\.keystore'')')
$checks.noSigningPropsInHome = -not (Select-String -LiteralPath (Join-Path $env:GRADLE_USER_HOME 'gradle.properties') -Pattern 'STORE|KEY_ALIAS|PASSWORD' -Quiet)
$failed = @($checks.GetEnumerator() | Where-Object { -not $_.Value } | ForEach-Object { $_.Key })
if ($failed.Count) { throw "Generated project check failed: $($failed -join ', ')" }

# --- monitor (own process tree only) -----------------------------------------------------------
$task = ":app:assemble$((Get-Culture).TextInfo.ToTitleCase($Variant))"
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = Join-Path $logDir "stage3b-gradle-$Variant-$stamp.log"
$samplesFile = Join-Path $logDir "stage3b-resources-$Variant-$stamp.csv"
$stopFlag = Join-Path $tmp "build-stop-$stamp.flag"
$monitor = Start-ThreadJob -ArgumentList $PID, $samplesFile, $drive.Name, $MinFreeGB, $stopFlag -ScriptBlock {
  param($rootPid, $csv, $driveName, $minFree, $flag)
  'time,freeGB,availMemGB,cpuTotalPct,treeProcs,treeWorkingSetGB,treeCompilers' | Set-Content $csv
  while ($true) {
    $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, WorkingSetSize
    $children = @{}
    foreach ($p in $all) { if (-not $children.ContainsKey([int]$p.ParentProcessId)) { $children[[int]$p.ParentProcessId] = @() }; $children[[int]$p.ParentProcessId] += $p }
    $tree = @(); $queue = [Collections.Generic.Queue[int]]::new(); $queue.Enqueue($rootPid)
    while ($queue.Count) { $id = $queue.Dequeue(); foreach ($c in @($children[$id])) { if ($c) { $tree += $c; $queue.Enqueue([int]$c.ProcessId) } } }
    $free = [math]::Round((Get-PSDrive $driveName).Free / 1GB, 1)
    $os = Get-CimInstance Win32_OperatingSystem -Property FreePhysicalMemory
    $cpu = (Get-CimInstance Win32_Processor -Property LoadPercentage | Measure-Object LoadPercentage -Average).Average
    $ws = [math]::Round((($tree | Measure-Object WorkingSetSize -Sum).Sum) / 1GB, 2)
    $compilers = @($tree | Where-Object { $_.Name -match '^(clang|clang\+\+|ld|lld|ninja|cmake)' }).Count
    "$(Get-Date -Format o),$free,$([math]::Round($os.FreePhysicalMemory / 1MB, 1)),$cpu,$($tree.Count),$ws,$compilers" | Add-Content $csv
    if ($free -lt $minFree) { "free space $free GB below $minFree GB" | Set-Content $flag }
    Start-Sleep -Seconds 15
  }
}

# --- build ----------------------------------------------------------------------------------
$env:PTE_NATIVE_JOBS = "$NativeJobs"
$env:PTE_NATIVE_LINK_JOBS = '2'
$gradleArgs = @(
  '--no-daemon', '--console=plain', '--stacktrace',
  "--max-workers=$Workers",
  '--init-script', (Join-Path $PSScriptRoot 'gradle\harness-resources.init.gradle'),
  '-PreactNativeArchitectures=arm64-v8a',
  '-Pandroid.builder.sdkDownload=false',
  '-Porg.gradle.java.installations.auto-download=false'
)
if ($Offline) { $gradleArgs += '--offline' }
$gradleArgs += $task

"build-android: $task workers=$Workers nativeJobs=$NativeJobs offline=$Offline free=${freeBefore}GB log=$log" | Tee-Object -FilePath $log
$sw = [Diagnostics.Stopwatch]::StartNew()
$proc = Start-Process -FilePath (Join-Path $android 'gradlew.bat') -ArgumentList $gradleArgs -WorkingDirectory $android `
  -NoNewWindow -PassThru -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
$aborted = $null
while (-not $proc.HasExited) {
  Start-Sleep -Seconds 5
  if (Test-Path $stopFlag) {
    $aborted = Get-Content $stopFlag -Raw
    # Stop only this build's own process tree.
    & taskkill.exe /PID $proc.Id /T /F | Out-Null
    break
  }
}
$proc.WaitForExit()
$sw.Stop()
Stop-Job $monitor | Out-Null; Remove-Job $monitor -Force | Out-Null
Get-Content "$log.out", "$log.err" | Add-Content $log
Remove-Item "$log.out", "$log.err" -ErrorAction SilentlyContinue

# --- leftover processes from this build (Gradle home is repository-local, so --stop is scoped) --
& (Join-Path $android 'gradlew.bat') --stop *>> $log

# --- native concurrency verification ---------------------------------------------------------
# CMake's Ninja generator declares pools in CMakeFiles/rules.ninja (included by build.ninja) and
# assigns them per build edge (`pool = pte_compile`). Probe builds (_CMakeLTOTest) are skipped.
# AGP's CMake build types: Debug for debug, RelWithDebInfo for release.
$variantDir = if ($Variant -eq 'debug') { 'Debug' } else { '(?:RelWithDebInfo|Release|MinSizeRel)' }
$ninjaFiles = @(Get-ChildItem -Path $harness -Recurse -Filter build.ninja -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match "\\\.cxx\\$variantDir\\" -and $_.FullName -notmatch '_CMakeLTOTest' })
$pooled = @($ninjaFiles | Where-Object {
  $rules = Join-Path $_.DirectoryName 'CMakeFiles\rules.ninja'
  (Test-Path $rules) -and
  (Select-String -LiteralPath $rules -Pattern "^pool pte_compile" -Quiet) -and
  (Select-String -LiteralPath $rules -Pattern "^\s+depth = $NativeJobs\s*$" -Quiet) -and
  (Select-String -LiteralPath $_.FullName -Pattern '^\s+pool = pte_compile' -Quiet)
})

$samples = @(Import-Csv $samplesFile)
$report = [ordered]@{
  variant = $Variant
  task = $task
  exitCode = $proc.ExitCode
  aborted = $aborted
  durationSeconds = [math]::Round($sw.Elapsed.TotalSeconds, 1)
  offline = [bool]$Offline
  workers = $Workers
  nativeCompileJobsPerNinja = $NativeJobs
  priority = 'BelowNormal (inherited by all child processes)'
  generatedProjectChecks = $checks
  ninjaFiles = $ninjaFiles.Count
  ninjaFilesWithJobPool = $pooled.Count
  nativeJobPoolsApplied = ($ninjaFiles.Count -gt 0 -and $pooled.Count -eq $ninjaFiles.Count)
  freeGBBefore = $freeBefore
  freeGBAfter = Get-FreeGB
  minFreeGBDuringBuild = ($samples | Measure-Object { [double]$_.freeGB } -Minimum).Minimum
  minAvailableMemGB = ($samples | Measure-Object { [double]$_.availMemGB } -Minimum).Minimum
  peakTreeWorkingSetGB = ($samples | Measure-Object { [double]$_.treeWorkingSetGB } -Maximum).Maximum
  peakTreeProcesses = ($samples | Measure-Object { [int]$_.treeProcs } -Maximum).Maximum
  peakCompilerProcesses = ($samples | Measure-Object { [int]$_.treeCompilers } -Maximum).Maximum
  peakMachineCpuPct = ($samples | Measure-Object { [double]$_.cpuTotalPct } -Maximum).Maximum
  samples = $samples.Count
  gradleUserHomeMB = [math]::Round(((Get-ChildItem $env:GRADLE_USER_HOME -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum) / 1MB)
  log = $log.Substring($worktree.Length + 1)
  resources = $samplesFile.Substring($worktree.Length + 1)
}
# One report per commit and run. build-debug.json and build-release.json without a suffix are Stage 3 evidence.
$short = (& git -C $worktree rev-parse HEAD).Trim().Substring(0, 12)
$reportFile = Join-Path $reportDir "build-$Variant-$short-$stamp.json"
$report | ConvertTo-Json -Depth 4 | Set-Content $reportFile -Encoding utf8
$report | ConvertTo-Json -Depth 4
if ($aborted) { throw "Build stopped: $aborted" }
if ($proc.ExitCode -ne 0) { throw "Gradle exited with $($proc.ExitCode); see $log" }
