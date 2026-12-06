// server/sync.js — synchronisation des données entre appareils du même compte.
//
// Principe : chaque appareil garde SA base locale (aucune dépendance à
// Internet). Quand l'utilisateur active « Synchroniser », l'appareil :
//  1. envoie son état au serveur de comptes, qui le FUSIONNE avec l'état
//     distant (le plus récent gagne, élément par élément ; les suppressions
//     sont mémorisées) ;
//  2. récupère l'état fusionné et l'applique localement ;
//  3. échange les médias (une photo de snap voyage une seule fois).
//
// Ce module ne fait aucun appel réseau : il prépare et applique l'état.
'use strict';

// Collections échangées. `users` ne contient QUE les personnes que l'appareil
// connaît (soi-même, amis) : on ne diffuse pas l'annuaire entier.
const COLLECTIONS = ['users', 'friendships', 'snaps', 'messages', 'stories', 'locations', 'receipts'];

function itemTime(item) {
  return Number(item && (item.updatedAt || item.createdAt || item.at || 0)) || 0;
}

// Identité STABLE entre appareils : sur chaque appareil, le même compte local
// a un identifiant technique différent. On le remplace donc par une clé basée
// sur le nom d'utilisateur, seule information identique partout.
function canonicalId(username) {
  return 'online:' + String(username || '').toLowerCase();
}

function remapIdentities(items, fromId, toId) {
  if (!fromId || fromId === toId) return items;
  const fields = ['from', 'to', 'userId', 'owner', 'toUserId', 'fromUserId', 'friendId', 'requestedBy'];
  return (items || []).map((item) => {
    if (!item) return item;
    const copy = Object.assign({}, item);
    for (const field of fields) {
      const value = copy[field];
      if (Array.isArray(value)) copy[field] = value.map((v) => (v === fromId ? toId : v));
      else if (value === fromId) copy[field] = toId;
    }
    if (copy.id === fromId) copy.id = toId;
    return copy;
  });
}

// État local à envoyer (sans les sessions, qui ne se partagent pas).
function exportState(store, userId) {
  const friendIds = new Set([userId].concat(store.friendIds ? store.friendIds(userId) : []));
  const me = store.userById ? store.userById(userId) : null;
  const canonical = canonicalId(me && me.username);
  const state = { version: 1, updatedAt: Date.now(), owner: canonical, deleted: {} };
  for (const name of COLLECTIONS) {
    // Les utilisateurs : seulement moi et mes amis.
    if (name === 'users') {
      state.users = remapIdentities(
        store.users.filter((user) => friendIds.has(user.id)),
        userId,
        canonical
      );
      continue;
    }
    state[name] = remapIdentities(store[name] || [], userId, canonical);
  }
  // Ne jamais transmettre les secrets d'authentification locaux.
  state.users = state.users.map((user) => {
    const copy = Object.assign({}, user);
    delete copy.passwordHash;
    delete copy.salt;
    return copy;
  });
  return state;
}

// Fusion de deux états. La même règle que le serveur de comptes.
function mergeState(local, remote) {
  const out = { version: 1, updatedAt: Date.now() };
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
  return out;
}

// Applique un état fusionné à la base locale, sans écraser les secrets locaux
// (mot de passe) ni les sessions de cet appareil.
function applyState(store, merged, userId) {
  const changed = [];
  // Les données viennent d'un autre appareil : l'identité canonique redevient
  // l'identifiant local de CE compte.
  const me = userId && store.userById ? store.userById(userId) : null;
  const canonical = me ? canonicalId(me.username) : null;
  const state = {};
  for (const name of COLLECTIONS) {
    state[name] = remapIdentities(merged[name] || [], canonical, userId);
  }
  for (const name of COLLECTIONS) {
    if (!Array.isArray(merged[name])) continue;
    if (name === 'users') {
      const byId = new Map(store.users.map((user) => [user.id, user]));
      for (const incoming of state.users) {
        const existing = byId.get(incoming.id);
        if (existing) {
          // On conserve les champs d'authentification locaux.
          byId.set(incoming.id, Object.assign({}, existing, incoming, {
            passwordHash: existing.passwordHash,
            salt: existing.salt,
          }));
        } else {
          // Un ami venu d'un autre appareil : pas de mot de passe local.
          byId.set(incoming.id, Object.assign({}, incoming));
        }
      }
      store.users = Array.from(byId.values());
      changed.push(name);
      continue;
    }
    store[name] = state[name];
    changed.push(name);
  }
  store.persist.apply(store, changed);
  return changed;
}

// Médias à envoyer : ceux référencés dans l'état mais absents chez le serveur.
// (Le serveur de comptes répond 404 pour un média qu'il ne connaît pas.)
function mediaIdsInState(state) {
  const ids = new Set();
  for (const name of ['snaps', 'stories', 'messages']) {
    for (const item of state[name] || []) {
      if (item && item.mediaId) ids.add(item.mediaId);
    }
  }
  return Array.from(ids);
}

module.exports = { exportState, mergeState, applyState, mediaIdsInState, canonicalId, COLLECTIONS };
