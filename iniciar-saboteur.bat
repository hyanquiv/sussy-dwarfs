@echo off
setlocal
chcp 65001 >nul
title Saboteur Online - Servidor

cd /d "%~dp0"

if "%PORT%"=="" set "PORT=3000"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js en el sistema.
  echo Descargalo desde https://nodejs.org/ e intentalo de nuevo.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Instalando dependencias por primera vez...
  call npm.cmd install
  if errorlevel 1 (
    echo.
    echo [ERROR] Fallo la instalacion de dependencias.
    pause
    exit /b 1
  )
)

echo Iniciando Saboteur Online en http://localhost:%PORT% ...
echo El navegador se abrira automaticamente en unos segundos.
echo (Cierra esta ventana para detener el servidor)
echo.

start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:%PORT%"

node server\index.js
if errorlevel 1 (
  echo.
  echo [ERROR] El servidor se detuvo con un error.
  pause
)
