// server/app.js — Serveur HTTP de Snaap (sans Express, 100 % modules natifs Node)
// Expose une API JSON + sert l'interface web et les médias.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { Store, uid } = require('./store');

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

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    emoji: u.emoji,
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

function createApp({ dataDir, appDir, log = () => {} }) {
  const store = new Store(dataDir);
  store.cleanup();
  const cleanupTimer = setInterval(() => {
    try {
      store.cleanup();
    } catch (e) {
      log('Nettoyage : ' + e.message);
    }
  }, 10 * 60 * 1000);
  cleanupTimer.unref?.();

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

  function sessionFromRequest(req, url) {
    const header = req.headers['authorization'] || '';
    let token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) token = url.searchParams.get('token') || '';
    if (!token) return null;
    const session = store.sessions.find((s) => s.token === token);
    if (!session) return null;
    if (session.createdAt + 30 * DAY < Date.now()) return null;
    session.lastSeen = Date.now();
    return session;
  }

  function requireUser(req, url) {
    const session = sessionFromRequest(req, url);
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
        const lastMsg = store.messagesBetween(user.id, otherId).at(-1) || null;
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

  // --- Routes API --------------------------------------------------------
  const api = {};

  api['GET /api/status'] = async () => ({
    ok: true,
    name: 'Snaap',
    version: '1.0.0',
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
    const { displayName, bio, emoji, avatarColor } = ctx.body;
    if (displayName !== undefined) user.displayName = String(displayName).trim().slice(0, 32) || user.displayName;
    if (bio !== undefined) user.bio = String(bio).slice(0, 140);
    if (emoji !== undefined && EMOJIS.includes(String(emoji))) user.emoji = String(emoji);
    if (avatarColor !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(avatarColor))) {
      user.avatarColor = String(avatarColor);
    }
    store.persist('users');
    return { user: publicUser(user), friendCode: friendCode(user) };
  };

  api['GET /api/friends'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    return { ...friendsWithRequests(user), friendCode: friendCode(user) };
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
      return { ok: true, accepted: true };
    }
    store.friendships = store.friendships.filter((x) => x.id !== f.id);
    store.persist('friendships');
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
      const lastA = a.stories.at(-1).createdAt;
      const lastB = b.stories.at(-1).createdAt;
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
    const snaps = store.snaps
      .filter((s) => s.to.includes(user.id))
      .filter((s) => !s.closedBy[user.id])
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
    const snaps = store.snaps
      .filter((s) => s.from === user.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30)
      .map((s) => ({
        ...snapForUser(s, user.id),
        toUsers: s.to.map((id) => publicUser(store.userById(id))).filter(Boolean),
        openedCount: Object.keys(s.openedBy || {}).length,
        closedCount: Object.keys(s.closedBy || {}).length,
      }));
    return { snaps };
  };

  api['POST /api/snaps/:id/open'] = async (ctx) => {
    const { user } = requireUser(ctx.req, ctx.url);
    const snap = store.snapById(ctx.params.id);
    if (!store.snapVisible(snap, user.id)) throw new ApiError(404, 'Snap introuvable.');
    if (snap.to.includes(user.id)) {
      snap.openedBy[user.id] = snap.openedBy[user.id] || Date.now();
      store.persist('snaps');
    }
    return { snap: snapForUser(snap, user.id) };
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
        if (method === 'POST' && url.pathname === '/api/friends/add' && result && result.accepted) {
          const me = requireUser(req, url).user;
          const target = store.users.find(
            (u) => u.username === String(ctx.body.usernameOrCode || '').trim().toLowerCase()
          );
          if (target) broadcast(target.id, { type: 'friend-accepted', user: publicUser(me) });
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result ?? { ok: true }));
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
      const status = error instanceof ApiError ? error.status : 500;
      if (status === 500) log('Erreur interne : ' + (error && error.stack ? error.stack : error));
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: status === 500 ? 'Erreur interne du serveur.' : error.message }));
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
