@echo off
setlocal

REM Runs the proxy from repo root without cd.
if exist "%~dp0codex\package.json" (
  npm --prefix "%~dp0codex" run proxy
  goto :eof
)

if exist "%~dp0package.json" (
  npm --prefix "%~dp0" run proxy
  goto :eof
)

echo Could not find package.json (expected .\codex\package.json)
exit /b 2
