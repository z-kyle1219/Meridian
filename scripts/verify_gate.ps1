param(
    [string]$DowngradeTo = "",
    [switch]$WithLiveSmoke,
    [switch]$SkipFrontend
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$pythonExe = Join-Path $projectRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
    throw "Missing virtualenv interpreter: $pythonExe"
}

$runsDir = Join-Path $projectRoot "testing\runs"
New-Item -ItemType Directory -Force -Path $runsDir | Out-Null

function Load-DotEnvIfUnset([string]$Path) {
    if (-not (Test-Path $Path)) {
        return
    }
    foreach ($rawLine in Get-Content $Path) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith("#")) {
            continue
        }
        $idx = $line.IndexOf("=")
        if ($idx -lt 1) {
            continue
        }
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            $val = $val.Substring(1, $val.Length - 2)
        }
        if (-not (Get-Item -Path "Env:$key" -ErrorAction SilentlyContinue)) {
            Set-Item -Path "Env:$key" -Value $val
        }
    }
}

function Invoke-NativeCapture([string]$Executable, [string[]]$Arguments, [string]$WorkingDir = $projectRoot) {
    $prevLocation = Get-Location
    $prevPref = $ErrorActionPreference
    try {
        Set-Location $WorkingDir
        $ErrorActionPreference = "Continue"
        $output = & $Executable @Arguments 2>&1 | ForEach-Object { $_.ToString() }
        $exitCode = $LASTEXITCODE
        return @{
            Output   = $output
            ExitCode = $exitCode
        }
    }
    finally {
        $ErrorActionPreference = $prevPref
        Set-Location $prevLocation
    }
}

# 1. Load local secrets without printing them
Load-DotEnvIfUnset (Join-Path $projectRoot ".env.meridian.local")
Load-DotEnvIfUnset (Join-Path $projectRoot ".env")

# 2. Construct and strictly validate meridian_test connection URL
if (-not $env:MERIDIAN_DATABASE_URL) {
    if (-not $env:POSTGRES_PASSWORD) {
        throw "POSTGRES_PASSWORD is not set (expected in .env.meridian.local or environment)."
    }
    $pgPort = if ($env:MERIDIAN_PG_PORT) { $env:MERIDIAN_PG_PORT } else { "5432" }
    $encodedPass = [System.Uri]::EscapeDataString($env:POSTGRES_PASSWORD)
    $env:MERIDIAN_DATABASE_URL = "postgresql+asyncpg://meridian:${encodedPass}@127.0.0.1:${pgPort}/meridian_test"
}

$dbCheck = Invoke-NativeCapture $pythonExe @("-c", "from backend.app.core.config import database_url; db = database_url().database; assert db == 'meridian_test', f'Refusing to run against {db}'; print(db)")
if ($dbCheck.ExitCode -ne 0) {
    throw "Database isolation check failed: $($dbCheck.Output -join "`n")"
}
Write-Host "[OK] Target test database verified: meridian_test"

# 3. Auto-detect local Typst binary and fonts (matches scripts/run_dev.ps1)
$typstRoot = Join-Path $projectRoot ".tmp\typst-0.13.1"
$typstBin = Join-Path $typstRoot "typst-x86_64-pc-windows-msvc\typst.exe"
$typstFonts = Join-Path $typstRoot "fonts"
if (-not $env:MERIDIAN_TYPST_BIN -and (Test-Path $typstBin)) {
    $env:MERIDIAN_TYPST_BIN = $typstBin
}
if (-not $env:MERIDIAN_TYPST_FONT_DIR -and (Test-Path $typstFonts)) {
    $env:MERIDIAN_TYPST_FONT_DIR = $typstFonts
}

# 4. Ensure meridian_test is migrated to head and has a single head
$upInitial = Invoke-NativeCapture $pythonExe @("-m", "alembic", "upgrade", "head")
if ($upInitial.ExitCode -ne 0) {
    $upInitial.Output | Write-Host
    throw "alembic upgrade head failed (exit=$($upInitial.ExitCode))"
}

$headsCheck = Invoke-NativeCapture $pythonExe @("-m", "alembic", "heads")
$headLines = @($headsCheck.Output | Where-Object { $_.Trim() -ne "" })
if ($headsCheck.ExitCode -ne 0 -or $headLines.Count -ne 1) {
    $headsCheck.Output | Write-Host
    throw "Expected single Alembic head, got $($headLines.Count) line(s)."
}
Write-Host "[OK] Alembic single head verified: $($headLines[0])"

# 5. Optional (mandatory on migration changes): data-seeded downgrade -> upgrade verification
if ($DowngradeTo) {
    Write-Host "[RUN] Seeding meridian_test via pytest before downgrade to $DowngradeTo..."
    $seedRun = Invoke-NativeCapture $pythonExe @("-m", "pytest", "-q")
    if ($seedRun.ExitCode -ne 0) {
        $seedRun.Output | Write-Host
        throw "Pre-downgrade pytest seeding failed (exit=$($seedRun.ExitCode))"
    }

    $downRes = Invoke-NativeCapture $pythonExe @("-m", "alembic", "downgrade", $DowngradeTo)
    $upRes = Invoke-NativeCapture $pythonExe @("-m", "alembic", "upgrade", "head")
    $headsRes = Invoke-NativeCapture $pythonExe @("-m", "alembic", "heads")

    $alembicLog = @(
        "# Pre-downgrade pytest seed exit=$($seedRun.ExitCode)"
        ""
        "`$ alembic downgrade $DowngradeTo (exit=$($downRes.ExitCode))"
        $downRes.Output
        ""
        "`$ alembic upgrade head (exit=$($upRes.ExitCode))"
        $upRes.Output
        ""
        "`$ alembic heads (exit=$($headsRes.ExitCode))"
        $headsRes.Output
    )
    $alembicLogPath = Join-Path $runsDir "latest-alembic.log"
    Set-Content -Path $alembicLogPath -Value $alembicLog -Encoding UTF8

    if ($downRes.ExitCode -ne 0 -or $upRes.ExitCode -ne 0 -or $headsRes.ExitCode -ne 0) {
        $alembicLog | Write-Host
        throw "Alembic downgrade/upgrade verification failed. See $alembicLogPath"
    }
    Write-Host "[PASS] Alembic downgrade -> upgrade logged to testing/runs/latest-alembic.log"
}

# 6. Full backend L1 + L2 pytest suite
Write-Host "[RUN] Full backend pytest suite (L1 + L2)..."
$prevLiveJd = $env:MERIDIAN_TEST_JD_LIVE
$env:MERIDIAN_TEST_JD_LIVE = "0"
try {
    $pytestRes = Invoke-NativeCapture $pythonExe @("-m", "pytest", "-v")
}
finally {
    if ($null -eq $prevLiveJd) {
        Remove-Item Env:MERIDIAN_TEST_JD_LIVE -ErrorAction SilentlyContinue
    }
    else {
        $env:MERIDIAN_TEST_JD_LIVE = $prevLiveJd
    }
}
$pytestLogPath = Join-Path $runsDir "latest-pytest.log"
Set-Content -Path $pytestLogPath -Value $pytestRes.Output -Encoding UTF8
if ($pytestRes.ExitCode -ne 0) {
    $pytestRes.Output | Select-Object -Last 30 | Write-Host
    throw "Backend pytest failed (exit=$($pytestRes.ExitCode)). See $pytestLogPath"
}
Write-Host "[PASS] Backend pytest logged to testing/runs/latest-pytest.log"

# 7. Frontend TypeScript typecheck + Vite production build (L3)
if (-not $SkipFrontend) {
    Write-Host "[RUN] Frontend build (tsc --noEmit && vite build)..."
    $frontendDir = Join-Path $projectRoot "frontend"
    $buildRes = Invoke-NativeCapture "npm.cmd" @("run", "build") $frontendDir
    $buildLogPath = Join-Path $runsDir "latest-frontend-build.log"
    Set-Content -Path $buildLogPath -Value $buildRes.Output -Encoding UTF8
    if ($buildRes.ExitCode -ne 0) {
        $buildRes.Output | Select-Object -Last 30 | Write-Host
        throw "Frontend build failed (exit=$($buildRes.ExitCode)). See $buildLogPath"
    }
    Write-Host "[PASS] Frontend build logged to testing/runs/latest-frontend-build.log"

    # 7b. Frontend static architecture & design-token guardrails
    Write-Host "[RUN] Frontend static architecture guardrails..."
    $guardScript = @"
from pathlib import Path
import re, sys

src = Path('frontend/src')
errors = []
hex_re = re.compile(r'#[0-9a-fA-F]{3,8}\b')
raw_fetch_re = re.compile(r'(?<!api)\bfetch\s*\(')
emoji_icons = ['\U0001f512', '\U0001f513', '\u270e', '\u2715', '\u270f', '\U0001f5d1']

for path in src.rglob('*'):
    if not path.is_file() or path.suffix not in {'.ts', '.tsx', '.css'}:
        continue
    rel = path.relative_to(src).as_posix()
    text = path.read_text(encoding='utf-8')
    if rel != 'styles/tokens.css' and hex_re.search(text):
        errors.append(f'{rel}: hardcoded hex color outside styles/tokens.css')
    if path.suffix in {'.ts', '.tsx'} and not rel.startswith('api/') and raw_fetch_re.search(text):
        errors.append(f'{rel}: raw fetch() call outside src/api/')
    if path.suffix == '.tsx':
        for ch in emoji_icons:
            if ch in text:
                errors.append(f'{rel}: emoji/dingbat icon {repr(ch)} found (use SVG from components/ui/Icons.tsx)')

if errors:
    print('\n'.join(errors))
    sys.exit(1)
print('OK: frontend static guardrails passed (0 violations)')
"@
    $guardRes = Invoke-NativeCapture $pythonExe @("-c", $guardScript)
    $guardLines = @("", "# Frontend static guardrails (exit=$($guardRes.ExitCode))") + $guardRes.Output
    Add-Content -Path $buildLogPath -Value $guardLines -Encoding UTF8
    if ($guardRes.ExitCode -ne 0) {
        $guardRes.Output | Write-Host
        throw "Frontend static architecture guardrails failed. See $buildLogPath"
    }
    Write-Host "[PASS] Frontend static architecture guardrails passed"
}

# 8. Optional L4 live smoke test
if ($WithLiveSmoke) {
    Write-Host "[RUN] L4 live dependency smoke suite..."
    $prevLiveJd = $env:MERIDIAN_TEST_JD_LIVE
    $env:MERIDIAN_TEST_JD_LIVE = "1"
    try {
        $liveRes = Invoke-NativeCapture $pythonExe @("-m", "pytest", "-v")
    }
    finally {
        if ($null -eq $prevLiveJd) {
            Remove-Item Env:MERIDIAN_TEST_JD_LIVE -ErrorAction SilentlyContinue
        }
        else {
            $env:MERIDIAN_TEST_JD_LIVE = $prevLiveJd
        }
    }
    $liveLogPath = Join-Path $runsDir "latest-live-smoke.log"
    Set-Content -Path $liveLogPath -Value $liveRes.Output -Encoding UTF8
    if ($liveRes.ExitCode -ne 0) {
        $liveRes.Output | Select-Object -Last 30 | Write-Host
        throw "L4 live smoke failed (exit=$($liveRes.ExitCode)). See $liveLogPath"
    }
    Write-Host "[PASS] L4 live smoke logged to testing/runs/latest-live-smoke.log"
}

Write-Host "[DONE] All requested Meridian verification gates passed."
