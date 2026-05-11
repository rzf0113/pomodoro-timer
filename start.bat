@echo off
cd /d "%~dp0"
echo 正在启动番茄钟...
start "" "node_modules\electron\dist\electron.exe" .
exit
