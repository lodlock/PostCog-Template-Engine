# Shared helpers for the Stage 3C device session journal. Dot-source only.
# The journal lives in docs/stage3/s1/sessions/<session>/ inside the worktree:
#   state.json        current state (original values, modifications, device files, tests)
#   operations.jsonl  append-only log of every adb command and session event
#   journal.md        human-readable view, regenerated after every change
#   evidence/         logcat excerpts, screenshots, dumps
# state.json is replaced atomically (write to a temporary file, then rename), so an interruption
# leaves either the old or the new state, never a partial file.

$ErrorActionPreference = 'Stop'
$S1Harness = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$S1Worktree = (Resolve-Path (Join-Path $S1Harness '..\..')).Path
# PTE_S1_ROOT redirects the journal for the wrapper's own policy self-test only.
$S1Root = if ($env:PTE_S1_ROOT) { $env:PTE_S1_ROOT } else { Join-Path $S1Worktree 'docs\stage3\s1\sessions' }
$S1Package = 'com.postcog.pte.harness'

# Machine- and device-identifying values (the full adb path, the device serial) are kept out of
# the committed journal, in the gitignored artifacts folder. The committed state records the adb
# path with %ProgramData%/%USERPROFILE% placeholders and only a masked serial.
function Get-S1LocalPath([string]$Session) { Join-Path $S1Harness "artifacts\s1-sessions\$Session\local.json" }
function Read-S1Local([string]$Session) {
  $p = Get-S1LocalPath $Session
  if (-not (Test-Path -LiteralPath $p)) { throw "local session file missing: $p" }
  Get-Content -LiteralPath $p -Raw | ConvertFrom-Json -AsHashtable
}
function Write-S1Local([string]$Session, $Local) {
  $p = Get-S1LocalPath $Session
  New-Item -ItemType Directory -Force -Path (Split-Path $p) | Out-Null
  $Local | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$p.tmp" -Encoding utf8
  Move-Item -LiteralPath "$p.tmp" -Destination $p -Force
}
function ConvertTo-S1PortablePath([string]$Path) {
  $Path.Replace($env:ProgramData, '%ProgramData%').Replace([Environment]::GetFolderPath('UserProfile'), '%USERPROFILE%').Replace($S1Worktree, '<worktree>')
}
function Get-S1MaskedSerial([string]$Serial) {
  $h = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($Serial))).Substring(0, 8).ToLower()
  "{0}…{1} (sha256:{2})" -f $Serial.Substring(0, [Math]::Min(2, $Serial.Length)), $Serial.Substring([Math]::Max(0, $Serial.Length - 2)), $h
}

function Get-S1Dir([string]$Session) {
  if ($Session -notmatch '^s1-\d{8}T\d{4}Z-[0-9a-f]{4}$') { throw "invalid session id '$Session'" }
  $d = Join-Path $S1Root $Session
  if (-not (Test-Path -LiteralPath (Join-Path $d 'state.json'))) { throw "no journal for session $Session at $d" }
  $d
}

function Read-S1State([string]$Session) {
  Get-Content -LiteralPath (Join-Path (Get-S1Dir $Session) 'state.json') -Raw | ConvertFrom-Json -AsHashtable
}

function Write-S1State($State) {
  $d = Join-Path $S1Root $State.session
  $State.updatedAt = (Get-Date).ToUniversalTime().ToString('o')
  $tmp = Join-Path $d 'state.json.tmp'
  $State | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $tmp -Encoding utf8
  Move-Item -LiteralPath $tmp -Destination (Join-Path $d 'state.json') -Force
  Write-S1Markdown $State
}

function Add-S1Op([string]$Session, $Op) {
  $o = [ordered]@{ at = (Get-Date).ToUniversalTime().ToString('o') }
  foreach ($k in $Op.Keys) { $o[$k] = $Op[$k] }
  $Op = $o
  $line = $Op | ConvertTo-Json -Depth 8 -Compress
  Add-Content -LiteralPath (Join-Path $S1Root "$Session\operations.jsonl") -Value $line -Encoding utf8
}

function Add-S1Modification($State, [string]$Kind, [string]$Description, [string]$Restore) {
  $id = 'm{0:d3}' -f (@($State.modifications).Count + 1)
  $State.modifications = @($State.modifications) + @([ordered]@{
    id = $id; at = (Get-Date).ToUniversalTime().ToString('o'); kind = $Kind
    description = $Description; restore = $Restore; restored = $false; restoredAt = $null
  })
  $id
}

function Get-S1ServerIdentity {
  $c = @(Get-NetTCPConnection -LocalPort 5037 -State Listen -ErrorAction SilentlyContinue)
  if ($c.Count -eq 0) { return $null }
  $ownerPids = @($c.OwningProcess | Sort-Object -Unique)
  if ($ownerPids.Count -ne 1) { return [ordered]@{ error = "several owners on 5037: $($ownerPids -join ',')" } }
  $p = Get-Process -Id $ownerPids[0]
  [ordered]@{ pid = $p.Id; path = $p.Path; startUtc = $p.StartTime.ToUniversalTime().ToString('o') }
}

# ConvertFrom-Json turns ISO timestamps into DateTime; compare instants, never strings.
function Test-S1SameInstant($a, $b) {
  if ($null -eq $a -or $null -eq $b) { return $false }
  ([datetime]$a).ToUniversalTime().Ticks -eq ([datetime]$b).ToUniversalTime().Ticks
}

function Format-S1Table($rows, [string[]]$cols) {
  if (-not $rows -or @($rows).Count -eq 0) { return "_none_`n" }
  $out = '| ' + ($cols -join ' | ') + " |`n|" + (($cols | ForEach-Object { '---' }) -join '|') + "|`n"
  foreach ($r in $rows) { $out += '| ' + (($cols | ForEach-Object { ("$($r[$_])" -replace '\|', '\|' -replace "`r?`n", ' ') }) -join ' | ') + " |`n" }
  $out
}

function Write-S1Markdown($State) {
  $d = Join-Path $S1Root $State.session
  $md = @"
# Stage 3C S1 session journal: $($State.session)

Generated from ``state.json`` after every change; ``operations.jsonl`` is the append-only command log.
Status: **$($State.status)**. Last update: $($State.updatedAt).

## Recovery (if the agent session is interrupted)

See [RECOVERY.md](../../RECOVERY.md). In short, from the harness directory:

``````powershell
pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session $($State.session)          # dry run: lists what would be undone
pwsh -NoProfile -File scripts/device/s1-recover.ps1 -Session $($State.session) -Apply   # undoes only what this journal records
``````

## Build under test

$(Format-S1Table @($State.apks.release, $State.apks.debug) @('variant','file','sha256','size'))
Commit: ``$($State.commit)``

## adb server (must not change)

$(Format-S1Table @($State.adb) @('path','version','pid','startUtc','sha256'))

## Device

$(if ($State.device) { Format-S1Table @($State.device) @($State.device.Keys) } else { "_not yet recorded (pre-device)_`n" })

## Original values (recorded before any change)

$(if ($State.original) { ($State.original.GetEnumerator() | ForEach-Object { "- **$($_.Key)**: ``$((("$($_.Value)") -replace "`r?`n", ' / '))``" }) -join "`n" } else { '_not yet recorded_' })

## Modifications and their restoration

$(Format-S1Table $State.modifications @('id','at','kind','description','restore','restored','restoredAt'))
## Session-owned device files

$(Format-S1Table $State.deviceFiles @('path','createdAt','sha256','removed'))
## Session-owned computer files (retained through Stage 3C)

$(Format-S1Table $State.localFiles @('path','sha256','size','note'))
## Session-owned processes

$(Format-S1Table $State.processes @('role','pid','startUtc','exe','port','stopped'))
## Flags

$(($State.flags.GetEnumerator() | ForEach-Object { "- $($_.Key): ``$($_.Value)``" }) -join "`n")

## Tests

$(Format-S1Table ($State.tests.GetEnumerator() | Sort-Object Key | ForEach-Object { [ordered]@{ id = $_.Key; status = $_.Value.status; at = $_.Value.at; notes = $_.Value.notes; evidence = $_.Value.evidence } }) @('id','status','at','notes','evidence'))
Status values: pass, fail, blocked, not-applicable, not-executed.

## Remaining work

$((@($State.remaining) | ForEach-Object { "- $_" }) -join "`n")
"@
  Set-Content -LiteralPath (Join-Path $d 'journal.md') -Value $md -Encoding utf8
}
