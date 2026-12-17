# CueForge local analysis server: one-time setup on Windows.
# Run from this folder in PowerShell:  powershell -ExecutionPolicy Bypass -File .\setup.ps1
# Needs Python 3.10-3.13 (https://www.python.org/downloads/) and an up-to-date NVIDIA driver.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$python = 'python'
if (Get-Command py -ErrorAction SilentlyContinue) { $python = 'py' }
if (-not (Test-Path .venv)) {
  Write-Host 'Creating .venv ...'
  & $python -m venv .venv
}
$pip = '.\.venv\Scripts\python.exe'
& $pip -m pip install --upgrade pip

$hasNvidia = $null -ne (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
if ($hasNvidia) {
  Write-Host 'NVIDIA GPU found: installing PyTorch with CUDA 12.8 ...'
  & $pip -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu128
} else {
  Write-Host 'No NVIDIA driver found: installing the CPU build of PyTorch (slower).'
  & $pip -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
}
& $pip -m pip install -r requirements.txt

# Drum transcription (ADTOF, PyTorch port). Its weights are CC BY-NC-SA 4.0 (non-commercial), so it is
# installed here rather than shipped with CueForge. Pinned to a known commit.
Write-Host 'Installing ADTOF drum transcription ...'
& $pip -m pip install "https://github.com/xavriley/ADTOF-pytorch/archive/85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9.zip"

& $pip -c "import torch; print('PyTorch', torch.__version__, '| CUDA:', torch.cuda.is_available(), '|', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
Write-Host ''
Write-Host 'Done. Start the server with:  .\start.ps1'
