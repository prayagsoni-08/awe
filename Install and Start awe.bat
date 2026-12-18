@echo off
setlocal
cd /d "%~dp0"
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (
  echo Could not find Visual Studio Installer's vswhere.exe.
  echo Open an x64 Native Tools Command Prompt for VS 2022 in this folder and run: npm.cmd ci ^&^& npm.cmd start
  pause
  exit /b 1
)
for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%i"
if not defined VSINSTALL (
  echo Visual Studio C++ Build Tools were not found.
  echo Install the Desktop development with C++ workload in Visual Studio Build Tools 2022.
  pause
  exit /b 1
)
call "%VSINSTALL%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64
if errorlevel 1 (
  echo Could not initialize the x64 C++ build environment.
  pause
  exit /b 1
)
echo.
echo Installing awe dependencies and rebuilding SQLite for Electron...
call npm.cmd ci
if errorlevel 1 (
  echo.
  echo Installation failed. Keep this window open and share the error output.
  pause
  exit /b 1
)
echo.
echo Starting awe...
call npm.cmd start
