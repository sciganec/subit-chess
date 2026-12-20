# Phase-1 SPRT queue (Windows / PowerShell)
# One hook per run against base, in priority order.
# Usage:
#   powershell -ExecutionPolicy Bypass -File bench/sprt_queue.ps1
#   $env:WORKERS=8; powershell -ExecutionPolicy Bypass -File bench/sprt_queue.ps1 gravity capthist
# Results: results/sprt_<hook>.json

param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$Hooks
)

$ErrorActionPreference = 'Continue'
$workers = if ($env:WORKERS) { [int]$env:WORKERS } else { 1 }
New-Item -ItemType Directory -Force -Path results | Out-Null

if (-not $Hooks -or $Hooks.Count -eq 0) {
  $Hooks = @('gravity','capthist','cont1','cont12','probcut','singular','kingdanger','hanging','pawnthreat')
}

foreach ($h in $Hooks) {
  Write-Host "== $h vs base =="
  node bench/match.mjs --a $h --b base --sprt --nodes 25000 --elo0 0 --elo1 15 --games 2000 --seed 31 `
    --suite bench/fens/openings.epd --variety --workers $workers --quiet --out "results/sprt_$h.json"
}
