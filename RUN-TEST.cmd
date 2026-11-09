@echo off
call "%~dp0RUN-PC.cmd" test %*
exit /b %ERRORLEVEL%
