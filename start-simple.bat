@echo off
title Mini SSH ^(Browser Mode^)
cd /d "%~dp0"
echo.
echo   ◇ Mini SSH — Browser Mode
echo   → http://localhost:8765
echo.
node server.js
pause
