$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$pythonExe = Join-Path $projectRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    $pythonExe = "python"
}

$apiHost = if ($env:MERIDIAN_API_HOST) { $env:MERIDIAN_API_HOST } else { "127.0.0.1" }
$apiPort = if ($env:MERIDIAN_API_PORT) { $env:MERIDIAN_API_PORT } else { "18140" }

Write-Host "Starting Meridian API on http://${apiHost}:${apiPort} (Vite dev proxy on http://127.0.0.1:18141)..."
& $pythonExe -m uvicorn backend.app.main:app --host $apiHost --port $apiPort --reload --reload-dir backend
