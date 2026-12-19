# S1 UI helper. Every device command goes through adb-safe.ps1 (focus check before input).
#   s1-ui.ps1 -Session <S> dump [-Filter <regex>]          compact list of on-screen nodes
#   s1-ui.ps1 -Session <S> tap -Id <testID> | -Text <regex> [-Index n]
#   s1-ui.ps1 -Session <S> find -Id <testID> | -Text <regex>   prints bounds and center
#   s1-ui.ps1 -Session <S> shot -Name <evidence name>      screenshot into the session evidence folder
param(
  [Parameter(Mandatory)][string]$Session,
  [Parameter(Mandatory, Position = 0)][ValidateSet('dump', 'tap', 'find', 'shot')][string]$Command,
  [string]$Id, [string]$Text, [int]$Index = 0, [string]$Filter, [string]$Name
)
. (Join-Path $PSScriptRoot 's1-lib.ps1')
$safe = Join-Path $PSScriptRoot 'adb-safe.ps1'
$ev = Join-Path $S1Root "$Session\evidence"

function Get-Nodes {
  $xml = (& pwsh -NoProfile -File $safe $Session exec-out uiautomator dump /dev/tty) -join "`n"
  if ($LASTEXITCODE -ne 0) { throw "uiautomator dump failed ($LASTEXITCODE)" }
  $xml = $xml -replace '(?s)UI hierchary dumped to.*$', ''
  $doc = [xml]$xml
  foreach ($n in $doc.SelectNodes('//node')) {
    if ($n.bounds -match '\[(\d+),(\d+)\]\[(\d+),(\d+)\]') {
      [pscustomobject]@{
        id = $n.'resource-id'; text = $n.text; desc = $n.'content-desc'; cls = ($n.class -replace '^.*\.', '')
        clickable = $n.clickable; checked = $n.checked; enabled = $n.enabled; focused = $n.focused
        x1 = [int]$Matches[1]; y1 = [int]$Matches[2]; x2 = [int]$Matches[3]; y2 = [int]$Matches[4]
        cx = [int](([int]$Matches[1] + [int]$Matches[3]) / 2); cy = [int](([int]$Matches[2] + [int]$Matches[4]) / 2)
      }
    }
  }
}
function Find-Node {
  $nodes = @(Get-Nodes | Where-Object { ($Id -and $_.id -eq $Id) -or ($Text -and (($_.text -match $Text) -or ($_.desc -match $Text))) })
  if ($nodes.Count -le $Index) { throw "node not found: id='$Id' text='$Text' (matches: $($nodes.Count))" }
  $nodes[$Index]
}

switch ($Command) {
  'dump' {
    Get-Nodes | Where-Object { ($_.id -or $_.text -or $_.desc) -and (-not $Filter -or "$($_.id) $($_.text) $($_.desc)" -match $Filter) } |
      ForEach-Object { '{0,-28} {1,-14} [{2},{3}-{4},{5}] c={6} en={7} chk={8} f={9} | {10} | {11}' -f $_.id, $_.cls, $_.x1, $_.y1, $_.x2, $_.y2, $_.clickable, $_.enabled, $_.checked, $_.focused, $_.text, $_.desc }
  }
  'find' { $n = Find-Node; $n | Format-List | Out-String }
  'tap' {
    $n = Find-Node
    & pwsh -NoProfile -File $safe $Session shell input tap $n.cx $n.cy
    if ($LASTEXITCODE -ne 0) { throw "tap refused or failed ($LASTEXITCODE)" }
    "tapped '$($n.id)$($n.text)' at $($n.cx),$($n.cy)"
  }
  'shot' {
    $f = Join-Path $ev "$Name.png"
    & pwsh -NoProfile -File $safe $Session --pte-out $f exec-out screencap -p
    if ($LASTEXITCODE -ne 0) { throw "screencap failed ($LASTEXITCODE)" }
    $f
  }
}
