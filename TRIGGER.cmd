@echo off
setlocal
pushd "%~dp0"

if "%~1"=="" (
  echo Usage: TRIGGER.cmd ^<event^> [a^|b^|both]
  echo   a / b : send only to Variant A / B
  echo   ab    : send a to A and b to B
  echo   common events: reset^|offer^|offer-manual^|driving^|distance-alert^|icjc^|notification^|destination^|kill^|report
  echo   add a or b as the last argument to target one server
  popd
  exit /b 1
)

node scripts/direct-trigger.mjs %*
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
