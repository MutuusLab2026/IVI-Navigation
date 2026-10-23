@echo off
echo [IVI] RUN-SINGLE.cmd is now RUN.cmd.
call "%~dp0RUN.cmd" %*
exit /b %ERRORLEVEL%
