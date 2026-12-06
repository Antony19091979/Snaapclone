@echo off
chcp 65001 >nul
setlocal
title Snaap - Fabrication du fichier portable
cd /d "%~dp0"

echo.
echo  ============================================================
echo   Snaap - je fabrique ton fichier Snaap-Portable-1.4.0.exe
echo  ============================================================
echo.
echo   Cette operation se fait entierement sur TON ordinateur.
echo   Il faut une connexion Internet. Duree : 5 a 10 minutes.
echo.

where node >nul 2>nul
if errorlevel 1 goto :sansnode

echo  [1/4] Installation des composants...
call npm install --no-audit --no-fund
if errorlevel 1 goto :echec

echo.
echo  [2/4] Preparation de Windows pour la compilation...
call npm rebuild electron
if errorlevel 1 goto :echec

echo.
echo  [3/4] Fabrication du fichier portable (patiente...)...
call npx electron-builder --win portable --x64
if errorlevel 1 goto :echec

echo.
echo  [4/4] Verification du fichier...
if exist "release\Snaap-Portable-1.4.0.exe" goto :succes
del /q "build\icon.ico" 2>nul
call npx electron-builder --win portable --x64
if errorlevel 1 goto :echec
if exist "release\Snaap-Portable-1.4.0.exe" goto :succes
goto :echec

:succes
echo.
echo  ============================================================
echo   TERMINE ! Ton fichier est pret :
echo.
echo     %~dp0release\Snaap-Portable-1.4.0.exe
echo.
echo   Double-clique dessus pour lancer Snaap, sans installation.
echo  ============================================================
echo.
start "" "%~dp0release"
pause
exit /b 0

:sansnode
echo  ------------------------------------------------------------
echo   Node.js n'est pas installe sur cet ordinateur.
echo.
echo   1. Telecharge Node.js (version LTS) :
echo        https://nodejs.org/fr
echo   2. Installe-le en cliquant « Suivant » jusqu'au bout.
echo   3. Relance ce fichier.
echo.
echo   Pour l'instant, ouvre la page de telechargement :
start "" "https://nodejs.org/fr/download"
echo  ------------------------------------------------------------
pause
exit /b 1

:echec
echo.
echo  ------------------------------------------------------------
echo   La fabrication a echoue. Essaie ceci :
echo     - verifie ta connexion Internet
echo     - supprime le dossier node_modules puis relance ce fichier
echo     - ou telecharge directement la version portable toute prete :
start "" "https://github.com/Antony19091979/Snaapclone/releases/latest"
echo  ------------------------------------------------------------
pause
exit /b 1
