// server/app.js — Serveur HTTP de Snaap (sans Express, 100 % modules natifs Node)
// Expose une API JSON + sert l'interface web et les médias.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { Store, uid } = require('./store');
const { GitHubAccounts, mountAccountRoutes } = require('./accounts');
const { exportState, applyState, mergeState, mediaIdsInState } = require('./sync');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY = 26 * 1024 * 1024; // 26 Mo (photo/voix/vidéo courte)
const DAY = 24 * 3600 * 1000;

const COLORS = [
  '#FFFC00', '#FF6B6B', '#4ECDC4', '#A78BFA', '#F472B6',
  '#60A5FA', '#FBBF24', '#34D399', '#FB923C', '#38BDF8',
];

const EMOJIS = ['😀', '😎', '🥳', '🔥', '✨', '🌈', '🍕', '🎧', '🐙', '🍀', '💫', '🎈'];

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

const BITMOJI_SKINS = new Set(['#f7d7bd', '#eec1a2', '#dba57f', '#c58b62', '#a86b45', '#7d4b2c']);
const BITMOJI_HAIRS = new Set(['#1b1b1f', '#3b2314', '#6b4423', '#a86b32', '#d9a441', '#e8d3a9', '#8e2f2f', '#e05a86', '#5b6ee1', '#7f5af0', '#29b6a3', '#e8e8ea']);
const BITMOJI_SHIRTS = new Set(['#fffc00', '#ff4d8d', '#4ecdc4', '#a78bfa', '#f472b6', '#60a5fa', '#34d399', '#fb923c', '#f43f5e', '#14b8a6', '#8b5cf6', '#f8fafc']);
const BITMOJI_HAIRSTYLES = new Set(['court', 'long', 'boucle', 'chignon', 'afro', 'rase']);
const BITMOJI_ACCESSORIES = new Set(['aucun', 'lunettes', 'casquette', 'bonnet', 'casque', 'noeud']);
const BITMOJI_MOODS = new Set(['sourire', 'clin', 'rire', 'cool', 'surpris']);

// Un look Bitmoji ne contient que des valeurs connues : jamais de HTML libre.
function sanitizeBitmoji(input) {
  if (!input || typeof input !== 'object') return null;
  const pick = (set, value) => (set.has(String(value)) ? String(value) : undefined);
  const out = {};
  const skin = pick(BITMOJI_SKINS, input.skin);
  const hair = pick(BITMOJI_HAIRS, input.hair);
  const shirt = pick(BITMOJI_SHIRTS, input.shirt);
  const hairstyle = pick(BITMOJI_HAIRSTYLES, input.hairstyle);
  const accessory = pick(BITMOJI_ACCESSORIES, input.accessory);
  const mood = pick(BITMOJI_MOODS, input.mood);
  if (skin) out.skin = skin;
  if (hair) out.hair = hair;
  if (shirt) out.shirt = shirt;
  if (hairstyle) out.hairstyle = hairstyle;
  if (accessory) out.accessory = accessory;
  if (mood) out.mood = mood;
  if (input.beard === true) out.beard = true;
  return Object.keys(out).length ? out : null;
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    emoji: u.emoji,
    bitmoji: u.bitmoji || null,
    bio: u.bio || '',
    createdAt: u.createdAt,
  };
}

function friendCode(u) {
  return 'SNAAP-' + u.id.slice(-6).toUpperCase();
}

function parseDataUri(dataUri) {
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(dataUri || ''));
  if (!m) return null;
  const mime = m[1].toLowerCase();
  let ext = '.bin';
  if (mime.includes('png')) ext = '.png';
  else if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg';
  else if (mime.includes('webp')) ext = '.webp';
  else if (mime.includes('gif')) ext = '.gif';
  else if (mime.includes('webm')) ext = '.webm';
  else if (mime.includes('mp4')) ext = '.mp4';
  else if (mime.includes('ogg')) ext = '.ogg';
  else if (mime.includes('wav')) ext = '.wav';
  else if (mime.includes('mpeg') || mime.includes('mp3')) ext = '.mp3';
  return { mime, ext, buffer: Buffer.from(m[2], 'base64') };
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function createApp({ dataDir, appDir, log = () => {}, accountsConfig = null }) {
  const store = new Store(dataDir);
  store.cleanup();

  // Purge ciblée d'un snap dès son échéance : supprime le snap, son média sur
  // le disque, et prévient les clients. Ne dépend d'aucune action du client :
  // c'est ce qui rend l'éphémère réellement garanti.
  const snapTimers = new Map();
  function scheduleSnapPurge(snapId, delayMs) {
    if (snapTimers.has(snapId)) return;
    const timer = setTimeout(() => {
      snapTimers.delete(snapId);
      try {
        const snap = store.snapById(snapId);
        if (!snap) return;
        const now = Date.now();
        const allClosed = snap.to.every((u) => snap.closedBy && snap.closedBy[u]);
        const allTimedOut = snap.to.every((u) => snap.deadlineBy && snap.deadlineBy[u] && snap.deadlineBy[u] < now);
        if (allClosed || allTimedOut) {
          // 1. le média disparaît du disque (c'est le geste irréversible)
          if (snap.mediaId) store.deleteMedia(snap.mediaId);
          // 2. le snap lui-même disparaît : plus de contenu, plus de fichier
          store.snaps = store.snaps.filter((x) => x.id !== snapId);
          // 3. on garde une TRACE de reçu (aucun contenu, aucun média) pour que
          //    l'expéditeur sache que son snap a bien été lu puis détruit.
          if (!store.receipts) store.receipts = [];
          store.receipts.push({
            snapId,
            from: snap.from,
            to: snap.to,
            duration: snap.duration,
            createdAt: snap.createdAt,
            openedBy: Object.keys(snap.openedBy || {}),
            destroyedAt: Date.now(),
            reason: allClosed ? 'closed' : 'deadline',
          });
          store.persist('snaps', 'receipts');
          for (const u of snap.to) {
            broadcast(u, { type: 'snap-gone', snapId });
          }
          broadcast(snap.from, { type: 'snap-destroyed', snapId });
          log('Snap ' + snapId.slice(0, 6) + ' détruit à l’échéance.');
        } else {
          // d'autres destinataires n'ont pas encore fini : on repasse plus tard
          const nextDeadline = Math.max(0, ...snap.to.map((u) => (snap.deadlineBy && snap.deadlineBy[u]) || now));
          scheduleSnapPurge(snapId, Math.max(250, nextDeadline - Date.now()));
        }
      } catch (e) {
        log('Purge : ' + e.message);
      }
    }, Math.max(100, delayMs));
    if (typeof timer.unref === 'function') timer.unref();
    snapTimers.set(snapId, timer);
  }

  const cleanupTimer = setInterval(() => {
    try {
      store.cleanup();
    } catch (e) {
      log('Nettoyage : ' + e.message);
    }
  }, 10 * 60 * 1000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  const sockets = new Set();

  // --- Sessions ----------------------------------------------------------
  function createSession(userId) {
    const session = {
      token: uid('s_'),
      userId,
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    store.sessions.push(session);
    store.persist('sessions');
    return session;
  }

  function sessionFromRequest(req, url, body) {
    const header = req.headers['authorization'] || '';
    let token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) token = url.searchParams.get('token') || '';
    // Repli : le jeton peut être transmis dans le corps JSON. Le navigateur
    // n'envoie pas d'en-tête Authorization sur les requêtes déclenchées par
    // du code injecté (WebView Android), et le jeton n'apparaît donc pas dans
    // les journaux réseau du proxy.
    if (!token && body && typeof body.token === 'string') token = body.token;
    if (!token) return null;
    const session = store.sessions.find((s) => s.token === token);
    if (!session) return null;
    if (session.createdAt + 30 * DAY < Date.now()) return null;
    session.lastSeen = Date.now();
    return session;
  }

  function requireUser(req, url, body) {
    const session = sessionFromRequest(req, url, body);
    const user = session ? store.userById(session.userId) : null;
    if (!user) throw new ApiError(401, 'Session expirée. Reconnecte-toi.');
    return { user, session };
  }

  // --- Sérialisation -----------------------------------------------------
  function snapForUser(snap, viewerId) {
    return {
      id: snap.id,
      from: snap.from,
      to: snap.to,
      kind: snap.kind, // 'photo' | 'video'
      caption: snap.caption || '',
      duration: snap.duration || 5,
      mediaId: snap.mediaId,
      mediaUrl: snap.mediaId ? '/api/media/' + snap.mediaId : null,
      createdAt: snap.createdAt,
      viewed: !!(snap.openedBy && snap.openedBy[viewerId]),
    };
  }

  function storyForUser(story, viewer) {
    return {
      id: story.id,
      userId: story.userId,
      mediaId: story.mediaId,
      mediaUrl: '/api/media/' + story.mediaId,
      caption: story.caption || '',
      createdAt: story.createdAt,
      viewers: story.viewers || [],
      viewedByMe: (story.viewers || []).includes(viewer.id),
    };
  }

  function friendsWithRequests(user) {
    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const f of store.friendships) {
      if (f.a !== user.id && f.b !== user.id) continue;
      const otherId = f.a === user.id ? f.b : f.a;
      const other = store.userById(otherId);
      if (!other) continue;
      if (f.status === 'accepted') {
        const thread = store.messagesBetween(user.id, otherId);
        const lastMsg = thread.length ? thread[thread.length - 1] : null;
        friends.push({
          ...publicUser(other),
          friendSince: f.createdAt,
          lastActivity: lastMsg ? lastMsg.createdAt : f.createdAt,
          lastMessagePreview: lastMsg
            ? (lastMsg.from === user.id ? 'Toi : ' : '') + (lastMsg.text || '')
            : '',
          unread: store.messages.filter(
            (m) => m.from === otherId && m.to === user.id && !m.readAt
          ).length,
        });
      } else if (f.status === 'pending') {
        if (f.requester === otherId && f.recipient === user.id) {
          incoming.push({ user: publicUser(other), createdAt: f.createdAt });
        } else if (f.requester === user.id) {
          outgoing.push({ user: publicUser(other), createdAt: f.createdAt });
        }
      }
    }
    return { friends, incoming, outgoing };
  }

  // --- Configuration locale du serveur de comptes -------------------------
  // Le dépôt et le jeton sont saisis dans les Réglages de l'application, puis
  // enregistrés sur l'appareil (fichier « accounts-config.json »). Le jeton
  // n'est donc jamais dans le code ni dans l'historique Git.
  const accountsConfigPath = path.join(dataDir, 'accounts-config.json');
  let savedAccountsConfig = null;
  function readAccountsConfig() {
    if (savedAccountsConfig) return savedAccountsConfig;
    try {
      savedAccountsConfig = JSON.parse(fs.readFileSync(accountsConfigPath, 'utf8'));
    } catch {
      savedAccountsConfig = {};
    }
    return savedAccountsConfig;
  }
  function accountsForRequest() {
    const saved = readAccountsConfig();
    if (!saved || !saved.repo) return null;
    return { repo: saved.repo, token: saved.token || '', branch: saved.branch || 'main' };
  }

  // --- Routes API --------------------------------------------------------
  const api = {};

  // --- Serveur de comptes (synchronisation entre appareils) --------------
  // Configuré par l'utilisateur dans les réglages : dépôt GitHub privé + jeton.
  // Sans configuration, les routes répondent « non configuré » et l'application
  // continue de fonctionner en local, exactement comme avant.
  let accounts = null;
  let accountsSignature = '';
  function currentAccounts() {
    const config = (typeof accountsConfig === 'function' ? accountsConfig() : accountsConfig) || accountsForRequest();
    if (!config || !config.repo) return null;
    // Un dépôt mal saisi (« proprio », « a/b/c », avec espaces) produisait une
    // URL invalide puis une « erreur interne » : on répond explicitement.
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(String(config.repo))) {
      throw new ApiError(
        400,
        'Le dépôt de comptes est mal configuré (« ' +
          String(config.repo).slice(0, 60) +
          ' »). Il doit être de la forme « ton-compte/snaap-accounts » : corrige-le dans Réglages → Synchronisation.'
      );
    }
    const signature = config.repo + '|' + (config.token || '') + '|' + (config.branch || '');
    if (!accounts || signature !== accountsSignature) {
      accounts = new GitHubAccounts(config);
      accountsSignature = signature;
    }
    return accounts;
  }
  // Synchronisation : l'appareil envoie son état, reçoit l'état fusionné.
  api['POST /api/sync/now'] = async (ctx) => {
    const service = currentAccounts();
    if (!service) {
      throw new ApiError(503, "Synchronisation non configurée : ajoute ton dépôt de comptes dans les Réglages.");
    }
    const body = ctx.body || {};
    const username = String(body.username || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!username || typeof body.verifier !== 'string') {
      throw new ApiError(400, 'Identifiants de synchronisation manquants.');
    }
    const found = await service.findAccount(username);
    if (!found) throw new ApiError(401, 'Compte en ligne introuvable.');
    if (String(found.account.verifier || '') !== body.verifier) {
      throw new ApiError(401, 'Mot de passe incorrect.');
    }

    const { user } = requireUser(ctx.req, ctx.url, body);
    if (String(user.username || '').toLowerCase() !== username) {
      throw new ApiError(403, "Ce compte en ligne n'est pas celui de cet appareil.");
    }
    const local = exportState(store, user.id);

    // 1) Médias manquants envoyés au serveur (une seule fois chacun).
    const sent = [];
    for (const mediaId of body.mediaIds || []) {
      if (typeof mediaId !== 'string') continue;
      const data = store.readMedia(mediaId);
      if (!data) continue;
      const meta = store.mediaMeta(mediaId) || {};
      await service.writeJson(
        service.boxPath(username, 'media/' + mediaId.replace(/[^A-Za-z0-9._-]/g, '') + '.json'),
        { mediaId: mediaId, mime: meta.mime || 'image/jpeg', data: data.toString('base64'), createdAt: Date.now() },
        null,
        'Snaap : média synchronisé'
      );
      sent.push(mediaId);
    }

    // 2) Fusion côté serveur de comptes.
    const box = await service.readBox(username);
    const merged = mergeState(local, box.state || {});
    const sha = await service.writeBox(username, merged, box.sha);

    // 3) Application locale de l'état fusionné.
    applyState(store, merged, user.id);
    log('Synchronisation : @' + username + ' (' + (merged.snaps || []).length + ' snaps)');

    // Médias cités dans l'état fusionné mais absents de CET appareil : on les
    // rapatriera juste après (le client s'en charge).
    const missingMedia = mediaIdsInState(merged).filter((id) => !store.readMedia(id));

    return {
      ok: true,
      sha: sha,
      state: {
        snaps: (merged.snaps || []).length,
        messages: (merged.messages || []).length,
        stories: (merged.stories || []).length,
        friends: (merged.friendships || []).length,
      },
      mediaSent: sent.length,
      missingMedia: missingMedia,
      updatedAt: merged.updatedAt,
    };
  };

  // Médias : liste de ceux déjà synchronisés (`list=1`) ou téléchargement d'un
  // média précis (médiaId=…).
  api['GET /api/sync/media'] = async (ctx) => {
    const service = currentAccounts();
    if (!service) throw new ApiError(503, 'Synchronisation non configurée.');
    const username = String(ctx.url.searchParams.get('username') || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!username) throw new ApiError(400, 'Nom d\'utilisateur manquant.');

    if (ctx.url.searchParams.get('list') === '1') {
      // `local` : médias de CET appareil ; `known` : ceux déjà déposés dans le
      // coffre. Le client envoie la différence — et seulement elle.
      const { user } = requireUser(ctx.req, ctx.url);
      const local = mediaIdsInState(exportState(store, user.id));
      const known = [];
      for (const mediaId of local) {
        const probe = await service.readJson(service.boxPath(username, 'media/' + mediaId + '.json'));
        if (probe.data) known.push(mediaId);
      }
      return { ok: true, local: local, known: known };
    }

    const mediaId = String(ctx.url.searchParams.get('mediaId') || '').replace(/[^A-Za-z0-9._-]/g, '');
    if (!mediaId) throw new ApiError(400, 'Identifiant de média manquant.');
    const { data } = await service.readJson(service.boxPath(username, 'media/' + mediaId + '.json'));
    if (!data) throw new ApiError(404, 'Média introuvable.');
    return { ok: true, mime: data.mime, data: data.data };
  };

  // Réception d'un média venu d'un autre appareil : on l'écrit sur le disque.
  api['POST /api/sync/media'] = async (ctx) => {
    const body = ctx.body || {};
    const mediaId = String(body.mediaId || '').replace(/[^A-Za-z0-9._-]/g, '');
    if (!mediaId || typeof body.data !== 'string') throw new ApiError(400, 'Média invalide.');
    if (!store.readMedia(mediaId)) {
      const buffer = Buffer.from(body.data, 'base64');
      store.media.push({ id: mediaId, mime: body.mime || 'image/jpeg', size: buffer.length, createdAt: Date.now() });
      fs.writeFileSync(store.mediaPath(mediaId), buffer);
      store.persist('media');
    }
    return { ok: true, mediaId: mediaId };
  };

  mountAccountRoutes(api, {
    // Résolu à chaque requête : configurer le serveur de comptes ne demande
    // aucun redémarrage de l'application.
    getAccounts: currentAccounts,
    // Configuration saisie dans les Réglages, conservée sur l'appareil.
    readConfig: function () {
      const saved = readAccountsConfig();
      return saved && saved.repo ? saved : null;
    },
    writeConfig: function (config) {
      savedAccountsConfig = config;
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(accountsConfigPath, JSON.stringify(config, null, 2), { mode: 0o600 });
      } catch (error) {
        log('Configuration des comptes non enregistrée : ' + error.message);
      }
    },
    log: log,
  });

  api['GET /api/status'] = async () => ({
    ok: true,
    name: 'Snaap',
    version: '1.5.6',
    clock: Date.now(),
  });

  api['POST /api/auth/register'] = async (ctx) => {
    const { username, password, displayName } = ctx.body;
    const name = String(username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (name.length < 3 || name.length > 20) {
      throw new ApiError(400, "Le nom d'utilisateur doit contenir 3 à 20 caractères (lettres, chiffres, . _ -).");
    }
    if (String(password || '').length < 4) {
      throw new ApiError(400, 'Le mot de passe doit contenir au moins 4 caractères.');
    }
    if (store.userByName(name)) {
      throw new ApiError(409, "Ce nom d'utilisateur est déjà pris.");
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: uid('u_'),
      username: name,
      displayName: String(displayName || '').trim().slice(0, 32) || name,
      salt,
      passwordHash: hashPassword(password, salt),
      avatarColor: COLORS[Math.floor(Math.random() * COLORS.length)],
      emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)],
      bio: '',
      createdAt: Date.now(),
    };
    store.users.push(user);
    store.persist('users');
    const session = createSession(user.id);
    log('Nouveau compte : @' + user.username);
    return { token: session.token, user: publicUser(user), friendCode: friendCode(user) };
  };

  api['POST /api/auth/login'] = async (ctx) => {
    const { username, password } = ctx.body;
    const user = store.userByName(String(username || '').trim());
    if (!user) throw new ApiError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    const hash = hashPassword(password, user.salt);
    if (!safeEqual(hash, user.passwordHash)) {
      throw new ApiError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    }
    const session = createSession(user.id);
    log('Connexion : @' + user.username);
    return { token: session.token, user: publicUser(user), friendCode: friendCode(user) };
  };

  api['POST /api/auth/logout'] = async (ctx) => {
    const { session } = requireUser(ctx.req, ctx.url);
    store.sessions = store.sessions.filter((s) => s.token !== session.token);
    store.persist('sessions');
    return { ok: true };
  };

  api['GET /api/me'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    return { user: publicUser(user), friendCode: friendCode(user) };
  };

  api['PATCH /api/me'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const { displayName, bio, emoji, avatarColor, bitmoji } = ctx.body;
    if (displayName !== undefined) user.displayName = String(displayName).trim().slice(0, 32) || user.displayName;
    if (bio !== undefined) user.bio = String(bio).slice(0, 140);
    if (emoji !== undefined && EMOJIS.includes(String(emoji))) user.emoji = String(emoji);
    if (avatarColor !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(avatarColor))) {
      user.avatarColor = String(avatarColor);
    }
    if (bitmoji !== undefined) user.bitmoji = sanitizeBitmoji(bitmoji);
    store.persist('users');
    return { user: publicUser(user), friendCode: friendCode(user) };
  };

  api['GET /api/friends'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    return { ...friendsWithRequests(user), friendCode: friendCode(user) };
  };

  // ==================================================================
  // Localisation sur la carte (« Snap Map »)
  // ==================================================================
  // Un ami ne voit ma position que si je l'ai partagée ET si nous sommes amis.
  // Le partage expire automatiquement (8 h par défaut).
  function publicLocation(loc) {
    if (!loc) return null;
    return {
      lat: loc.lat,
      lon: loc.lon,
      label: loc.label || '',
      place: loc.place || '',
      accuracy: loc.accuracy || null,
      updatedAt: loc.updatedAt,
      expiresAt: loc.expiresAt,
      ghost: !!loc.ghost,
    };
  }

  api['POST /api/location'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const lat = Number(ctx.body.lat);
    const lon = Number(ctx.body.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new ApiError(400, 'Position invalide.');
    }
    const hours = Math.max(0.25, Math.min(24, Number(ctx.body.hours) || 8));
    const now = Date.now();
    let loc = store.locations.find((l) => l.userId === user.id);
    if (!loc) {
      loc = { userId: user.id, createdAt: now };
      store.locations.push(loc);
    }
    loc.lat = Math.round(lat * 1e5) / 1e5;
    loc.lon = Math.round(lon * 1e5) / 1e5;
    loc.label = String(ctx.body.label || '').slice(0, 80);
    loc.place = String(ctx.body.place || '').slice(0, 80);
    loc.accuracy = Number.isFinite(Number(ctx.body.accuracy)) ? Math.round(Number(ctx.body.accuracy)) : null;
    loc.updatedAt = now;
    loc.expiresAt = now + hours * 3600 * 1000;
    loc.ghost = ctx.body.ghost === true;
    store.persist('locations');
    broadcastLocation(user.id, { ghost: !!loc.ghost, share: true });
    return { location: publicLocation(loc) };
  };

  api['GET /api/location'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const now = Date.now();
    const mine = store.locations.find((l) => l.userId === user.id) || null;
    // Amis qui partagent leur position (ni fantôme, ni expirée)
    const friendIds = store.friendships
      .filter((f) => f.status === 'accepted' && (f.a === user.id || f.b === user.id))
      .map((f) => (f.a === user.id ? f.b : f.a));
    const friends = [];
    for (const id of friendIds) {
      const loc = store.locations.find((l) => l.userId === id);
      if (!loc || loc.ghost || (loc.expiresAt && loc.expiresAt < now)) continue;
      const friend = store.userById(id);
      if (!friend) continue;
      friends.push({ user: publicUser(friend), location: publicLocation(loc) });
    }
    friends.sort((a, b) => b.location.updatedAt - a.location.updatedAt);
    return {
      me: mine && !(mine.expiresAt && mine.expiresAt < now) ? publicLocation(mine) : null,
      friends,
      expiresAt: mine ? mine.expiresAt : null,
      ghost: !!(mine && mine.ghost),
    };
  };

  api['DELETE /api/location'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    store.locations = store.locations.filter((l) => l.userId !== user.id);
    store.persist('locations');
    broadcastLocation(user.id, { share: false });
    return { ok: true };
  };

  api['POST /api/friends/search'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const q = String(ctx.body.query || '').trim().toLowerCase();
    if (!q) return { results: [] };
    const results = store.users
      .filter(
        (u) =>
          u.id !== user.id &&
          (u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q))
      )
      .slice(0, 12)
      .map((u) => {
        const f = store.friendshipBetween(user.id, u.id);
        return {
          ...publicUser(u),
          relation: !f ? 'none' : f.status,
          requestedByMe: !!f && f.status === 'pending' && f.requester === user.id,
        };
      });
    return { results };
  };

  api['POST /api/friends/add'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    let target = null;
    const raw = String(ctx.body.usernameOrCode || '').trim();
    if (/^SNAAP-/i.test(raw)) {
      target = store.users.find((u) => u.id.slice(-6).toUpperCase() === raw.slice(6).toUpperCase()) || null;
    } else {
      target = store.userByName(raw);
    }
    if (!target) throw new ApiError(404, 'Aucun compte trouvé avec cet identifiant.');
    if (target.id === user.id) throw new ApiError(400, 'Tu ne peux pas t’ajouter toi-même. 😄');
    const existing = store.friendshipBetween(user.id, target.id);
    if (existing) {
      if (existing.status === 'accepted') throw new ApiError(409, 'Vous êtes déjà amis.');
      if (existing.status === 'pending') {
        if (existing.recipient === user.id) {
          existing.status = 'accepted';
          existing.createdAt = Date.now();
          store.persist('friendships');
          broadcast(existing.requester, { type: 'friend-accepted', user: publicUser(user) });
          return { ok: true, accepted: true, friend: publicUser(target) };
        }
        throw new ApiError(409, 'Demande déjà envoyée.');
      }
    }
    const friendship = {
      id: uid('f_'),
      a: user.id,
      b: target.id,
      requester: user.id,
      recipient: target.id,
      status: 'pending',
      createdAt: Date.now(),
    };
    store.friendships.push(friendship);
    store.persist('friendships');
    log('Demande d’ami : @' + user.username + ' → @' + target.username);
    broadcast(target.id, { type: 'friend-request', from: publicUser(user) });
    return { ok: true, accepted: false, invitation: { user: publicUser(target), createdAt: friendship.createdAt } };
  };

  api['POST /api/friends/respond'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const { userId, accept } = ctx.body;
    const f = store.friendshipBetween(user.id, String(userId));
    if (!f || f.status !== 'pending' || f.recipient !== user.id) {
      throw new ApiError(404, 'Demande introuvable.');
    }
    if (accept) {
      f.status = 'accepted';
      f.createdAt = Date.now();
      store.persist('friendships');
      broadcast(f.requester, { type: 'friend-accepted', user: publicUser(user) });
      return { ok: true, accepted: true };
    }
    store.friendships = store.friendships.filter((x) => x.id !== f.id);
    store.persist('friendships');
    broadcast(f.requester, { type: 'friend-declined', user: publicUser(user) });
    return { ok: true, accepted: false };
  };

  api['POST /api/friends/remove'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const friendId = String(ctx.body.userId || '');
    const f = store.friendshipBetween(user.id, friendId);
    if (!f) throw new ApiError(404, 'Amitié introuvable.');
    store.friendships = store.friendships.filter((x) => x.id !== f.id);
    store.persist('friendships');
    return { ok: true };
  };

  api['GET /api/feed'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const now = Date.now();
    const friends = new Set([user.id, ...store.friendIds(user.id)]);
    const stories = store.stories
      .filter((s) => friends.has(s.userId) && s.createdAt + DAY > now)
      .filter((s) => store.mediaMeta(s.mediaId) || store.readMedia(s.mediaId))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => ({ ...storyForUser(s, user), author: publicUser(store.userById(s.userId)) }));

    const byUser = new Map();
    for (const s of stories) {
      if (!byUser.has(s.userId)) byUser.set(s.userId, []);
      byUser.get(s.userId).push(s);
    }
    const storyGroups = [...byUser.entries()].map(([userId, items]) => ({
      user: publicUser(store.userById(userId)),
      stories: items,
      allViewed: items.every((s) => s.viewedByMe),
      mine: userId === user.id,
    }));
    storyGroups.sort((a, b) => {
      if (a.mine !== b.mine) return a.mine ? -1 : 1;
      const lastA = a.stories[a.stories.length - 1].createdAt;
      const lastB = b.stories[b.stories.length - 1].createdAt;
      return lastB - lastA;
    });

    const recentSnaps = store.snaps
      .filter((s) => s.to.includes(user.id) || s.from === user.id)
      .filter((s) => s.createdAt + 30 * DAY > now)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 40)
      .map((s) => ({
        ...snapForUser(s, user.id),
        fromUser: publicUser(store.userById(s.from)),
        toUsers: s.to.map((id) => publicUser(store.userById(id))).filter(Boolean),
      }));

    return { storyGroups, recentSnaps };
  };

  api['POST /api/stories'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const media = parseDataUri(ctx.body.data);
    if (!media) throw new ApiError(400, 'Image manquante ou invalide.');
    if (!media.mime.startsWith('image/')) throw new ApiError(400, 'Une story doit être une image.');
    if (media.buffer.length > MAX_BODY) throw new ApiError(413, 'Image trop lourde.');
    const mediaId = store.saveMedia(media.buffer, {
      kind: 'story',
      owner: user.id,
      mime: media.mime,
      ext: media.ext,
    });
    const story = {
      id: uid('st_'),
      userId: user.id,
      mediaId,
      caption: String(ctx.body.caption || '').slice(0, 120),
      createdAt: Date.now(),
      viewers: [],
    };
    store.stories.push(story);
    store.persist('stories');
    log('Nouvelle story de @' + user.username);
    return { story: storyForUser(story, user) };
  };

  api['POST /api/stories/:id/view'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const story = store.storyById(ctx.params.id);
    if (!story) throw new ApiError(404, 'Story introuvable.');
    if (story.userId !== user.id && !store.areFriends(user.id, story.userId)) {
      throw new ApiError(403, 'Story privée.');
    }
    story.viewers = story.viewers || [];
    if (story.userId !== user.id && !story.viewers.includes(user.id)) {
      story.viewers.push(user.id);
      store.persist('stories');
    }
    return { ok: true };
  };

  api['GET /api/stories/:id/viewers'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const story = store.storyById(ctx.params.id);
    if (!story || story.userId !== user.id) throw new ApiError(404, 'Story introuvable.');
    return {
      viewers: (story.viewers || []).map((id) => publicUser(store.userById(id))).filter(Boolean),
    };
  };

  api['DELETE /api/stories/:id'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const story = store.storyById(ctx.params.id);
    if (!story || story.userId !== user.id) throw new ApiError(404, 'Story introuvable.');
    store.stories = store.stories.filter((s) => s.id !== story.id);
    store.persist('stories');
    const usedElsewhere =
      store.snaps.some((s) => s.mediaId === story.mediaId) ||
      store.stories.some((s) => s.mediaId === story.mediaId);
    if (!usedElsewhere) store.deleteMedia(story.mediaId);
    return { ok: true };
  };

  api['POST /api/snaps'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const recipients = [...new Set((ctx.body.to || []).map(String))].filter(
      (id) => id !== user.id && store.areFriends(user.id, id)
    );
    if (!recipients.length) throw new ApiError(400, 'Choisis au moins un ami.');
    const media = parseDataUri(ctx.body.data);
    if (!media) throw new ApiError(400, 'Photo ou vidéo manquante.');
    if (!media.mime.startsWith('image/') && !media.mime.startsWith('video/')) {
      throw new ApiError(400, 'Format non pris en charge.');
    }
    const mediaId = store.saveMedia(media.buffer, {
      kind: 'snap',
      owner: user.id,
      mime: media.mime,
      ext: media.ext,
    });
    const snap = {
      id: uid('sn_'),
      from: user.id,
      to: recipients,
      mediaId,
      kind: media.mime.startsWith('video/') ? 'video' : 'photo',
      caption: String(ctx.body.caption || '').slice(0, 120),
      duration: Math.min(10, Math.max(1, Number(ctx.body.duration) || 5)),
      createdAt: Date.now(),
      openedBy: {},
      closedBy: {},
    };
    store.snaps.push(snap);
    store.persist('snaps');
    log('Snap de @' + user.username + ' → ' + recipients.length + ' ami(s)');
    return { snap: snapForUser(snap, user.id), recipients };
  };

  api['GET /api/snaps/inbox'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const now = Date.now();
    const snaps = store.snaps
      .filter((s) => s.to.includes(user.id))
      .filter((s) => !s.closedBy[user.id])
      // Un snap dont le délai d'ouverture est écoulé est détruit : il ne doit
      // plus être livré, même si le client n'a pas appelé /close (crash,
      // fermeture de l'app, coupure réseau).
      .filter((s) => !s.deadlineBy || !s.deadlineBy[user.id] || s.deadlineBy[user.id] > now)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((s) => ({
        ...snapForUser(s, user.id),
        fromUser: publicUser(store.userById(s.from)),
        opened: !!s.openedBy[user.id],
      }));
    return { snaps };
  };

  api['GET /api/snaps/sent'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const toUsers = (ids) => ids.map((id) => publicUser(store.userById(id))).filter(Boolean);
    const alive = store.snaps
      .filter((s) => s.from === user.id)
      .map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        duration: s.duration,
        caption: s.caption,
        toUsers: toUsers(s.to),
        openedCount: Object.keys(s.openedBy || {}).length,
        closedCount: Object.keys(s.closedBy || {}).length,
        destroyed: false,
      }));
    // Les snaps détruits restent visibles comme reçus : état final « détruit ».
    const receipts = (store.receipts || [])
      .filter((r) => r.from === user.id)
      .map((r) => ({
        id: r.snapId,
        createdAt: r.createdAt,
        duration: r.duration,
        toUsers: toUsers(r.to),
        openedCount: (r.openedBy || []).length,
        closedCount: r.reason === 'closed' ? (r.openedBy || []).length : 0,
        destroyed: true,
        destroyedAt: r.destroyedAt,
        reason: r.reason,
      }));
    const snaps = alive
      .concat(receipts)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30);
    return { snaps };
  };

  api['POST /api/snaps/:id/open'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const snap = store.snapById(ctx.params.id);
    if (!store.snapVisible(snap, user.id)) throw new ApiError(404, 'Snap introuvable.');
    if (snap.to.includes(user.id)) {
      snap.openedBy[user.id] = snap.openedBy[user.id] || Date.now();
      // Le minuteur démarre à l'OUVERTURE, côté serveur : même si l'on ferme
      // l'application brutalement, le snap expire tout seul après la durée.
      // C'est ce qui rend l'éphémère réellement fiable (Snapchat ne le fait
      // que côté client).
      if (!snap.deadlineBy) snap.deadlineBy = {};
      if (!snap.deadlineBy[user.id]) {
        const duration = Math.min(10, Math.max(1, Number(snap.duration) || 5));
        snap.deadlineBy[user.id] = Date.now() + duration * 1000 + 1200;
        // Destruction ciblée à l'instant exact de l'échéance : le nettoyage
        // périodique (10 min) serait bien trop tardif pour un média sensible.
        scheduleSnapPurge(snap.id, duration * 1000 + 1200);
      }
      store.persist('snaps');
      broadcast(snap.from, {
        type: 'snap-opened',
        snapId: snap.id,
        by: user.id,
        byName: publicUser(user).displayName,
      });
    }
    return {
      snap: snapForUser(snap, user.id),
      // temps restant avant destruction côté serveur (ms)
      remainingMs: Math.max(0, (snap.deadlineBy[user.id] || 0) - Date.now()),
    };
  };

  api['POST /api/snaps/:id/close'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const snap = store.snapById(ctx.params.id);
    if (!store.snapVisible(snap, user.id)) throw new ApiError(404, 'Snap introuvable.');
    if (snap.to.includes(user.id)) {
      snap.openedBy[user.id] = snap.openedBy[user.id] || Date.now();
      snap.closedBy[user.id] = Date.now();
      store.persist('snaps');
    }
    return { ok: true, replay: !!ctx.body.replay };
  };

  // --- Discussions -------------------------------------------------------
  api['GET /api/chats/:friendId'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const friend = store.userById(ctx.params.friendId);
    if (!friend) throw new ApiError(404, 'Ami introuvable.');
    if (!store.areFriends(user.id, friend.id)) throw new ApiError(403, 'Vous n’êtes pas amis.');
    const messages = store.messagesBetween(user.id, friend.id);
    const pending = store.snaps
      .filter((s) => s.from === friend.id && s.to.includes(user.id) && !s.closedBy[user.id])
      .filter((s) => !s.deadlineBy || !s.deadlineBy[user.id] || s.deadlineBy[user.id] > Date.now())
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => snapForUser(s, user.id));
    let marked = false;
    for (const m of messages) {
      if (m.to === user.id && !m.readAt) {
        m.readAt = Date.now();
        marked = true;
      }
    }
    if (marked) store.persist('messages');
    return {
      friend: publicUser(friend),
      messages: messages.map((m) => ({
        id: m.id,
        from: m.from,
        to: m.to,
        text: m.text,
        kind: m.kind || 'text',
        createdAt: m.createdAt,
        readAt: m.readAt,
      })),
      pendingSnaps: pending,
    };
  };

  api['POST /api/chats/:friendId'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const friend = store.userById(ctx.params.friendId);
    if (!friend) throw new ApiError(404, 'Ami introuvable.');
    if (!store.areFriends(user.id, friend.id)) throw new ApiError(403, 'Vous n’êtes pas amis.');
    const text = String(ctx.body.text || '').trim().slice(0, 500);
    if (!text) throw new ApiError(400, 'Message vide.');
    const message = {
      id: uid('ms_'),
      from: user.id,
      to: friend.id,
      text,
      kind: 'text',
      createdAt: Date.now(),
      readAt: null,
    };
    store.messages.push(message);
    store.persist('messages');
    return { message };
  };

  api['POST /api/chats/:friendId/typing'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const friendId = ctx.params.friendId;
    if (store.areFriends(user.id, friendId)) broadcast(friendId, { type: 'typing', from: user.id });
    return { ok: true };
  };

  // --- Médias ------------------------------------------------------------
  api['GET /api/media/:id'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const meta = store.mediaMeta(ctx.params.id);
    if (!meta) throw new ApiError(404, 'Média introuvable.');
    const allowed =
      meta.owner === user.id ||
      store.storyMediaIdsForUser(user.id).has(meta.id) ||
      store.snaps.some((s) => s.mediaId === meta.id && store.snapVisible(s, user.id));
    if (!allowed) throw new ApiError(403, 'Média privé.');
    const buffer = store.readMedia(meta.id);
    if (!buffer) throw new ApiError(404, 'Média introuvable.');
    ctx.res.writeHead(200, {
      'Content-Type': MIME[meta.ext] || meta.mime || 'application/octet-stream',
      'Cache-Control': 'private, max-age=600',
      'Content-Length': buffer.length,
    });
    ctx.res.end(buffer);
    return undefined; // réponse déjà écrite
  };

  // --- Notifications temps réel -----------------------------------------
  const wsClients = new Map(); // userId -> Set<ws>

  function broadcast(userId, payload) {
    const set = wsClients.get(userId);
    if (!set) return;
    const data = JSON.stringify(payload);
    for (const ws of set) {
      try {
        ws.send(data);
      } catch {
        /* socket fermé */
      }
    }
  }

  // Prévient les amis (et soi-même sur les autres appareils) qu'une position
  // a bougé : leur carte se met à jour sans attendre un rafraîchissement.
  function broadcastLocation(userId, extra) {
    const payload = { type: 'location-updated', from: userId, at: Date.now(), ...(extra || {}) };
    broadcast(userId, payload);
    for (const id of store.friendIds(userId)) broadcast(id, payload);
  }

  function attachWebSocket(ws, token) {
    const session = store.sessions.find((s) => s.token === token);
    if (!session) {
      ws.close(4001, 'Session invalide');
      return;
    }
    const userId = session.userId;
    if (!wsClients.has(userId)) wsClients.set(userId, new Set());
    wsClients.get(userId).add(ws);
    broadcast(userId, { type: 'hello', at: Date.now() });
    ws.on('message', (raw) => {
      let msg = null;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'typing' && msg.to) {
        if (store.areFriends(userId, String(msg.to))) {
          broadcast(String(msg.to), { type: 'typing', from: userId });
        }
      }
      if (msg.type === 'ping') {
        try {
          ws.send(JSON.stringify({ type: 'pong', at: Date.now() }));
        } catch {
          /* ignore */
        }
      }
    });
    ws.on('close', () => {
      const set = wsClients.get(userId);
      if (set) {
        set.delete(ws);
        if (!set.size) wsClients.delete(userId);
      }
    });
  }

  // --- Notifier les destinataires après actions -------------------------
  function notifySnap(snap) {
    for (const to of snap.to) {
      broadcast(to, {
        type: 'snap',
        snap: { ...snapForUser(snap, to), fromUser: publicUser(store.userById(snap.from)) },
      });
    }
  }

  function notifyMessage(message) {
    broadcast(message.to, {
      type: 'message',
      message,
      fromUser: publicUser(store.userById(message.from)),
    });
  }

  // --- Serveur HTTP ------------------------------------------------------
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const method = req.method || 'GET';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const ctx = { req, res, url, params: {}, body: {} };

    try {
      if (url.pathname.startsWith('/api/')) {
        // CORS local : utile pour la version navigateur
        res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        if (method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        if (method === 'POST' || method === 'PATCH') {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > MAX_BODY * 1.4) throw new ApiError(413, 'Contenu trop volumineux.');
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf8');
          if (raw) {
            try {
              ctx.body = JSON.parse(raw);
            } catch {
              throw new ApiError(400, 'Requête invalide (JSON attendu).');
            }
          }
        }

        // Résolution de route : correspondance exacte puis paramètres :id
        let handler = api[method + ' ' + url.pathname];
        if (!handler) {
          for (const key of Object.keys(api)) {
            const [m, pattern] = key.split(' ');
            if (m !== method) continue;
            const parts = pattern.split('/');
            const got = url.pathname.split('/');
            if (parts.length !== got.length) continue;
            const params = {};
            let ok = true;
            for (let i = 0; i < parts.length; i++) {
              if (parts[i].startsWith(':')) params[parts[i].slice(1)] = decodeURIComponent(got[i]);
              else if (parts[i] !== got[i]) {
                ok = false;
                break;
              }
            }
            if (ok) {
              handler = api[key];
              ctx.params = params;
              break;
            }
          }
        }
        if (!handler) throw new ApiError(404, 'Route inconnue.');

        const result = await handler(ctx);
        if (res.writableEnded) return;

        // Notifications temps réel selon l'action
        if (method === 'POST' && url.pathname === '/api/snaps' && result && result.snap) {
          const snap = store.snapById(result.snap.id);
          if (snap) notifySnap(snap);
        }
        if (method === 'POST' && /^\/api\/chats\/[^/]+$/.test(url.pathname) && result && result.message) {
          notifyMessage(result.message);
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result === undefined || result === null ? { ok: true } : result));
        return;
      }

      // --- Fichiers statiques (interface) ---------------------------------
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === '/') pathname = '/index.html';
      const filePath = path.normalize(path.join(appDir, pathname));
      if (!filePath.startsWith(appDir)) {
        res.writeHead(403);
        res.end('Interdit');
        return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Page introuvable');
          return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    } catch (error) {
      const known =
        error instanceof ApiError ||
        (error && typeof error.status === 'number' && error.status >= 400 && error.status < 600);
      const status = known ? error.status : 500;
      if (!known) log('Erreur interne : ' + (error && error.stack ? error.stack : error));
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: known ? error.message : 'Erreur interne du serveur.' }));
      } else {
        res.end();
      }
    }
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  function listen(port = 0, host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        const address = server.address();
        resolve(address);
      });
    });
  }

  function close() {
    clearInterval(cleanupTimer);
    for (const timer of snapTimers.values()) clearTimeout(timer);
    snapTimers.clear();
    // Débranchement doux des WebSockets gérés par main.js
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    server,
    store,
    listen,
    close,
    attachWebSocket,
    broadcast,
    port: () => {
      const a = server.address();
      return a && typeof a === 'object' ? a.port : null;
    },
  };
}

module.exports = { createApp, ApiError };
