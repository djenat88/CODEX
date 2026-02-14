$ErrorActionPreference = 'Stop'

function Resolve-ProjectRoot {
  param([string]$Start = (Get-Location).Path)

  $candidates = @(
    (Join-Path $Start 'codex'),
    $Start
  )

  foreach ($cand in $candidates) {
    $pkg = Join-Path $cand 'package.json'
    if (Test-Path $pkg) {
      $raw = Get-Content $pkg -Raw
      if ($raw -match '"proxy"\s*:\s*"') {
        return $cand
      }
    }
  }

  throw "Could not find a package.json with a proxy script. Run from repo root or ensure ./codex/package.json exists."
}

$proj = Resolve-ProjectRoot
Write-Host "[run-proxy] project: $proj"

npm --prefix $proj run proxy
