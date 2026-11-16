@echo off
rem Removes the desktop / start-menu shortcuts. Data stays in the browser profile.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app.ps1" -Uninstall
echo.
pause
