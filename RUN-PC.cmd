@echo off
setlocal
if /I "%~1"=="single" goto run
if /I "%~1"=="ab" goto run
echo Usage: RUN-PC.cmd ^<single^|ab^>
echo   single : dispatcher + primary screen (scenario 1)
echo   ab     : dispatcher + 8 screens (A/B)
echo.
echo Use RUN.cmd / RUN-AB.cmd instead.
exit /b 1

:run
set "IVI_PROFILE=%~1"
pushd "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [IVI][ERROR] Node.js 20 or later is required.
  popd
  exit /b 1
)
node scripts/run-topology.mjs %IVI_PROFILE%
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
