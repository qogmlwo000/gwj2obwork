@echo off
chcp 65001 >nul
title GWJ2 OB attendance server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed.
  echo   Install the LTS version from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node server.js
pause
