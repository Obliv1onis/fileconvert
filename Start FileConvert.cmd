@echo off
setlocal EnableExtensions DisableDelayedExpansion
title FileConvert
pushd "%~dp0" || goto folder_error
if not exist "server.mjs" goto folder_error
if not exist "package-lock.json" goto folder_error

node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number); if (major<22 || major===22 && minor<13) process.exit(1)" >nul 2>&1
if errorlevel 1 goto node_error
node.exe -e "require('sharp'); require('esbuild').transformSync(''); require.resolve('preact'); require.resolve('lucide-preact'); require.resolve('@fontsource-variable/inter')" >nul 2>&1
if not errorlevel 1 goto start

echo Installing FileConvert dependencies. The first run needs internet access.
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto install_error

:start
if "%QZ_NO_OPEN%"=="1" (
  node.exe server.mjs
) else (
  node.exe server.mjs --open
)
if errorlevel 1 goto startup_error
popd
exit /b 0

:folder_error
echo Extract the complete ZIP first. Keep this launcher next to server.mjs.
goto failed

:node_error
echo Install Node.js LTS ^(22.13 or newer^) and reopen this file.
echo     winget install --id OpenJS.NodeJS.LTS --exact --source winget
goto failed

:install_error
echo Could not install dependencies. Check your connection, npm and folder permissions.
goto failed

:startup_error
echo Check the message above. To install FFmpeg and ffprobe, run
echo     winget install --id Gyan.FFmpeg --exact --source winget
echo Then reopen FileConvert. See README.md for other startup options.

:failed
if not "%QZ_NO_OPEN%"=="1" pause
exit /b 1
