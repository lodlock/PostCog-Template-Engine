# Verifies the harness APKs without a device (Stage 3B, proposal §3B.7). Read-only towards the
# SDK and JDK; writes only under <h>/artifacts.
#
#   pwsh -NoProfile -File scripts/verify-apk.ps1 [-Variants debug,release]
#
# Per APK: SHA-256 and size; apksigner verification (schemes, signer certificate); the signer is
# the harness's own debug keystore (byte-identical to the Expo template's public debug keystore);
# aapt2 badging (package, SDK levels, ABI, permissions, debuggable); ABI contents; 16 KB page
# alignment (zipalign -P 16 and the ELF LOAD segment alignment of every native library).
# Release: the embedded bundle is Hermes bytecode, identical to the Gradle-generated bundle whose
# source map is audited with verify-bundle.cjs; libhermes is present; the R8 mapping and the
# source maps are preserved. Outputs artifacts/apk/*, artifacts/release-maps/*, artifacts/r8/*
# and artifacts/reports/apk-verification.json (with build provenance).
param([string[]]$Variants = @('debug', 'release'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$harness = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$worktree = (Resolve-Path (Join-Path $harness '..\..')).Path
. (Join-Path $PSScriptRoot 'env.ps1') -Gradle
$bt = Join-Path $env:ANDROID_HOME 'build-tools\37.0.0'
$apksigner = Join-Path $bt 'apksigner.bat'
$aapt2 = Join-Path $bt 'aapt2.exe'
$zipalign = Join-Path $bt 'zipalign.exe'
$keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
$android = Join-Path $harness 'android'
$art = Join-Path $harness 'artifacts'
foreach ($d in 'apk', 'release-maps', 'r8', 'reports') { New-Item -ItemType Directory -Force -Path (Join-Path $art $d) | Out-Null }

function Get-Sha256([string]$file) { (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower() }
function Get-BytesSha256([byte[]]$bytes) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLower() }
function Read-Entry($zip, [string]$name) {
  $e = $zip.GetEntry($name); if (-not $e) { return $null }
  $s = $e.Open(); $ms = [IO.MemoryStream]::new(); $s.CopyTo($ms); $s.Dispose(); , $ms.ToArray()
}
# Minimum p_align over PT_LOAD segments of an ELF64 little-endian shared object.
function Get-ElfLoadAlign([byte[]]$b) {
  if ($b.Length -lt 64 -or $b[0] -ne 0x7F -or $b[1] -ne 0x45 -or $b[4] -ne 2) { return $null }
  $phoff = [BitConverter]::ToUInt64($b, 0x20); $phentsize = [BitConverter]::ToUInt16($b, 0x36); $phnum = [BitConverter]::ToUInt16($b, 0x38)
  $min = [UInt64]::MaxValue
  for ($i = 0; $i -lt $phnum; $i++) {
    $o = [int]($phoff + [UInt64]($i * $phentsize))
    if ([BitConverter]::ToUInt32($b, $o) -eq 1) { $a = [BitConverter]::ToUInt64($b, $o + 0x30); if ($a -lt $min) { $min = $a } }
  }
  if ($min -eq [UInt64]::MaxValue) { $null } else { $min }
}

# --- expected signer: the harness keystore, which must be the template's public debug keystore --
$keystore = Join-Path $android 'app\debug.keystore'
$tplDir = Join-Path $harness '.tmp\template-keystore'
New-Item -ItemType Directory -Force -Path $tplDir | Out-Null
& tar.exe -xzf (Join-Path $harness 'node_modules\expo\template.tgz') -C $tplDir package/android/app/debug.keystore
$keystoreIsTemplate = (Get-Sha256 $keystore) -eq (Get-Sha256 (Join-Path $tplDir 'package\android\app\debug.keystore'))
$ktOut = & $keytool -list -v -keystore $keystore -storepass android -alias androiddebugkey 2>&1 | Out-String
$keystoreSha256 = ([regex]::Match($ktOut, 'SHA256:\s*([0-9A-F:]+)').Groups[1].Value -replace ':', '').ToLower()
$keystoreOwner = [regex]::Match($ktOut, 'Owner:\s*(.+)').Groups[1].Value.Trim()

$git = @{
  head = (& git -C $worktree rev-parse HEAD).Trim()
  dirty = [bool](& git -C $worktree status --porcelain)
}
$lockSha = Get-Sha256 (Join-Path $harness 'package-lock.json')
$manifest = Get-Content (Join-Path $harness 'vendor\pte\manifest.json') -Raw | ConvertFrom-Json
$short = $git.head.Substring(0, 12)

$results = [ordered]@{}
$problems = [Collections.Generic.List[string]]::new()
foreach ($v in $Variants) {
  $apk = Join-Path $android "app\build\outputs\apk\$v\app-$v.apk"
  if (-not (Test-Path $apk)) { $problems.Add("$v`: APK not found"); continue }
  $r = [ordered]@{ variant = $v; sha256 = Get-Sha256 $apk; bytes = (Get-Item $apk).Length }

  # Signature
  $sig = & $apksigner verify -v --print-certs $apk 2>&1 | Out-String
  $r.signatureVerified = $LASTEXITCODE -eq 0 -and $sig -match '(?m)^Verifies\s*$'
  $r.schemes = [ordered]@{}
  foreach ($m in [regex]::Matches($sig, 'Verified using (v[\d.]+) scheme[^:]*:\s*(true|false)')) { $r.schemes[$m.Groups[1].Value] = $m.Groups[2].Value -eq 'true' }
  # apksigner 0.9 prints "V2 Signer: certificate ..." (older versions "Signer #1 certificate ...").
  $r.signers = @([regex]::Matches($sig, '(?m)^Number of signers:\s*(\d+)') | ForEach-Object { [int]$_.Groups[1].Value })[0]
  $r.signerCertSha256 = [regex]::Match($sig, '(?:Signer #1|V\d+(?:\.\d+)? Signer):? certificate SHA-256 digest:\s*([0-9a-f]+)').Groups[1].Value
  $r.signerCertSha1 = [regex]::Match($sig, '(?:Signer #1|V\d+(?:\.\d+)? Signer):? certificate SHA-1 digest:\s*([0-9a-f]+)').Groups[1].Value
  $r.signerDn = [regex]::Match($sig, '(?:Signer #1|V\d+(?:\.\d+)? Signer):? certificate DN:\s*(.+)').Groups[1].Value.Trim()
  if ($r.signers -ne 1) { $problems.Add("$v`: expected one signer, found $($r.signers)") }
  $r.signerIsHarnessDebugKey = $r.signerCertSha256 -eq $keystoreSha256
  if (-not $r.signatureVerified) { $problems.Add("$v`: signature does not verify") }
  if (-not $r.signerIsHarnessDebugKey) { $problems.Add("$v`: signer is not the harness debug keystore") }
  if (-not ($r.schemes['v2'] -or $r.schemes['v3'])) { $problems.Add("$v`: no v2/v3 signature") }

  # Manifest
  $badging = & $aapt2 dump badging $apk 2>&1 | Out-String
  $r.package = [regex]::Match($badging, "package: name='([^']+)'").Groups[1].Value
  $r.versionCode = [regex]::Match($badging, "versionCode='([^']+)'").Groups[1].Value
  $r.versionName = [regex]::Match($badging, "versionName='([^']+)'").Groups[1].Value
  $r.minSdk = [int][regex]::Match($badging, "(?m)^(?:minSdkVersion|sdkVersion):'(\d+)'").Groups[1].Value
  $r.targetSdk = [int][regex]::Match($badging, "(?m)^targetSdkVersion:'(\d+)'").Groups[1].Value
  $r.compileSdk = [regex]::Match($badging, "compileSdkVersion='([^']+)'").Groups[1].Value
  $r.nativeCode = [regex]::Match($badging, "(?m)^native-code:\s*(.+)$").Groups[1].Value.Trim()
  $r.debuggable = $badging -match '(?m)^application-debuggable'
  $r.permissions = @([regex]::Matches($badging, "uses-permission: name='([^']+)'") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
  # Merged manifest facts that Stage 3C depends on (predictive Back, backup, cleartext traffic)
  $xml = @(& $aapt2 dump xmltree --file AndroidManifest.xml $apk 2>&1)
  # aapt2 prints attributes as  A: http://schemas.android.com/apk/res/android:<name>(0x...)=<value>
  $appAttr = {
    param($name)
    $line = $xml | Where-Object { $_ -match "android:$name\(0x[0-9a-f]+\)=(true|false)" } | Select-Object -First 1
    if ($line -and $line -match '=(true|false)') { $Matches[1] -eq 'true' } else { $null }
  }
  # Exported components: track the current component element and its android:name.
  $exported = [Collections.Generic.List[string]]::new(); $kind = $null; $cname = $null
  foreach ($line in $xml) {
    if ($line -match '^\s*E: (activity|activity-alias|service|receiver|provider) ') { $kind = $Matches[1]; $cname = $null; continue }
    if ($line -match '^\s*E: (application|manifest|uses-permission|queries)\b') { $kind = $null; continue }
    if ($kind -and -not $cname -and $line -match 'android:name\(0x01010003\)="([^"]+)"') { $cname = $Matches[1] }
    if ($kind -and $line -match 'android:exported\(0x01010010\)=true') { $exported.Add("$kind $cname") }
  }
  $r.manifest = [ordered]@{
    enableOnBackInvokedCallback = & $appAttr 'enableOnBackInvokedCallback'
    allowBackup = & $appAttr 'allowBackup'
    usesCleartextTraffic = & $appAttr 'usesCleartextTraffic'
    exportedComponents = @($exported | Sort-Object -Unique)
  }
  if ($r.package -ne 'com.postcog.pte.harness') { $problems.Add("$v`: package $($r.package)") }
  if ($r.manifest.allowBackup -ne $false) { $problems.Add("$v`: allowBackup is not false") }
  if ($r.minSdk -ne 27 -or $r.targetSdk -ne 36) { $problems.Add("$v`: SDK levels min $($r.minSdk) target $($r.targetSdk)") }
  if ($r.nativeCode -ne "'arm64-v8a'") { $problems.Add("$v`: native-code $($r.nativeCode)") }
  if (($v -eq 'release') -eq $r.debuggable) { $problems.Add("$v`: debuggable=$($r.debuggable)") }

  # Contents
  $zip = [IO.Compression.ZipFile]::OpenRead($apk)
  try {
    $names = @($zip.Entries | ForEach-Object FullName)
    $r.entries = $names.Count
    $r.dexFiles = @($names | Where-Object { $_ -match '^classes\d*\.dex$' }).Count
    $r.abis = @($names | Where-Object { $_ -match '^lib/([^/]+)/' } | ForEach-Object { $_.Split('/')[1] } | Sort-Object -Unique)
    $libs = @($names | Where-Object { $_ -match '^lib/arm64-v8a/.+\.so$' })
    $r.nativeLibraries = @($libs | ForEach-Object { $_.Substring(14) } | Sort-Object)
    $r.libhermes = @($r.nativeLibraries | Where-Object { $_ -match '^libhermes' })
    $misaligned = @()
    foreach ($l in $libs) {
      $align = Get-ElfLoadAlign (Read-Entry $zip $l)
      if ($null -eq $align -or $align -lt 16384) { $misaligned += "$($l.Substring(14))=$align" }
    }
    $r.elfLoadAlign16k = $misaligned.Count -eq 0
    $r.elfMisaligned = $misaligned
    if ($r.abis -join ',' -ne 'arm64-v8a') { $problems.Add("$v`: ABIs $($r.abis -join ',')") }
    if (-not $r.libhermes.Count) { $problems.Add("$v`: libhermes missing") }
    if ($misaligned.Count) { $problems.Add("$v`: native libraries without 16 KB LOAD alignment: $($misaligned -join ', ')") }

    $bundle = Read-Entry $zip 'assets/index.android.bundle'
    $r.embeddedBundle = $null -ne $bundle
    if ($v -eq 'release') {
      if (-not $bundle) { $problems.Add('release: assets/index.android.bundle missing') }
      else {
        $magic = [byte[]](0xC6, 0x1F, 0xBC, 0x03, 0xC1, 0x03, 0x19, 0x1F)
        $r.bundleBytes = $bundle.Length
        $r.bundleSha256 = Get-BytesSha256 $bundle
        $r.hermesBytecode = (Compare-Object $magic $bundle[0..7] -SyncWindow 0).Count -eq 0
        $r.hermesBytecodeVersion = [BitConverter]::ToUInt32($bundle, 8)
        if (-not $r.hermesBytecode) { $problems.Add('release: embedded bundle is not Hermes bytecode') }
        $generated = Join-Path $android 'app\build\generated\assets\react\release\index.android.bundle'
        $r.generatedBundle = if (Test-Path $generated) { $generated.Substring($harness.Length + 1) } else { $null }
        $r.bundleMatchesGradleOutput = (Test-Path $generated) -and ((Get-Sha256 $generated) -eq $r.bundleSha256)
        if (-not $r.bundleMatchesGradleOutput) { $problems.Add('release: embedded bundle differs from the Gradle-generated bundle') }
      }
    } elseif ($bundle) { $problems.Add('debug: unexpected embedded bundle (debug loads from Metro)') }
  } finally { $zip.Dispose() }

  # 16 KB zip alignment of uncompressed native libraries
  $za = & $zipalign -c -P 16 4 $apk 2>&1 | Out-String
  $r.zipalign16k = $LASTEXITCODE -eq 0
  if (-not $r.zipalign16k) { $problems.Add("$v`: zipalign -c -P 16 4 failed: $($za.Trim())") }

  # Preserve
  $dest = Join-Path $art "apk\pte-harness-$v-$short.apk"
  Copy-Item $apk $dest -Force
  "$($r.sha256)  $(Split-Path $dest -Leaf)" | Set-Content "$dest.sha256" -Encoding ascii
  $r.artifact = $dest.Substring($harness.Length + 1)

  if ($v -eq 'release') {
    $maps = [ordered]@{
      composed = Join-Path $android 'app\build\generated\sourcemaps\react\release\index.android.bundle.map'
      packager = Join-Path $android 'app\build\intermediates\sourcemaps\react\release\index.android.bundle.packager.map'
      hermes = Join-Path $android 'app\build\intermediates\sourcemaps\react\release\index.android.bundle.compiler.map'
    }
    $r.sourceMaps = [ordered]@{}
    foreach ($k in $maps.Keys) {
      if (Test-Path $maps[$k]) {
        $to = Join-Path $art "release-maps\pte-harness-release-$short.$k.map"
        Copy-Item $maps[$k] $to -Force
        $r.sourceMaps[$k] = [ordered]@{ path = $to.Substring($harness.Length + 1); sha256 = Get-Sha256 $to }
      } else { $r.sourceMaps[$k] = $null }
    }
    if (-not $r.sourceMaps.packager) { $problems.Add('release: Gradle packager source map not found') }
    $mapping = Join-Path $android 'app\build\outputs\mapping\release\mapping.txt'
    if (Test-Path $mapping) {
      $to = Join-Path $art "r8\pte-harness-release-$short.mapping.txt"
      Copy-Item $mapping $to -Force
      $r.r8Mapping = [ordered]@{ path = $to.Substring($harness.Length + 1); sha256 = Get-Sha256 $to; bytes = (Get-Item $to).Length }
    } else { $r.r8Mapping = $null; $problems.Add('release: R8 mapping.txt not found') }
  }
  $buildReport = Join-Path $art "reports\build-$v.json"
  $r.build = if (Test-Path $buildReport) { Get-Content $buildReport -Raw | ConvertFrom-Json } else { $null }
  $results[$v] = $r
}

$report = [ordered]@{
  tool = 'verify-apk.ps1'
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  provenance = [ordered]@{
    sourceCommit = $git.head
    workingTreeDirty = $git.dirty
    lockfileSha256 = $lockSha
    packedFromCommit = $manifest.sourceCommit
    packedArchives = @($manifest.packages | ForEach-Object { [ordered]@{ name = $_.name; file = $_.file; sha256 = $_.sha256 } })
    buildCommands = @(
      '. scripts/env.ps1 -Gradle; npx expo prebuild --platform android --no-install',
      'pwsh -NoProfile -File scripts/build-android.ps1 -Variant debug [-Offline]',
      'pwsh -NoProfile -File scripts/build-android.ps1 -Variant release [-Offline]'
    )
    toolchain = [ordered]@{ buildTools = '37.0.0'; jdk = (& (Join-Path $env:JAVA_HOME 'bin\java.exe') -version 2>&1 | Select-Object -First 1).ToString() }
  }
  signingKeystore = [ordered]@{
    file = 'android/app/debug.keystore'
    identicalToExpoTemplateDebugKeystore = $keystoreIsTemplate
    certSha256 = $keystoreSha256
    owner = $keystoreOwner
  }
  apks = $results
  problems = $problems
}
if (-not $keystoreIsTemplate) { $problems.Add('debug.keystore differs from the Expo template keystore') }
$out = Join-Path $art 'reports\apk-verification.json'
$report | ConvertTo-Json -Depth 6 | Set-Content $out -Encoding utf8
$report | ConvertTo-Json -Depth 6
if ($problems.Count) { Write-Host "PTE_APK_VERIFY FAILED ($($problems.Count) problems)"; exit 1 }
Write-Host "PTE_APK_VERIFY ok ($($Variants -join ', '))"
