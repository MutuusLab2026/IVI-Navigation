@echo off
setlocal
set "IVI_MOCK_HOST=0.0.0.0"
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
  echo [IVI MOCK] Starting packaged production build: screen http://127.0.0.1:4174 ^(network triggers on port 4174^)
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

echo [IVI MOCK] Starting development server at http://127.0.0.1:4174
call npm.cmd run dev
set "IVI_EXIT=%ERRORLEVEL%"
popd
exit /b %IVI_EXIT%
