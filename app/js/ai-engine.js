// app/js/ai-engine.js — Notre moteur d'« intelligence artificielle » local
// -----------------------------------------------------------------------------
// Aucune dépendance, aucun réseau : tout tourne sur le PC de l'utilisateur,
// gratuitement. Deux modes :
//   • LOCAL  — notre propre moteur (heuristiques couleur + lissage temporel) :
//              suivi du visage, segmentation douce, effets intelligents.
//   • IA_WEB — si l'utilisateur active « IA avancée », on appelle MediaPipe
//              Tasks Vision (chargé depuis le CDN, uniquement à la demande) et
//              on expose les points du visage. En cas d'échec, retour au LOCAL.
// L'API publique est volontairement simple :
//   await SnapIA.init();            // prépare le moteur
//   SnapIA.setMode('local'|'auto')  // choix du moteur
//   const res = await SnapIA.detect(video);
//   → { face, hands, mode, provider }
(function () {
  'use strict';

  const state = {
    mode: 'local', // 'local' ou 'auto'
    ready: false,
    provider: 'local',
    loading: null,
    error: null,
    metrics: { fps: 0, frames: 0, skipped: 0 },
  };

  let faceTracker = null;
  let handTracker = null;
  let mpVision = null; // module MediaPipe si dispo

  function initEngine() {
    if (!window.AREngine) throw new Error("Moteur AR indisponible (ar-engine.js non chargé).");
    faceTracker = window.AREngine.createFaceTracker();
    handTracker = window.AREngine.createHandTracker();
    state.ready = true;
    return true;
  }

  // Charge MediaPipe Tasks Vision à la demande (CDN public, gratuit).
  // L'utilisateur est prévenu dans l'interface : aucun envoi d'image,
  // seuls les fichiers du modèle sont téléchargés, puis tout est local.
  async function loadAdvanced() {
    if (mpVision) return mpVision;
    if (state.loading) return state.loading;
    state.loading = (async () => {
      const mod = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs');
      const fileset = await mod.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      const faceLandmarker = await mod.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numFaces: 1,
      });
      mpVision = { faceLandmarker, FaceLandmarker: mod.FaceLandmarker };
      state.provider = 'mediapipe';
      return mpVision;
    })().catch((error) => {
      state.loading = null;
      state.error = String(error && error.message ? error.message : error);
      state.provider = 'local';
      mpVision = null;
      throw error;
    });
    return state.loading;
  }

  // Transforme les points MediaPipe (normalisés 0..1, image non miroir) en
  // l'état « face » du moteur maison.
  function faceFromLandmarks(landmarks) {
    if (!landmarks || !landmarks.length) return null;
    let minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (const p of landmarks) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = (maxX - minX) / 2;
    const ry = (maxY - minY) / 2;
    // Inclinaison à partir des yeux (points 33 et 263 du maillage)
    const left = landmarks[33] || landmarks[0];
    const right = landmarks[263] || landmarks[0];
    const roll = Math.atan2(right.y - left.y, right.x - left.x);
    return {
      x: cx, y: cy, rx, ry, roll,
      present: true, confidence: 0.95, landmarks, lastSeen: performance.now(),
    };
  }

  function detect(video) {
    if (!state.ready) initEngine();
    if (!video || video.readyState < 2) {
      return { face: { present: false, x: 0.5, y: 0.42, rx: 0.17, ry: 0.24, roll: 0, confidence: 0 }, hands: { left: { present: false }, right: { present: false } }, mode: state.mode, provider: state.provider };
    }
    state.metrics.frames++;
    const local = faceTracker.analyze(video);
    const hands = handTracker.analyze(video);

    if (state.mode === 'auto' && mpVision) {
      try {
        const res = mpVision.faceLandmarker.detectForVideo(video, performance.now());
        const face = res && res.faceLandmarks && res.faceLandmarks[0]
          ? faceFromLandmarks(res.faceLandmarks[0])
          : null;
        if (face) return { face, hands, mode: state.mode, provider: 'mediapipe' };
      } catch {
        state.metrics.skipped++;
      }
    }
    return { face: local, hands, mode: state.mode, provider: 'local' };
  }

  function setMode(mode) {
    state.mode = mode === 'auto' ? 'auto' : 'local';
    return state.mode;
  }

  window.SnapIA = {
    state,
    init: initEngine,
    detect,
    setMode,
    loadAdvanced,
    isReady: () => state.ready,
    get mode() { return state.mode; },
    get provider() { return state.provider; },
  };
})();
