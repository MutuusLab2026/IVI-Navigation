@echo off
setlocal
pushd "%~dp0"

if "%~1"=="" (
  echo Usage: TRIGGER.cmd ^<reset^|offer^|driving^|ab^|distance-alert^|icjc^|notification^|destination^|kill^|report^>
  popd
  exit /b 1
)

node scripts/direct-trigger.mjs "%~1"
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
