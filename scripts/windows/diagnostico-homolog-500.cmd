@echo off
setlocal
set DEST=%USERPROFILE%\Desktop\homolog-500.txt
echo Coletando diagnostico da homologacao - pode levar alguns segundos...
echo.

ssh -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new root@31.220.96.205 "docker ps --format '{{.Names}} | {{.Image}} | {{.Status}}'; echo ---LOGS-FILTRADOS---; docker logs --since 3h vendorai-homolog-api 2>&1 | grep -iE 'error|correlation|lead|exception|migrate|column|relation' | tail -150; echo ---LOGS-FINAIS---; docker logs --since 30m vendorai-homolog-api 2>&1 | tail -40" > "%DEST%" 2>&1

echo.
echo Arquivo salvo em: %DEST%
echo Envie esse arquivo (ou as linhas com correlationId) para o agente.
echo.
notepad "%DEST%"
endlocal
