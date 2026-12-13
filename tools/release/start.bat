@echo off
rem AIDC Studio launcher (Windows) — requires Node.js 24 on PATH. Data lives in .\data\.
rem The console stays open as the server log window; close it (or Ctrl+C) to stop the server.
title AIDC Studio server
setlocal EnableDelayedExpansion
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 24 is required: https://nodejs.org & pause & exit /b 1)
if not defined AIDC_DEFAULT_DATA_DIR (
  set "AIDC_DEFAULT_DATA_DIR=%CD%\data\projects"
  if defined LOCALAPPDATA (
    set "AIDC_CHECK=_%CD%\"
    if defined ProgramFiles if /i not "!AIDC_CHECK:_%ProgramFiles%\=!"=="!AIDC_CHECK!" set "AIDC_DEFAULT_DATA_DIR=%LOCALAPPDATA%\AIDC Studio\data\projects"
    if defined ProgramFiles(x86) if /i not "!AIDC_CHECK:_%ProgramFiles(x86)%\=!"=="!AIDC_CHECK!" set "AIDC_DEFAULT_DATA_DIR=%LOCALAPPDATA%\AIDC Studio\data\projects"
  )
)
set "AIDC_PUBLIC_ASSETS=%CD%\apps\web\dist\assets"
if not defined AIDC_OPEN set "AIDC_OPEN=1"
if not defined PORT set "PORT=8787"
node apps\server\src\main.ts %*
if errorlevel 1 pause
