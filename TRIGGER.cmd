@echo off
setlocal
pushd "%~dp0"

if "%~1"=="" (
  echo Usage: TRIGGER.cmd ^<command^>
  echo   start       시나리오 1 기능제어 주행 시작
  echo   start-ab    시나리오 2 A/B 9대 주행 시작
  echo   offer       p1 체험권 제안
  echo   reset       전체 초기화
  echo   notification ^| kill ^| report ^| destination ^| distance-alert ^| icjc
  popd
  exit /b 1
)

node scripts/direct-trigger.mjs %*
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
