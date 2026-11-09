@echo off
setlocal
pushd "%~dp0"
node scripts/run-topology.mjs %*
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
