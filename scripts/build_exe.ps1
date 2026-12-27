$ErrorActionPreference = 'Stop'
$proj = Split-Path -Parent $PSScriptRoot
Set-Location $proj

if (-not (Test-Path "$proj\dist\index.html")) {
  npm run build
}

python -m PyInstaller `
  --noconfirm --clean --onefile `
  --name ImgLens `
  --icon "$proj\assets\icon.ico" `
  --distpath "$proj\release" `
  --workpath "$proj\build" `
  --specpath "$proj\build" `
  --add-data "$proj\dist;dist" `
  "$proj\launcher.py"

$exe = Join-Path $proj 'release\ImgLens.exe'
$mb = [math]::Round((Get-Item $exe).Length / 1MB, 1)
Write-Output "DONE: $exe ($mb MB)"
