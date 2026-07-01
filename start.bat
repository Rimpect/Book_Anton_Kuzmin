@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Устанавливаю зависимости...
  call npm install --no-audit --no-fund
)
echo.
echo Открываю http://localhost:3000
start "" http://localhost:3000
node server.js
