// app/js/camera.js — Webcam, aperçu temps réel, filtres, AR et IA
// -----------------------------------------------------------------------------
// Nouveautés de la 1.2 :
//   • démarrage robuste (liste des caméras, contraintes de repli successives,
//     effacement du flux précédent, messages d'erreur précis) ;
//   • aperçu en direct dans un <canvas> alimenté par le moteur AR maison
//     (app/js/ar-engine.js) : filtres, 3D, réalité augmentée, IA locale ;
//   • capture = exactement ce que l'utilisateur voit (canvas.toDataURL).
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  // Définition des effets, dans l'ordre du carrousel.
  const FILTERS = [
    { id: 'aucun', label: 'Aucun', emoji: '🚫', group: 'Classiques' },
    { id: 'sepia', label: 'Sépia', emoji: '🟤', group: 'Classiques' },
    { id: 'nb', label: 'Noir & blanc', emoji: '⚫', group: 'Classiques' },
    { id: 'vif', label: 'Vif', emoji: '🌈', group: 'Classiques' },
    { id: 'doux', label: 'Doux', emoji: '☁️', group: 'Classiques' },
    { id: 'couronne', label: 'Couronne 3D', emoji: '👑', group: 'Réalité augmentée' },
    { id: 'chapeau', label: 'Chapeau 3D', emoji: '🎩', group: 'Réalité augmentée' },
    { id: 'lunettes', label: 'Lunettes 3D', emoji: '🕶️', group: 'Réalité augmentée' },
    { id: 'lapin', label: 'Oreilles de lapin', emoji: '🐰', group: 'Réalité augmentée' },
    { id: 'masque', label: 'Masque néon', emoji: '🥽', group: 'Réalité augmentée' },
    { id: 'auréole', label: 'Auréole', emoji: '😇', group: 'Réalité augmentée' },
    { id: 'yeux', label: 'Yeux de robot', emoji: '🤖', group: 'Réalité augmentée' },
    { id: 'explosion', label: 'Explosion (main)', emoji: '💥', group: 'Réalité augmentée' },
    { id: 'portrait', label: 'Portrait flou (IA)', emoji: '🫧', group: 'Intelligence artificielle' },
    { id: 'stickers', label: 'Étincelles (IA)', emoji: '✨', group: 'Intelligence artificielle' },
    { id: 'thermique', label: 'Vision thermique (IA)', emoji: '🌡️', group: 'Intelligence artificielle' },
    { id: 'pixel', label: 'Pixel art (IA)', emoji: '🕹️', group: 'Intelligence artificielle' },
    { id: 'comic', label: 'BD / Comic (IA)', emoji: '💢', group: 'Intelligence artificielle' },
  ];

  const state = {
    stream: null,
    facing: 'user',
    filterIndex: 0,
    timer: 0,
    flash: false,
    running: false,
    devices: [],
    deviceId: null,
    renderer: null,
    rafId: 0,
    lastFrame: 0,
    frameBusy: false,
    face: null,
    hands: null,
    mirror: true,
    quality: 1,
    trackFace: true,
    targetFps: 0,
    fps: 0,
    startedAt: 0,
    lastError: null,
    arEnabled: true,
  };

  const videoEl = () => $('#camera-live');
  const canvasEl = () => $('#camera-canvas');

  // =====================================================================
  // Démarrage / arrêt de la caméra
  // =====================================================================
  // Un aperçu web passe parfois par une iframe. Sans allow="camera",
  // Chrome refuse getUserMedia (NotAllowedError) et aucun script ne peut
  // contourner ce blocage : on explique quoi faire au lieu de laisser croire
  // que la webcam est débranchée.
  function inRestrictedFrame() {
    try {
      return window.self !== window.top;
    } catch {
      return true; // accès au parent interdit = frame
    }
  }

  function describeError(error) {
    const name = (error && error.name) || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      if (inRestrictedFrame()) {
        return (
          "La caméra est bloquée par l'aperçu intégré (cadre sans autorisation caméra). " +
          "Ouvre Snaap dans un onglet à part avec le bouton ci-dessous pour l'activer — l'import d'image, lui, fonctionne ici."
        );
      }
      return "Accès à la caméra refusé. Ouvre les Réglages Windows → Confidentialité et sécurité → Caméra, autorise les applications de bureau, puis réessaie.";
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return "Aucune caméra détectée. Branche une webcam (ou vérifie qu'elle n'est pas désactivée dans le Gestionnaire de périphériques), ou importe une image.";
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return "La caméra est déjà utilisée par une autre application (Teams, Zoom, Navigateur…). Ferme-la et clique sur « Réessayer ».";
    }
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return "Cette caméra ne prend pas en charge le format demandé. On réessaie avec un format plus simple.";
    }
    return "Impossible d'accéder à la caméra : " + (error && error.message ? error.message : 'raison inconnue') + '. Tu peux importer une image.';
  }

  async function listDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      state.devices = all.filter((d) => d.kind === 'videoinput');
    } catch {
      state.devices = [];
    }
    return state.devices;
  }

  // Construit la liste des contraintes, de la plus précise à la plus souple.
  function buildConstraintList() {
    const list = [];
    const base = { width: { ideal: 1280 }, height: { ideal: 960 } };
    if (state.deviceId) {
      list.push({ audio: false, video: { ...base, deviceId: { exact: state.deviceId } } });
    }
    list.push({ audio: false, video: { ...base, facingMode: state.facing === 'user' ? 'user' : 'environment' } });
    list.push({ audio: false, video: base });
    list.push({ audio: false, video: true });
    return list;
  }

  async function openStream() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        window.snaapDesktop
          ? "La caméra n'est pas accessible dans cette fenêtre. Ferme Snaap et relance-le, ou importe une image."
          : inRestrictedFrame()
            ? "La caméra est bloquée dans cet aperçu intégré. Ouvre Snaap dans un onglet à part pour l'activer, ou importe une image."
            : "Aucune caméra détectée sur cet ordinateur. Tu peux importer une image à la place."
      );
    }
    let lastError = null;
    for (const constraints of buildConstraintList()) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (error) {
        lastError = error;
        // Un refus explicite ne se règle pas en réessayant un autre format.
        if (error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) throw error;
      }
    }
    throw lastError || new Error('Caméra indisponible.');
  }

  function attachStream(stream) {
    const video = videoEl();
    if (!video) throw new Error('Aperçu caméra introuvable.');
    if (video.srcObject && video.srcObject !== stream) {
      for (const track of video.srcObject.getTracks()) track.stop();
    }
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream;
    const settings = (stream.getVideoTracks()[0] || {}).getSettings
      ? stream.getVideoTracks()[0].getSettings()
      : {};
    state.deviceId = settings.deviceId || state.deviceId;
  }

  function waitForVideo(video, timeout = 4000) {
    if (!video) return Promise.resolve(false);
    if (video.readyState >= 2 && video.videoWidth) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        video.removeEventListener('loadeddata', onReady);
        clearTimeout(timer);
        resolve(ok);
      };
      const onReady = () => finish(true);
      const timer = setTimeout(() => finish(!!video.videoWidth), timeout);
      video.addEventListener('loadeddata', onReady, { once: true });
      const p = video.play();
      if (p && p.catch) p.catch(() => {});
    });
  }

  async function start(options = {}) {
    stop({ keepRenderer: true });
    if (options.deviceId !== undefined) state.deviceId = options.deviceId;
    state.lastError = null;
    const stream = await openStream();
    state.stream = stream;
    state.running = true;
    state.startedAt = performance.now();
    attachStream(stream);
    await listDevices();
    const video = videoEl();
    const ok = await waitForVideo(video);
    if (!ok) {
      stop();
      const error = new Error("La caméra ne renvoie aucune image. Débranche-la et rebranche-la, ou essaie une autre caméra.");
      state.lastError = error.message;
      throw error;
    }
    setupCanvas();
    startLoop();
    return true;
  }

  function stop(options = {}) {
    stopLoop();
    if (state.stream) {
      for (const track of state.stream.getTracks()) track.stop();
    }
    state.stream = null;
    state.running = false;
    state.face = null;
    state.hands = null;
    const video = videoEl();
    if (video) video.srcObject = null;
    if (!options.keepRenderer) {
      const canvas = canvasEl();
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }

  async function switchCamera() {
    await listDevices();
    if (state.devices.length > 1) {
      const ids = state.devices.map((d) => d.deviceId).filter(Boolean);
      const current = ids.indexOf(state.deviceId);
      const next = ids[(current + 1) % ids.length];
      state.deviceId = next;
    } else {
      state.facing = state.facing === 'user' ? 'environment' : 'user';
    }
    if (state.running) await start();
    return state.deviceId;
  }

  // =====================================================================
  // Boucle de rendu
  // =====================================================================
  function setupCanvas() {
    const canvas = canvasEl();
    const stage = $('#camera-stage');
    if (!canvas || !stage) return;
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // 3:4 (format story), le canvas déborde et est recadré en CSS
    const h = Math.max(320, Math.round(rect.height * dpr));
    const w = Math.round((h * 3) / 4);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    state.renderer = state.renderer || window.AREngine.createRenderer(canvas);
  }

  function shouldRenderFrame(now) {
    if (!state.targetFps) return true;
    const interval = 1000 / state.targetFps;
    if (now - state.lastFrame < interval) return false;
    state.lastFrame = now;
    return true;
  }

  function drawFrame() {
    const video = videoEl();
    const canvas = canvasEl();
    if (!video || !canvas || !state.renderer) return;
    if (video.readyState < 2) return;
    const effect = FILTERS[state.filterIndex];
    const arEffect = state.arEnabled && window.AREngine.EFFECTS[effect.id];
    const needsTracking = state.arEnabled && arEffect && (arEffect.kind === 'ar' || arEffect.kind === 'ia');
    let face = state.face;
    let hands = state.hands;
    if (state.trackFace) {
      if (window.SnapIA && window.SnapIA.isReady()) {
        const res = window.SnapIA.detect(video);
        face = res.face;
        hands = res.hands;
        state.provider = res.provider;
      } else if (window.AREngine) {
        // Moteur maison de secours si SnapIA n'a pas pu démarrer
        if (!state.fallbackFace) state.fallbackFace = window.AREngine.createFaceTracker();
        if (!state.fallbackHands) state.fallbackHands = window.AREngine.createHandTracker();
        face = state.fallbackFace.analyze(video);
        hands = state.fallbackHands.analyze(video);
        state.provider = 'local';
      }
    }
    state.face = face;
    state.hands = hands;
    const t = (performance.now() - state.startedAt) / 1000;
    state.renderer.render(video, {
      w: canvas.width,
      h: canvas.height,
      mirror: state.mirror && state.facing === 'user',
      effectId: state.arEnabled ? effect.id : 'aucun',
      face,
      hands,
      t,
    });
    void needsTracking;
  }

  function startLoop() {
    stopLoop();
    let frames = 0;
    const loop = (now) => {
      state.rafId = requestAnimationFrame(loop);
      if (!state.running) return;
      // Analyse du visage limitée (targetFps) pour économiser le processeur
      if (!shouldRenderFrame(now)) return;
      if (state.frameBusy) return;
      state.frameBusy = true;
      try {
        drawFrame();
        frames++;
      } catch (error) {
        state.lastError = String(error && error.message ? error.message : error);
      } finally {
        state.frameBusy = false;
      }
    };
    state.rafId = requestAnimationFrame(loop);
    // Compteur d'images par seconde
    let last = performance.now();
    state.fpsTimer = setInterval(() => {
      const now = performance.now();
      state.fps = Math.round((frames * 1000) / Math.max(1, now - last));
      frames = 0;
      last = now;
    }, 700);
  }

  function stopLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    if (state.fpsTimer) clearInterval(state.fpsTimer);
    state.fpsTimer = 0;
  }

  // =====================================================================
  // Réglages & effets
  // =====================================================================
  function applyFilterValue(value) {
    state.filterIndex = Math.max(0, Math.min(FILTERS.length - 1, Number(value) || 0));
    return state.filterIndex;
  }

  function applyFilterId(id) {
    const index = FILTERS.findIndex((f) => f.id === id);
    if (index >= 0) state.filterIndex = index;
    return state.filterIndex;
  }

  function currentFilter() {
    return FILTERS[state.filterIndex];
  }

  function setArEnabled(enabled) {
    state.arEnabled = !!enabled;
    return state.arEnabled;
  }

  function setTrackFace(enabled) {
    state.trackFace = !!enabled;
    return state.trackFace;
  }

  function setQuality(level) {
    // 1 = complet, 0.5 = une frame sur deux pour l'analyse, 0.25 = minimal
    state.quality = level;
    state.targetFps = level >= 1 ? 0 : level >= 0.5 ? 24 : 14;
    return state.quality;
  }

  function setMirror(enabled) {
    state.mirror = !!enabled;
    return state.mirror;
  }

  function setTimer(seconds) {
    state.timer = Math.max(0, Math.min(10, Number(seconds) || 0));
    return state.timer;
  }

  // =====================================================================
  // Capture : exactement le rendu affiché
  // =====================================================================
  function snapshot() {
    const canvas = canvasEl();
    if (!canvas || !canvas.width) throw new Error("La caméra n'est pas encore prête. Patiente une seconde.");
    // On garantit une frame à jour (dernier rendu AR inclus)
    drawFrame();
    const out = document.createElement('canvas');
    out.width = 1080;
    out.height = 1440;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, out.width, out.height);
    return out.toDataURL('image/jpeg', 0.92);
  }

  // Rétrocompatibilité avec l'ancien nom
  const snapshotFromVideo = snapshot;

  function dataUrlToBlob(dataUrl) {
    const [header, base64] = String(dataUrl).split(',');
    const mime = (header.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function triggerFlash() {
    if (!state.flash) return;
    const el = $('#flash');
    if (!el) return;
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    setTimeout(() => {
      el.hidden = true;
    }, 460);
  }

  async function countdownThenCapture(seconds, onTick) {
    if (!seconds) return snapshot();
    for (let remaining = seconds; remaining > 0; remaining--) {
      onTick && onTick(remaining);
      await new Promise((r) => setTimeout(r, 1000));
    }
    onTick && onTick(0);
    return snapshot();
  }

  // =====================================================================
  // Diagnostics : test complet affiché à l'utilisateur
  // =====================================================================
  async function diagnose() {
    const report = {
      contexte: window.snaapDesktop ? 'Application de bureau (Electron)' : 'Navigateur web',
      mediaDevices: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      moteurAR: !!window.AREngine,
      moteurIA: !!(window.SnapIA && window.SnapIA.isReady()),
      caméras: [],
      flux: 'non testé',
      image: 'non testée',
      erreur: null,
    };
    try {
      await listDevices();
      report.caméras = state.devices.map((d, i) => ({
        index: i + 1,
        nom: d.label || '(nom masqué avant autorisation)',
        id: d.deviceId ? d.deviceId.slice(0, 10) + '…' : '',
      }));
    } catch (error) {
      report.erreur = describeError(error);
    }
    try {
      const wasRunning = state.running;
      if (!wasRunning) await start();
      const video = videoEl();
      report.flux = video && video.readyState >= 2 ? 'ok' : 'aucune image';
      report.image = video ? video.videoWidth + '×' + video.videoHeight : '—';
      report.périphérique = state.deviceId ? 'sélectionné' : 'par défaut';
    } catch (error) {
      report.erreur = describeError(error);
    }
    return report;
  }

  window.Camera = {
    state,
    FILTERS,
    start,
    stop,
    switchCamera,
    listDevices,
    applyFilterValue,
    applyFilterId,
    currentFilter,
    setArEnabled,
    setTrackFace,
    setQuality,
    setMirror,
    setTimer,
    snapshot,
    snapshotFromVideo,
    dataUrlToBlob,
    triggerFlash,
    countdownThenCapture,
    diagnose,
    describeError,
    inRestrictedFrame,
    isRunning: () => state.running,
  };
})();
