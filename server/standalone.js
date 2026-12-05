// server/standalone.js — Lance Snaap comme simple serveur web local.
// Utile pour tester dans un navigateur : npm run web
'use strict';

const path = require('node:path');
const os = require('node:os');
const { createApp } = require('./app');
const { attachRealtime } = require('./realtime');

const dataDir = process.env.SNAAP_DATA || path.join(__dirname, '..', 'data');
const port = Number(process.env.PORT || 4173);

const app = createApp({
  dataDir,
  appDir: path.join(__dirname, '..', 'app'),
  log: (msg) => console.log('[Snaap]', msg),
});

const wss = attachRealtime(app.server, app);

app.listen(port, '0.0.0.0').then((address) => {
  const net = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  console.log(`Snaap est prêt : http://localhost:${address.port}`);
  if (net) console.log(`Sur le réseau local : http://${net.address}:${address.port}`);
});

function stop() {
  wss.close();
  app.close().then(() => process.exit(0));
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
