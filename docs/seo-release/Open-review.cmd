@echo off
cd /d "%~dp0"
echo Open http://127.0.0.1:4187/review/ in your browser. Close this window to stop.
node serve.mjs
if errorlevel 1 pause
