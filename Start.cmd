@echo off
setlocal
for %%I in ("%~dp0.") do set "WORKSHOP_DIR=%%~fI"
set "ELECTRON_EXE=%WORKSHOP_DIR%\.runtime\electron.exe"
if not exist "%ELECTRON_EXE%" set "ELECTRON_EXE=%WORKSHOP_DIR%\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON_EXE%" (
    echo Electron is missing. Run npm install in this folder once, then open Start.cmd again.
    pause
    exit /b 1
)
start "" "%ELECTRON_EXE%" "%WORKSHOP_DIR%" %*
