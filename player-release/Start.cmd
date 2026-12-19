@echo off
setlocal
if not defined APPDATA exit /b 1
set "PROFILE_DIR=%APPDATA%\DnD Workshop Test"
if not exist "%PROFILE_DIR%\" mkdir "%PROFILE_DIR%" || exit /b 1
start "" "%~dp0.runtime\electron.exe" "%~dp0." "--workshop-data=%PROFILE_DIR%" %*
