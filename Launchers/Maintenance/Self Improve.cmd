@echo off
setlocal
set "PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if not exist "%PY%" set "PY=python.exe"
"%PY%" -I -B -X utf8 -u "%~dp0..\..\self_improve.py" %*
set "RC=%ERRORLEVEL%"
if not defined SWARM_NO_PAUSE pause
exit /b %RC%
