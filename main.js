// main.js — Application de bureau Snaap pour Windows 11
'use strict';

const { app, BrowserWindow, shell, Menu, dialog } = require('electron');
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
              message: 'Snaap 1.0.0',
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

async function createWindow() {
  const port = await startBackend();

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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const base = `http://127.0.0.1:${port}/`;
    if (!url.startsWith(base)) event.preventDefault();
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

app.whenReady().then(async () => {
  app.setAppUserModelId('fr.snaap.messagerie');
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
  if (wsServer) wsServer.close();
  if (backend) await backend.close();
});
