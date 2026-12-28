@echo off
cd /d "%~dp0"
where npm >nul 2>nul || (echo Node.js 22 or newer is needed: https://nodejs.org ^& pause ^& exit /b 1)
node -v > setup.log
echo Installing dependencies...
call npm install >> setup.log 2>&1 || (type setup.log ^& pause ^& exit /b 1)
echo installed >> setup.log
call npm run dev -- --open
pause
