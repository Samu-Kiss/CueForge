# Starts the CueForge analysis server on http://127.0.0.1:8765. Leave this window open while you use CueForge.
Set-Location $PSScriptRoot
& .\.venv\Scripts\python.exe server.py
