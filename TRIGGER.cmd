@echo off
setlocal
pushd "%~dp0"

if "%~1"=="" (
  echo Usage: TRIGGER.cmd ^<event^> [a^|b^|both]
  echo   a / b : Variant A / B 서버로만 전송
  echo   ab    : a를 A 서버로, b를 B 서버로 동시에 전송
  echo   공통 이벤트: reset^|offer^|offer-manual^|driving^|distance-alert^|icjc^|notification^|destination^|kill^|report
  echo   공통 이벤트는 기본으로 두 서버에 모두 전송하며, 마지막 인자로 a 또는 b를 주면 한쪽만 전송
  popd
  exit /b 1
)

node scripts/direct-trigger.mjs %*
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
