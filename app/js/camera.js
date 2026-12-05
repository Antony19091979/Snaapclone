// app/js/camera.js — Gestion de la webcam, du minuteur et des filtres
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  const FILTERS = [
    { id: 0, canvas: 'none' },
    { id: 1, canvas: 'sepia(0.45) saturate(1.5) contrast(1.05)' },
    { id: 2, canvas: 'grayscale(1) contrast(1.18)' },
    { id: 3, canvas: 'saturate(1.9) hue-rotate(-12deg)' },
    { id: 4, canvas: 'contrast(1.2) brightness(1.08) saturate(0.85)' },
  ];

  const state = {
    stream: null,
    facing: 'user',
    filter: 0,
    timer: 0,
    flash: false,
    running: false,
  };

  function videoEl() {
    return $('#camera-live');
  }

  async function start() {
    stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Aucune caméra détectée sur cet ordinateur. Tu peux importer une image à la place.");
    }
    const constraints = {
      audio: false,
      video: {
        width: { ideal: 1280 },
        height: { ideal: 960 },
        facingMode: state.facing === 'user' ? 'user' : 'environment',
      },
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    state.stream = stream;
    state.running = true;
    const video = videoEl();
    video.srcObject = stream;
    video.classList.toggle('mirror', state.facing === 'user');
    video.dataset.filter = String(state.filter);
    await video.play().catch(() => {});
    return true;
  }

  function stop() {
    if (state.stream) {
      for (const track of state.stream.getTracks()) track.stop();
    }
    state.stream = null;
    state.running = false;
    const video = videoEl();
    if (video) {
      video.srcObject = null;
    }
  }

  async function switchCamera() {
    state.facing = state.facing === 'user' ? 'environment' : 'user';
    if (state.running) await start();
    return state.facing;
  }

  function applyFilterValue(value) {
    state.filter = Math.max(0, Math.min(FILTERS.length - 1, Number(value) || 0));
    const video = videoEl();
    if (video) video.dataset.filter = String(state.filter);
    return state.filter;
  }

  function snapshotFromVideo() {
    const video = videoEl();
    if (!video || !video.videoWidth) throw new Error("La caméra n'est pas encore prête. Patiente une seconde.");
    const canvas = document.createElement('canvas');
    const w = video.videoWidth;
    const h = video.videoHeight;
    // Format portrait 3:4 pour un rendu « story »
    const targetRatio = 3 / 4;
    let sw = w;
    let sh = h;
    if (w / h > targetRatio) sw = Math.round(h * targetRatio);
    else sh = Math.round(w / targetRatio);
    const sx = Math.round((w - sw) / 2);
    const sy = Math.round((h - sh) / 2);
    canvas.width = 1080;
    canvas.height = 1440;
    const ctx = canvas.getContext('2d');
    if (state.facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    const filter = FILTERS[state.filter];
    if (filter && filter.canvas !== 'none') ctx.filter = filter.canvas;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  }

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
    if (!seconds) return snapshotFromVideo();
    for (let remaining = seconds; remaining > 0; remaining--) {
      onTick && onTick(remaining);
      await new Promise((r) => setTimeout(r, 1000));
    }
    onTick && onTick(0);
    return snapshotFromVideo();
  }

  window.Camera = {
    state,
    start,
    stop,
    switchCamera,
    applyFilterValue,
    snapshotFromVideo,
    dataUrlToBlob,
    triggerFlash,
    countdownThenCapture,
    isRunning: () => state.running,
  };
})();
