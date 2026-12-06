// app/js/api.js — Client d'API + connexion temps réel
(function () {
  'use strict';

  const desktop = window.snaapDesktop || null;
  const origin = window.location.origin;

  function base() {
    if (desktop && desktop.apiBase) return desktop.apiBase;
    return origin;
  }

  // Chaque panneau possède sa propre session : le mode double compte ouvre les
  // deux panneaux sur la même origine, donc localStorage serait partagé.
  // Un identifiant de panneau (?panneau=…) suffixe la clé de stockage.
  const panelId = new URLSearchParams(location.search).get('panneau') || '';
  const storageKey = 'snaap.token' + (panelId ? '.' + panelId : '');

  // La mémoire de session est prioritaire : elle est propre à chaque iframe.
  let sessionToken = '';
  try {
    sessionToken = sessionStorage.getItem(storageKey) || '';
  } catch {
    sessionToken = '';
  }
  if (!sessionToken) {
    try {
      sessionToken = localStorage.getItem(storageKey) || '';
    } catch {
      sessionToken = '';
    }
  }

  const state = { token: sessionToken, user: null, friendCode: '', panelId };

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function request(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    let response;
    try {
      response = await fetch(base() + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new ApiError(0, 'Impossible de joindre le serveur local. Réessaie dans un instant.');
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message = (data && data.error) || 'Une erreur est survenue (' + response.status + ').';
      if (response.status === 401) {
        clearSession();
        window.dispatchEvent(new CustomEvent('snaap:session-expired'));
      }
      throw new ApiError(response.status, message);
    }
    return data;
  }

  function setSession(token, user, friendCode) {
    state.token = token;
    state.user = user;
    if (friendCode) state.friendCode = friendCode;
    try {
      sessionStorage.setItem(storageKey, token);
    } catch {
      /* stockage indisponible */
    }
    try {
      localStorage.setItem(storageKey, token);
    } catch {
      /* stockage indisponible */
    }
  }

  function clearSession() {
    state.token = '';
    state.user = null;
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
  }

  // --- Temps réel -------------------------------------------------------
  let socket = null;
  let retry = 0;
  let reconnectTimer = null;
  const listeners = new Set();

  function wsEndpoint() {
    if (desktop && desktop.wsUrl) return desktop.wsUrl;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + window.location.host + '/ws';
  }

  function connectRealtime() {
    if (!state.token) return;
    disconnectRealtime();
    let ws;
    try {
      ws = new WebSocket(wsEndpoint() + '?token=' + encodeURIComponent(state.token));
    } catch {
      scheduleReconnect();
      return;
    }
    socket = ws;
    ws.addEventListener('open', () => {
      retry = 0;
      window.dispatchEvent(new CustomEvent('snaap:connection', { detail: { online: true } }));
    });
    ws.addEventListener('message', (event) => {
      let payload = null;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      for (const fn of listeners) fn(payload);
    });
    ws.addEventListener('close', () => {
      socket = null;
      window.dispatchEvent(new CustomEvent('snaap:connection', { detail: { online: false } }));
      if (state.token) scheduleReconnect();
    });
    ws.addEventListener('error', () => {
      try { ws.close(); } catch { /* ignore */ }
    });
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    const delay = Math.min(15000, 800 * Math.pow(1.6, retry++));
    reconnectTimer = setTimeout(connectRealtime, delay);
  }

  function disconnectRealtime() {
    clearTimeout(reconnectTimer);
    if (socket) {
      try { socket.close(); } catch { /* ignore */ }
      socket = null;
    }
  }

  function onEvent(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function send(payload) {
    if (socket && socket.readyState === 1) {
      socket.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function mediaUrl(path) {
    if (!path) return '';
    if (/^https?:/.test(path)) return path;
    return base() + path + (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(state.token);
  }

  window.SnaapAPI = {
    state,
    request,
    setSession,
    clearSession,
    connectRealtime,
    disconnectRealtime,
    onEvent,
    send,
    mediaUrl,
    get: (p) => request('GET', p),
    post: (p, b) => request('POST', p, b || {}),
    patch: (p, b) => request('PATCH', p, b || {}),
    del: (p) => request('DELETE', p),
  };
})();
