@echo off
setlocal
set "SWARM_NO_PAUSE=1"
call "%~dp0Lab.cmd" control
if errorlevel 1 pause
