// server/realtime.js — Branche les WebSockets de notification sur le serveur HTTP
'use strict';

// ws 8 expose WebSocketServer ; ws 7 (embarqué dans l'APK pour rester
// compatible avec le Node 12 de nodejs-mobile) n'expose que Server.
const wsModule = require('ws');
const WebSocketServer = wsModule.WebSocketServer || wsModule.Server;

function attachRealtime(server, backend) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      backend.attachWebSocket(ws, url.searchParams.get('token') || '');
    });
  });

  // Battement de cœur pour garder les connexions ouvertes
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState === ws.OPEN) ws.ping();
    }
  }, 30_000);
  if (typeof timer.unref === 'function') timer.unref();

  return wss;
}

module.exports = { attachRealtime };
