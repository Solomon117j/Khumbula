[CmdletBinding()]
param(
  [ValidateSet("auto", "docker", "python")]
  [string]$BackendMode = "auto",

  [switch]$NoChrome,

  [switch]$SkipBuild,

  [string]$ChromePath
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$RuntimeDir = Join-Path $RepoRoot "runtime"
$ChromeProfileDir = Join-Path $RuntimeDir "chrome-dev-profile"

function Write-Step {
  param([string]$Message)
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Get-ChromeExecutable {
  param([string]$RequestedPath)

  if ($RequestedPath) {
    if (Test-Path $RequestedPath) {
      return (Resolve-Path $RequestedPath).Path
    }
    throw "Chrome executable not found at: $RequestedPath"
  }

  $candidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
  )

  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) {
      return $candidate
    }
  }

  throw "Google Chrome was not found. Pass -ChromePath to point to chrome.exe."
}

function Wait-ForHttpOk {
  param(
    [string]$Url,
    [int]$TimeoutSeconds = 45
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)

  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
        return
      }
    } catch {
      Start-Sleep -Seconds 1
    }
  }

  throw "Timed out waiting for $Url"
}

function Resolve-BackendMode {
  param([string]$RequestedMode)

  if ($RequestedMode -ne "auto") {
    return $RequestedMode
  }

  $dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
  if (-not $dockerCommand) {
    return "python"
  }

  try {
    & docker info | Out-Null
    if ($LASTEXITCODE -eq 0) {
      return "docker"
    }
  } catch {
  }

  return "python"
}

function Restart-DockerBackend {
  param([switch]$SkipImageBuild)

  Write-Step "Restarting Docker backend"
  try {
    & docker compose down | Out-Host
  } catch {
    Write-Host "Docker compose down reported an error. Continuing with startup." -ForegroundColor Yellow
  }

  if ($SkipImageBuild) {
    & docker compose up -d | Out-Host
  } else {
    & docker compose up -d --build | Out-Host
  }

  Wait-ForHttpOk "http://127.0.0.1:8000/health"
  Wait-ForHttpOk "http://127.0.0.1:8001/health"
}

function Get-PythonExecutable {
  $venvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"
  if (Test-Path $venvPython) {
    return (Resolve-Path $venvPython).Path
  }

  $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
  if ($pythonCommand) {
    return $pythonCommand.Source
  }

  throw "Python was not found. Install Python or create .venv before using python backend mode."
}

function Stop-PythonBackendProcesses {
  $patterns = @(
    "uvicorn api.main:app",
    "uvicorn webhooks.main:app",
    "worker/worker.py",
    "worker\\worker.py"
  )

  $processes = Get-CimInstance Win32_Process | Where-Object {
    $commandLine = $_.CommandLine
    $_.Name -match "^python(w)?\.exe$" -and $commandLine -and ($patterns | Where-Object { $commandLine -like "*$_*" })
  }

  foreach ($process in $processes) {
    try {
      Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
      Write-Host "Stopped python backend process $($process.ProcessId)" -ForegroundColor DarkYellow
    } catch {
      Write-Host "Could not stop process $($process.ProcessId): $($_.Exception.Message)" -ForegroundColor Yellow
    }
  }
}

function Start-PythonProcess {
  param(
    [string]$PythonExe,
    [string[]]$Arguments,
    [string]$StdoutPath,
    [string]$StderrPath
  )

  if (Test-Path $StdoutPath) {
    Remove-Item -LiteralPath $StdoutPath -Force
  }
  if (Test-Path $StderrPath) {
    Remove-Item -LiteralPath $StderrPath -Force
  }

  Start-Process -FilePath $PythonExe `
    -ArgumentList $Arguments `
    -WorkingDirectory $RepoRoot `
    -RedirectStandardOutput $StdoutPath `
    -RedirectStandardError $StderrPath `
    -PassThru | Out-Null
}

function Restart-PythonBackend {
  Write-Step "Restarting Python backend"
  New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null

  $pythonExe = Get-PythonExecutable
  Stop-PythonBackendProcesses

  Start-PythonProcess `
    -PythonExe $pythonExe `
    -Arguments @("-m", "uvicorn", "api.main:app", "--host", "127.0.0.1", "--port", "8000") `
    -StdoutPath (Join-Path $RuntimeDir "api.out.log") `
    -StderrPath (Join-Path $RuntimeDir "api.err.log")

  Start-PythonProcess `
    -PythonExe $pythonExe `
    -Arguments @("-m", "uvicorn", "webhooks.main:app", "--host", "127.0.0.1", "--port", "8001") `
    -StdoutPath (Join-Path $RuntimeDir "webhooks.out.log") `
    -StderrPath (Join-Path $RuntimeDir "webhooks.err.log")

  Start-PythonProcess `
    -PythonExe $pythonExe `
    -Arguments @("worker/worker.py") `
    -StdoutPath (Join-Path $RuntimeDir "worker.out.log") `
    -StderrPath (Join-Path $RuntimeDir "worker.err.log")

  Wait-ForHttpOk "http://127.0.0.1:8000/health"
  Wait-ForHttpOk "http://127.0.0.1:8001/health"
}

function Stop-ChromeDevProfileProcesses {
  param([string]$ProfilePath)

  $escapedPath = [Regex]::Escape($ProfilePath)
  $processes = Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'" | Where-Object {
    $_.CommandLine -match $escapedPath
  }

  foreach ($process in $processes) {
    try {
      Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
      Write-Host "Stopped Chrome dev process $($process.ProcessId)" -ForegroundColor DarkYellow
    } catch {
      Write-Host "Could not stop Chrome process $($process.ProcessId): $($_.Exception.Message)" -ForegroundColor Yellow
    }
  }
}

function Restart-ChromeWithExtension {
  param([string]$ChromeExe)

  Write-Step "Restarting Chrome dev profile with Khumbuto loaded"
  New-Item -ItemType Directory -Path $ChromeProfileDir -Force | Out-Null
  Stop-ChromeDevProfileProcesses -ProfilePath $ChromeProfileDir

  $arguments = @(
    "--user-data-dir=$ChromeProfileDir",
    "--disable-extensions-except=$RepoRoot",
    "--load-extension=$RepoRoot",
    "--no-first-run",
    "--no-default-browser-check",
    "--new-window",
    "chrome://extensions/"
  )

  Start-Process -FilePath $ChromeExe -ArgumentList $arguments | Out-Null
}

Set-Location $RepoRoot
New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null

$effectiveMode = Resolve-BackendMode -RequestedMode $BackendMode
Write-Step "Using backend mode: $effectiveMode"

switch ($effectiveMode) {
  "docker" { Restart-DockerBackend -SkipImageBuild:$SkipBuild }
  "python" { Restart-PythonBackend }
  default { throw "Unsupported backend mode: $effectiveMode" }
}

if (-not $NoChrome) {
  $chromeExe = Get-ChromeExecutable -RequestedPath $ChromePath
  Restart-ChromeWithExtension -ChromeExe $chromeExe
}

Write-Host ""
Write-Host "Khumbuto dev environment is ready." -ForegroundColor Green
Write-Host "API health:      http://127.0.0.1:8000/health"
Write-Host "Webhook health:  http://127.0.0.1:8001/health"
Write-Host "Chrome profile:  $ChromeProfileDir"
Write-Host ""
Write-Host "Tip: use -BackendMode docker or -BackendMode python to force a mode." -ForegroundColor DarkGray
