@echo off
setlocal
set DEST=%USERPROFILE%\Desktop\homolog-500.txt

if not exist "%DEST%" (
  echo Arquivo nao encontrado: %DEST%
  echo Rode primeiro o diagnostico-homolog-500.cmd
  pause
  exit /b 1
)

echo === CONTEUDO DE homolog-500.txt ===
echo.
type "%DEST%"
echo.
echo === fim ===
type "%DEST%" | clip
echo O conteudo tambem foi copiado para a area de transferencia.
echo Cole no chat do agente com Ctrl+V.
pause
endlocal
