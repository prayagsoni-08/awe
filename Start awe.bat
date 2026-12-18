@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo awe dependencies are not installed yet.
  echo Open an x64 Native Tools Command Prompt for VS 2022 in this folder and run: npm.cmd ci
  pause
  exit /b 1
)
call npm.cmd start
