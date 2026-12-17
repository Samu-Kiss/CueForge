# CueForge launcher for Windows. Run through CueForge.bat in the repository root.
#   CueForge.bat             set up what is missing, start the server, open the app window
#   CueForge.bat -Rebuild    build the app again (after a git pull, for example)
#   CueForge.bat -Shortcut   put a CueForge shortcut on the desktop
param([switch]$Rebuild, [switch]$Shortcut)
$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$server = Join-Path $root 'tools\analysis-server'
$python = Join-Path $server '.venv\Scripts\python.exe'
$dist = Join-Path $root 'dist\index.html'
$url = 'http://127.0.0.1:8765/'

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }

if ($Shortcut) {
  $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'CueForge.lnk'
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($lnk)
  $link.TargetPath = Join-Path $root 'CueForge.bat'
  $link.WorkingDirectory = "$root"
  $link.WindowStyle = 7  # minimized: the server window stays out of the way
  $icon = Join-Path $root 'tools\launcher\cueforge.ico'
  if (Test-Path $icon) { $link.IconLocation = $icon }
  $link.Save()
  Write-Host "Shortcut created: $lnk"
  exit 0
}

function Open-App {
  param($url)
  $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  $chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "$env:LocalAppData\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  $browser = if ($chrome) { $chrome } else { $edge }
  if ($browser) { Start-Process $browser "--app=$url" } else { Start-Process $url }
}

# Already running (a second double-click): just open another window.
try {
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 ($url + 'health') | Out-Null
  Open-App $url
  exit 0
} catch { }

# 1. Python environment with PyTorch and All-In-One (once, about 3 GB).
if (-not (Test-Path $python)) {
  Step 'First run: installing the analysis server (this takes a while, once)'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $server 'setup.ps1')
  if ($LASTEXITCODE -ne 0) { throw 'Setup of the analysis server failed (see above).' }
}

# 1b. Drum transcription (ADTOF), added after the first setups: install it once if it is missing.
# (Windows PowerShell turns a native command's stderr into an error under 'Stop'.)
$ErrorActionPreference = 'Continue'
& $python -c "import adtof_pytorch" 2>$null
$hasAdtof = $LASTEXITCODE -eq 0
$ErrorActionPreference = 'Stop'
if (-not $hasAdtof) {
  Step 'Installing ADTOF drum transcription (once)'
  $ErrorActionPreference = 'Continue'
  & $python -m pip install "https://github.com/xavriley/ADTOF-pytorch/archive/85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9.zip"
  if ($LASTEXITCODE -ne 0) { Write-Warning 'ADTOF could not be installed: CueForge works without it, with rougher drum hits.' }
  $ErrorActionPreference = 'Stop'
}

# 2. The built app. Rebuilt when asked, when missing, or when the sources changed since the last build.
$needsBuild = $Rebuild -or -not (Test-Path $dist)
if (-not $needsBuild) {
  $built = (Get-Item $dist).LastWriteTime
  $newer = Get-ChildItem (Join-Path $root 'src'), (Join-Path $root 'package.json'), (Join-Path $root 'index.html') -Recurse -File |
    Where-Object { $_.LastWriteTime -gt $built } | Select-Object -First 1
  $needsBuild = $null -ne $newer
}
if ($needsBuild) {
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'Node.js is needed to build CueForge. Install it from https://nodejs.org and run CueForge again.'
  }
  Step 'Building CueForge'
  Push-Location $root
  try {
    if (-not (Test-Path 'node_modules') -or $Rebuild) { npm ci; if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' } }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'The build failed (see above).' }
  } finally { Pop-Location }
}

# 3. Open the app window as soon as the server answers.
$openApp = ${function:Open-App}.ToString()
$opener = Start-Job -ArgumentList $url, $openApp -ScriptBlock {
  param($url, $openApp)
  # The server loads the models before it answers; that can take a minute the first time.
  for ($i = 0; $i -lt 360; $i++) {
    try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 ($url + 'health') | Out-Null; break } catch { Start-Sleep -Milliseconds 500 }
  }
  & ([scriptblock]::Create($openApp)) $url
}

# 4. The server runs in this window. Close it (or Ctrl+C) to stop CueForge.
Step "CueForge is starting on $url  -  close this window to stop it"
Push-Location $server
try { & $python server.py } finally { Pop-Location; Remove-Job $opener -Force -ErrorAction SilentlyContinue }
