// server/account-crypto.js — chiffrement des identifiants avant envoi au serveur.
//
// Le serveur de comptes ne voit JAMAIS le mot de passe : le client envoie un
// « vérificateur » (PBKDF2-SHA256, 210 000 itérations, sel aléatoire). Un
// serveur qui n'aurait que le vérificateur ne peut pas retrouver le mot de
// passe. Le même code sert côté navigateur (app/js/account-client.js) : les
// deux doivent rester identiques, sinon la connexion échouerait.
//
// Node 12 compatible (nodejs-mobile) : pas de globalThis, pas de ??.
'use strict';

const crypto = require('crypto');

const ITERATIONS = 210000;
const KEYLEN = 32;
const DIGEST = 'sha256';

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function verifier(password, saltHex) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(
      String(password),
      Buffer.from(saltHex, 'hex'),
      ITERATIONS,
      KEYLEN,
      DIGEST,
      function (error, derived) {
        if (error) reject(error);
        else resolve(derived.toString('hex'));
      }
    );
  });
}

module.exports = { verifier, randomHex, ITERATIONS, KEYLEN, DIGEST };
