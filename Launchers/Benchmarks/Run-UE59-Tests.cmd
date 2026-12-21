@echo off
setlocal
title UE 5.9 Swarm Tests
set "PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if not exist "%PY%" set "PY=python.exe"
"%PY%" -I -X utf8 -u "%~dp0..\..\Swarmstead\run.py" %*
set "RC=%ERRORLEVEL%"
if not defined SWARM_NO_PAUSE pause
exit /b %RC%
