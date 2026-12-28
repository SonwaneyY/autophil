# Packages the AutoPhil core extension into an upload-ready zip for the
# Chrome Web Store. Run from the repo root:  powershell -File scripts\package.ps1
#
# Output: dist\autophil-<version>.zip  (manifest.json at the zip root)
#         dist\unpacked\               (the same files, for "Load unpacked" / e2e)

$ErrorActionPreference = "Stop"

# Resolve repo root (parent of this script's folder) and work from there.
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Read version from manifest.
$manifest = Get-Content -Raw -Encoding UTF8 -Path "manifest.json" | ConvertFrom-Json
$version  = $manifest.version
Write-Host "Packaging AutoPhil v$version"

# Store limits, checked here so a bad manifest fails before upload.
if ($manifest.manifest_version -ne 3) { throw "manifest_version must be 3" }
if ($manifest.name.Length -gt 75) { throw "manifest name is over 75 characters" }
if ($manifest.description.Length -gt 132) { throw "manifest description is over 132 characters ($($manifest.description.Length))" }
foreach ($size in "16", "32", "48", "128") {
  if (-not (Test-Path $manifest.icons.$size)) { throw "Missing icon: $($manifest.icons.$size)" }
}

# Only these paths ship. Everything else (docs, tests, node_modules, STRATEGY.md, .git, scripts) is excluded.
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
$stage = Join-Path $dist "unpacked"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

foreach ($item in $include) {
  Copy-Item -Path $item -Destination $stage -Recurse
}

$zip = Join-Path $dist "autophil-$version.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }

# Compress-Archive on Windows PowerShell 5.1 writes entry names with
# backslashes ("src\popup.html"), which other platforms read as one odd file
# name instead of a folder path - the store would get an extension whose popup
# can't be found. Build the archive entry by entry with forward slashes.
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stream  = [System.IO.File]::Open($zip, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  $stageFull = (Resolve-Path $stage).Path
  Get-ChildItem -Path $stageFull -Recurse -File | Sort-Object FullName | ForEach-Object {
    $rel = $_.FullName.Substring($stageFull.Length + 1).Replace("\", "/")
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $archive.Dispose()
  $stream.Dispose()
}

# Verify what was written.
$check = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
  $names = $check.Entries | ForEach-Object { $_.FullName }
  if ($names -notcontains "manifest.json") { throw "manifest.json is not at the zip root" }
  if ($names | Where-Object { $_ -match "\\" }) { throw "zip contains backslash entry names" }
  Write-Host ("Built {0}  ({1} files, {2:N0} bytes)" -f $zip, $names.Count, (Get-Item $zip).Length)
} finally {
  $check.Dispose()
}
Write-Host "Unpacked copy: $stage"
