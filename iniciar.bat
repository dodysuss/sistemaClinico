@echo off
chcp 65001 >nul
title Sistema de Atendimento em Estetica
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js em https://nodejs.org e abra este arquivo de novo.& pause & exit /b 1)
rem O bloco abaixo e lido inteiro de uma vez: assim este arquivo pode ser trocado pela atualizacao.
(
  node scripts\atualizar.mjs || (pause & exit /b 1)
  start "" /min cmd /c "timeout /t 5 /nobreak >nul & start http://127.0.0.1:4320/admin"
  node server\index.mjs
  pause
  exit /b
)
