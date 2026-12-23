# Stage 3C S1 recovery: undoes only what the session journal records, after reconciling any
# interrupted (pending) operation against the actual device and computer state.
#
#   pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session <S>          # reconcile + dry run (default)
#   pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session <S> -Apply   # reconcile, perform, verify
#
# Step 1, reconciliation (read-only queries; also in a dry run): every 'pending' operation (intent
# journaled, outcome unknown) is checked against reality and becomes 'applied' or 'not-applied';
# every 'restore-pending' one becomes 'restored' or stays 'applied'. A query that cannot decide
# leaves the entry pending, and it is reported for a manual check; it is never assumed either way.
#
# Step 2, restoration of 'applied' entries only:
#   - Metro: stop only the process tree recorded by PID and start time, or found by its command line
#     (this harness's pte.ps1 and the session port);
#   - the session's adb reverse rule (tcp:<chosen port>) only;
#   - session-created device files only (names contain the session id);
#   - the harness's per-app locale, back to the value recorded before the session's first change;
#   - force-stop com.postcog.pte.harness so it is not left in front.
# Never: uninstall, clear data, global settings, other packages, other reverse rules, the adb server.
# Every device command goes through adb-safe.ps1, so the same checks apply.
param([Parameter(Mandatory)][string]$Session, [switch]$Apply)
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$safe = Join-Path $PSScriptRoot 'adb-safe.ps1'
if (Test-S1SessionClosed $Session) { "STOP: session $Session is closed evidence; there is nothing to recover. Nothing was sent to the phone."; exit 96 }

try { $ctx = New-S1Context $Session } catch { "STOP: $($_.Exception.Message). Nothing was sent to the phone."; exit 91 }
"Session $Session, status $($ctx.st.status)"
"`nReconciliation of interrupted operations:"
$res = @(Resolve-S1Pending $ctx)
if ($res.Count) { $res | ForEach-Object { " - $_" } } else { ' - none pending' }
# As in adb-safe: a confirmed install makes the harness session-owned.
if (@($ctx.st.modifications | Where-Object { $_.kind -eq 'install' -and $_.state -eq 'applied' }).Count) { $ctx.st.flags.harnessInstalledBySession = $true }
Write-S1State $ctx.st
Add-S1Op $Session @{ event = 'recover-reconcile'; results = $res; apply = [bool]$Apply }
$st = $ctx.st

$plan = [System.Collections.Generic.List[object]]::new()
$undecided = @($st.modifications | Where-Object { $_.state -in 'pending', 'restore-pending' })
foreach ($m in @($st.modifications | Where-Object { $_.state -eq 'applied' })) {
  switch ($m.kind) {
    'host-process' { $plan.Add(@{ what = "stop session Metro ($($m.id), port $($m.verify.port))"; kind = 'metro' }) }
    'reverse' { $plan.Add(@{ what = "remove reverse rule tcp:$($m.verify.port) ($($m.id))"; kind = 'adb'; args = @('reverse', '--remove', "tcp:$($m.verify.port)") }) }
    'device-file' { $plan.Add(@{ what = "delete session file $($m.verify.path) ($($m.id))"; kind = 'adb'; args = @('shell', 'rm', $m.verify.path) }) }
    'app-locale' { if (-not ($plan | Where-Object { $_.kind -eq 'locale' })) { $plan.Add(@{ what = "restore per-app locale to '$($m.verify.original)' (recorded before the session's first change)"; kind = 'locale'; args = @(@('shell', 'cmd', 'locale', 'set-app-locales', $S1Package) + @(if ($m.verify.original) { '--locales', $m.verify.original })) }) } }
    default { $plan.Add(@{ what = "no automatic action for $($m.kind) ($($m.id)): $($m.restore)"; kind = 'info' }) }
  }
}
if ($st.flags.harnessInstalledBySession) { $plan.Add(@{ what = "force-stop $S1Package (the app stays installed)"; kind = 'adb'; args = @('shell', 'am', 'force-stop', $S1Package) }) }

"`nRestoration plan:"
if ($plan.Count -eq 0) { ' - nothing to undo' } else { $plan | ForEach-Object { " - $($_.what)" } }
if ($undecided.Count) {
  "`nNeeds a manual check (state could not be determined; nothing will be done to these):"
  $undecided | ForEach-Object { " - $($_.id) $($_.kind) [$($_.state)]: $($_.description); restore: $($_.restore)" }
}
if (-not $Apply) { "`nDry run. Re-run with -Apply to perform the restoration plan."; return }

foreach ($a in $plan) {
  switch ($a.kind) {
    'metro' { & pwsh -NoProfile -File (Join-Path $PSScriptRoot 's1-session.ps1') metro-stop -Session $Session }
    { $_ -in 'adb', 'locale' } { & pwsh -NoProfile -File $safe $Session @($a.args); if ($LASTEXITCODE -ne 0) { "FAILED (exit $LASTEXITCODE): $($a.what)" } }
  }
}
Add-S1Op $Session @{ event = 'recover-apply'; actions = @($plan | ForEach-Object { $_.what }) }

"`nVerification:"
$after = Read-S1State $Session
$after.modifications | Where-Object { $_.state -notin 'restored', 'not-applied' } | ForEach-Object { " - still $($_.state): $($_.id) $($_.kind) $($_.description)" }
& pwsh -NoProfile -File $safe $Session reverse --list
"Recorded original reverse list: $($st.original.reverseList)"
if ($st.flags.harnessInstalledBySession) { & pwsh -NoProfile -File $safe $Session shell cmd locale get-app-locales $S1Package; "Recorded locale before the session's first change: '$($st.flags.appLocaleBaseline)'" }
