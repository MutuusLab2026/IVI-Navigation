@echo off
setlocal
pushd "%~dp0"
node scripts/direct-trigger.mjs %*
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
