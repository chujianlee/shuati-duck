@echo off
rem ASCII-only on purpose (see 安装到桌面.bat). Opens the app in its own window.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app.ps1"
if errorlevel 1 pause
