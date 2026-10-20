@echo off
setlocal
set "IVI_VARIANT="
if /I "%~1"=="a" set "IVI_VARIANT=a"
if /I "%~1"=="b" set "IVI_VARIANT=b"

if not defined IVI_VARIANT (
  echo Usage: RUN-PC.cmd ^<A^|B^>
  echo   A = Variant A ^(2D^), default port 4174
  echo   B = Variant B ^(3D^), default port 4175
  echo.
  echo Run each variant in its own terminal, or use RUN-A-PC.cmd / RUN-B-PC.cmd.
  exit /b 1
)

set "IVI_MOCK_HOST=0.0.0.0"
if not defined IVI_MOCK_PORT (
  if /I "%IVI_VARIANT%"=="a" (
    set "IVI_MOCK_PORT=4174"
  ) else (
    set "IVI_MOCK_PORT=4175"
  )
)

pushd "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [IVI MOCK][ERROR] Node.js 20 or later is required.
  popd
  exit /b 1
)

if not exist ".env.local" (
  copy /Y ".env.example" ".env.local" >nul
  echo [IVI MOCK][NOTICE] .env.local was created from .env.example.
  echo [IVI MOCK][NOTICE] Add a restricted Google Maps API key to display the map.
)

if exist "dist\index.html" (
  echo [IVI MOCK] Starting Variant %IVI_VARIANT% ^(A=2D, B=3D^)
  echo [IVI MOCK] screen: http://127.0.0.1:%IVI_MOCK_PORT%
  echo [IVI MOCK] network trigger event=%IVI_VARIANT% on port %IVI_MOCK_PORT%
  node server/mock-server.mjs
  set "IVI_EXIT=%ERRORLEVEL%"
  popd
  exit /b %IVI_EXIT%
)

if not exist "node_modules" (
  echo [IVI MOCK] Installing dependencies...
  call npm.cmd ci
  if errorlevel 1 (
    popd
    exit /b 1
  )
)

echo [IVI MOCK] Starting Variant %IVI_VARIANT% development server at http://127.0.0.1:%IVI_MOCK_PORT%
call npm.cmd run dev
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
