# Stage 3C S1 recovery: undoes only what the session journal records as done and not yet undone.
#
#   pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session <S>          # dry run (default): prints the plan
#   pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session <S> -Apply   # performs it, then verifies
#
# Scope, by construction:
#   - stops only the Metro process tree whose PID and start time the journal recorded;
#   - removes only the adb reverse rule the journal recorded (tcp:<chosen port>);
#   - deletes only device files the journal recorded as created by this session;
#   - restores only the per-app locale of com.postcog.pte.harness, and only if this session changed it;
#   - force-stops the harness app (com.postcog.pte.harness) so it is not left in the foreground.
# It never uninstalls the harness (kept between sessions), never clears data, never touches global
# settings, other packages, other reverse rules or the adb server. Every device command goes
# through adb-safe.ps1, so the same checks apply (recorded adb server, confirmed serial).
param([Parameter(Mandatory)][string]$Session, [switch]$Apply)
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$safe = Join-Path $PSScriptRoot 'adb-safe.ps1'
$st = Read-S1State $Session

$plan = [System.Collections.Generic.List[object]]::new()
foreach ($pr in @($st.processes | Where-Object { -not $_.stopped })) { $plan.Add(@{ what = "stop Metro wrapper PID $($pr.pid) (started $($pr.startUtc)) and its child processes"; kind = 'metro' }) }
foreach ($m in @($st.modifications | Where-Object { -not $_.restored })) {
  switch ($m.kind) {
    'reverse' { $plan.Add(@{ what = "remove reverse rule ($($m.id)): $($m.restore)"; kind = 'reverse'; args = @('reverse', '--remove', "tcp:$($st.metroPortCandidate)") }) }
    'device-file' { $path = $m.description -replace '^created ', ''; $plan.Add(@{ what = "delete session file $path ($($m.id))"; kind = 'file'; args = @('shell', 'rm', $path); id = $m.id }) }
    'app-locale' { $plan.Add(@{ what = "restore per-app locale ($($m.id)); original: $($st.original.appLocales)"; kind = 'locale'; id = $m.id }) }
    default { $plan.Add(@{ what = "no automatic action for $($m.kind) ($($m.id)): $($m.restore)"; kind = 'info' }) }
  }
}
if ($st.flags.harnessInstalledBySession) { $plan.Add(@{ what = 'force-stop com.postcog.pte.harness (app stays installed)'; kind = 'stop-app'; args = @('shell', 'am', 'force-stop', $S1Package) }) }

"Session $Session, status $($st.status)"
if ($plan.Count -eq 0) { 'Nothing to undo.' }
$plan | ForEach-Object { " - $($_.what)" }
if (-not $Apply) { "`nDry run. Re-run with -Apply to perform the actions above."; return }

foreach ($a in $plan) {
  switch ($a.kind) {
    'metro' { & pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') metro-stop -Session $Session }
    { $_ -in 'reverse', 'file', 'stop-app' } { & pwsh -NoProfile -File $safe $Session @($a.args); if ($LASTEXITCODE -ne 0) { "FAILED: $($a.what)" } }
    'locale' {
      $orig = $st.original.appLocales
      $target = if ($orig -match 'Locales:\s*\[(.*?)\]') { $Matches[1] } else { '' }
      & pwsh -NoProfile -File $safe $Session shell cmd locale set-app-locales $S1Package --locales "$target"
      if ($LASTEXITCODE -eq 0) { $s2 = Read-S1State $Session; foreach ($m in $s2.modifications) { if ($m.id -eq $a.id) { $m.restored = $true; $m.restoredAt = (Get-Date).ToUniversalTime().ToString('o') } }; Write-S1State $s2 }
    }
  }
}
Add-S1Op $Session @{ event = 'recover'; actions = @($plan | ForEach-Object { $_.what }) }

"`nVerification:"
& pwsh -NoProfile -File $safe $Session reverse --list
if ($st.flags.harnessInstalledBySession) { & pwsh -NoProfile -File $safe $Session shell cmd locale get-app-locales $S1Package }
& pwsh -NoProfile -File $safe $Session shell ls -la /data/local/tmp
"Recorded original reverse list: $($st.original.reverseList)"
"Recorded original per-app locale: $($st.original.appLocales)"
