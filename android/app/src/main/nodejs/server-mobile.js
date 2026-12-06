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
  let base = process.env.SNAAP_DATA_DIR || process.env.NODEJS_MOBILE_DATA;
  if (!base) {
    try {
      base = path.join(os.tmpdir(), 'snaap-data');
    } catch (e) {
      base = path.join(__dirname, 'data');
    }
  }
  fs.mkdirSync(base, { recursive: true });
  return base;
}

// La redirection stdout/stderr de la passerelle native remplit logcat : les
// erreurs du serveur sont donc visibles dans le rapport de diagnostic.

// Node 12 (nodejs-mobile) n'a pas String.prototype.replaceAll : on s'en tient
// aux API de 2019 et on journalise tout pour le diagnostic de l'APK.

function main() {
  console.log('SNAAP_BOOT node ' + process.version + ' (' + process.platform + '/' + process.arch + ')');
  const appDir = path.join(__dirname, 'app');
  const dataDir = dataDirectory();
  const port = Number(process.env.PORT || 4173);

  let createApp;
  let attachRealtime;
  try {
    createApp = require('./server/app').createApp;
    attachRealtime = require('./server/realtime').attachRealtime;
    console.log('SNAAP_BOOT modules chargés : ' + __dirname);
  } catch (e) {
    console.error('SNAAP_BOOT require impossible : ' + (e && e.stack ? e.stack : e));
    throw e;
  }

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
    .listen(port, '0.0.0.0')
    .then(function (address) {
      const realPort = address && address.port ? address.port : port;
      console.log('SNAAP_READY ' + realPort);
      if (process.send) {
        process.send({ type: 'ready', port: realPort, dataDir: dataDir });
      }
    })
    .catch(function (error) {
      var message = error && error.message ? error.message : String(error);
      console.error('SNAAP_FAILED ' + message);
      // Port encore tenu par une instance précédente : on réessaie un peu.
      setTimeout(function () {
        backend
          .listen(port, '0.0.0.0')
          .then(function (address) {
            var realPort = address && address.port ? address.port : port;
            console.log('SNAAP_READY ' + realPort);
          })
          .catch(function (second) {
            console.error('SNAAP_FAILED ' + (second && second.message ? second.message : second));
          });
      }, 1200);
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
