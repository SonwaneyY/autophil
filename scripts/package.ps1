# Packages the AutoPhil core extension into an upload-ready zip for the
# Chrome Web Store. Run from the repo root:  powershell -File scripts\package.ps1
#
# Output: dist\autophil-<version>.zip  (manifest.json at the zip root)

$ErrorActionPreference = "Stop"

# Resolve repo root (parent of this script's folder) and work from there.
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Read version from manifest.
$manifest = Get-Content -Raw -Path "manifest.json" | ConvertFrom-Json
$version  = $manifest.version
Write-Host "Packaging AutoPhil v$version"

# Only these paths ship. Everything else (docs, STRATEGY.md, .git, scripts) is excluded.
$include = @("manifest.json", "src", "LICENSE")

foreach ($item in $include) {
  if (-not (Test-Path $item)) { throw "Missing required path: $item" }
}

# Guard: the core build must not contain the AI module.
if (Test-Path "src\ai") {
  throw "src\ai present - this is not the core build. Package from chore/rebrand-autophil or master."
}

# Stage into a clean folder so the zip has exactly the right contents at its root.
$dist  = Join-Path $root "dist"
$stage = Join-Path $dist "stage"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

foreach ($item in $include) {
  Copy-Item -Path $item -Destination $stage -Recurse
}

$zip = Join-Path $dist "autophil-$version.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip

Remove-Item -Recurse -Force $stage
Write-Host "Built $zip"
