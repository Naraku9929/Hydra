@echo off
setlocal
set "PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
if not exist "%PY%" set "PY=python.exe"
"%PY%" -I -u "%~dp0install.py"
if errorlevel 1 (
  pause
  exit /b 1
)
call "%~dp0Run-UE59-Tests.cmd" %*
