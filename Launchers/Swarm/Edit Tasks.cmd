@echo off
setlocal
set "SWARM_NO_PAUSE=1"
call "%~dp0..\Maintenance\Lab.cmd" edit-tasks
if errorlevel 1 pause
