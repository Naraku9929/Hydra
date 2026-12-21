@echo off
setlocal
if "%~1"=="" goto menu
"%~dp0Launchers\Maintenance\Lab.cmd" %*

:menu
title Swarmstead - Swarm Lab
set "PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if not exist "%PY%" set "PY=python.exe"
"%PY%" -I -X utf8 -u "%~dp0Launchers\menu.py"
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" if not defined SWARM_NO_PAUSE pause
exit /b %RC%
