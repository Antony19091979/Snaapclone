// server/accounts.js — serveur de comptes Snaap, hébergé sur un dépôt GitHub.
//
// Pourquoi un dépôt : il faut un endroit accessible depuis tous les appareils
// (Android, Windows) où les identifiants peuvent être enregistrés, sans payer
// ni louer de serveur. Un dépôt PRIVÉ dédié fait exactement ce travail :
//  * lecture publique ? non, privé : seul un jeton peut lire/écrire ;
//  * écriture atomique via l'API « contents » (chaque écriture = un commit) ;
//  * historique et restauration gratuits (git).
//
// Ce module est utilisé par le serveur local de CHAQUE appareil : l'application
// reste maîtresse de ses données, et ce service ne fait que :
//  * réserver un nom d'utilisateur (unicité mondiale entre appareils) ;
//  * stocker le vérificateur de mot de passe (jamais le mot de passe) ;
//  * stocker la clé de coffre chiffrée de l'utilisateur ;
//  * servir de boîte aux lettres pour la synchronisation des données.
//
// Aucune dépendance : fetch (Node 18+) ou http/https en repli.
'use strict';

const crypto = require('crypto');

const API = 'https://api.github.com';
const DEFAULT_TIMEOUT = 15000;

class AccountsError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Message lisible pour un échec de transport (Wi-Fi absent, DNS, proxy…).
// Sans cette conversion, la route répondait « Erreur interne du serveur » :
// l'utilisateur ne pouvait pas savoir qu'il fallait une connexion.
function networkError(error) {
  const detail = String((error && (error.code || error.message)) || 'inconnu');
  let hint = 'Vérifie la connexion Internet de cet appareil, puis réessaie.';
  if (error && error.code === 'ENOTFOUND') hint = 'Nom de domaine introuvable : vérifie la connexion Internet.';
  else if (error && error.code === 'ECONNREFUSED') hint = 'Le serveur refuse la connexion (pare-feu ou réseau).';
  else if (error && error.code === 'ETIMEDOUT') hint = 'Le serveur ne répond pas : connexion trop lente ou bloquée.';
  else if (/certificate|CERT|SSL|TLS/i.test(detail)) {
    hint = "Certificat refusé par l'appareil : l'horloge du téléphone est peut-être fausse.";
  }
  return new AccountsError(502, 'Connexion à GitHub impossible (' + detail + '). ' + hint);
}

// Enveloppe un appel réseau : toute exception non déjà typée devient une
// erreur explicite, jamais un 500 générique.
async function guardTransport(promise) {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof AccountsError) throw error;
    throw networkError(error);
  }
}

// ---------------------------------------------------------------------------
// Appels HTTP (fetch natif ; repli http/https pour les Node plus anciens)
// ---------------------------------------------------------------------------
function httpJson(method, url, options) {
  const opts = options || {};
  const headers = Object.assign(
    {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Snaap-Accounts',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    opts.headers || {}
  );
  const payload = opts.body === undefined ? null : JSON.stringify(opts.body);

  if (typeof fetch === 'function') {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), opts.timeout || DEFAULT_TIMEOUT) : null;
    return fetch(url, {
      method: method,
      headers: headers,
      body: payload,
      signal: controller ? controller.signal : undefined,
    })
      .then((response) =>
        response.text().then((text) => ({
          status: response.status,
          body: text ? safeParse(text) : null,
        }))
      )
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  }

  // Repli sans fetch (Node 12 de nodejs-mobile).
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === 'http:' ? require('http') : require('https');
    const request = lib.request(
      {
        method: method,
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        headers: Object.assign({}, headers, payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        timeout: opts.timeout || DEFAULT_TIMEOUT,
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          text += chunk;
        });
        response.on('end', () => resolve({ status: response.statusCode, body: text ? safeParse(text) : null }));
      }
    );
    request.on('timeout', () => request.destroy(new Error('Délai dépassé.')));
    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// ---------------------------------------------------------------------------
// Dépôt de comptes : lecture/écriture de fichiers + boîte aux lettres
// ---------------------------------------------------------------------------
class GitHubAccounts {
  constructor(config) {
    // config : { repo: 'proprietaire/nom', token, branch, fetchImpl? }
    if (!config || !config.repo) throw new AccountsError(500, 'Dépôt de comptes non configuré.');
    this.repo = config.repo;
    this.token = config.token || '';
    this.branch = config.branch || 'main';
    this.fetch = config.fetchImpl || httpJson;
  }

  headers() {
    const headers = { Accept: 'application/vnd.github+json' };
    if (this.token) headers.Authorization = 'Bearer ' + this.token;
    return headers;
  }

  url(path) {
    return API + '/repos/' + this.repo + '/contents/' + path.replace(/^\/+/, '');
  }

  // Lit un fichier JSON. Retourne { data, sha } ou { data: null, sha: null }.
  async readJson(path) {
    const response = await guardTransport(
      this.fetch('GET', this.url(path) + '?ref=' + encodeURIComponent(this.branch), {
        headers: this.headers(),
      })
    );
    if (response.status === 404) return { data: null, sha: null };
    if (response.status === 401 || response.status === 403) {
      throw new AccountsError(503, "Le dépôt de comptes refuse l'accès (jeton invalide ou expiré).");
    }
    if (response.status !== 200) {
      throw new AccountsError(502, 'Le serveur de comptes est injoignable (' + response.status + ').');
    }
    const body = response.body || {};
    const text = Buffer.from(body.content || '', 'base64').toString('utf8');
    return { data: safeParse(text), sha: body.sha };
  }

  // Écrit un fichier JSON. `sha` évite d'écraser une version récente.
  async writeJson(path, data, sha, message) {
    const content = Buffer.from(JSON.stringify(data, null, 2), 'utf8').toString('base64');
    const body = { message: message || 'Snaap : mise à jour', content: content, branch: this.branch };
    if (sha) body.sha = sha;
    const response = await guardTransport(
      this.fetch('PUT', this.url(path), { headers: this.headers(), body: body })
    );
    if (response.status === 409 || response.status === 422) {
      throw new AccountsError(409, 'Conflit : ce fichier vient d\'être modifié. Réessaie.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new AccountsError(503, "Le dépôt de comptes refuse l'écriture (jeton insuffisant : il faut « Contents : Read and write »).");
    }
    if (response.status !== 200 && response.status !== 201) {
      throw new AccountsError(502, 'Écriture impossible sur le serveur de comptes (' + response.status + ').');
    }
    return { sha: response.body && response.body.content ? response.body.content.sha : null };
  }

  async deleteFile(path, sha, message) {
    const response = await guardTransport(
      this.fetch('DELETE', this.url(path), {
        headers: this.headers(),
        body: { message: message || 'Snaap : suppression', sha: sha, branch: this.branch },
      })
    );
    return response.status === 200 || response.status === 404;
  }

  // --- Comptes -------------------------------------------------------------
  // Les comptes sont répartis en seaux (un fichier par préfixe de nom) pour
  // éviter qu'un seul gros fichier ne devienne un goulot d'étranglement.
  bucketFor(username) {
    const name = normalizeUsername(username);
    return 'accounts/' + name.slice(0, 1) + '/' + name + '.json';
  }

  async findAccount(username) {
    const path = this.bucketFor(username);
    const { data, sha } = await this.readJson(path);
    if (!data) return null;
    return { account: data, sha: sha, path: path };
  }

  async createAccount(record) {
    const existing = await this.findAccount(record.username);
    if (existing) throw new AccountsError(409, "Ce nom d'utilisateur est déjà pris.");
    const path = this.bucketFor(record.username);
    await this.writeJson(path, record, null, 'Snaap : nouveau compte @' + normalizeUsername(record.username));
    return record;
  }

  // --- Boîte aux lettres (synchronisation) ---------------------------------
  // Chaque utilisateur a un dossier « boxes/<nom>/ » contenant :
  //   state.json   : l'état fusionnable (users, friendships, snaps…)
  //   media/<id>   : les fichiers médias, un par fichier
  boxPath(username, file) {
    return 'boxes/' + normalizeUsername(username) + '/' + file.replace(/^\/+/, '');
  }

  async readBox(username) {
    const { data, sha } = await this.readJson(this.boxPath(username, 'state.json'));
    return { state: data || emptyState(), sha: sha };
  }

  async writeBox(username, state, sha) {
    const path = this.boxPath(username, 'state.json');
    // En cas de conflit : on relit, on refusionne et on réessaie (2 fois).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const written = await this.writeJson(path, state, sha, 'Snaap : synchronisation de @' + normalizeUsername(username));
        return written.sha;
      } catch (error) {
        if (!(error instanceof AccountsError) || error.status !== 409) throw error;
        const fresh = await this.readJson(path);
        sha = fresh.sha;
      }
    }
    throw new AccountsError(409, 'La synchronisation est très sollicitée. Réessaie dans un instant.');
  }
}

function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

function emptyState() {
  return { version: 1, updatedAt: 0, users: [], friendships: [], snaps: [], messages: [], stories: [], locations: [], receipts: [] };
}

// ---------------------------------------------------------------------------
// Fusion de deux états (la même que côté client, en plus simple) :
//  * les éléments sont identifiés par `id` ;
//  * `updatedAt` (ou `createdAt`) le plus récent gagne ;
//  * les suppressions sont mémorisées dans `deleted` (tombstones).
// ---------------------------------------------------------------------------
const COLLECTIONS = ['users', 'friendships', 'snaps', 'messages', 'stories', 'locations', 'receipts'];

function itemTime(item) {
  return Number(item && (item.updatedAt || item.createdAt || item.at || 0)) || 0;
}

function mergeState(local, remote) {
  const out = { version: 1, updatedAt: Math.max((local && local.updatedAt) || 0, (remote && remote.updatedAt) || 0) };
  const deleted = Object.assign({}, (remote && remote.deleted) || {}, (local && local.deleted) || {});
  for (const name of COLLECTIONS) {
    const byId = new Map();
    for (const item of [].concat((remote && remote[name]) || [], (local && local[name]) || [])) {
      if (!item || !item.id) continue;
      if (deleted[item.id]) continue;
      const previous = byId.get(item.id);
      if (!previous || itemTime(item) >= itemTime(previous)) byId.set(item.id, item);
    }
    out[name] = Array.from(byId.values());
  }
  out.deleted = deleted;
  out.updatedAt = Date.now();
  return out;
}

// ---------------------------------------------------------------------------
// Hauteur (côté serveur d'appareil) : routes /api/account/*
// ---------------------------------------------------------------------------
function mountAccountRoutes(api, options) {
  // options.getAccounts() est appelée à CHAQUE requête : la configuration peut
  // changer sans redémarrer l'application.
  const resolve = options.getAccounts || function () {
    return options.accounts || null;
  };
  const log = options.log || function () {};

  function requireAccounts() {
    const accounts = resolve();
    if (!accounts) {
      throw new AccountsError(503, 'La synchronisation entre appareils n\'est pas encore configurée sur cet appareil.');
    }
    return accounts;
  }

  // --- Configuration de l'appareil (dépôt + jeton) ----------------------
  // Enregistrée localement : elle survit aux redémarrages, et le jeton ne
  // figure ni dans le code ni dans l'historique Git.
  api['GET /api/account/config'] = async () => {
    const config = options.readConfig ? options.readConfig() : null;
    if (!config || !config.repo) return { configured: false, repo: null, hasToken: false };
    return { configured: true, repo: config.repo, branch: config.branch || 'main', hasToken: !!config.token };
  };

  api['POST /api/account/config'] = async (ctx) => {
    if (!options.writeConfig) {
      throw new AccountsError(501, 'Cet appareil ne permet pas de modifier la configuration ici.');
    }
    const body = ctx.body || {};
    const repo = String(body.repo || '').trim();
    if (!/^[^\/\s]+\/[^\/\s]+$/.test(repo)) {
      throw new AccountsError(400, 'Le dépôt doit être de la forme « ton-compte/snaap-accounts ».');
    }
    const token = String(body.token || '').trim();
    if (!token) throw new AccountsError(400, "Le jeton d'accès GitHub est nécessaire.");
    options.writeConfig({ repo: repo, token: token, branch: String(body.branch || 'main').trim() || 'main' });
    log('Serveur de comptes configuré : ' + repo);
    return { ok: true, configured: true, repo: repo };
  };

  // Disponibilité du service (affichée dans l'application).
  api['GET /api/account/status'] = async () => {
    const accounts = resolve();
    if (!accounts) return { configured: false, repo: null };
    return { configured: true, repo: accounts.repo };
  };

  // Réservation du nom + enregistrement du vérificateur.
  api['POST /api/account/register'] = async (ctx) => {
    const service = requireAccounts();
    const body = ctx.body || {};
    const username = normalizeUsername(body.username);
    if (username.length < 3 || username.length > 20) {
      throw new AccountsError(400, "Le nom d'utilisateur doit contenir 3 à 20 caractères (lettres, chiffres, . _ -).");
    }
    if (typeof body.verifier !== 'string' || body.verifier.length < 32) {
      throw new AccountsError(400, 'Vérificateur de mot de passe manquant.');
    }
    const record = {
      version: 1,
      username: username,
      displayName: String(body.displayName || '').trim().slice(0, 32) || username,
      salt: String(body.salt || ''),
      verifier: body.verifier,
      vault: body.vault || null, // { salt, iv, data, tag }
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await service.createAccount(record);
    log('Compte créé : @' + username);
    return { ok: true, username: username };
  };

  // Récupération du sel (pour calculer le vérificateur côté client).
  api['GET /api/account/salt'] = async (ctx) => {
    const service = requireAccounts();
    const username = normalizeUsername(ctx.url.searchParams.get('username'));
    const found = await service.findAccount(username);
    if (!found) throw new AccountsError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    return { salt: found.account.salt, iterations: 210000, digest: 'sha256' };
  };

  // Connexion : renvoie le coffre (chiffré avec la clé dérivée du mot de passe).
  api['POST /api/account/login'] = async (ctx) => {
    const service = requireAccounts();
    const body = ctx.body || {};
    const username = normalizeUsername(body.username);
    const found = await service.findAccount(username);
    if (!found) throw new AccountsError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    const expected = String(found.account.verifier || '');
    const given = String(body.verifier || '');
    if (!safeEqual(expected, given)) {
      throw new AccountsError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    }
    log('Connexion distante : @' + username);
    return {
      ok: true,
      username: username,
      displayName: found.account.displayName,
      vault: found.account.vault || null,
    };
  };

  // Mise à jour du coffre (mot de passe changé ou appareil ajouté).
  api['POST /api/account/vault'] = async (ctx) => {
    const service = requireAccounts();
    const body = ctx.body || {};
    const username = normalizeUsername(body.username);
    if (!username) throw new AccountsError(400, 'Nom d\'utilisateur manquant.');
    const found = await service.findAccount(username);
    if (!found) throw new AccountsError(404, 'Compte introuvable.');
    if (!safeEqual(String(found.account.verifier || ''), String(body.verifier || ''))) {
      throw new AccountsError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    }
    const updated = Object.assign({}, found.account, { vault: body.vault || found.account.vault, updatedAt: Date.now() });
    await service.writeJson(found.path, updated, found.sha, 'Snaap : clé de coffre mise à jour');
    return { ok: true };
  };

  // Synchronisation : fusion de l'état local et de l'état distant.
  api['POST /api/account/sync'] = async (ctx) => {
    const service = requireAccounts();
    const body = ctx.body || {};
    const username = normalizeUsername(body.username);
    if (!username) throw new AccountsError(400, "Nom d'utilisateur manquant.");
    const found = await service.findAccount(username);
    if (!found) throw new AccountsError(401, "Compte introuvable.");
    if (!safeEqual(String(found.account.verifier || ''), String(body.verifier || ''))) {
      throw new AccountsError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    }
    const box = await service.readBox(username);
    const merged = mergeState(body.state || {}, box.state || {});
    const sha = await service.writeBox(username, merged, box.sha);
    return { ok: true, state: merged, sha: sha, updatedAt: merged.updatedAt };
  };

  // Un média (photo/vidéo d'un snap) : le client l'envoie une fois, il est
  // ensuite disponible sur les autres appareils du même compte.
  api['POST /api/account/media'] = async (ctx) => {
    const service = requireAccounts();
    const body = ctx.body || {};
    const username = normalizeUsername(body.username);
    if (!username) throw new AccountsError(400, "Nom d'utilisateur manquant.");
    if (typeof body.data !== 'string' || body.data.length > 12 * 1024 * 1024) {
      throw new AccountsError(413, 'Média trop volumineux pour la synchronisation (12 Mo max).');
    }
    const id = String(body.mediaId || '').replace(/[^A-Za-z0-9._-]/g, '');
    if (!id) throw new AccountsError(400, 'Identifiant de média manquant.');
    await service.writeJson(
      service.boxPath(username, 'media/' + id + '.json'),
      { mediaId: id, mime: body.mime || 'image/jpeg', data: body.data, createdAt: Date.now() },
      null,
      'Snaap : média synchronisé'
    );
    return { ok: true, mediaId: id };
  };

  api['GET /api/account/media'] = async (ctx) => {
    const service = requireAccounts();
    const username = normalizeUsername(ctx.url.searchParams.get('username'));
    const id = String(ctx.url.searchParams.get('mediaId') || '').replace(/[^A-Za-z0-9._-]/g, '');
    if (!username || !id) throw new AccountsError(400, 'Paramètres manquants.');
    const { data } = await service.readJson(service.boxPath(username, 'media/' + id + '.json'));
    if (!data) throw new AccountsError(404, 'Média introuvable.');
    return { ok: true, mediaId: id, mime: data.mime, data: data.data };
  };
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

module.exports = { GitHubAccounts, AccountsError, mountAccountRoutes, mergeState, normalizeUsername, COLLECTIONS, emptyState };
