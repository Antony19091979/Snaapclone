// main.js — Application de bureau Snaap pour Windows 11
'use strict';

const { app, BrowserWindow, shell, Menu, dialog, session, systemPreferences } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const { createApp } = require('./server/app');
const { attachRealtime } = require('./server/realtime');

let mainWindow = null;
let backend = null;
let wsServer = null;
const isDev = process.argv.includes('--dev');

// Un seul exemplaire de Snaap à la fois.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function log(msg) {
  if (isDev) console.log('[Snaap]', msg);
}

function dataDirectory() {
  const dir = path.join(app.getPath('userData'), 'donnees');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function startBackend() {
  backend = createApp({
    dataDir: dataDirectory(),
    appDir: path.join(__dirname, 'app'),
    log,
  });
  await backend.listen(0, '127.0.0.1');

  // Serveur WebSocket pour les notifications temps réel
  wsServer = attachRealtime(backend.server, backend);

  return backend.port();
}

// ---------------------------------------------------------------------------
// Caméra : autorise explicitement nos pages locales (Windows 11 exige que
// l'application de bureau soit autorisée dans Confidentialité → Caméra).
// ---------------------------------------------------------------------------
function configureCameraPermissions(port) {
  const origin = `http://127.0.0.1:${port}`;
  const allowed = new Set(['media', 'camera', 'microphone', 'audioCapture', 'videoCapture', 'fullscreen', 'notifications']);
  try {
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const url = (details && details.requestingUrl) || (webContents && webContents.getURL()) || '';
      const internal = url.startsWith(origin) || url.startsWith('file://');
      if (allowed.has(permission) && internal) {
        callback(true);
        return;
      }
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      const originOk = (requestingOrigin || '').startsWith(origin);
      void details;
      return Boolean(originOk && allowed.has(permission));
    });
    session.defaultSession.setDevicePermissionHandler((details) => {
      // Autorise les périphériques média (caméra) pour l'origine locale de Snaap
      return String(details.origin || '').startsWith(origin) &&
        ['videoinput', 'audioinput'].includes(details.deviceType);
    });
  } catch (error) {
    log('Permissions caméra : ' + error.message);
  }
  // Côté Windows, on vérifie que l'accès n'est pas bloqué par le système.
  try {
    if (process.platform === 'win32' && systemPreferences.getMediaAccessStatus) {
      const status = systemPreferences.getMediaAccessStatus('camera');
      log('Statut caméra Windows : ' + status);
      if (status === 'not-determined' && systemPreferences.askForMediaAccess) {
        systemPreferences.askForMediaAccess('camera').then((ok) => log('Autorisation caméra demandée : ' + ok));
      }
    }
  } catch (error) {
    log('Statut caméra : ' + error.message);
  }
}

function buildMenu() {
  const template = [
    {
      label: 'Fichier',
      submenu: [
        {
          label: 'Actualiser',
          accelerator: 'F5',
          click: () => mainWindow && mainWindow.reload(),
        },
        {
          label: 'Mode double compte (fenêtre partagée)',
          accelerator: 'CmdOrCtrl+D',
          click: () => openDuoWindow(),
        },
        { type: 'separator' },
        {
          label: 'Ouvrir le dossier des données',
          click: () => shell.openPath(dataDirectory()),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Quitter Snaap' },
      ],
    },
    {
      label: 'Édition',
      submenu: [
        { role: 'undo', label: 'Annuler' },
        { role: 'redo', label: 'Rétablir' },
        { type: 'separator' },
        { role: 'cut', label: 'Couper' },
        { role: 'copy', label: 'Copier' },
        { role: 'paste', label: 'Coller' },
        { role: 'selectAll', label: 'Tout sélectionner' },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { role: 'resetZoom', label: 'Taille normale' },
        { role: 'zoomIn', label: 'Agrandir' },
        { role: 'zoomOut', label: 'Réduire' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein écran' },
        ...(isDev ? [{ type: 'separator' }, { role: 'toggleDevTools', label: 'Outils de développement' }] : []),
      ],
    },
    {
      label: 'Aide',
      submenu: [
        {
          label: 'À propos de Snaap',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'À propos de Snaap',
              message: 'Snaap 1.5.2',
              detail:
                'La messagerie éphémère française.\n\n' +
                'Snaps, stories et discussions — tes souvenirs disparaissent, pas tes amis. 💛\n\n' +
                'Toutes tes données restent sur cet ordinateur.',
              buttons: ['D’accord'],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

let duoWindow = null;
let currentPort = 0;

function openDuoWindow() {
  if (!currentPort) return;
  if (duoWindow && !duoWindow.isDestroyed()) {
    if (duoWindow.isMinimized()) duoWindow.restore();
    duoWindow.focus();
    return;
  }
  duoWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 760,
    minHeight: 560,
    show: false,
    backgroundColor: '#0b0d12',
    title: 'Snaap — Mode double compte',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--snaap-port=${currentPort}`],
    },
  });
  duoWindow.once('ready-to-show', () => {
    duoWindow.maximize();
    duoWindow.show();
  });
  duoWindow.on('closed', () => {
    duoWindow = null;
  });
  duoWindow.loadURL(`http://127.0.0.1:${currentPort}/duo.html`);
}

// Statut de l'autorisation caméra côté Windows (facultatif, visible dans le diagnostic)
function registerCameraIpc() {
  const { ipcMain } = require('electron');
  ipcMain.handle('snaap:camera-status', () => {
    try {
      if (process.platform === 'win32' && systemPreferences.getMediaAccessStatus) {
        return systemPreferences.getMediaAccessStatus('camera');
      }
      return 'inconnu';
    } catch {
      return 'inconnu';
    }
  });
  ipcMain.handle('snaap:open-camera-settings', () => {
    if (process.platform === 'win32') {
      shell.openExternal('ms-settings:privacy-webcam');
      return true;
    }
    return false;
  });
}

async function createWindow() {
  const port = await startBackend();
  currentPort = port;

  configureCameraPermissions(port);

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#0b0d12',
    title: 'Snaap',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: [`--snaap-port=${port}`],
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Navigation interne uniquement ; le reste part dans le navigateur du système
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}/`)) event.preventDefault();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${port}/`)) {
      return { action: 'allow' };
    }
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

app.whenReady().then(async () => {
  app.setAppUserModelId('fr.snaap.messagerie');
  registerCameraIpc();
  buildMenu();
  try {
    await createWindow();
  } catch (error) {
    dialog.showErrorBox(
      'Snaap n’a pas pu démarrer',
      'Une erreur est survenue au lancement du serveur local :\n\n' + error.message
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  if (duoWindow && !duoWindow.isDestroyed()) duoWindow.destroy();
  if (wsServer) wsServer.close();
  if (backend) await backend.close();
});
