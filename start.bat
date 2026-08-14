@echo off
title Mini SSH
cd /d "%~dp0"

:: Unset ELECTRON_RUN_AS_NODE to ensure Electron runs as GUI app
set ELECTRON_RUN_AS_NODE=

:: Launch with GPU workarounds for headless/remote environments
start "" /B "node_modules\electron\dist\electron.exe" . --no-sandbox --disable-gpu --in-process-gpu

exit
