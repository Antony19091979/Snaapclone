// server/store.js — Persistance locale simple (fichiers JSON + médias binaires)
// Aucune base de données externe : tout reste sur la machine de l'utilisateur.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COLLECTIONS = ['users', 'sessions', 'friendships', 'snaps', 'messages', 'stories', 'media', 'locations', 'receipts'];

function uid(prefix = '') {
  return prefix + crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
}

function writeJsonAtomic(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

class Store {
  constructor(dir) {
    this.dir = dir;
    this.mediaDir = path.join(dir, 'media');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(this.mediaDir, { recursive: true });
    for (const name of COLLECTIONS) this[name] = [];
    this.load();
  }

  load() {
    for (const name of COLLECTIONS) {
      const file = path.join(this.dir, name + '.json');
      try {
        const raw = fs.readFileSync(file, 'utf8');
        const parsed = JSON.parse(raw);
        this[name] = Array.isArray(parsed) ? parsed : [];
      } catch {
        this[name] = [];
      }
    }
  }

  persist(...names) {
    // Le dossier peut avoir été supprimé pendant l'exécution : on le recrée.
    fs.mkdirSync(this.dir, { recursive: true });
    fs.mkdirSync(this.mediaDir, { recursive: true });
    const list = names.length ? names : COLLECTIONS;
    for (const name of list) {
      if (!COLLECTIONS.includes(name)) continue;
      writeJsonAtomic(path.join(this.dir, name + '.json'), this[name]);
    }
  }

  // --- Utilisateurs -------------------------------------------------------
  userById(id) {
    return this.users.find((u) => u.id === id) || null;
  }

  userByName(username) {
    const needle = String(username || '').toLowerCase();
    return this.users.find((u) => u.username.toLowerCase() === needle) || null;
  }

  // --- Relations ----------------------------------------------------------
  friendshipBetween(a, b) {
    return this.friendships.find(
      (f) => (f.a === a && f.b === b) || (f.a === b && f.b === a)
    ) || null;
  }

  areFriends(a, b) {
    const f = this.friendshipBetween(a, b);
    return !!f && f.status === 'accepted';
  }

  friendIds(userId) {
    return this.friendships
      .filter((f) => f.status === 'accepted' && (f.a === userId || f.b === userId))
      .map((f) => (f.a === userId ? f.b : f.a));
  }

  // --- Messages -----------------------------------------------------------
  messagesBetween(a, b) {
    return this.messages
      .filter(
        (m) =>
          (m.from === a && m.to === b) || (m.from === b && m.to === a)
      )
      .sort((x, y) => x.createdAt - y.createdAt);
  }

  // --- Snaps --------------------------------------------------------------
  snapById(id) {
    return this.snaps.find((s) => s.id === id) || null;
  }

  snapVisible(snap, userId) {
    return !!snap && (snap.from === userId || snap.to.includes(userId));
  }

  // --- Stories ------------------------------------------------------------
  storyById(id) {
    return this.stories.find((s) => s.id === id) || null;
  }

  storyMediaIdsForUser(userId) {
    // Médias de stories visibles : les miennes + celles de mes amis, non expirées
    const friends = new Set([userId, ...this.friendIds(userId)]);
    const now = Date.now();
    return new Set(
      this.stories
        .filter((s) => friends.has(s.userId) && s.createdAt + 24 * 3600 * 1000 > now)
        .map((s) => s.mediaId)
    );
  }

  // --- Médias -------------------------------------------------------------
  mediaPath(id) {
    return path.join(this.mediaDir, id);
  }

  saveMedia(buffer, meta) {
    const id = uid('m_');
    fs.writeFileSync(this.mediaPath(id), buffer);
    this.media.push({ id, ...meta, size: buffer.length, createdAt: Date.now() });
    this.persist('media');
    return id;
  }

  readMedia(id) {
    try {
      return fs.readFileSync(this.mediaPath(id));
    } catch {
      return null;
    }
  }

  deleteMedia(id) {
    try {
      fs.unlinkSync(this.mediaPath(id));
    } catch {
      /* déjà supprimé */
    }
    this.media = this.media.filter((m) => m.id !== id);
    this.persist('media');
  }

  mediaMeta(id) {
    return this.media.find((m) => m.id === id) || null;
  }

  // --- Nettoyage périodique ----------------------------------------------
  // Supprime ce qui a expiré : stories > 24 h, messages > 24 h,
  // snaps entièrement ouverts, sessions anciennes, médias orphelins.
  cleanup() {
    const now = Date.now();
    const day = 24 * 3600 * 1000;
    let changed = false;
    const mediaToDelete = new Set();

    const storiesBefore = this.stories.length;
    this.stories = this.stories.filter((s) => {
      if (s.createdAt + day < now) {
        mediaToDelete.add(s.mediaId);
        return false;
      }
      return true;
    });
    if (this.stories.length !== storiesBefore) changed = true;

    const messagesBefore = this.messages.length;
    this.messages = this.messages.filter((m) => m.createdAt + day >= now);
    if (this.messages.length !== messagesBefore) changed = true;

    const snapsBefore = this.snaps.length;
    this.snaps = this.snaps.filter((s) => {
      const allClosed = s.to.every((u) => s.closedBy && s.closedBy[u]);
      // Destruction garantie : chaque destinataire a un délai d'ouverture
      // dépassé → le média est supprimé du disque, pas seulement masqué.
      const allTimedOut = s.to.every((u) => s.deadlineBy && s.deadlineBy[u] && s.deadlineBy[u] < now);
      const expired = s.createdAt + 30 * day < now;
      if (allClosed || allTimedOut || expired) {
        if (s.mediaId) mediaToDelete.add(s.mediaId);
        return false;
      }
      return true;
    });
    if (this.snaps.length !== snapsBefore) changed = true;

    const sessionsBefore = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.createdAt + 30 * day > now);
    if (this.sessions.length !== sessionsBefore) changed = true;

    if (mediaToDelete.size) {
      for (const id of mediaToDelete) {
        const stillUsed =
          this.stories.some((s) => s.mediaId === id) ||
          this.snaps.some((s) => s.mediaId === id);
        if (!stillUsed) {
          try {
            fs.unlinkSync(this.mediaPath(id));
          } catch {
            /* ignore */
          }
          this.media = this.media.filter((m) => m.id !== id);
          changed = true;
        }
      }
    }

    if (changed) this.persist();
  }
}

module.exports = { Store, uid, writeJsonAtomic };
