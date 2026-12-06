// app/js/account-client.js — client du serveur de comptes Snaap.
//
// Rôle : permettre de retrouver le MÊME compte sur un autre appareil (Android
// ou Windows), et de synchroniser les données entre eux.
//
// Confidentialité : le mot de passe ne quitte JAMAIS l'appareil.
//  * le serveur fournit un sel ;
//  * l'appareil calcule un vérificateur PBKDF2 (210 000 itérations, SHA-256) ;
//  * le serveur ne stocke que ce vérificateur, inutilisable pour retrouver le
//    mot de passe ;
//  * les données sont chiffrées dans un « coffre » (AES-256-GCM) dont la clé
//    dérive du mot de passe. Le serveur ne peut pas lire les snaps.
//
// Ce fichier doit rester cohérent avec server/account-crypto.js (mêmes
// paramètres), sinon la connexion entre appareils échouerait.
(function () {
  'use strict';

  const ITERATIONS = 210000;
  const KEYLEN = 32;
  const STORAGE_KEY = 'snaap.accounts';

  const state = {
    config: { repo: '', token: '', branch: 'main' },
    session: null, // { username, verifier, salt, vaultKey }
    lastError: '',
  };

  // ---------------------------------------------------------------------
  // Configuration (dépôt de comptes) : stockée localement sur l'appareil.
  // ---------------------------------------------------------------------
  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) state.config = Object.assign(state.config, JSON.parse(raw));
    } catch {
      /* stockage indisponible */
    }
    return state.config;
  }

  function saveConfig(config) {
    state.config = Object.assign(state.config, config);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config));
    } catch {
      /* stockage indisponible */
    }
    return state.config;
  }

  function isConfigured() {
    return Boolean(state.config.repo);
  }

  // Enregistre la configuration de l'appareil (dépôt + jeton) côté serveur :
  // elle survit ainsi aux redémarrages et aux changements de navigateur.
  async function saveConfigRemote(config) {
    const saved = await call('POST', '/api/account/config', config);
    state.config = Object.assign(state.config, { repo: saved.repo, token: config.token, branch: config.branch || 'main' });
    return saved;
  }

  // ---------------------------------------------------------------------
  // Outils de chiffrement (WebCrypto, disponible dans la WebView Android)
  // ---------------------------------------------------------------------
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function subtle() {
    const api = window.crypto && (window.crypto.subtle || window.crypto.webkitSubtle);
    if (!api) return null;
    return api;
  }

  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function fromHex(hex) {
    const clean = String(hex || '');
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
    return bytes;
  }

  function randomHex(bytes) {
    const buffer = new Uint8Array(bytes);
    window.crypto.getRandomValues(buffer);
    return toHex(buffer.buffer);
  }

  // Vérificateur : identique à server/account-crypto.js.
  async function verifier(password, saltHex) {
    const api = subtle();
    if (!api) throw new Error('Ce navigateur ne gère pas le chiffrement nécessaire.');
    const key = await api.importKey('raw', encoder.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    const bits = await api.deriveBits(
      { name: 'PBKDF2', salt: fromHex(saltHex), iterations: ITERATIONS, hash: 'SHA-256' },
      key,
      KEYLEN * 8
    );
    return toHex(bits);
  }

  // Clé du coffre : dérivée du même mot de passe mais avec un sel distinct.
  async function vaultKey(password, saltHex) {
    const api = subtle();
    const key = await api.importKey('raw', encoder.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
    return api.deriveKey(
      { name: 'PBKDF2', salt: fromHex(saltHex), iterations: ITERATIONS, hash: 'SHA-256' },
      key,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptVault(key, value) {
    const api = subtle();
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const data = await api.encrypt({ name: 'AES-GCM', iv: iv }, key, encoder.encode(JSON.stringify(value)));
    return { iv: toHex(iv.buffer), data: toHex(data) };
  }

  async function decryptVault(key, payload) {
    const api = subtle();
    const data = await api.decrypt(
      { name: 'AES-GCM', iv: fromHex(payload.iv) },
      key,
      fromHex(payload.data)
    );
    return JSON.parse(decoder.decode(data));
  }

  // ---------------------------------------------------------------------
  // Appels au serveur LOCAL (qui relaie vers le dépôt de comptes)
  // ---------------------------------------------------------------------
  async function call(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    // Même session que l'application : sans elle, le serveur local ne sait pas
    // à qui appartiennent les données à synchroniser.
    const token = window.SnaapAPI && window.SnaapAPI.state && window.SnaapAPI.state.token;
    if (token) headers.Authorization = 'Bearer ' + token;
    let response;
    try {
      response = await fetch(path, {
        method: method,
        headers: headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error('Impossible de joindre le serveur local.');
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message = (data && data.error) || 'Erreur du serveur de comptes (' + response.status + ').';
      throw new Error(message);
    }
    return data;
  }

  async function status() {
    try {
      return await call('GET', '/api/account/status');
    } catch {
      return { configured: false };
    }
  }

  // Création d'un compte en ligne : réserve le nom et dépose la clé du coffre.
  async function register({ username, password, displayName, localUser }) {
    const salt = randomHex(16);
    const proof = await verifier(password, salt);
    const vaultSalt = randomHex(16);
    const key = await vaultKey(password, vaultSalt);
    const vault = await encryptVault(key, { username: username, createdAt: Date.now() });
    await call('POST', '/api/account/register', {
      username: username,
      displayName: displayName || username,
      salt: salt,
      verifier: proof,
      vault: Object.assign({ salt: vaultSalt }, vault),
      localUser: localUser || null,
    });
    state.session = { username: username, verifier: proof, salt: salt, vaultKey: key };
    return state.session;
  }

  // Connexion sur un autre appareil : le nom + le mot de passe suffisent.
  async function login({ username, password }) {
    const saltResponse = await call('GET', '/api/account/salt?username=' + encodeURIComponent(username));
    const proof = await verifier(password, saltResponse.salt);
    const result = await call('POST', '/api/account/login', {
      username: username,
      verifier: proof,
    });
    let key = null;
    if (result.vault && result.vault.salt) {
      key = await vaultKey(password, result.vault.salt);
    }
    state.session = { username: result.username, verifier: proof, salt: saltResponse.salt, vaultKey: key };
    return { username: result.username, displayName: result.displayName, vault: result.vault || null };
  }

  // Synchronisation : le serveur local prépare l'état (utilisateurs, snaps,
  // messages…), l'envoie fusionner, puis renvoie le résultat. Les médias
  // manquants sont transmis au passage, une seule fois chacun.
  async function sync() {
    if (!state.session) throw new Error("Connecte d'abord ton compte en ligne (Réglages → Synchronisation).");
    // 1) Quels médias de cet appareil le serveur de comptes connaît-il déjà ?
    //    On n'envoie que ceux qui lui manquent (une photo ne voyage qu'une fois).
    let mediaIds = [];
    try {
      const listed = await call(
        'GET',
        '/api/sync/media?username=' + encodeURIComponent(state.session.username) + '&list=1'
      );
      const known = Array.isArray(listed.known) ? listed.known : [];
      const local = Array.isArray(listed.local) ? listed.local : [];
      mediaIds = local.filter((id) => known.indexOf(id) < 0);
    } catch {
      mediaIds = [];
    }
    // 2) Fusion côté serveur local + serveur de comptes.
    const payload = await call('POST', '/api/sync/now', {
      username: state.session.username,
      verifier: state.session.verifier,
      mediaIds: mediaIds,
    });
    // 3) Les médias reçus des autres appareils sont rapatriés.
    for (const mediaId of payload.missingMedia || []) {
      try {
        const media = await call(
          'GET',
          '/api/sync/media?username=' + encodeURIComponent(state.session.username) + '&mediaId=' + encodeURIComponent(mediaId)
        );
        await call('POST', '/api/sync/media', { mediaId: mediaId, mime: media.mime, data: media.data });
      } catch {
        /* un média peut avoir expiré : on continue */
      }
    }
    return payload;
  }

  async function pushMedia(mediaId, mime, dataBase64) {
    if (!state.session) throw new Error('Compte en ligne non connecté.');
    return call('POST', '/api/account/media', {
      username: state.session.username,
      mediaId: mediaId,
      mime: mime,
      data: dataBase64,
    });
  }

  async function pullMedia(mediaId) {
    if (!state.session) throw new Error('Compte en ligne non connecté.');
    return call(
      'GET',
      '/api/account/media?username=' + encodeURIComponent(state.session.username) + '&mediaId=' + encodeURIComponent(mediaId)
    );
  }

  window.SnaapAccounts = {
    state,
    loadConfig,
    saveConfig,
    saveConfigRemote,
    isConfigured,
    status,
    register,
    login,
    sync,
    pushMedia,
    pullMedia,
    // exposés pour les tests
    _internals: { verifier, vaultKey, encryptVault, decryptVault, randomHex },
  };

  loadConfig();

  // L'appareil peut déjà connaître son dépôt (configuration enregistrée côté
  // serveur, donc partagée par tous les navigateurs de la machine).
  status()
    .then((info) => {
      if (info && info.configured && info.repo && !state.config.repo) {
        state.config.repo = info.repo;
        state.config.branch = info.branch || 'main';
      }
    })
    .catch(() => {});
})();
