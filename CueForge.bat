@echo off
rem Double-click to start CueForge: sets everything up the first time, then opens the app.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\launcher\CueForge.ps1" %*
if errorlevel 1 pause
