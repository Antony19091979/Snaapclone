// preload.js — Passerelle minimale et sûre vers l'interface
'use strict';

const { contextBridge } = require('electron');

const portArgument = process.argv.find((a) => a.startsWith('--snaap-port='));
const port = portArgument ? Number(portArgument.split('=')[1]) : 0;

contextBridge.exposeInMainWorld('snaapDesktop', {
  isDesktop: true,
  platform: process.platform,
  apiBase: port ? `http://127.0.0.1:${port}` : '',
  wsUrl: port ? `ws://127.0.0.1:${port}/ws` : '',
  version: process.env.npm_package_version || '1.1.0',
});
