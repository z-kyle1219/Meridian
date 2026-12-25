$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$pythonExe = Join-Path $projectRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    $pythonExe = "python"
}

$apiHost = if ($env:MERIDIAN_API_HOST) { $env:MERIDIAN_API_HOST } else { "127.0.0.1" }
$apiPort = if ($env:MERIDIAN_API_PORT) { $env:MERIDIAN_API_PORT } else { "18140" }

$typstRoot = Join-Path $projectRoot '.tmp/typst-0.13.1'
$typstBin = Join-Path $typstRoot 'typst-x86_64-pc-windows-msvc/typst.exe'
$typstFonts = Join-Path $typstRoot 'fonts'
if (!$env:MERIDIAN_TYPST_BIN -and (Test-Path $typstBin)) {
    $env:MERIDIAN_TYPST_BIN = $typstBin
}
if (!$env:MERIDIAN_TYPST_FONT_DIR -and (Test-Path $typstFonts)) {
    $env:MERIDIAN_TYPST_FONT_DIR = $typstFonts
}
if (!$env:MERIDIAN_TYPST_BIN -and !(Get-Command typst -ErrorAction SilentlyContinue)) {
    Write-Warning 'PDF export requires Typst. Install it on PATH or set MERIDIAN_TYPST_BIN and MERIDIAN_TYPST_FONT_DIR.'
}

Write-Host "Starting Meridian API on http://${apiHost}:${apiPort} (Vite dev proxy on http://127.0.0.1:18141)..."
& $pythonExe -m uvicorn backend.app.main:app --host $apiHost --port $apiPort --reload --reload-dir backend
