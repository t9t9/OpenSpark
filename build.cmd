@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
call npm run tauri:build
echo.
echo Installers: src-tauri\target\release\bundle
pause
