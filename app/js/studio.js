// app/js/studio.js — Studio IA en direct (génératif, gratuit, 100 % local)
// -----------------------------------------------------------------------------
// • Aperçu « live » : une boucle requestAnimationFrame redessine la scène en
//   continu (flux ou boucle), sans réseau ni serveur.
// • Exports : PNG haute résolution, GIF animé (encodeur maison), vidéo WebM
//   (MediaRecorder) et envoi direct en snap à ses amis.
// • Tout est en français et utilise les primitives du moteur SnapGen.
(function () {
  'use strict';

  const $ = window.UI.$;
  const $$ = window.UI.$$;
  const API = window.SnaapAPI;

  const state = {
    scene: null,
    prompt: '',
    options: {},
    mode: 'flow', // flow | loop | still
    running: false,
    raf: 0,
    start: 0,
    fps: 0,
    fpsFrames: 0,
    fpsAt: 0,
    seed: 1,
    busy: false,
    gallery: [],
    thumbs: [],
    exportsCount: 0,
    lastStill: null,
    lastPrompt: '',
  };

  const FORMATS = {
    square: { w: 768, h: 768, ratio: 1 },
    portrait: { w: 768, h: 1024, ratio: 3 / 4 },
    story: { w: 720, h: 1280, ratio: 9 / 16 },
    landscape: { w: 1024, h: 576, ratio: 16 / 9 },
  };

  const IDEAS = [
    'Nébuleuse violette et dorée, étoiles fines',
    'Vagues turquoise au coucher du soleil',
    'Forêt brumeuse au petit matin',
    'Ville néon sous une pluie de néons',
    'Portrait pastel tout en douceur',
    'Pixel art façon salle d’arcade',
    'Aurore boréale sur les montagnes',
    'Dunes de sable doré et soleil bas',
    'Cristal de glace aux reflets bleus',
    'Aquarelle féerique, papier grainé',
    'Marbre blanc et veines bleu nuit',
    'Rubans abstraits et colorés',
    'Nébuleuse pourpre dans l’espace profond',
    'Océan calme à l’aube',
    'Forêt enchantée, lucioles',
    'Ville futuriste au crépuscule',
  ];

  const STYLE_LABELS = {
    nebuleuse: 'Nébuleuse',
    ocean: 'Océan',
    foret: 'Forêt',
    neon: 'Ville néon',
    portrait: 'Portrait',
    pixel: 'Pixel art',
    aquarelle: 'Aquarelle',
    cristal: 'Cristal',
    ville: 'Ville',
    desert: 'Désert',
    aurore: 'Aurore',
    marbre: 'Marbre',
    couleur: 'Abstrait',
  };

  let canvas = null;
  let ctx = null;

  // ==================================================================
  // Démarrage
  // ==================================================================
  function init() {
    if (!window.SnapGen) return;
    canvas = $('#studio-canvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    $('#studio-fps').textContent = '— i/s';
    renderIdeas();
    $('#studio-suggest').innerHTML = ['Nébuleuse', 'Océan', 'Néon', 'Forêt', 'Aurore', 'Pixel art', 'Marbre', 'Abstrait']
      .map((label, i) => '<button class="studio-chip-btn" data-idea="' + i + '">' + label + '</button>')
      .join('');
    bind();
    randomizeSeed();
    // Première scène pour ne pas arriver sur un écran vide
    $('#studio-prompt').value = IDEAS[0];
    startScene(IDEAS[0], { animate: true });
    updateDetected(window.SnapGen.analyzePrompt(IDEAS[0]));
  }

  function bind() {
    $('#studio-prompt').addEventListener('input', () => {
      const info = window.SnapGen.analyzePrompt($('#studio-prompt').value);
      updateDetected(info);
    });
    $('#studio-prompt').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        generate();
      }
    });
    $('#studio-generate').addEventListener('click', generate);
    $('#studio-dice').addEventListener('click', () => {
      const idea = IDEAS[Math.floor(Math.random() * IDEAS.length)];
      $('#studio-prompt').value = idea;
      randomizeSeed();
      generate();
    });
    const improve = $('#studio-improve');
    if (improve) improve.addEventListener('click', () => improvePrompt());
    const undo = $('#studio-undo');
    if (undo) undo.addEventListener('click', () => undoImprove());
    $('#studio-reseed').addEventListener('click', () => {
      randomizeSeed();
      startScene($('#studio-prompt').value, { animate: state.mode !== 'still' });
    });
    $('#studio-more-ideas').addEventListener('click', () => renderIdeas(true));
    $('#studio-clear').addEventListener('click', clearGallery);
    $('#studio-suggest').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-idea]');
      if (!btn) return;
      const map = ['Nébuleuse violette et dorée', 'Vagues turquoise au coucher du soleil', 'Ville néon cyberpunk', 'Forêt brumeuse au petit matin', 'Aurore boréale sur les montagnes', 'Pixel art salle d’arcade', 'Marbre blanc et veines bleu nuit', 'Rubans abstraits colorés'];
      const prompt = map[Number(btn.dataset.idea)] || btn.textContent;
      $('#studio-prompt').value = prompt;
      randomizeSeed();
      generate();
    });
    for (const id of ['#studio-style', '#studio-palette', '#studio-motion']) {
      $(id).addEventListener('change', () => {
        const motion = $('#studio-motion').value;
        state.mode = motion;
        // recrée la scène avec les nouveaux réglages, sans changer la graine
        startScene($('#studio-prompt').value || state.lastPrompt, { animate: motion !== 'still', keepSeed: true });
      });
    }
    $('#studio-format').addEventListener('change', () => {
      startScene($('#studio-prompt').value || state.lastPrompt, { animate: state.mode !== 'still', keepSeed: true });
    });
    $('#studio-colors').addEventListener('change', () => {
      $('#studio-webm-sub').textContent = $('#studio-colors').value + ' couleurs';
    });
    $('#studio-png').addEventListener('click', () => exportPNG());
    $('#studio-gif').addEventListener('click', () => exportGIF());
    $('#studio-webm').addEventListener('click', () => exportWebM());
    $('#studio-snap').addEventListener('click', () => exportSnap());
  }

  function renderIdeas(shuffle) {
    const list = IDEAS.slice();
    if (shuffle) list.sort(() => Math.random() - 0.5);
    const picked = list.slice(0, 7);
    $('#studio-ideas').innerHTML = picked
      .map((idea) => {
        const style = window.SnapGen.analyzePrompt(idea).style;
        return (
          '<button class="studio-idea" data-idea="' + escapeAttr(idea) + '">' +
          '<span>' + escapeHtml(idea) + '</span><em>' + (STYLE_LABELS[style] || style) + '</em>' +
          '</button>'
        );
      })
      .join('');
    for (const btn of $$('.studio-idea', $('#studio-ideas'))) {
      btn.addEventListener('click', () => {
        $('#studio-prompt').value = btn.dataset.idea;
        randomizeSeed();
        generate();
      });
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }

  function randomizeSeed() {
    state.seed = 1 + Math.floor(Math.random() * 999999);
    $('#studio-seed').value = String(state.seed);
  }

  // ==================================================================
  // Scène et boucle d'aperçu
  // ==================================================================
  function currentOptions(extra) {
    const format = FORMATS[$('#studio-format').value] || FORMATS.square;
    const style = $('#studio-style').value;
    const palette = $('#studio-palette').value;
    const options = {
      style: style === 'auto' ? null : style,
      palette: palette === 'auto' ? null : palette,
      seed: Number($('#studio-seed').value) || state.seed,
      width: format.w,
      height: format.h,
    };
    return Object.assign(options, extra || {});
  }

  function startScene(prompt, opts) {
    const options = opts || {};
    if (!window.SnapGen) return;
    state.prompt = String(prompt || 'Nébuleuse violette').slice(0, 180);
    state.lastPrompt = state.prompt;
    state.mode = $('#studio-motion').value;
    state.options = currentOptions();
    if (!options.keepSeed) {
      state.seed = Number($('#studio-seed').value) || 1;
      state.options.seed = state.seed;
    }
    state.scene = window.SnapGen.createScene(state.prompt, 0);
    window.SnapGen.applyOverrides(state.scene, state.options);
    state.start = performance.now();
    // Taille de rendu : adaptée à la place disponible, sans jamais dépasser 1280 px
    const stage = $('#studio-stage');
    const rect = stage.getBoundingClientRect();
    const ratio = state.options.width / state.options.height;
    const stageW = Math.max(280, rect.width - 24);
    const stageH = Math.max(240, stage.clientHeight - 24);
    // le plus petit des deux (largeur ou hauteur) commande
    let renderW = Math.round(Math.min(stageW * 2, stageH * 2 * ratio, 1280));
    let renderH = Math.round(renderW / ratio);
    // Aperçu à ~2× la taille CSS pour rester net sur écran HiDPI
    renderW = Math.max(240, renderW);
    renderH = Math.max(240, renderH);
    canvas.width = renderW;
    canvas.height = renderH;
    canvas.style.aspectRatio = String(ratio);
    $('#studio-still').hidden = true;
    canvas.hidden = false;
    const badge = $('#studio-badge');
    badge.hidden = false;
    badge.classList.toggle('is-fixed', state.mode === 'still');
    badge.textContent = state.mode === 'still' ? 'Image fixe' : state.mode === 'loop' ? 'Boucle lente' : 'Aperçu en direct';
    state.running = true;
    // Premier cadre dessiné tout de suite : la galerie et les captures ne
    // tombent jamais sur un canvas vide (vignette noire).
    try {
      window.SnapGen.renderFrame(ctx, canvas.width, canvas.height, state.scene, 0);
    } catch (error) {
      console.warn('[Studio] premier rendu :', error);
    }
    if (state.mode === 'still') {
      printStill();
      state.running = false;
      if (state.raf) cancelAnimationFrame(state.raf);
      state.raf = 0;
      updateFps(0);
      return;
    }
    if (!state.raf) state.raf = requestAnimationFrame(loop);
  }

  // Image fixe : copie le rendu dans un <img> pour figer le pixel art / grain
  function printStill() {
    try {
      state.lastStill = canvas.toDataURL('image/png');
    } catch (error) {
      void error;
    }
  }

  function loop(now) {
    if (!state.running || !state.scene) {
      state.raf = 0;
      return;
    }
    let t;
    if (state.mode === 'loop') {
      // boucle de 12 s qui revient exactement au point de départ
      t = ((now - state.start) / 12000) % 1;
    } else {
      // flux : une « respiration » continue de 26 s
      t = ((now - state.start) / 26000) % 1;
    }
    try {
      window.SnapGen.renderFrame(ctx, canvas.width, canvas.height, state.scene, t);
    } catch (error) {
      console.warn('[Studio] rendu interrompu :', error);
      state.running = false;
    }
    state.fpsFrames++;
    if (now - state.fpsAt > 500) {
      state.fps = Math.round((state.fpsFrames * 1000) / (now - state.fpsAt));
      state.fpsFrames = 0;
      state.fpsAt = now;
      updateFps(state.fps);
    }
    state.raf = requestAnimationFrame(loop);
  }

  function updateFps(fps) {
    const el = $('#studio-fps');
    if (el) el.textContent = fps ? fps + ' i/s' : '— i/s';
  }

  function stopLoop() {
    state.running = false;
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
  }

  // ==================================================================
  // Génération (bouton « Générer »)
  // ==================================================================
  async function generate() {
    if (state.busy) return;
    const prompt = $('#studio-prompt').value.trim();
    if (!prompt) {
      window.UI.toast('Décris ton idée en quelques mots.', 'err');
      $('#studio-prompt').focus();
      return;
    }
    state.busy = true;
    showLoading('Création de ta scène…');
    const button = $('#studio-generate');
    button.disabled = true;
    try {
      await new Promise((resolve) => setTimeout(resolve, 60));
      startScene(prompt, { animate: $('#studio-motion').value !== 'still' });
      const info = window.SnapGen.analyzePrompt(prompt);
      const label = STYLE_LABELS[info.style] || info.style;
      const objects = (info.objectLabels || []).join(', ');
      window.UI.toast(
        'Scène « ' + label + ' » générée' + (objects ? ' avec ' + objects : '') + ' — graine ' + $('#studio-seed').value + '.',
        'ok'
      );
      updateDetected(info);
      addToGallery(prompt, label);
    } catch (error) {
      window.UI.toast('Impossible de générer : ' + (error.message || error), 'err');
    } finally {
      hideLoading();
      button.disabled = false;
      state.busy = false;
    }
  }

  // Petit bandeau : ce que le moteur a compris du prompt
  // « Améliorer mon prompt » : garde l'idée de l'utilisateur et ajoute ce qui
  // manque pour que le moteur puisse la dessiner (sujet, décor, ambiance).
  // C'est l'équivalent du bouton « améliorer » des grands générateurs, mais
  // local : on n'envoie la phrase à personne.
  const AMBIANCE = [
    'lumière douce', 'au coucher du soleil', 'ciel étoilé', 'brume légère',
    'couleurs chaudes', 'atmosphère onirique', 'fort contraste', 'palette pastel',
  ];
  // Mémorise le prompt d'avant « Améliorer » pour pouvoir annuler.
  let previousPrompt = null;

  function setUndoVisible(visible) {
    const undo = $('#studio-undo');
    if (undo) undo.hidden = !visible;
  }

  function undoImprove() {
    const undo = $('#studio-undo');
    if (!undo || !previousPrompt) return;
    const input = $('#studio-prompt');
    input.value = previousPrompt;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    previousPrompt = null;
    setUndoVisible(false);
    window.UI.toast('Prompt précédent rétabli.', 'ok');
  }

  function improvePrompt() {
    const input = $('#studio-prompt');
    const original = String(input.value || '').trim();
    previousPrompt = original;
    setUndoVisible(true);
    if (!original) {
      input.value = 'un chat sur une montagne enneigée avec la lune';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const info = window.SnapGen ? window.SnapGen.analyzePrompt(original) : { objects: [] };
    const hasSubject = (info.objects || []).some((o) => ['chat', 'chien', 'ours', 'lapin', 'dragon'].includes(o.id));
    const hasScene = (info.objects || []).length > 0;
    let next = original;
    if (!hasScene) {
      // Aucun objet reconnu : on ajoute un décor et un sujet typiques.
      next += ', un paysage avec des montagnes';
    }
    if (!hasSubject && !/nuit|jour|lumière|soleil|lune/.test(original.toLowerCase())) {
      const pick = AMBIANCE[Math.floor(Math.random() * AMBIANCE.length)];
      next += ' — ' + pick;
    }
    // On coupe proprement si on dépasse la longueur du champ.
    if (next.length > 180) next = next.slice(0, 177).trim() + '…';
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    window.UI.toast('Prompt enrichi : le moteur dessine ce qu’il connaît.', 'ok');
  }

  function updateDetected(info) {
    const host = $('#studio-detected');
    if (!host) return;
    const labels = (info && info.objectLabels) || [];
    const styleLabel = info ? STYLE_LABELS[info.style] || info.style : '';
    const paletteLabel = info && info.paletteName === 'prompt' ? 'couleurs du prompt' : '';
    if (!labels.length && !paletteLabel) {
      host.hidden = false;
      host.innerHTML = '<span class="studio-detected-tag">Décor : ' + styleLabel + '</span>' +
        '<span class="studio-detected-hint">Ajoute un sujet : « un chat », « une montagne », « la lune »…</span>';
      return;
    }
    const rels = (info && info.relations) || [];
    host.hidden = false;
    host.innerHTML =
      '<span class="studio-detected-tag is-style">Décor : ' + styleLabel + '</span>' +
      labels.map((l) => '<span class="studio-detected-tag is-obj">' + l + '</span>').join('') +
      (rels.length
        ? '<span class="studio-detected-hint is-rel">' + rels.map((r) => r.from + ' ' + r.rel + ' ' + r.to).join(' · ') + '</span>'
        : '') +
      (paletteLabel ? '<span class="studio-detected-tag is-pal">' + paletteLabel + '</span>' : '');
  }

  function showLoading(text) {
    const el = $('#studio-loading');
    $('#studio-loading-text').textContent = text || 'Création en cours…';
    el.hidden = false;
  }
  function hideLoading() {
    $('#studio-loading').hidden = true;
  }

  // ==================================================================
  // Galerie
  // ==================================================================
  function addToGallery(prompt, label) {
    try {
      const thumb = canvas.toDataURL('image/jpeg', 0.72);
      state.gallery.unshift({
        prompt,
        label,
        seed: Number($('#studio-seed').value) || state.seed,
        style: $('#studio-style').value,
        palette: $('#studio-palette').value,
        format: $('#studio-format').value,
        thumb,
      });
      state.gallery = state.gallery.slice(0, 24);
      renderGallery();
    } catch (error) {
      void error;
    }
  }

  function renderGallery() {
    const host = $('#studio-gallery');
    const empty = $('#studio-gallery-empty');
    if (!state.gallery.length) {
      empty.hidden = false;
      for (const thumb of host.querySelectorAll('.studio-thumb')) thumb.remove();
      return;
    }
    empty.hidden = true;
    for (const thumb of host.querySelectorAll('.studio-thumb')) thumb.remove();
    host.insertAdjacentHTML(
      'beforeend',
      state.gallery
        .map(
          (item, index) =>
            '<button class="studio-thumb" data-index="' + index + '" title="' + escapeAttr(item.prompt) + '">' +
            '<img src="' + item.thumb + '" alt="' + escapeAttr(item.label) + '" />' +
            '<span>' + escapeHtml(item.label) + '</span>' +
            '</button>'
        )
        .join('')
    );
    for (const btn of $$('.studio-thumb', host)) {
      btn.addEventListener('click', () => {
        const item = state.gallery[Number(btn.dataset.index)];
        if (!item) return;
        $('#studio-prompt').value = item.prompt;
        $('#studio-style').value = item.style || 'auto';
        $('#studio-palette').value = item.palette || 'auto';
        $('#studio-format').value = item.format || 'square';
        $('#studio-seed').value = String(item.seed);
        state.seed = item.seed;
        startScene(item.prompt, { animate: $('#studio-motion').value !== 'still' });
      });
    }
  }

  function clearGallery() {
    state.gallery = [];
    renderGallery();
    window.UI.toast('Galerie vidée — rien n’a quitté ton appareil.');
  }

  // ==================================================================
  // Exports
  // ==================================================================
  function setBusy(button, busy, label) {
    for (const el of $$('.studio-export')) el.disabled = busy;
    if (button) {
      if (busy) button.dataset.label = button.querySelector('strong').textContent;
      const strong = button.querySelector('strong');
      if (strong) strong.textContent = busy ? label || 'Patient…' : button.dataset.label || strong.textContent;
    }
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function slug(str) {
    return (
      String(str || 'creation')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 42) || 'creation'
    );
  }

  function timestamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  async function exportPNG() {
    if (state.busy) return;
    const format = FORMATS[$('#studio-format').value] || FORMATS.square;
    // 2× la taille d'aperçu, plafonnée à 1600 px pour rester rapide
    const scale = 2;
    const width = Math.min(1600, format.w * scale);
    const height = Math.round((width * format.h) / format.w);
    showLoading('Rendu PNG haute résolution…');
    state.busy = true;
    try {
      await nextTick();
      const result = window.SnapGen.generateImage($('#studio-prompt').value, Object.assign({}, state.options, { width, height }));
      const blob = await canvasToBlob(result.canvas, 'image/png');
      download(blob, 'snaap-studio-' + slug(state.lastPrompt) + '-' + timestamp() + '.png');
      window.UI.toast('Image PNG enregistrée (' + width + '×' + height + ').', 'ok');
    } catch (error) {
      window.UI.toast('Export PNG impossible : ' + (error.message || error), 'err');
    } finally {
      state.busy = false;
      hideLoading();
    }
  }

  async function exportGIF() {
    if (state.busy) return;
    if (!window.GIFEncoder) {
      window.UI.toast('Encodeur GIF indisponible sur cet appareil.', 'err');
      return;
    }
    state.busy = true;
    const button = $('#studio-gif');
    setBusy(button, true, 'Encodage…');
    showLoading('Création du GIF animé…');
    try {
      await nextTick();
      const format = FORMATS[$('#studio-format').value] || FORMATS.square;
      const width = Math.min(480, Math.round(format.ratio >= 1 ? 480 : 400));
      const height = Math.round(width / format.ratio);
      const frames = Number($('#studio-colors').value) === 64 ? 18 : 24;
      const result = window.SnapGen.toGIF(
        $('#studio-prompt').value,
        Object.assign({}, state.options, {
          width,
          height,
          frames,
          colors: Number($('#studio-colors').value) || 200,
          duration: 3,
          seedOffset: 0,
        })
      );
      const blob = new Blob([result.bytes], { type: 'image/gif' });
      download(blob, 'snaap-studio-' + slug(state.lastPrompt) + '-' + timestamp() + '.gif');
      window.UI.toast('GIF animé enregistré (' + result.frames + ' images, ' + Math.round(blob.size / 1024) + ' Ko).', 'ok');
    } catch (error) {
      window.UI.toast('Export GIF impossible : ' + (error.message || error), 'err');
    } finally {
      setBusy(button, false);
      state.busy = false;
      hideLoading();
    }
  }

  async function exportWebM() {
    if (state.busy) return;
    state.busy = true;
    const button = $('#studio-webm');
    setBusy(button, true, 'Vidéo…');
    showLoading('Enregistrement vidéo (4 s)…');
    try {
      await nextTick();
      const format = FORMATS[$('#studio-format').value] || FORMATS.square;
      const width = Math.min(960, format.w);
      const height = Math.round(width / format.ratio);
      const result = await window.SnapGen.recordVideo(
        $('#studio-prompt').value,
        Object.assign({}, state.options, { width: width - (width % 2), height: height - (height % 2), duration: 4, fps: 30 })
      );
      const ext = /mp4/.test(result.mimeType) ? 'mp4' : 'webm';
      download(result.blob, 'snaap-studio-' + slug(state.lastPrompt) + '-' + timestamp() + '.' + ext);
      window.UI.toast('Vidéo enregistrée (' + result.duration + ' s · ' + Math.round(result.blob.size / 1024) + ' Ko).', 'ok');
    } catch (error) {
      window.UI.toast('Export vidéo impossible : ' + (error.message || error), 'err');
    } finally {
      setBusy(button, false);
      state.busy = false;
      hideLoading();
    }
  }

  // Envoi direct : le snap part en PNG 720×960 (format historique de Snaap)
  async function exportSnap() {
    if (state.busy) return;
    state.busy = true;
    showLoading('Préparation du snap…');
    try {
      await nextTick();
      const result = window.SnapGen.generateImage($('#studio-prompt').value, Object.assign({}, state.options, { width: 720, height: 960 }));
      const dataUrl = result.canvas.toDataURL('image/jpeg', 0.9);
      hideLoading();
      window.dispatchEvent(new CustomEvent('snaap:studio-snap', { detail: { dataUrl, prompt: state.lastPrompt } }));
    } catch (error) {
      window.UI.toast('Envoi impossible : ' + (error.message || error), 'err');
    } finally {
      state.busy = false;
      hideLoading();
    }
  }

  function canvasToBlob(canvasEl, type) {
    return new Promise((resolve, reject) => {
      canvasEl.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Conversion impossible.'));
      }, type);
    });
  }

  function nextTick() {
    return new Promise((resolve) => setTimeout(resolve, 30));
  }

  // ==================================================================
  // API publique
  // ==================================================================
  window.Studio = {
    init,
    startScene,
    stopLoop,
    refresh: () => startScene($('#studio-prompt').value || state.lastPrompt, { animate: state.mode !== 'still', keepSeed: true }),
    isBusy: () => state.busy,
    state,
    __test: { download, slug, timestamp, FORMATS },
  };
})();
