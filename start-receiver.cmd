@echo off
setlocal
title EventFlow Test Receiver
rem Let Windows PowerShell load its own modules when launched from PowerShell 7.
set "PSModulePath="
powershell.exe -NoProfile -File "%~dp0scripts\start-receiver.ps1" %*
if errorlevel 1 (
    echo.
    echo Check the messages above or see tools\EventFlow.TestReceiver\README.md.
    pause
    exit /b 1
)
