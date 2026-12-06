// app/js/duo.js — Mode double compte : séparateur, panneaux, plein écran
(function () {
  'use strict';

  const stage = document.getElementById('duo-stage');
  const divider = document.getElementById('duo-divider');
  const panes = [...document.querySelectorAll('.duo-pane')];
  const iframes = Object.fromEntries(panes.map((p) => [p.dataset.pane, p.querySelector('iframe')]));

  const MIN_PANE = 320; // largeur minimale d'un panneau
  let ratio = 0.5;
  let dragging = false;

  // --- Mémorisation de la répartition ---------------------------------
  function loadRatio() {
    const saved = Number(localStorage.getItem('snaap.duo.ratio'));
    if (saved >= 0.15 && saved <= 0.85) ratio = saved;
  }

  function applyRatio() {
    const stacked = matchMedia('(max-width: 720px)').matches;
    if (stacked) {
      stage.style.gridTemplateColumns = '1fr';
      stage.style.gridTemplateRows = `1fr 8px 1fr`;
      return;
    }
    const total = stage.clientWidth - divider.offsetWidth;
    let left = Math.round(total * ratio);
    left = Math.max(MIN_PANE, Math.min(total - MIN_PANE, left));
    stage.style.gridTemplateColumns = `${left}px ${divider.offsetWidth}px 1fr`;
    stage.style.gridTemplateRows = '1fr';
  }

  function saveRatio() {
    try {
      localStorage.setItem('snaap.duo.ratio', String(ratio));
    } catch {
      /* stockage indisponible */
    }
  }

  // --- Glissement du séparateur ---------------------------------------
  function startDrag(event) {
    dragging = true;
    stage.classList.add('is-resizing');
    divider.classList.add('is-dragging');
    event.preventDefault();
  }

  function moveDrag(event) {
    if (!dragging) return;
    const stacked = matchMedia('(max-width: 720px)').matches;
    const box = stage.getBoundingClientRect();
    if (stacked) {
      const y = (event.touches ? event.touches[0].clientY : event.clientY) - box.top;
      ratio = Math.max(0.15, Math.min(0.85, y / box.height));
    } else {
      const x = (event.touches ? event.touches[0].clientX : event.clientX) - box.left;
      ratio = Math.max(0.15, Math.min(0.85, x / box.width));
    }
    applyRatio();
  }

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('is-resizing');
    divider.classList.remove('is-dragging');
    saveRatio();
  }

  divider.addEventListener('pointerdown', startDrag);
  window.addEventListener('pointermove', moveDrag);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // Accessibilité clavier sur le séparateur
  divider.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.1 : 0.03;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      ratio = Math.max(0.15, ratio - step);
      applyRatio();
      saveRatio();
      event.preventDefault();
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      ratio = Math.max(0.15, Math.min(0.85, ratio + step));
      applyRatio();
      saveRatio();
      event.preventDefault();
    }
  });

  // --- Actions de la barre --------------------------------------------
  document.getElementById('btn-even').addEventListener('click', () => {
    ratio = 0.5;
    applyRatio();
    saveRatio();
  });

  document.getElementById('btn-swap').addEventListener('click', () => {
    const first = panes[0];
    stage.insertBefore(panes[1], first);
    panes.reverse();
    applyRatio();
    updateStatus('Panneaux échangés.');
  });

  document.getElementById('btn-full').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      /* plein écran refusé */
    }
  });

  for (const button of document.querySelectorAll('[data-reload]')) {
    button.addEventListener('click', () => {
      const side = button.dataset.reload;
      iframes[side].src = iframes[side].src.split('&_r=')[0] + '&_r=' + Date.now();
      updateStatus('Panneau rechargé.');
    });
  }

  // Raccourcis clavier
  document.addEventListener('keydown', (event) => {
    if (!event.altKey) return;
    if (event.key === '=' || event.key === '+') {
      document.getElementById('btn-even').click();
      event.preventDefault();
    } else if (event.key.toLowerCase() === 'e') {
      document.getElementById('btn-swap').click();
      event.preventDefault();
    } else if (event.key === 'Enter') {
      document.getElementById('btn-full').click();
      event.preventDefault();
    }
  });

  // --- Étiquettes : afficher le compte connecté dans chaque panneau ----
  // Chaque panneau prévient son parent : { snaapDuo: true, side, username }
  const labels = new Map([
    ['gauche', document.getElementById('tag-gauche')],
    ['droite', document.getElementById('tag-droite')],
  ]);

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.snaapDuo !== true) return;
    const tag = labels.get(data.side);
    if (!tag) return;
    const dotClass = data.side === 'gauche' ? 'dot-a' : 'dot-b';
    const name = data.username ? '@' + data.username : 'non connecté';
    tag.innerHTML =
      '<span class="dot ' + dotClass + '"></span> ' +
      (data.side === 'gauche' ? 'Compte A' : 'Compte B') +
      ' · ' + escapeHtml(name);
  });

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let statusTimer = null;
  function updateStatus(message) {
    const el = document.getElementById('duo-status');
    if (!el) return;
    const base = 'Les deux panneaux sont indépendants : le compte de gauche reste connecté même si tu changes de compte à droite.';
    el.textContent = message || base;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      el.textContent = base;
    }, 4000);
  }

  // --- Démarrage -------------------------------------------------------
  loadRatio();
  applyRatio();
  window.addEventListener('resize', applyRatio);
  iframes.droite.addEventListener('load', () => updateStatus(''));
  iframes.gauche.addEventListener('load', () => {});
})();
