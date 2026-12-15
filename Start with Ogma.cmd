@echo off
setlocal
set "OGMA_ART=%USERPROFILE%\Documents\New project\static\img\backgrounds"
call "%~dp0Start.cmd" "--ogma-dir=%OGMA_ART%" %*
