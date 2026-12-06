// app/js/generative.js — Studio IA génératif gratuit et 100 % local
// -----------------------------------------------------------------------------
// Trois moteurs, aucune dépendance, aucun réseau, aucune clé d'API :
//   1. IMAGE  — génération procédurale par « champs » (bruit, formes, palettes),
//               16 styles : nébuleuse, océan, forêt, néon, portrait abstrait,
//               pixel art, aquarelle, cristal, ville, désert, aurore, marbre…
//   2. VIDÉO  — rendu image par image (canvas + MediaRecorder → WebM), avec
//               deux modes : « animé » (le champ évolue) et « défilement »
//               (travelling dans une image fixe).
//   3. GIF    — même animation, encodée par notre encodeur GIF maison.
//
// Le « prompt » est analysé mot par mot (dictionnaire français) pour choisir
// palette, style et composition ; une graine (seed) garantit la reproductibilité.
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ==================================================================
  // 1. Générateur pseudo-aléatoire reproductible
  // ==================================================================
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // Bruit de valeur 2D lissé (bilinéaire + interpolation douce)
  function makeNoise(rand) {
    const SIZE = 256;
    const grid = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    const at = (x, y) => grid[((y & 255) << 8) | (x & 255)];
    const smooth = (t) => t * t * (3 - 2 * t);
    return function noise2(x, y) {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = smooth(x - xi);
      const yf = smooth(y - yi);
      const a = at(xi, yi);
      const b = at(xi + 1, yi);
      const c = at(xi, yi + 1);
      const d = at(xi + 1, yi + 1);
      return (a * (1 - xf) + b * xf) * (1 - yf) + (c * (1 - xf) + d * xf) * yf;
    };
  }

  // Bruit fractal (somme d'octaves)
  function fbm(noise, x, y, octaves = 4, lacunarity = 2, gain = 0.5) {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += noise(x * freq, y * freq) * amp;
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  // ==================================================================
  // 2. Dictionnaire de styles (analyse du prompt en français)
  // ==================================================================
  const PALETTES = {
    neon: ['#0a0b1e', '#3a0ca3', '#7209b7', '#f72585', '#4cc9f0', '#ffd60a'],
    ocean: ['#02111e', '#023e58', '#04668c', '#0a9396', '#94d2bd', '#e9f5f5'],
    foret: ['#0b1a10', '#16341f', '#2d5a34', '#5c8d4a', '#a3c585', '#f0f5d8'],
    coucher: ['#1a1026', '#4a1f4f', '#a4384e', '#e8724f', '#f7b267', '#ffe6a7'],
    glace: ['#06121f', '#0d2b45', '#1e5a7a', '#5ea9c4', '#b8e0ef', '#ffffff'],
    or: ['#120d05', '#33230a', '#6b4a12', '#b98a25', '#f2cf63', '#fff6d0'],
    pastel: ['#1b1526', '#3a2c53', '#845ec2', '#d65db1', '#ff9671', '#ffe6f9'],
    pixel: ['#12085c', '#2a1a8c', '#5c3ec8', '#a06bff', '#ff5ea8', '#ffe66d'],
    nuit: ['#02040a', '#0a1230', '#1c2a5e', '#3f51b5', '#8c9eff', '#e8f0ff'],
    terre: ['#1a120b', '#3c2415', '#7b4b2a', '#b97b4a', '#e2b07a', '#f7e3c3'],
    aurore: ['#02030a', '#08234a', '#0f8b6c', '#4ec98a', '#a06bff', '#ff9de2'],
    bonbon: ['#2a0a1e', '#7a0f3c', '#d61f5a', '#ff6b9d', '#ffb3c6', '#fff0f5'],
  };

  const STYLES = [
    { id: 'nebuleuse', label: 'Nébuleuse', keywords: ['espace', 'galaxie', 'nébuleuse', 'cosmos', 'étoile', 'etoile', 'planète', 'univers', 'astronaute'] },
    { id: 'ocean', label: 'Océan', keywords: ['océan', 'mer', 'vague', 'plage', 'sable', 'eau', 'sable', 'bateau', 'poisson', 'coucher'] },
    { id: 'foret', label: 'Forêt', keywords: ['forêt', 'arbre', 'nature', 'feuille', 'jungle', 'montagne', 'vert', 'plante'] },
    { id: 'neon', label: 'Ville néon', keywords: ['néon', 'cyberpunk', 'ville', 'futur', 'rétro', 'retro', 'synthwave', 'arcade'] },
    { id: 'portrait', label: 'Portrait abstrait', keywords: ['portrait', 'visage', 'personne', 'femme', 'homme', 'regard', 'yeux', 'fille', 'garçon'] },
    { id: 'pixel', label: 'Pixel art', keywords: ['pixel', 'jeu', 'retro', '8bit', 'mario', 'arcade', 'console'] },
    { id: 'aquarelle', label: 'Aquarelle', keywords: ['aquarelle', 'pastel', 'douceur', 'féerique', 'reverie', 'rêve', 'conte'] },
    { id: 'cristal', label: 'Cristal', keywords: ['cristal', 'diamant', 'verre', 'glace', 'diamant', 'géométrique', 'prisme'] },
    { id: 'ville', label: 'Ville', keywords: ['ville', 'immeuble', 'architecture', 'rue', 'urban', 'gratte-ciel', 'bâtiment'] },
    { id: 'desert', label: 'Désert', keywords: ['désert', 'dune', 'sable', 'chameau', 'chaud', 'soleil', 'oasis'] },
    { id: 'aurore', label: 'Aurore', keywords: ['aurore', 'boréale', 'boreale', 'nord', 'polaire', 'ciel', 'montagne'] },
    { id: 'marbre', label: 'Marbre', keywords: ['marbre', 'pierre', 'texture', 'minéral', 'mineral', 'liquide', 'fluide'] },
    { id: 'couleur', label: 'Abstrait coloré', keywords: ['abstrait', 'couleur', 'arc-en-ciel', 'arcenciel', 'fête', 'gai', 'joyeux', 'liquide'] },
  ];

  // Couleurs exprimées dans le prompt → teintes réelles.
  // L'ordre des mots compte : « violette et dorée » donne du violet puis de l'or.
  const COLOR_WORDS = [
    { words: ['violet', 'violette', 'pourpre', 'mauve', 'lavande'], hex: '#8b5cf6' },
    { words: ['magenta', 'fuchsia'], hex: '#d946ef' },
    { words: ['rose', 'rosé', 'corail'], hex: '#ff6b9d' },
    { words: ['rouge', 'cramoisi', 'sang'], hex: '#ef4444' },
    { words: ['orange', 'mandarine', 'abricot'], hex: '#f97316' },
    { words: ['doré', 'doree', 'dorée', 'or', 'jaune', 'soleil', 'ambre', 'miel'], hex: '#ffd166' },
    { words: ['turquoise', 'cyan', 'lagon'], hex: '#22d3ee' },
    { words: ['bleu', 'azur', 'marine', 'indigo'], hex: '#3b82f6' },
    { words: ['vert', 'émeraude', 'emeraude', 'menthe', 'sauge'], hex: '#22c55e' },
    { words: ['rose bonbon', 'bonbon'], hex: '#ff8fab' },
    { words: ['blanc', 'neige', 'ivoire'], hex: '#f8fafc' },
    { words: ['argent', 'argenté', 'chrome', 'métal', 'metal'], hex: '#cbd5e1' },
    { words: ['brun', 'marron', 'terre', 'sable', 'beige', 'ocre'], hex: '#c08457' },
    { words: ['noir', 'sombre', 'nuit', 'ténèbres', 'tenebres'], hex: '#0b1020' },
  ];

  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.round(((n >> 16) & 255) * amount);
    const g = Math.round(((n >> 8) & 255) * amount);
    const b = Math.round((n & 255) * amount);
    return 'rgb(' + Math.min(255, r) + ',' + Math.min(255, g) + ',' + Math.min(255, b) + ')';
  }

  function hexToRgba(hex, alpha) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  function rgbToHex(r, g, b) {
    const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
  }

  // Mélange deux couleurs hexadécimales (0 = a, 1 = b)
  function mixHex(a, b, k) {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    return rgbToHex(
      ((pa >> 16) & 255) * (1 - k) + ((pb >> 16) & 255) * k,
      ((pa >> 8) & 255) * (1 - k) + ((pb >> 8) & 255) * k,
      (pa & 255) * (1 - k) + (pb & 255) * k
    );
  }

  // Construit une palette de 6 teintes à partir des couleurs citées dans le prompt
  function paletteFromPrompt(p) {
    const found = [];
    for (const entry of COLOR_WORDS) {
      for (const word of entry.words) {
        const at = p.indexOf(word);
        if (at === -1) continue;
        // ignore les sous-chaînes accidentelles (« or » dans « forêt », « portrait »…)
        const before = at > 0 ? p[at - 1] : ' ';
        const after = at + word.length < p.length ? p[at + word.length] : ' ';
        if (word.length <= 3 && /[a-zà-ÿ]/.test(before + after)) continue;
        if (!found.some((f) => f.hex === entry.hex)) found.push({ hex: entry.hex, at });
        break;
      }
    }
    if (!found.length) return null;
    found.sort((a, b) => a.at - b.at);
    const colors = found.map((f) => f.hex).slice(0, 3);
    const c0 = colors[0];
    const c1 = colors[1] || mixHex(c0, '#ffffff', 0.35);
    const c2 = colors[2] || mixHex(c0, '#ffffff', 0.6);
    return [
      shade(c0, 0.16), // fond profond
      shade(c1, 0.4), // plan intermédiaire
      mixHex(c0, '#000000', 0.25), // matière
      c0, // teinte principale
      c1, // seconde teinte
      mixHex(c2, '#ffffff', 0.55), // lumière
    ];
  }

  // Ordre de superposition : le décor d'abord, les personnages devant
  const OBJECT_ORDER = ['montagne', 'arbre', 'palmier', 'ville', 'chateau', 'maison', 'phare',
    'plage', 'fleurs', 'nuages', 'etoiles', 'soleil', 'lune', 'avion', 'oiseaux', 'montgolfiere',
    'bateau', 'poisson', 'dragon', 'ours', 'chien', 'lapin', 'chat', 'coeur'];

  function sortObjects(objects) {
    return (objects || []).slice().sort((a, b) => {
      const ia = OBJECT_ORDER.indexOf(a.id);
      const ib = OBJECT_ORDER.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }

  function analyzePrompt(prompt) {
    const p = String(prompt || '').toLowerCase();
    let score = 0;
    let chosen = null;
    for (const style of STYLES) {
      let s = 0;
      for (const kw of style.keywords) if (p.includes(kw)) s += kw.length > 4 ? 2 : 1;
      if (s > score) {
        score = s;
        chosen = style.id;
      }
    }
    // Mots de palette
    let palette = 'neon';
    if (/nuit|noir|sombre|dark|minuit/.test(p)) palette = 'nuit';
    if (/océan|mer|bleu|vague|eau/.test(p)) palette = 'ocean';
    if (/forêt|vert|arbre|nature/.test(p)) palette = 'foret';
    if (/coucher|orange|chaud|crépuscule/.test(p)) palette = 'coucher';
    if (/glace|froid|hiver|neige|blanc/.test(p)) palette = 'glace';
    if (/or|doré|jaune|soleil/.test(p)) palette = 'or';
    if (/pastel|rose|doux/.test(p)) palette = 'pastel';
    if (/aurore|boreale|polaire/.test(p)) palette = 'aurore';
    if (/bonbon|fraise|rose vif/.test(p)) palette = 'bonbon';
    if (/désert|désert|sable|terre|brun/.test(p)) palette = 'terre';
    if (/pixel|retro|arcade/.test(p)) palette = 'pixel';
    if (chosen === 'neon') palette = 'neon';
    if (chosen === 'ocean') palette = 'ocean';
    if (chosen === 'foret') palette = 'foret';
    if (chosen === 'aurore') palette = 'aurore';
    if (chosen === 'pixel') palette = 'pixel';
    if (chosen === 'desert') palette = 'terre';
    if (chosen === 'portrait') palette = 'bonbon';
    if (chosen === 'cristal') palette = 'glace';
    if (chosen === 'marbre') palette = 'nuit';
    let style = chosen || 'nebuleuse';
    // Certains objets imposent naturellement un décor
    const p2 = String(prompt || '').toLowerCase();
    if (!chosen) {
      if (/chat|chien|ours|lapin|dragon|coeur|cœur/.test(p2)) style = 'studio';
      else if (/montagne|arbre|forêt|foret/.test(p2)) style = 'foret';
      else if (/lune|étoile|etoile|soleil|nuage|ciel/.test(p2)) style = 'nebuleuse';
      else if (/plage|mer|océan|ocean|bateau|vague/.test(p2)) style = 'ocean';
    }
    // Les couleurs explicites du prompt primer sur la palette par défaut
    const promptPalette = paletteFromPrompt(p);
    const finalPalette = promptPalette || PALETTES[palette] || PALETTES.neon;
    // Objets explicitement demandés (chat, montagne, lune…)
    const objects = sortObjects(window.SnapGenObjects ? window.SnapGenObjects.detect(p) : []);
    return {
      style,
      palette: finalPalette,
      paletteName: promptPalette ? 'prompt' : palette,
      objects,
      objectLabels: window.SnapGenObjects ? window.SnapGenObjects.labels(objects) : [],
      // Composition lisible : « Chat sur Montagnes », « Château derrière Arbres »
      relations: window.SnapGenObjects ? window.SnapGenObjects.relations(p) : [],
      prompt: String(prompt || ''),
      seed: hashString(p + '|' + style),
    };
  }

  // ==================================================================
  // 3. Moteurs de rendu par style
  // ==================================================================
  // Chaque moteur reçoit (ctx, w, h, t, ctxData) et dessine la scène.
  // t = phase 0..1 pour l'animation ; seed et palette dans ctxData.

  function lerpColor(a, b, t) {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bch = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return 'rgb(' + r + ',' + g + ',' + bch + ')';
  }

  function gradientFor(ctx, w, h, palette, angle) {
    const rad = ((angle || 90) * Math.PI) / 180;
    const cx = w / 2;
    const cy = h / 2;
    const len = Math.hypot(w, h) / 2;
    const dx = Math.cos(rad) * len;
    const dy = Math.sin(rad) * len;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (let i = 0; i < palette.length; i++) g.addColorStop(i / (palette.length - 1), palette[i]);
    return g;
  }

  // Tampon basse résolution réutilisable : les styles « pixel par pixel » calculent
  // un petit buffer (≈ 8 000 px) puis l'agrandissent avec lissage → 30 ips garantis.
  function fieldBuffer(scene, w, h, maxPixels) {
    const ratio = Math.sqrt(maxPixels / (w * h));
    const bw = Math.max(24, Math.round(w * Math.min(1, ratio)));
    const bh = Math.max(24, Math.round(h * Math.min(1, ratio)));
    if (!scene.buf) scene.buf = document.createElement('canvas');
    const canvas = scene.buf;
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const bctx = canvas.getContext('2d', { willReadFrequently: true });
    return { canvas, ctx: bctx, w: bw, h: bh };
  }

  function blitBuffer(ctx, buf, w, h) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(buf.canvas, 0, 0, w, h);
  }

  const ENGINES = {};

  // ---- Nébuleuse : nuages de bruit + étoiles ----
  ENGINES.nebuleuse = {
    draw(ctx, w, h, t, d) {
      const buf = fieldBuffer(d, w, h, 22000);
      const bw = buf.w;
      const bh = buf.h;
      const img = buf.ctx.createImageData(bw, bh);
      const data = img.data;
      const n1 = d.noise;
      const n2 = d.noise2;
      const step = 1;
      for (let y = 0; y < bh; y += step) {
        for (let x = 0; x < bw; x += step) {
          const u = (x / bw) * 3;
          const v = (y / bh) * 3;
          const drift = t * TAU;
          const cloud = fbm(n1, u * 1.6 + Math.cos(drift) * 0.25, v * 1.6 + Math.sin(drift) * 0.25, 5);
          const veil = fbm(n2, u * 4.2 - Math.sin(drift * 0.7) * 0.4, v * 4.2 + Math.cos(drift * 0.7) * 0.4, 3);
          // contraste : la majeure partie reste noire, seuls les filaments brillent
          let k = Math.pow(cloud, 2.6) * 1.25 + veil * 0.12;
          k = clamp((k - 0.16) / 0.84, 0, 1);
          // Couleur : interpolation multi-palette
          const seg = Math.min(d.palette.length - 2, Math.floor(k * (d.palette.length - 1)));
          const local = k * (d.palette.length - 1) - seg;
          const ca = d.palette[seg];
          const cb = d.palette[seg + 1];
          const cr = parseInt(ca.slice(1), 16);
          const cc = parseInt(cb.slice(1), 16);
          let r = ((cr >> 16) & 255) * (1 - local) + ((cc >> 16) & 255) * local;
          let g = ((cr >> 8) & 255) * (1 - local) + ((cc >> 8) & 255) * local;
          let b = (cr & 255) * (1 - local) + (cc & 255) * local;
          // fondu vers le noir intersidéral
          const base = d.palette[0] === '#02111e' ? 0.28 : 0.34;
          r = Math.round(r * (1 - base) + 6 * base);
          g = Math.round(g * (1 - base) + 7 * base);
          b = Math.round(b * (1 - base) + 14 * base);
          const i = (y * bw + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
      buf.ctx.putImageData(img, 0, 0);
      blitBuffer(ctx, buf, w, h);
      // étoiles
      const rand = d.rand;
      const count = Math.round((w * h) / 5200);
      for (let i = 0; i < count; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = rand() * 1.5 + 0.3;
        const twinkle = 0.5 + 0.5 * Math.sin(t * TAU * 3 + i);
        ctx.globalAlpha = twinkle;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };

  // ---- Océan / vagues ----
  ENGINES.ocean = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, d.palette, 90);
      ctx.fillRect(0, 0, w, h);
      // ciel + soleil
      const sunX = w * d.vars.sunX;
      const sunY = h * (0.22 + d.vars.sunY * 0.6) + Math.sin(t * TAU) * h * 0.01;
      const sg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, w * (0.1 + d.vars.sunR));
      const sunCore = d.palette[5];
      const sunHalo = d.palette[4];
      sg.addColorStop(0, sunCore);
      sg.addColorStop(0.18, sunCore);
      sg.addColorStop(0.42, hexToRgba(sunHalo, 0.42));
      sg.addColorStop(1, hexToRgba(sunHalo, 0));
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
      // mer
      const horizon = h * 0.58;
      for (let layer = 0; layer < 5; layer++) {
        const depth = layer / 4;
        const baseY = horizon + depth * (h - horizon);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 6) {
          const wave = Math.sin(x / (55 - depth * 30) + t * TAU * (1.4 - depth) + layer * 1.7) * (7 + depth * 16);
          const wave2 = Math.sin(x / (22 + depth * 20) - t * TAU * 2 + layer) * (2 + depth * 5);
          ctx.lineTo(x, baseY + wave + wave2);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = lerpColor(d.palette[1], d.palette[Math.min(d.palette.length - 1, 3 + layer)], 0.2 + depth * 0.55);
        ctx.globalAlpha = 0.55 + depth * 0.15;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // reflets
      ctx.globalAlpha = 0.28;
      for (let i = 0; i < 22; i++) {
        const y = horizon + ((i * 37 + t * 90) % (h - horizon));
        const len = 18 + Math.sin(i + t * TAU * 2) * 14;
        ctx.fillStyle = d.palette[5];
        ctx.fillRect(sunX - len / 2, y, len, 2);
      }
      ctx.globalAlpha = 1;
    },
  };

  // ---- Forêt ----
  ENGINES.foret = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, d.palette, 100);
      ctx.fillRect(0, 0, w, h);
      // sol
      const ground = ctx.createLinearGradient(0, h * 0.74, 0, h);
      ground.addColorStop(0, d.palette[1]);
      ground.addColorStop(1, d.palette[0]);
      ctx.fillStyle = ground;
      ctx.fillRect(0, h * 0.74, w, h * 0.26);
      // halos de lumière
      for (let i = 0; i < 4; i++) {
        const x = w * (0.15 + i * 0.24) + Math.sin(t * TAU + i) * w * 0.02;
        const g = ctx.createRadialGradient(x, h * 0.1, 0, x, h * 0.1, w * 0.35);
        g.addColorStop(0, 'rgba(200,255,180,0.14)');
        g.addColorStop(1, 'rgba(200,255,180,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const rand = d.rand;
      // arbres de l'arrière vers l'avant
      for (let layer = 0; layer < 4; layer++) {
        const depth = layer / 3;
        const baseY = h * (0.62 + depth * 0.3);
        const count = 7 - layer;
        for (let i = 0; i < count; i++) {
          const x = ((i + 0.5) / count) * w + (rand() - 0.5) * w * 0.08;
          const hh = h * (0.28 + rand() * 0.26) * (0.8 + depth * 0.5);
          const trunkW = 4 + depth * 12;
          const sway = Math.sin(t * TAU * 0.6 + i + layer) * (2 + depth * 4);
          ctx.fillStyle = lerpColor(d.palette[0], d.palette[2], 0.3 + depth * 0.5);
          ctx.save();
          ctx.globalAlpha = 0.94;
          // tronc
          ctx.fillStyle = lerpColor(d.palette[0], d.palette[2], 0.5);
          ctx.fillRect(x - trunkW / 2 + sway, baseY - hh * 0.5, trunkW, hh * 0.52);
          // conifère : silhouette en dents de scie (un seul chemin continu)
          const fw = w * 0.085 + depth * w * 0.07;
          const tiers = 4;
          ctx.beginPath();
          ctx.moveTo(x + sway, baseY - hh);
          for (let k = 1; k <= tiers; k++) {
            const ty = baseY - hh + (hh * 0.92 * k) / tiers;
            const half = (fw * k) / tiers;
            ctx.lineTo(x + sway + half * 0.55, ty);
            ctx.lineTo(x + sway + half, ty + hh * 0.02);
            ctx.lineTo(x + sway + half * 0.5, ty + hh * 0.02);
            if (k < tiers) ctx.lineTo(x + sway + half * 0.85, ty + hh * 0.03);
          }
          ctx.lineTo(x + sway + fw, baseY + hh * 0.01);
          ctx.lineTo(x + sway - fw, baseY + hh * 0.01);
          for (let k = tiers; k >= 1; k--) {
            const ty = baseY - hh + (hh * 0.92 * k) / tiers;
            const half = (fw * k) / tiers;
            if (k < tiers) ctx.lineTo(x + sway - half * 0.85, ty + hh * 0.03);
            ctx.lineTo(x + sway - half * 0.5, ty + hh * 0.02);
            ctx.lineTo(x + sway - half, ty + hh * 0.02);
            ctx.lineTo(x + sway - half * 0.55, ty);
          }
          ctx.closePath();
          const treeGrad = ctx.createLinearGradient(x - fw + sway, baseY - hh, x + fw + sway, baseY);
          treeGrad.addColorStop(0, d.palette[3]);
          treeGrad.addColorStop(1, d.palette[2]);
          ctx.fillStyle = treeGrad;
          ctx.fill();
          // léger liseré de lumière sur le flanc gauche
          ctx.strokeStyle = 'rgba(255,255,255,0.09)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
        // brume entre les plans : dégradé vertical, pas de bande nette
        const fog = ctx.createLinearGradient(0, baseY - h * 0.16, 0, baseY + h * 0.12);
        fog.addColorStop(0, 'rgba(190,225,195,0)');
        fog.addColorStop(0.5, 'rgba(190,225,195,' + (0.1 + depth * 0.05) + ')');
        fog.addColorStop(1, 'rgba(190,225,195,0)');
        ctx.fillStyle = fog;
        ctx.fillRect(0, baseY - h * 0.16, w, h * 0.28);
      }
    },
  };

  // ---- Ville néon ----
  ENGINES.neon = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, [d.palette[0], d.palette[1], d.palette[2]], 90);
      ctx.fillRect(0, 0, w, h);
      const rand = d.rand;
      // soleil synthwave
      const cx = w * 0.5;
      const cy = h * 0.46;
      const r = Math.min(w, h) * 0.22;
      const sg = ctx.createLinearGradient(0, cy - r, 0, cy + r);
      sg.addColorStop(0, d.palette[5]);
      sg.addColorStop(0.55, d.palette[4]);
      sg.addColorStop(1, d.palette[3]);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.clip();
      ctx.fillStyle = sg;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      // bandes horizontales du soleil
      ctx.fillStyle = 'rgba(10,11,30,0.85)';
      for (let i = 0; i < 7; i++) {
        const y = cy + r * 0.1 + i * r * 0.14;
        ctx.fillRect(cx - r, y, r * 2, r * 0.06 + i * 0.6);
      }
      ctx.restore();
      // grille sol
      ctx.strokeStyle = 'rgba(76,201,240,0.55)';
      ctx.lineWidth = Math.max(1, w / 600);
      const horizon = h * 0.66;
      const vpX = w / 2;
      for (let i = -10; i <= 10; i++) {
        ctx.beginPath();
        ctx.moveTo(vpX + i * w * 0.02, horizon);
        ctx.lineTo(vpX + i * w * 0.22, h);
        ctx.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const p = i / 12;
        const y = horizon + Math.pow(p, 2.2) * (h - horizon);
        ctx.globalAlpha = 0.25 + p * 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // immeubles
      const buildings = 12;
      for (let i = 0; i < buildings; i++) {
        const bw = w / buildings + (rand() - 0.5) * w * 0.02;
        const bx = (i / buildings) * w;
        const bh = h * (0.12 + rand() * 0.36);
        const by = horizon - bh;
        ctx.fillStyle = '#0a0b1e';
        ctx.fillRect(bx, by, bw - 2, bh + 2);
        // fenêtres allumées
        const cols = Math.max(2, Math.floor(bw / (w * 0.018)));
        const rows = Math.max(3, Math.floor(bh / (h * 0.035)));
        for (let c = 0; c < cols; c++) {
          for (let rw = 0; rw < rows; rw++) {
            if (rand() < 0.45) continue;
            const flicker = Math.sin(t * TAU * 2 + c * 3.1 + rw * 1.7 + i) > -0.6;
            if (!flicker) continue;
            ctx.fillStyle = rand() < 0.3 ? '#f72585' : '#4cc9f0';
            ctx.globalAlpha = 0.55 + rand() * 0.45;
            ctx.fillRect(
              bx + 3 + (c / cols) * (bw - 6),
              by + 4 + (rw / rows) * (bh - 8),
              Math.max(1.5, (bw / cols) * 0.34),
              Math.max(1.5, (bh / rows) * 0.34)
            );
          }
        }
        ctx.globalAlpha = 1;
      }
      // reflet sur le sol
      const rg = ctx.createLinearGradient(0, horizon, 0, h);
      rg.addColorStop(0, 'rgba(247,37,133,0.22)');
      rg.addColorStop(1, 'rgba(247,37,133,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, horizon, w, h - horizon);
    },
  };

  // ---- Portrait abstrait ----
  ENGINES.portrait = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, [d.palette[1], d.palette[2], d.palette[0]], 120);
      ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5;
      const cy = h * 0.52 + Math.sin(t * TAU) * h * 0.006;
      const headR = Math.min(w, h) * 0.27;
      // halo
      const halo = ctx.createRadialGradient(cx, cy, headR * 0.7, cx, cy, headR * 2.1);
      halo.addColorStop(0, 'rgba(255,180,220,0.25)');
      halo.addColorStop(1, 'rgba(255,180,220,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      // épaules
      ctx.fillStyle = d.palette[2];
      ctx.beginPath();
      ctx.ellipse(cx, cy + headR * 2.1, headR * 1.9, headR * 1.15, 0, Math.PI, TAU);
      ctx.fill();
      // visage
      const fg = ctx.createLinearGradient(cx - headR, cy - headR, cx + headR, cy + headR);
      fg.addColorStop(0, '#ffe0c8');
      fg.addColorStop(0.5, '#f7c3a8');
      fg.addColorStop(1, '#d99c87');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, headR * 0.86, headR * 1.05, 0, 0, TAU);
      ctx.fill();
      // cheveux
      ctx.fillStyle = d.palette[0];
      ctx.beginPath();
      ctx.ellipse(cx, cy - headR * 0.62, headR * 0.98, headR * 0.72, 0, Math.PI, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx - headR * 0.88, cy - headR * 0.1, headR * 0.26, headR * 0.62, 0.2, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + headR * 0.88, cy - headR * 0.1, headR * 0.26, headR * 0.62, -0.2, 0, TAU);
      ctx.fill();
      // yeux
      const blink = Math.sin(t * TAU * 2) > 0.94 ? 0.12 : 1;
      for (const s of [-1, 1]) {
        const ex = cx + s * headR * 0.34;
        const ey = cy - headR * 0.08;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.ellipse(ex, ey, headR * 0.17, headR * 0.11 * blink, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = d.palette[3];
        ctx.beginPath();
        ctx.arc(ex, ey, headR * 0.075 * blink, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#101018';
        ctx.beginPath();
        ctx.arc(ex, ey, headR * 0.034 * blink, 0, TAU);
        ctx.fill();
      }
      // sourcils
      ctx.strokeStyle = d.palette[0];
      ctx.lineWidth = Math.max(2, headR * 0.045);
      ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * headR * 0.5, cy - headR * 0.26);
        ctx.quadraticCurveTo(cx + s * headR * 0.34, cy - headR * 0.34, cx + s * headR * 0.18, cy - headR * 0.27);
        ctx.stroke();
      }
      // nez + bouche
      ctx.strokeStyle = 'rgba(160,110,95,0.6)';
      ctx.lineWidth = Math.max(1.5, headR * 0.028);
      ctx.beginPath();
      ctx.moveTo(cx, cy + headR * 0.1);
      ctx.quadraticCurveTo(cx + headR * 0.06, cy + headR * 0.26, cx - headR * 0.02, cy + headR * 0.3);
      ctx.stroke();
      ctx.fillStyle = d.palette[4];
      ctx.beginPath();
      ctx.ellipse(cx, cy + headR * 0.5, headR * 0.19, headR * 0.1, 0, 0, TAU);
      ctx.fill();
      // joues
      for (const s of [-1, 1]) {
        const g = ctx.createRadialGradient(cx + s * headR * 0.55, cy + headR * 0.28, 0, cx + s * headR * 0.55, cy + headR * 0.28, headR * 0.26);
        g.addColorStop(0, 'rgba(255,120,150,0.3)');
        g.addColorStop(1, 'rgba(255,120,150,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    },
  };

  // ---- Pixel art ----
  ENGINES.pixel = {
    draw(ctx, w, h, t, d) {
      const cols = 32;
      const rows = 32;
      const cw = w / cols;
      const ch = h / rows;
      ctx.fillStyle = d.palette[0];
      ctx.fillRect(0, 0, w, h);
      const n = d.noise;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = fbm(n, (x / cols) * 2.4 + t * 0.6, (y / rows) * 2.4, 3);
          const index = Math.min(d.palette.length - 1, Math.floor(v * d.palette.length * 1.25));
          ctx.fillStyle = d.palette[index];
          ctx.fillRect(Math.floor(x * cw), Math.floor(y * ch), Math.ceil(cw), Math.ceil(ch));
        }
      }
      // « héros » pixel central
      const hx = Math.floor(cols / 2);
      const hy = Math.floor(rows / 2);
      const bob = Math.sin(t * TAU * 2) > 0 ? 0 : 1;
      ctx.fillStyle = '#ffe66d';
      ctx.fillRect((hx - 2) * cw, (hy - 3 + bob) * ch, 5 * cw, 4 * ch);
      ctx.fillStyle = '#0a0b1e';
      ctx.fillRect((hx - 1) * cw, (hy - 2 + bob) * ch, cw, ch);
      ctx.fillRect((hx + 1) * cw, (hy - 2 + bob) * ch, cw, ch);
      ctx.fillStyle = '#ff5ea8';
      ctx.fillRect((hx - 1) * cw, (hy + 1 + bob) * ch, 3 * cw, ch);
    },
  };

  // ---- Aquarelle ----
  ENGINES.aquarelle = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = '#fbf7f2';
      ctx.fillRect(0, 0, w, h);
      const rand = d.rand;
      const blobs = 16;
      for (let i = 0; i < blobs; i++) {
        const x = (rand() * 0.9 + 0.05) * w;
        const y = (rand() * 0.9 + 0.05) * h;
        const baseR = (0.1 + rand() * 0.25) * Math.min(w, h);
        const rot = rand() * TAU + t * 0.2;
        for (let layer = 0; layer < 3; layer++) {
          const r = baseR * (1 - layer * 0.2);
          const alpha = 0.1 + layer * 0.045;
          ctx.globalAlpha = alpha;
          ctx.fillStyle = d.palette[1 + ((i + layer) % (d.palette.length - 1))];
          ctx.beginPath();
          for (let a = 0; a <= 24; a++) {
            const ang = (a / 24) * TAU;
            const wobble = 1 + Math.sin(ang * 3 + i + layer) * 0.18 + Math.cos(ang * 5 - i) * 0.1;
            const px = x + Math.cos(ang + rot) * r * wobble;
            const py = y + Math.sin(ang + rot) * r * wobble * 0.82;
            if (a === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      // taches de pigment
      for (let i = 0; i < 260; i++) {
        ctx.globalAlpha = 0.04 + rand() * 0.06;
        ctx.fillStyle = d.palette[2 + Math.floor(rand() * (d.palette.length - 2))];
        const x = rand() * w;
        const y = rand() * h;
        const r = 1 + rand() * 7;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // grain de papier
      const paper = ctx.getImageData(0, 0, w, h);
      const pd = paper.data;
      const pr = mulberry32(d.layoutSeed ^ 0x1234);
      for (let i = 0; i < pd.length; i += 4) {
        const n = (pr() - 0.5) * 16;
        pd[i] = clamp(pd[i] + n, 0, 255);
        pd[i + 1] = clamp(pd[i + 1] + n, 0, 255);
        pd[i + 2] = clamp(pd[i + 2] + n, 0, 255);
      }
      ctx.putImageData(paper, 0, 0);
    },
  };

  // ---- Cristal / prisme ----
  ENGINES.cristal = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, [d.palette[0], d.palette[1], d.palette[2]], 130);
      ctx.fillRect(0, 0, w, h);
      const rand = d.rand;
      const cx = w / 2;
      const cy = h / 2;
      const n = 12;
      for (let layer = 5; layer >= 0; layer--) {
        const scale = 0.5 + layer * 0.12;
        const rot = t * TAU * 0.05 + (rand() - 0.5) * 0.2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * TAU;
          const a1 = ((i + 1) / n) * TAU;
          const r = Math.min(w, h) * scale * (0.8 + rand() * 0.35);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a0) * r, Math.sin(a0) * r * 0.95);
          ctx.lineTo(Math.cos((a0 + a1) / 2) * r * 0.82, Math.sin((a0 + a1) / 2) * r * 0.82);
          ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r * 0.95);
          ctx.closePath();
          ctx.globalAlpha = 0.1 + rand() * 0.28;
          ctx.fillStyle = d.palette[(i + layer) % d.palette.length];
          ctx.fill();
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(0.6, w * 0.0012);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      // éclat central
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * 0.55);
      g.addColorStop(0, 'rgba(255,255,255,0.5)');
      g.addColorStop(0.3, 'rgba(200,240,255,0.12)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
  };

  // ---- Ville diurne ----
  ENGINES.ville = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, [d.palette[3], d.palette[4], d.palette[5]], 90);
      ctx.fillRect(0, 0, w, h);
      const rand = d.rand;
      // nuages mous
      const n = d.noise;
      for (let i = 0; i < 7; i++) {
        const x = ((i / 7 + t * 0.02) % 1.1) * w;
        const y = h * (0.08 + rand() * 0.22);
        const rw = w * (0.08 + rand() * 0.1);
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = '#ffffff';
        for (let k = 0; k < 5; k++) {
          ctx.beginPath();
          ctx.arc(x + (k - 2) * rw * 0.42, y + Math.sin(k * 2 + i) * rw * 0.12, rw * (0.42 + (k % 3) * 0.12), 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      void n;
      // skyline en 3 plans
      for (let layer = 0; layer < 3; layer++) {
        const depth = layer / 2;
        const baseY = h * (0.72 + depth * 0.1);
        const count = 10 + layer * 4;
        for (let i = 0; i < count; i++) {
          const bw = (w / count) * (0.6 + rand() * 0.8);
          const bx = (i / count) * w + (rand() - 0.5) * w * 0.02;
          const bh = h * (0.14 + rand() * 0.3) * (0.7 + depth * 0.6);
          ctx.fillStyle = lerpColor(d.palette[1], d.palette[2], 0.15 + depth * 0.55);
          ctx.fillRect(bx, baseY - bh, bw, bh);
          // fenêtres
          if (rand() < 0.7) {
            const cols = Math.max(2, Math.floor(bw / (w * 0.016)));
            const rows = Math.max(2, Math.floor(bh / (h * 0.03)));
            for (let c = 0; c < cols; c++) {
              for (let r = 0; r < rows; r++) {
                if (rand() < 0.55) continue;
                ctx.fillStyle = rand() < 0.25 ? '#ffe6a7' : 'rgba(255,255,255,0.35)';
                ctx.fillRect(bx + 3 + (c / cols) * (bw - 6), baseY - bh + 4 + (r / rows) * (bh - 8), Math.max(1, bw / cols * 0.3), Math.max(1, bh / rows * 0.3));
              }
            }
          }
        }
      }
      // sol / rue
      ctx.fillStyle = d.palette[0];
      ctx.fillRect(0, h * 0.88, w, h * 0.12);
      ctx.fillStyle = 'rgba(255,230,167,0.35)';
      for (let i = 0; i < 10; i++) ctx.fillRect((i / 10) * w + w * 0.02, h * 0.94, w * 0.05, h * 0.012);
    },
  };

  // ---- Désert ----
  ENGINES.desert = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, [d.palette[0], d.palette[2], d.palette[4]], 90);
      ctx.fillRect(0, 0, w, h);
      // soleil
      const sx = w * 0.72;
      const sy = h * 0.28;
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, w * 0.2);
      sg.addColorStop(0, d.palette[5]);
      sg.addColorStop(0.4, hexToRgba(d.palette[4], 0.75));
      sg.addColorStop(1, hexToRgba(d.palette[4], 0));
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
      // dunes
      for (let layer = 0; layer < 5; layer++) {
        const depth = layer / 4;
        const baseY = h * (0.55 + depth * 0.36);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 4) {
          const dune = Math.sin(x / (w * (0.25 - depth * 0.04)) + layer * 2.1 + t * 0.4 * (0.4 + depth)) * h * (0.04 + depth * 0.05);
          ctx.lineTo(x, baseY + dune);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = lerpColor(d.palette[2], d.palette[5], 0.1 + depth * 0.75);
        ctx.fill();
        // crête claire
        ctx.strokeStyle = 'rgba(255,240,200,' + (0.08 + depth * 0.14) + ')';
        ctx.lineWidth = 2 + depth * 3;
        ctx.stroke();
      }
    },
  };

  // ---- Aurore boréale ----
  ENGINES.aurore = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = gradientFor(ctx, w, h, [d.palette[0], d.palette[1], '#02030a'], 90);
      ctx.fillRect(0, 0, w, h);
      const rand = d.rand;
      // étoiles
      for (let i = 0; i < Math.round((w * h) / 4200); i++) {
        ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(t * TAU * 2 + i));
        ctx.fillStyle = '#e8f0ff';
        ctx.fillRect(rand() * w, rand() * h * 0.7, 1.4, 1.4);
      }
      ctx.globalAlpha = 1;
      // rubans
      const ribbons = 6;
      for (let r = 0; r < ribbons; r++) {
        const baseY = h * (0.12 + r * 0.055);
        const amp = h * (0.06 + rand() * 0.06);
        const phase = r * 1.3 + t * TAU * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        for (let x = 0; x <= w; x += 8) {
          const y = baseY + Math.sin(x / (w * 0.18) + phase) * amp + Math.cos(x / (w * 0.07) - phase) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        for (let x = w; x >= 0; x -= 8) {
          const y = baseY + h * 0.11 + Math.sin(x / (w * 0.18) + phase + 0.6) * amp + Math.cos(x / (w * 0.07) - phase + 0.4) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createLinearGradient(0, baseY - amp, 0, baseY + h * 0.13);
        g.addColorStop(0, hexToRgba(d.palette[4], 0));
        g.addColorStop(0.35, hexToRgba(d.palette[4], 0.42));
        g.addColorStop(0.7, hexToRgba(d.palette[3], 0.3));
        g.addColorStop(1, hexToRgba(d.palette[5], 0));
        ctx.fillStyle = g;
        ctx.fill();
      }
      // montagnes
      for (let layer = 0; layer < 2; layer++) {
        const baseY = h * (0.78 + layer * 0.08);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 6) {
          const y = baseY - Math.abs(Math.sin(x / (w * (0.09 + layer * 0.04)) + layer)) * h * (0.16 - layer * 0.05);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = layer === 0 ? '#0a1020' : '#050810';
        ctx.fill();
      }
    },
  };

  // ---- Marbre / fluide ----
  ENGINES.marbre = {
    draw(ctx, w, h, t, d) {
      const buf = fieldBuffer(d, w, h, 30000);
      const bw = buf.w;
      const bh = buf.h;
      const n = d.noise;
      const img = buf.ctx.createImageData(bw, bh);
      const data = img.data;
      // marbre clair : blanc cassé + veines gris-bleu (teinte de la palette)
      const vein = d.palette[3] || '#7d8496';
      const vc = parseInt(vein.slice(1), 16);
      const vr = (vc >> 16) & 255;
      const vg = (vc >> 8) & 255;
      const vb = vc & 255;
      const step = 1;
      for (let y = 0; y < bh; y += step) {
        for (let x = 0; x < bw; x += step) {
          const u = x / bw;
          const v = y / bh;
          const warp = fbm(n, u * 3 + t * 0.22, v * 3 - t * 0.16, 4);
          const turbulence = fbm(n, u * 8 + warp * 2, v * 8 - warp * 2, 3);
          const veins =
            Math.abs(Math.sin((u * 3.2 + v * 2.1 + warp * 3.4 + turbulence * 0.9 + t * TAU * 0.1) * Math.PI)) *
            0.72 +
            Math.abs(Math.sin((u * 7.5 - v * 4.2 + warp * 5.2 + t * TAU * 0.14) * Math.PI)) * 0.28;
          // k = 1 → veine sombre, k = 0 → marbre clair
          const k = Math.pow(1 - veins, 1.7) * 0.55;
          const shade = 0.88 + turbulence * 0.12;
          const r = Math.round((252 * shade) * (1 - k) + vr * k);
          const g = Math.round((251 * shade) * (1 - k) + vg * k);
          const b = Math.round((247 * shade) * (1 - k) + vb * k);
          const i = (y * bw + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
      buf.ctx.putImageData(img, 0, 0);
      blitBuffer(ctx, buf, w, h);
    },
  };

  // ---- Abstrait coloré ----
  ENGINES.couleur = {
    draw(ctx, w, h, t, d) {
      ctx.fillStyle = '#0b0a12';
      ctx.fillRect(0, 0, w, h);
      const rand = d.rand;
      ctx.globalCompositeOperation = 'lighter';
      // rubans épais qui tournent autour du centre
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.46;
      for (let i = 0; i < 9; i++) {
        const phase = t * TAU + (i / 9) * TAU;
        const col = d.palette[(i + 2) % d.palette.length];
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = Math.min(w, h) * (0.035 + (i % 3) * 0.014);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let a = 0; a <= TAU + 0.01; a += 0.12) {
          const rr = R * (0.45 + 0.4 * Math.sin(a * 2 + phase * 0.8) + 0.15 * Math.cos(a * 3 - phase));
          const px = cx + Math.cos(a + phase * 0.3) * rr;
          const py = cy + Math.sin(a + phase * 0.3) * rr * 0.92;
          if (a === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      // disques pleins pour la matière
      for (let i = 0; i < 10; i++) {
        const phase = t * TAU * 0.7 + i * 0.9;
        const x = cx + Math.cos(phase + i) * R * 0.55;
        const y = cy + Math.sin(phase * 0.8 + i * 1.4) * R * 0.5;
        ctx.globalAlpha = 0.34;
        ctx.fillStyle = d.palette[(i + 1) % d.palette.length];
        ctx.beginPath();
        ctx.arc(x, y, Math.min(w, h) * (0.05 + (i % 4) * 0.022), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      void rand;
    },
  };

  // ---- Fond de studio : dégradé doux, parfait derrière un sujet ----
  ENGINES.studio = {
    draw(ctx, w, h, t, d) {
      const p = d.palette;
      const g = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, Math.max(w, h) * 0.78);
      g.addColorStop(0, p[3]);
      g.addColorStop(0.45, mixHex(p[3], p[1], 0.55));
      g.addColorStop(1, p[0]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // halo lumineux derrière le sujet
      const halo = ctx.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, Math.min(w, h) * 0.34);
      halo.addColorStop(0, 'rgba(255,255,255,0.26)');
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      // sol
      const ground = ctx.createLinearGradient(0, h * 0.7, 0, h);
      ground.addColorStop(0, 'rgba(0,0,0,0)');
      ground.addColorStop(1, 'rgba(0,0,0,0.42)');
      ctx.fillStyle = ground;
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
      // fines particules flottantes
      const rand = mulberry32(d.layoutSeed ^ 0x7c);
      for (let i = 0; i < 26; i++) {
        const x = rand() * w;
        const y = (rand() * h + t * h * 0.06) % h;
        const r = 0.8 + rand() * 1.8;
        ctx.globalAlpha = 0.16 + rand() * 0.3;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };

  // ==================================================================
  // 4. Orchestration d'un rendu
  // ==================================================================
  // ------------------------------------------------------------------
  // Réglages manuels depuis l'interface : style, palette et graine
  // ------------------------------------------------------------------
  function applyOverrides(scene, options) {
    if (options.style && ENGINES[options.style]) {
      scene.info.style = options.style;
      scene.style = options.style;
    }
    if (options.palette && PALETTES[options.palette]) {
      scene.palette = PALETTES[options.palette];
      scene.paletteName = options.palette;
      scene.info.palette = scene.palette;
      scene.info.paletteName = options.palette;
    }
    if (options.seed != null) {
      const seed = Number(options.seed) >>> 0;
      scene.begin(seed);
      scene.layoutSeed = seed;
    }
    return scene;
  }

  function createScene(prompt, seedOffset) {
    const info = analyzePrompt(prompt);
    const seed = (info.seed + (seedOffset || 0)) >>> 0;
    const rand = mulberry32(seed);
    // « vars » : paramètres de composition tirés une seule fois par scène
    const vr = mulberry32((seed ^ 0x9e3779b9) >>> 0);
    const vars = {
      sunX: 0.18 + vr() * 0.64,
      sunY: 0.16 + vr() * 0.22,
      sunR: 0.09 + vr() * 0.08,
      density: 0.7 + vr() * 0.6,
      angle: vr() * TAU,
      tilt: -0.12 + vr() * 0.24,
    };
    return {
      info,
      style: info.style,
      palette: info.palette,
      paletteName: info.paletteName,
      vars,
      layoutSeed: (seed ^ 0x5bf03635) >>> 0,
      rand,
      noise: makeNoise(rand),
      noise2: makeNoise(rand),
      begin(seed2) {
        const r = mulberry32(seed2 >>> 0);
        this.rand = r;
        this.noise = makeNoise(r);
        this.noise2 = makeNoise(r);
      },
    };
  }

  function renderFrame(ctx, w, h, scene, t) {
    const engine = ENGINES[scene.info.style] || ENGINES.nebuleuse;
    // Même graine à chaque image → étoiles, immeubles et arbres restent en place
    // et seuls les mouvements liés à « t » animent la scène.
    scene.rand = mulberry32(scene.layoutSeed);

    // 1. décor
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    engine.draw(ctx, w, h, t, scene);
    ctx.restore();

    // 2. objets nommés dans le prompt, dessinés au premier plan
    const objects = (scene.info && scene.info.objects) || [];
    if (objects.length && window.SnapGenObjects) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      window.SnapGenObjects.drawAll(ctx, w, h, t, objects, scene);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------
  // Génération d'une image (renvoie un canvas prêt à l'emploi)
  // ------------------------------------------------------------------
  function generateImage(prompt, options = {}) {
    const w = Math.round(options.width || 768);
    const h = Math.round(options.height || 1024);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const scene = applyOverrides(createScene(prompt, options.seedOffset || 0), options);
    renderFrame(ctx, w, h, scene, options.time || 0);
    // grain léger pour éviter les aplats trop lisses
    if (options.grain !== false) {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const rnd = mulberry32((options.seedOffset || 0) + 7);
      for (let i = 0; i < d.length; i += 4) {
        const n = (rnd() - 0.5) * 10;
        d[i] = clamp(d[i] + n, 0, 255);
        d[i + 1] = clamp(d[i + 1] + n, 0, 255);
        d[i + 2] = clamp(d[i + 2] + n, 0, 255);
      }
      ctx.putImageData(img, 0, 0);
    }
    return { canvas, info: scene.info };
  }

  // ------------------------------------------------------------------
  // Animation : renvoie les images RGBA pour GIF ou WebM
  // ------------------------------------------------------------------
  function renderAnimation(prompt, options = {}) {
    const w = Math.round(options.width || 480);
    const h = Math.round(options.height || 480);
    const framesCount = Math.max(2, Math.min(120, Math.round(options.frames || 24)));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const scene = applyOverrides(createScene(prompt, options.seedOffset || 0), options);
    const frames = [];
    for (let i = 0; i < framesCount; i++) {
      const t = options.loop === false ? i / (framesCount - 1) : i / framesCount;
      renderFrame(ctx, w, h, scene, t);
      frames.push(ctx.getImageData(0, 0, w, h).data);
    }
    return { frames, width: w, height: h, info: scene.info };
  }

  function toGIF(prompt, options = {}) {
    if (!window.GIFEncoder) throw new Error('Encodeur GIF indisponible.');
    const anim = renderAnimation(prompt, options);
    const delay = Math.max(2, Math.round((options.duration || 3) * 100 / anim.frames.length));
    const bytes = window.GIFEncoder.encodeGIF({
      width: anim.width,
      height: anim.height,
      frames: anim.frames.map((data) => ({ data, delay })),
      loop: 0,
      maxColors: options.colors || 200,
    });
    return { bytes, width: anim.width, height: anim.height, frames: anim.frames.length, info: anim.info };
  }

  // ------------------------------------------------------------------
  // Vidéo WebM (MediaRecorder) — lecture temps réel du canvas
  // ------------------------------------------------------------------
  async function recordVideo(prompt, options = {}) {
    const w = Math.round(options.width || 960);
    const h = Math.round(options.height || 960);
    const seconds = clamp(Number(options.duration) || 4, 1, 15);
    const fps = Math.round(options.fps || 30);
    if (typeof MediaRecorder === 'undefined') {
      throw new Error("L'enregistrement vidéo n'est pas disponible sur cet appareil.");
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const scene = applyOverrides(createScene(prompt, options.seedOffset || 0), options);

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
    const stream = canvas.captureStream(fps);
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4_000_000 } : undefined);
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    const done = new Promise((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      recorder.onerror = (e) => reject(e.error || new Error('Échec de l’enregistrement.'));
    });

    // rendu de la première image avant démarrage
    renderFrame(ctx, w, h, scene, 0);
    recorder.start(100);
    const start = performance.now();
    const total = seconds * 1000;
    await new Promise((resolve) => {
      const tick = () => {
        const elapsed = performance.now() - start;
        const t = (elapsed / total) % 1;
        renderFrame(ctx, w, h, scene, t);
        if (elapsed < total) requestAnimationFrame(tick);
        else resolve();
      };
      tick();
    });
    // petite queue pour que le dernier frame soit capturé
    await new Promise((r) => setTimeout(r, 160));
    recorder.stop();
    const blob = await done;
    stream.getTracks().forEach((track) => track.stop());
    return { blob, mimeType: mimeType || 'video/webm', duration: seconds, width: w, height: h };
  }

  // ------------------------------------------------------------------
  // Styles disponibles (pour l'interface)
  // ------------------------------------------------------------------
  function styles() {
    return STYLES.map((s) => ({ id: s.id, label: s.label }));
  }

  function suggestions() {
    return [
      'Nébuleuse violette et dorée',
      'Vagues au coucher du soleil',
      'Forêt brumeuse au matin',
      'Ville néon sous la pluie',
      'Portrait pastel et doux',
      'Pixel art façon arcade',
      'Aurore boréale sur les montagnes',
      'Dunes de sable dorées',
      'Cristal de glace lumineux',
      'Aquarelle féerique',
      'Marbre liquide bleu nuit',
      'Abstrait coloré et joyeux',
    ];
  }

  window.SnapGen = {
    createScene,
    applyOverrides,
    renderFrame,
    generateImage,
    renderAnimation,
    toGIF,
    recordVideo,
    analyzePrompt,
    paletteFromPrompt,
    objects: () => (window.SnapGenObjects ? Object.keys(window.SnapGenObjects.OBJECTS) : []),
    styles,
    suggestions,
    ENGINES,
    PALETTES,
    version: '1.0.0',
  };
})();
