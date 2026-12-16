@echo off
chcp 65001 >nul
echo ======================================================
echo  MISA VNPay Auto - Cap nhat ban moi nhat tu GitHub
echo ======================================================
set "TARGET_DIR=%~dp0"
if exist "%TARGET_DIR%.git" (
  echo Dang cap nhat qua git pull...
  git -C "%TARGET_DIR%" pull --ff-only
  if %errorlevel% equ 0 goto DONE
)
echo Dang tai ban moi nhat tu GitHub Pages...
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $zip = Join-Path $env:TEMP 'misa-vnpay-auto.zip'; Invoke-WebRequest -UseBasicParsing -Uri 'https://infoluka02.github.io/misa-vnpay-auto/misa-vnpay-auto.zip' -OutFile $zip; Expand-Archive -Path $zip -DestinationPath $env:TARGET_DIR -Force; Remove-Item $zip -Force"
if %errorlevel% neq 0 (
  echo [LOI] Khong tai duoc ban cap nhat. Kiem tra ket noi mang!
  pause
  exit /b 1
)
:DONE
echo.
echo [OK] Da cap nhat xong! Hay vao chrome://extensions/ bam nut Reload va F5 lai MISA.
pause
