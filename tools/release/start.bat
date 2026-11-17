@echo off
rem AIDC Studio launcher (Windows) — requires Node.js 24 on PATH. Data lives in .\data\.
rem The console stays open as the server log window; close it (or Ctrl+C) to stop the server.
title AIDC Studio server
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 24 is required: https://nodejs.org & pause & exit /b 1)
set "AIDC_DATA_DIR=%CD%\data\projects"
set "AIDC_PUBLIC_ASSETS=%CD%\apps\web\dist\assets"
set "AIDC_OPEN=1"
if not defined PORT set "PORT=8787"
node apps\server\src\main.ts %*
if errorlevel 1 pause
