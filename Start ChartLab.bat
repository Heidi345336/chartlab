@echo off
title ChartLab
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo ERROR: Node.js is not installed. Install Node 22 or newer from https://nodejs.org and try again.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install
  if errorlevel 1 (
    echo.
    echo ERROR: npm install failed. See the messages above.
    echo.
    pause
    exit /b 1
  )
)

echo Starting ChartLab. The app opens in your browser at http://localhost:5173
echo Close this window to stop it.
call npm run dev
echo.
echo ChartLab stopped. If that was unexpected, read the error above.
pause
