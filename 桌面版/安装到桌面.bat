@echo off
rem ASCII-only on purpose: cmd re-reads each line in the OEM codepage, so any
rem Chinese inside a .bat risks mojibake. All user-facing text lives in app.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app.ps1" -Install
echo.
pause
