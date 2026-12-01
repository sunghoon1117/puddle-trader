@echo off
chcp 65001 >nul
cd /d "%~dp0..\worker"
call npx --yes wrangler@4.168.0 deploy
pause
