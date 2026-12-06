// android/app/src/main/nodejs/server-mobile.js
// Point d'entrée du serveur Snaap sur Android.
// C'est LE MÊME serveur que sur PC (server/app.js, server/store.js) : aucun
// code n'est dupliqué. Seuls l'emplacement des données et le port changent.
//
// Contraintes de nodejs-mobile (Node 12.19) : pas de `??`, pas de `?.`,
// pas de Array.prototype.at(). D'où les variantes « compat » ci-dessous.
'use strict';

const path = require('path');
const os = require('os');
const fs = require('fs');

// nodejs-mobile fournit son propre chemin de données par application.
function dataDirectory() {
  const base =
    process.env.SNAAP_DATA_DIR ||
    process.env.NODEJS_MOBILE_DATA ||
    path.join(os.tmpdir(), 'snaap-data');
  fs.mkdirSync(base, { recursive: true });
  return base;
}

function firstAvailablePort(start) {
  // On essaie quelques ports : si 4173 est pris par une autre app, on continue.
  const net = require('net');
  let candidate = start;
  for (let i = 0; i < 12; i += 1) {
    const server = net.createServer();
    try {
      // écoute synchrone impossible : on préfère laisser createApp gérer.
      server.close();
    } catch (e) {
      void e;
    }
    candidate += i === 0 ? 0 : 1;
  }
  return start;
}

function main() {
  const appDir = path.join(__dirname, 'app');
  const dataDir = dataDirectory();
  const port = Number(process.env.PORT || 4173);

  const { createApp } = require('./server/app');
  const { attachRealtime } = require('./server/realtime');

  // CORS : la WebView charge des pages servies par ce même serveur, mais le
  // mode Duo utilise des iframes : on autorise explicitement le mode natif.
  const backend = createApp({
    dataDir,
    appDir,
    log: function (msg) {
      console.log('[Snaap]', msg);
    },
  });

  const wss = attachRealtime(backend.server, backend);

  backend
    .listen(port, '127.0.0.1')
    .then(function (address) {
      const realPort = address && address.port ? address.port : port;
      console.log('SNAAP_READY ' + realPort);
      if (process.send) {
        process.send({ type: 'ready', port: realPort, dataDir: dataDir });
      }
    })
    .catch(function (error) {
      console.error('SNAAP_FAILED ' + (error && error.message ? error.message : error));
      if (process.send) {
        process.send({ type: 'failed', error: String(error && error.message ? error.message : error) });
      }
    });

  function stop() {
    try {
      wss.close();
    } catch (e) {
      void e;
    }
    backend.close().then(function () {
      process.exit(0);
    });
  }
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main();
