#!/usr/bin/env bash
# CueForge local analysis server: one-time setup on Linux or macOS.
set -euo pipefail
cd "$(dirname "$0")"
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
if command -v nvidia-smi >/dev/null; then
  .venv/bin/pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu128
else
  .venv/bin/pip install torch torchaudio
fi
.venv/bin/pip install -r requirements.txt
# Drum transcription (ADTOF, PyTorch port; weights CC BY-NC-SA 4.0, installed separately).
.venv/bin/pip install "https://github.com/xavriley/ADTOF-pytorch/archive/85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9.zip"
echo "Done. Start with: .venv/bin/python server.py"
