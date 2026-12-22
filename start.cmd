@echo off
setlocal
where node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js is required. See "Run locally" in README.md.
    pause
    exit /b 1
)
node.exe "%~dp0scripts\dev.mjs"
if errorlevel 1 (
    echo EventFlow stopped. Check the messages above and "Run locally" in README.md.
    pause
    exit /b 1
)
