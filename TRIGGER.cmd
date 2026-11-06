@echo off
setlocal
pushd "%~dp0"

rem Keep this file ASCII and keep the usage text out of any ( ... ) block.
rem cmd parses .cmd files with the console code page (CP949 on Korean
rem Windows): UTF-8 Korean bytes there swallowed a ^ escape, closed the block
rem early and skipped the trigger. chcp 65001 is not a fix either: cmd then
rem mis-splits UTF-8 lines. Korean help: node scripts/direct-trigger.mjs
if "%~1"=="" goto :usage

node scripts/direct-trigger.mjs %*
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%

:usage
echo Usage: TRIGGER.cmd ^<command^>
echo   start                scenario 1: start driving on p1 - feature control
echo   start-ab             scenario 2: start A/B driving on the 9 screens
echo   offer                p1 trial pass offer
echo   deactivate NAME      p1 policy deactivated banner - active screen only, NAME is optional
echo   deactivated-confirm  p1 deactivated banner OK touch - back to the initial screen
echo   reset                reset all screens
echo   feature ID on^|off   p1 Feature Flag (for example: feature FEAT-00022 off)
echo   notification ^| kill ^| report ^| destination ^| distance-alert ^| icjc
popd
exit /b 1
