// app/js/ui.js — Petites fonctions d'interface partagées
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Si l'utilisateur a un Bitmoji, l'avatar est dessiné en SVG ; sinon on
  // retombe sur l'emoji historique (aucune régression pour les anciens comptes).
  function bitmojiMarkup(user) {
    if (!user || !window.SnapBitmoji) return '';
    if (!user.bitmoji) return '';
    try {
      return window.SnapBitmoji.svgMarkup(window.SnapBitmoji.lookOf(user), { background: '#11141c' });
    } catch {
      return '';
    }
  }

  function avatarHtml(user, extraClass = '') {
    if (!user) return '<div class="avatar ' + extraClass + '">🙂</div>';
    const bm = bitmojiMarkup(user);
    if (bm) return '<div class="avatar bitmoji-avatar ' + extraClass + '">' + bm + '</div>';
    return (
      '<div class="avatar ' + extraClass + '" style="background:' + escapeHtml(user.avatarColor || '#FFFC00') + '">' +
      escapeHtml(user.emoji || '🙂') +
      '</div>'
    );
  }

  function applyAvatar(el, user) {
    if (!el || !user) return;
    const bm = bitmojiMarkup(user);
    if (bm) {
      el.classList.add('bitmoji-avatar');
      el.innerHTML = bm;
      el.style.background = '#11141c';
      return;
    }
    el.classList.remove('bitmoji-avatar');
    el.textContent = user.emoji || '🙂';
    el.style.background = user.avatarColor || '#FFFC00';
  }

  function timeAgo(timestamp) {
    const diff = Date.now() - timestamp;
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;
    if (diff < minute) return "à l'instant";
    if (diff < hour) {
      const m = Math.floor(diff / minute);
      return m + ' min';
    }
    if (diff < day) {
      const h = Math.floor(diff / hour);
      return h + ' h';
    }
    const d = Math.floor(diff / day);
    return d + ' j';
  }

  function clock(timestamp) {
    return new Date(timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  function initials(name) {
    return String(name || '?').slice(0, 1).toUpperCase();
  }

  // --- Toasts -----------------------------------------------------------
  const toastsEl = () => $('#toasts');
  function toast(message, type = '') {
    const host = toastsEl();
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = (type === 'ok' ? '✅ ' : type === 'err' ? '⚠️ ' : '💬 ') + escapeHtml(message);
    host.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  // --- Modales ----------------------------------------------------------
  const overlay = () => $('#overlay');

  function openModal(id) {
    const ov = overlay();
    ov.hidden = false;
    for (const el of $$('.modal', ov)) el.hidden = el.id !== id;
    const target = $('#' + id);
    if (target) {
      const first = target.querySelector('input, select, textarea');
      if (first && !matchMedia('(pointer: coarse)').matches) setTimeout(() => first.focus(), 120);
    }
  }

  function closeModals() {
    const ov = overlay();
    for (const el of $$('.modal', ov)) el.hidden = true;
    const viewers = $('#modal-viewers');
    if (viewers) viewers.hidden = true;
    if (!isSnapViewerOpen()) ov.hidden = true;
  }

  function isSnapViewerOpen() {
    const el = $('#snap-viewer');
    return el && !el.hidden;
  }

  function hideOverlayIfEmpty() {
    const ov = overlay();
    const visible = $$('.modal, #snap-viewer', ov).some((el) => !el.hidden);
    if (!visible) ov.hidden = true;
  }

  // --- Feedback de formulaire ------------------------------------------
  function feedback(elId, message, kind = '') {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = message || '';
    el.className = 'form-feedback' + (kind ? ' ' + kind : '');
  }

  // --- Presse-papiers ---------------------------------------------------
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      area.remove();
      return ok;
    }
  }

  // --- Lecture d'un fichier image → data URL (avec redimensionnement) ---
  function fileToDataUrl(file, maxSide = 1280, quality = 0.86) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('Choisis une image (JPG, PNG…).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => reject(new Error('Image illisible.'));
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  window.UI = {
    $,
    $$,
    escapeHtml,
    avatarHtml,
    applyAvatar,
    timeAgo,
    clock,
    initials,
    toast,
    openModal,
    closeModals,
    hideOverlayIfEmpty,
    feedback,
    copyText,
    fileToDataUrl,
  };
})();
