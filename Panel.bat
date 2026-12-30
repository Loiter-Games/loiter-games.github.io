@echo off
chcp 65001 >nul
title Loiter Games Paneli
cd /d "%~dp0"
if exist "admin\.venv\hazir" goto run
echo Ilk kurulum yapiliyor, bir iki dakika surebilir...
set "PY=py -3"
py -3 --version >nul 2>&1 || set "PY=python"
%PY% -m venv "admin\.venv" || goto fail
"admin\.venv\Scripts\python.exe" -m pip install -q -r "admin\requirements.txt" || goto fail
echo ok> "admin\.venv\hazir"
:run
"admin\.venv\Scripts\python.exe" "admin\panel.py"
if errorlevel 1 pause
exit /b
:fail
echo.
echo Kurulum tamamlanamadi. Python 3.10 veya ustu kurulu mu, internet var mi kontrol et.
pause
