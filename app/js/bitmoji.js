// app/js/bitmoji.js — Bitmoji maison : avatar dessiné en SVG, 100 % local
// -----------------------------------------------------------------------------
// Un « Bitmoji » est un avatar personnel dessiné. Ici, aucun service externe :
// on compose un personnage vectoriel à partir de quelques réglages (carnation,
// cheveux, coiffure, tenue, accessoire, humeur) et on l'expose en SVG.
// Utilisé partout dans Snaap : profil, liste d'amis, discussions et carte.
(function () {
  'use strict';

  // Palettes de référence
  const SKINS = ['#f7d7bd', '#eec1a2', '#dba57f', '#c58b62', '#a86b45', '#7d4b2c'];
  const HAIRS = ['#1b1b1f', '#3b2314', '#6b4423', '#a86b32', '#d9a441', '#e8d3a9', '#8e2f2f', '#e05a86', '#5b6ee1', '#7f5af0', '#29b6a3', '#e8e8ea'];
  const SHIRT_COLORS = ['#fffc00', '#ff4d8d', '#4ecdc4', '#a78bfa', '#f472b6', '#60a5fa', '#34d399', '#fb923c', '#f43f5e', '#14b8a6', '#8b5cf6', '#f8fafc'];
  const HAIRSTYLES = ['court', 'long', 'boucle', 'chignon', 'afro', 'rase'];
  const ACCESSORIES = ['aucun', 'lunettes', 'casquette', 'bonnet', 'casque', 'noeud'];
  const MOODS = ['sourire', 'clin', 'rire', 'cool', 'surpris'];

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < String(str).length; i++) {
      h ^= String(str).charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // Avatar par défaut, stable pour un utilisateur donné
  function defaultLook(seed) {
    const h = hashString(seed == null ? 'snaap' : seed);
    return {
      skin: SKINS[h % SKINS.length],
      hair: HAIRS[(h >> 3) % HAIRS.length],
      hairstyle: HAIRSTYLES[(h >> 5) % HAIRSTYLES.length],
      shirt: SHIRT_COLORS[(h >> 7) % SHIRT_COLORS.length],
      accessory: ACCESSORIES[(h >> 9) % ACCESSORIES.length],
      mood: MOODS[(h >> 11) % MOODS.length],
      beard: (h >> 13) % 5 === 0,
    };
  }

  function normalizeLook(look, seed) {
    const base = defaultLook(seed == null ? (look && look.seed) : seed);
    const out = Object.assign({}, base, look || {});
    if (!SKINS.includes(out.skin)) out.skin = base.skin;
    if (!HAIRS.includes(out.hair)) out.hair = base.hair;
    if (!HAIRSTYLES.includes(out.hairstyle)) out.hairstyle = base.hairstyle;
    if (!SHIRT_COLORS.includes(out.shirt)) out.shirt = base.shirt;
    if (!ACCESSORIES.includes(out.accessory)) out.accessory = base.accessory;
    if (!MOODS.includes(out.mood)) out.mood = base.mood;
    out.beard = !!out.beard;
    return out;
  }

  // ------------------------------------------------------------------
  // Dessin du personnage
  // ------------------------------------------------------------------
  // Le SVG fait 100×120 : le buste occupe la moitié basse, la tête la
  // moitié haute. Les éléments sont ordonnés du plus lointain au plus proche.
  function svgMarkup(look, options) {
    const opts = options || {};
    const l = normalizeLook(look);
    const px = opts.pixelated ? ' shape-rendering="crispEdges"' : '';
    const parts = [];

    // --- décor rond (optionnel) ---
    if (opts.background !== false) {
      parts.push('<circle cx="50" cy="58" r="50" fill="' + (opts.background || '#1d2230') + '"/>');
    }

    // --- épaules / buste ---
    parts.push('<path d="M14 120c0-11 8-18 20-19h32c12 1 20 8 20 19z" fill="' + l.shirt + '"/>');
    // col en V, coins arrondis
    parts.push('<path d="M42 99l8 10 8-10z" fill="' + shade(l.shirt, 0.7) + '"/>');

    // --- cou ---
    parts.push('<rect x="44" y="84" width="12" height="12" rx="4" fill="' + shade(l.skin, -13) + '"/>');

    // --- cheveux arrière (avant la tête) ---
    if (l.hairstyle === 'long') {
      parts.push('<path d="M28 42c0-15 10-25 22-25s22 10 22 25v40c0 5-4 8-8 8h-6V52H42v38h-6c-4 0-8-3-8-8z" fill="' + l.hair + '"/>');
    } else if (l.hairstyle === 'boucle') {
      parts.push('<circle cx="30" cy="46" r="11" fill="' + l.hair + '"/><circle cx="70" cy="46" r="11" fill="' + l.hair + '"/>');
      parts.push('<circle cx="33" cy="64" r="9" fill="' + l.hair + '"/><circle cx="67" cy="64" r="9" fill="' + l.hair + '"/>');
    } else if (l.hairstyle === 'afro') {
      parts.push('<circle cx="50" cy="38" r="30" fill="' + l.hair + '"/>');
      parts.push('<circle cx="24" cy="44" r="14" fill="' + l.hair + '"/><circle cx="76" cy="44" r="14" fill="' + l.hair + '"/>');
    }

    // --- tête ---
    parts.push('<ellipse cx="50" cy="52" rx="21" ry="24" fill="' + l.skin + '"/>');
    // oreilles
    parts.push('<ellipse cx="28" cy="54" rx="3.6" ry="5" fill="' + shade(l.skin, -10) + '"/>');
    parts.push('<ellipse cx="72" cy="54" rx="3.6" ry="5" fill="' + shade(l.skin, -10) + '"/>');

    // --- cheveux avant ---
    if (l.hairstyle === 'rase') {
      parts.push('<path d="M29 44c2-9 10-14 21-14s19 5 21 14c-5-4-12-6-21-6s-16 2-21 6z" fill="' + shade(l.hair, 0.55) + '" opacity=".55"/>');
    } else if (l.hairstyle === 'chignon') {
      parts.push('<circle cx="50" cy="22" r="10" fill="' + l.hair + '"/>');
      parts.push('<path d="M29 46c0-12 9-19 21-19s21 7 21 19c-4-6-12-9-21-9s-17 3-21 9z" fill="' + l.hair + '"/>');
    } else if (l.hairstyle === 'afro') {
      parts.push('<path d="M29 44c0-11 9-17 21-17s21 6 21 17c-4-5-12-7-21-7s-17 2-21 7z" fill="' + l.hair + '"/>');
    } else {
      // court / long / boucle : frange commune
      parts.push('<path d="M28 47c0-13 10-21 22-21s22 8 22 21c-3-6-7-9-13-10-4 4-13 5-20 3-5 2-8 4-11 7z" fill="' + l.hair + '"/>');
    }

    // --- sourcils ---
    const browY = 44;
    parts.push('<path d="M37 ' + browY + 'q5-3 10 0" stroke="' + shade(l.hair, 0.85) + '" stroke-width="2" fill="none" stroke-linecap="round"/>');
    parts.push('<path d="M53 ' + browY + 'q5-3 10 0" stroke="' + shade(l.hair, 0.85) + '" stroke-width="2" fill="none" stroke-linecap="round"/>');

    // --- yeux selon l'humeur ---
    const closedEye = l.mood === 'rire';
    const wink = l.mood === 'clin';
    for (const side of [-1, 1]) {
      const cx = 50 + side * 8;
      const thisClosed = closedEye || (wink && side === 1);
      if (thisClosed) {
        parts.push('<path d="M' + (cx - 3.5) + ' 53q3.5 3.5 7 0" stroke="#20222c" stroke-width="1.8" fill="none" stroke-linecap="round"/>');
      } else {
        parts.push('<ellipse cx="' + cx + '" cy="53" rx="3.4" ry="4.1" fill="#fff"/>');
        parts.push('<circle cx="' + cx + '" cy="53.4" r="2.1" fill="#20222c"/>');
        parts.push('<circle cx="' + (cx + 0.8) + '" cy="52.4" r="0.7" fill="#fff"/>');
      }
    }

    // --- nez ---
    parts.push('<path d="M50 55v4" stroke="' + shade(l.skin, -22) + '" stroke-width="1.6" stroke-linecap="round" fill="none"/>');

    // --- bouche selon l'humeur ---
    if (l.mood === 'surpris') {
      parts.push('<ellipse cx="50" cy="64" rx="3.2" ry="4" fill="#8d3a48"/>');
    } else if (l.mood === 'rire' || l.mood === 'cool') {
      parts.push('<path d="M43 63q7 7 14 0z" fill="#fff"/>');
      parts.push('<path d="M43 63q7 7 14 0" stroke="#8d3a48" stroke-width="1.6" fill="none" stroke-linecap="round"/>');
    } else if (l.mood === 'clin') {
      parts.push('<path d="M44 63q6 6 12-1" stroke="#8d3a48" stroke-width="1.8" fill="none" stroke-linecap="round"/>');
    } else {
      parts.push('<path d="M44 63q6 4 12 0" stroke="#8d3a48" stroke-width="1.8" fill="none" stroke-linecap="round"/>');
    }

    // --- joues ---
    for (const side of [-1, 1]) {
      parts.push('<ellipse cx="' + (50 + side * 14) + '" cy="60" rx="3.6" ry="2.4" fill="#ff9db0" opacity=".38"/>');
    }

    // --- barbe ---
    if (l.beard) {
      parts.push('<path d="M31 56c0 12 8 20 19 20s19-8 19-20c-2 8-9 12-19 12s-17-4-19-12z" fill="' + l.hair + '" opacity=".92"/>');
    }

    // --- accessoires ---
    if (l.accessory === 'lunettes') {
      parts.push('<g fill="none" stroke="#20222c" stroke-width="1.8"><rect x="35" y="47.5" width="13" height="11" rx="3"/><rect x="52" y="47.5" width="13" height="11" rx="3"/><path d="M48 53h4"/></g>');
      parts.push('<rect x="35" y="47.5" width="13" height="11" rx="3" fill="#9ad9ff" opacity=".22"/>');
      parts.push('<rect x="52" y="47.5" width="13" height="11" rx="3" fill="#9ad9ff" opacity=".22"/>');
    } else if (l.accessory === 'casquette') {
      parts.push('<path d="M27 42c0-13 10-22 23-22s23 9 23 22z" fill="' + shade(l.shirt, 0.9) + '"/>');
      parts.push('<path d="M27 42h46c6 0 9 4 9 8H29c-1-4-2-6-2-8z" fill="' + shade(l.shirt, 0.62) + '"/>');
      parts.push('<circle cx="50" cy="21" r="2.4" fill="' + shade(l.shirt, 1.15) + '"/>');
    } else if (l.accessory === 'bonnet') {
      parts.push('<path d="M27 42c0-13 10-22 23-22s23 9 23 22z" fill="' + l.shirt + '"/>');
      parts.push('<rect x="26" y="40" width="48" height="7" rx="3.5" fill="' + shade(l.shirt, 0.75) + '"/>');
      parts.push('<circle cx="50" cy="17" r="4.5" fill="' + shade(l.shirt, 1.2) + '"/>');
    } else if (l.accessory === 'casque') {
      parts.push('<path d="M26 52C26 30 36 18 50 18s24 12 24 34" fill="none" stroke="#20222c" stroke-width="4" stroke-linecap="round"/>');
      parts.push('<rect x="20" y="48" width="9" height="15" rx="4.5" fill="#ff4d8d"/>');
      parts.push('<rect x="71" y="48" width="9" height="15" rx="4.5" fill="#ff4d8d"/>');
    } else if (l.accessory === 'noeud') {
      parts.push('<path d="M36 27l8-5v10z" fill="#ff4d8d"/><path d="M64 27l-8-5v10z" fill="#ff4d8d"/><circle cx="50" cy="27" r="2.6" fill="#ffd166"/>');
    }

    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120" width="100" height="120"' + px + ' role="img" aria-label="Bitmoji">' +
      parts.join('') +
      '</svg>'
    );
  }

  function shade(hex, amount) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    if (amount <= 1) {
      r = Math.round(r * amount);
      g = Math.round(g * amount);
      b = Math.round(b * amount);
    } else {
      r = Math.min(255, Math.round(r + (255 - r) * (amount - 1)));
      g = Math.min(255, Math.round(g + (255 - g) * (amount - 1)));
      b = Math.min(255, Math.round(b + (255 - b) * (amount - 1)));
    }
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // ------------------------------------------------------------------
  // Helpers d'intégration
  // ------------------------------------------------------------------
  // Renvoie une data-URL utilisable dans <img> (compatible <img src>)
  function dataUrl(look, options) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup(look, options));
  }

  // Injecte le SVG directement (net à toute taille, pas de requête)
  function render(el, look, options) {
    if (!el) return;
    el.innerHTML = svgMarkup(look, options);
    const svg = el.querySelector('svg');
    if (svg) {
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', '100%');
      svg.style.display = 'block';
    }
  }

  // Look d'un utilisateur : son réglage s'il existe, sinon un look stable
  function lookOf(user) {
    if (!user) return defaultLook('snaap');
    const seed = (user.id || '') + (user.username || '') + (user.emoji || '');
    return normalizeLook(user.bitmoji || {}, seed);
  }

  // Options proposées par l'éditeur de profil
  const OPTIONS = {
    skins: SKINS,
    hairs: HAIRS,
    hairstyles: HAIRSTYLES.map((id) => ({ id, label: { court: 'Court', long: 'Long', boucle: 'Bouclé', chignon: 'Chignon', afro: 'Afro', rase: 'Rasé' }[id] })),
    shirts: SHIRT_COLORS,
    accessories: ACCESSORIES.map((id) => ({ id, label: { aucun: 'Aucun', lunettes: 'Lunettes', casquette: 'Casquette', bonnet: 'Bonnet', casque: 'Casque', noeud: 'Nœud' }[id] })),
    moods: MOODS.map((id) => ({ id, label: { sourire: 'Sourire', clin: 'Clin d’œil', rire: 'Rire', cool: 'Cool', surpris: 'Surpris' }[id] })),
  };

  window.SnapBitmoji = {
    defaultLook,
    normalizeLook,
    svgMarkup,
    dataUrl,
    render,
    lookOf,
    OPTIONS,
    hashString,
  };
})();
