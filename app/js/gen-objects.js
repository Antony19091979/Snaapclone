// app/js/gen-objects.js — Objets nommés dessinés dans le Studio IA
// -----------------------------------------------------------------------------
// Le Studio dessinait des décors (nébuleuse, forêt, océan…) mais ignorait les
// sujets explicitement demandés. Ce module détecte les objets cités dans le
// prompt français et les dessine réellement au premier plan, à une position
// cohérente avec le décor (ciel, sol, mer).
//
// Chaque objet expose : keywords (mots français), zone ('sky' | 'ground' | 'water' | 'any'),
// draw(ctx, w, h, t, ctx2) — dessin vectoriel maison, aucune dépendance.
(function () {
  'use strict';

  const TAU = Math.PI * 2;

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  // Détermine la zone d'un décor pour placer les objets au bon endroit
  const LAYER_OF_STYLE = {
    studio: 'any',
    nebuleuse: 'sky',
    aurore: 'sky',
    ocean: 'water',
    foret: 'ground',
    neon: 'ground',
    ville: 'ground',
    desert: 'ground',
    cristal: 'any',
    marbre: 'any',
    aquarelle: 'any',
    couleur: 'any',
    portrait: 'any',
    pixel: 'any',
  };

  // ------------------------------------------------------------------
  // Objets disponibles
  // ------------------------------------------------------------------
  const OBJECTS = {
    // ---------- CIEL ----------
    lune: {
      keywords: ['lune', 'croissant de lune'],
      zone: 'sky',
      weight: 4,
      draw(ctx, w, h, t, d) {
        const x = w * (0.72 + 0.02 * Math.sin(t * TAU));
        const y = h * 0.22;
        const r = Math.min(w, h) * 0.085;
        // halo
        const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 3.2);
        g.addColorStop(0, 'rgba(255, 250, 220, 0.30)');
        g.addColorStop(1, 'rgba(255, 250, 220, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 3.2, 0, TAU);
        ctx.fill();
        // disque, puis morsure pour le croissant
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.clip();
        ctx.fillStyle = '#fff8dc';
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(x + r * 0.62, y - r * 0.28, r * 0.95, 0, TAU);
        ctx.fill();
        ctx.restore();
        // cratères
        ctx.fillStyle = 'rgba(210, 200, 160, 0.35)';
        ctx.beginPath();
        ctx.arc(x - r * 0.25, y + r * 0.2, r * 0.16, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x - r * 0.1, y - r * 0.35, r * 0.1, 0, TAU);
        ctx.fill();
      },
    },

    soleil: {
      keywords: ['soleil', 'soleil levant', 'lever du soleil'],
      zone: 'sky',
      weight: 3,
      draw(ctx, w, h, t, d) {
        const x = w * (0.28 + 0.04 * Math.sin(t * TAU * 0.4));
        const y = h * 0.24;
        const r = Math.min(w, h) * 0.075;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
        g.addColorStop(0, 'rgba(255, 246, 190, 0.95)');
        g.addColorStop(0.22, 'rgba(255, 214, 120, 0.65)');
        g.addColorStop(1, 'rgba(255, 190, 90, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 4, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = '#fff6c4';
        ctx.fill();
        // rayons
        ctx.strokeStyle = 'rgba(255, 236, 160, 0.5)';
        ctx.lineWidth = Math.max(1.5, r * 0.075);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + t * 0.25;
          const r1 = r * 1.35;
          const r2 = r * (1.75 + 0.12 * Math.sin(t * TAU * 2 + i));
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
          ctx.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2);
          ctx.stroke();
        }
      },
    },

    etoiles: {
      keywords: ['étoile', 'etoile', 'étoiles', 'etoiles', 'constellation', 'ciel étoilé'],
      zone: 'sky',
      weight: 3,
      stars(ctx, w, h, t, d) {
        const rand = mulberry32((d && d.layoutSeed) || 7);
        const count = Math.round((w * h) / 2400);
        for (let i = 0; i < count; i++) {
          const x = rand() * w;
          const y = rand() * h * 0.62;
          const r = 0.7 + rand() * 1.5;
          const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(t * TAU * 2 + i * 1.7));
          ctx.globalAlpha = twinkle;
          ctx.fillStyle = i % 9 === 0 ? '#ffe9a8' : '#ffffff';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        // quelques étoiles à branches
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 5; i++) {
          const x = (i + 0.5) * (w / 5.5) + 12;
          const y = h * (0.08 + 0.06 * (i % 3));
          const s = 4 + (i % 3) * 2;
          ctx.beginPath();
          ctx.moveTo(x - s, y); ctx.lineTo(x + s, y);
          ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
          ctx.stroke();
        }
      },
      draw(ctx, w, h, t, d) {
        OBJECTS.etoiles.stars(ctx, w, h, t, d);
      },
    },

    nuages: {
      keywords: ['nuage', 'nuages', 'ciel nuageux'],
      zone: 'sky',
      weight: 2,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 3) ^ 0x66);
        for (let i = 0; i < 6; i++) {
          const baseX = (rand() * 1.2 - 0.1) * w;
          const y = h * (0.1 + rand() * 0.34);
          const s = Math.min(w, h) * (0.06 + rand() * 0.06);
          const drift = (t * w * 0.06 + i * 34) % (w * 1.3);
          const x = baseX + drift - w * 0.15;
          ctx.fillStyle = 'rgba(255,255,255,' + (0.16 + rand() * 0.16) + ')';
          for (let k = 0; k < 5; k++) {
            ctx.beginPath();
            ctx.arc(x + (k - 2) * s * 0.7, y + Math.sin(k * 1.7 + i) * s * 0.22, s * (0.62 + (k % 3) * 0.16), 0, TAU);
            ctx.fill();
          }
        }
      },
    },

    avion: {
      keywords: ['avion', 'avion de ligne', 'airbus'],
      zone: 'sky',
      weight: 2,
      draw(ctx, w, h, t, d) {
        const x = ((t * 1.15) % 1.3 - 0.15) * w;
        const y = h * 0.18 + Math.sin(t * TAU) * h * 0.012;
        const s = Math.min(w, h) * 0.055;
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = '#e8eef7';
        // fuselage
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 1.5, s * 0.28, 0, 0, TAU);
        ctx.fill();
        // ailes
        ctx.beginPath();
        ctx.moveTo(-s * 0.1, 0);
        ctx.lineTo(-s * 0.7, s * 0.95);
        ctx.lineTo(-s * 0.1, s * 0.95);
        ctx.lineTo(s * 0.35, 0);
        ctx.closePath();
        ctx.fillStyle = '#c7d3e3';
        ctx.fill();
        // queue
        ctx.beginPath();
        ctx.moveTo(-s * 1.3, 0);
        ctx.lineTo(-s * 1.6, -s * 0.62);
        ctx.lineTo(-s * 0.95, 0);
        ctx.closePath();
        ctx.fillStyle = '#c7d3e3';
        ctx.fill();
        ctx.restore();
        // traînée
        ctx.strokeStyle = 'rgba(255,255,255,.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - s * 1.5, y);
        ctx.lineTo(x - s * 6, y);
        ctx.stroke();
      },
    },

    oiseaux: {
      keywords: ['oiseau', 'oiseaux', 'mouette', 'mouettes', 'hirondelle'],
      zone: 'sky',
      weight: 2,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 11) ^ 0x2f);
        ctx.strokeStyle = 'rgba(20, 26, 38, .62)';
        ctx.lineWidth = Math.max(1.4, w * 0.0026);
        ctx.lineCap = 'round';
        for (let i = 0; i < 7; i++) {
          const x = (rand() * 0.9 + 0.05) * w + Math.sin(t * TAU + i) * w * 0.02;
          const y = h * (0.12 + rand() * 0.3);
          const s = Math.min(w, h) * (0.012 + rand() * 0.018);
          const flap = Math.sin(t * TAU * 3 + i * 1.4) * 0.5 + 0.5;
          ctx.beginPath();
          ctx.moveTo(x - s, y + s * 0.35 * flap);
          ctx.quadraticCurveTo(x - s * 0.35, y - s * 0.5 * flap, x, y);
          ctx.quadraticCurveTo(x + s * 0.35, y - s * 0.5 * flap, x + s, y + s * 0.35 * flap);
          ctx.stroke();
        }
      },
    },

    // ---------- SOL ----------
    montagne: {
      keywords: ['montagne', 'montagnes', 'pic', 'alpes', 'sommet', 'massif'],
      zone: 'ground',
      weight: 5,
      draw(ctx, w, h, t, d) {
        const baseY = h * 0.74;
        const peaks = [
          { x: w * 0.18, h: h * 0.36, w: w * 0.3, snow: true },
          { x: w * 0.5, h: h * 0.5, w: w * 0.42, snow: true },
          { x: w * 0.8, h: h * 0.3, w: w * 0.34, snow: false },
        ];
        // brume derrière
        const haze = ctx.createLinearGradient(0, baseY - h * 0.2, 0, baseY + h * 0.1);
        haze.addColorStop(0, 'rgba(140, 170, 200, 0.16)');
        haze.addColorStop(1, 'rgba(140, 170, 200, 0)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, baseY - h * 0.24, w, h * 0.36);
        for (const p of peaks) {
          const grad = ctx.createLinearGradient(p.x, baseY - p.h, p.x, baseY);
          grad.addColorStop(0, '#4a5f78');
          grad.addColorStop(1, '#1c2532');
          ctx.beginPath();
          ctx.moveTo(p.x - p.w / 2, baseY);
          ctx.lineTo(p.x, baseY - p.h);
          ctx.lineTo(p.x + p.w / 2, baseY);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
          // neige
          if (p.snow) {
            ctx.beginPath();
            ctx.moveTo(p.x, baseY - p.h);
            ctx.lineTo(p.x - p.w * 0.14, baseY - p.h * 0.62);
            ctx.lineTo(p.x - p.w * 0.05, baseY - p.h * 0.66);
            ctx.lineTo(p.x + p.w * 0.03, baseY - p.h * 0.58);
            ctx.lineTo(p.x + p.w * 0.12, baseY - p.h * 0.64);
            ctx.closePath();
            ctx.fillStyle = 'rgba(244, 250, 255, .92)';
            ctx.fill();
          }
        }
        void t;
      },
    },

    arbre: {
      keywords: ['arbre', 'arbres', 'sapin', 'sapins', 'pin', 'chêne', 'bouleau'],
      zone: 'ground',
      weight: 4,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 5) ^ 0x19);
        const baseY = h * 0.88;
        for (let i = 0; i < 5; i++) {
          const x = (i + 0.5) * (w / 5) + (rand() - 0.5) * w * 0.06;
          const hh = h * (0.26 + rand() * 0.22);
          const trunkW = w * 0.012;
          const sway = Math.sin(t * TAU * 0.5 + i) * w * 0.004;
          ctx.fillStyle = '#3b2b1d';
          ctx.fillRect(x - trunkW / 2 + sway, baseY - hh * 0.42, trunkW, hh * 0.42);
          // houppier
          const cg = ctx.createRadialGradient(x + sway, baseY - hh * 0.66, 0, x + sway, baseY - hh * 0.66, hh * 0.34);
          cg.addColorStop(0, '#3f7d4e');
          cg.addColorStop(1, '#1d4030');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(x + sway, baseY - hh * 0.66, hh * 0.3, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x + sway - hh * 0.18, baseY - hh * 0.52, hh * 0.2, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x + sway + hh * 0.19, baseY - hh * 0.55, hh * 0.21, 0, TAU);
          ctx.fill();
        }
      },
    },

    palmier: {
      keywords: ['palmier', 'palmiers', 'cocotier', 'tropique'],
      zone: 'ground',
      weight: 4,
      draw(ctx, w, h, t, d) {
        for (const [cx, scale] of [[w * 0.22, 1], [w * 0.78, 0.86]]) {
          const baseY = h * 0.9;
          const hh = h * 0.46 * scale;
          const sway = Math.sin(t * TAU * 0.6 + cx) * w * 0.008;
          ctx.strokeStyle = '#6b4a2a';
          ctx.lineWidth = Math.max(4, w * 0.011) * scale;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx, baseY);
          ctx.quadraticCurveTo(cx + sway * 2, baseY - hh * 0.55, cx + sway * 4 + w * 0.02, baseY - hh);
          ctx.stroke();
          // palmes
          const topX = cx + sway * 4 + w * 0.02;
          const topY = baseY - hh;
          for (let k = 0; k < 7; k++) {
            const a = -Math.PI + (k / 6) * Math.PI;
            const len = hh * (0.3 + 0.06 * Math.sin(k));
            ctx.strokeStyle = k % 2 ? '#2f8f57' : '#256f45';
            ctx.lineWidth = Math.max(3, w * 0.008) * scale;
            ctx.beginPath();
            ctx.moveTo(topX, topY);
            ctx.quadraticCurveTo(
              topX + Math.cos(a) * len * 0.6,
              topY + Math.sin(a) * len * 0.6 - len * 0.2,
              topX + Math.cos(a) * len,
              topY + Math.sin(a) * len * 0.8 + len * 0.22
            );
            ctx.stroke();
          }
          // noix de coco
          ctx.fillStyle = '#5b3b1f';
          ctx.beginPath();
          ctx.arc(topX - 4, topY + 6, 4.2 * scale, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(topX + 5, topY + 7, 4.2 * scale, 0, TAU);
          ctx.fill();
        }
      },
    },

    chateau: {
      keywords: ['château', 'chateau', 'castle', 'forteresse', 'citadelle'],
      zone: 'ground',
      weight: 4,
      draw(ctx, w, h, t, d) {
        const baseY = h * 0.86;
        const cx = w * 0.5;
        const wide = w * 0.34;
        const bodyH = h * 0.22;
        ctx.fillStyle = '#56606f';
        ctx.fillRect(cx - wide / 2, baseY - bodyH, wide, bodyH);
        // remparts (créneaux)
        ctx.fillStyle = '#454e5c';
        for (let i = 0; i < 8; i++) {
          const bw = wide / 8;
          ctx.fillRect(cx - wide / 2 + i * bw, baseY - bodyH - h * 0.02, bw * 0.55, h * 0.02);
        }
        // tours
        for (const side of [-1, 1]) {
          const tx = cx + side * wide * 0.62;
          ctx.fillStyle = '#626d7d';
          ctx.fillRect(tx - w * 0.035, baseY - bodyH - h * 0.055, w * 0.07, bodyH + h * 0.055);
          // toit conique rouge
          ctx.beginPath();
          ctx.moveTo(tx - w * 0.048, baseY - bodyH - h * 0.055);
          ctx.lineTo(tx, baseY - bodyH - h * 0.155);
          ctx.lineTo(tx + w * 0.048, baseY - bodyH - h * 0.055);
          ctx.closePath();
          ctx.fillStyle = '#a8443e';
          ctx.fill();
          // drapeau
          ctx.strokeStyle = '#d9c9a3';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(tx, baseY - bodyH - h * 0.155);
          ctx.lineTo(tx, baseY - bodyH - h * 0.2);
          ctx.stroke();
          const wave = Math.sin(t * TAU * 1.5 + side) * 2;
          ctx.fillStyle = '#e8c84a';
          ctx.beginPath();
          ctx.moveTo(tx, baseY - bodyH - h * 0.2);
          ctx.lineTo(tx + w * 0.03, baseY - bodyH - h * 0.188 + wave);
          ctx.lineTo(tx, baseY - bodyH - h * 0.172);
          ctx.closePath();
          ctx.fill();
        }
        // porte
        ctx.fillStyle = '#2a2f38';
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.026, baseY);
        ctx.lineTo(cx - w * 0.026, baseY - bodyH * 0.5);
        ctx.quadraticCurveTo(cx, baseY - bodyH * 0.72, cx + w * 0.026, baseY - bodyH * 0.5);
        ctx.lineTo(cx + w * 0.026, baseY);
        ctx.closePath();
        ctx.fill();
        // fenêtres
        ctx.fillStyle = 'rgba(255, 226, 150, .8)';
        for (let i = 0; i < 3; i++) {
          ctx.fillRect(cx - wide * 0.32 + i * wide * 0.3, baseY - bodyH * 0.78, w * 0.014, h * 0.03);
        }
      },
    },

    maison: {
      keywords: ['maison', 'chalet', 'cabane', 'village'],
      zone: 'ground',
      weight: 3,
      draw(ctx, w, h, t, d) {
        const baseY = h * 0.86;
        const cx = w * 0.5;
        const bw = w * 0.22;
        const bh = h * 0.17;
        ctx.fillStyle = '#d9c4a3';
        ctx.fillRect(cx - bw / 2, baseY - bh, bw, bh);
        // toit
        ctx.beginPath();
        ctx.moveTo(cx - bw * 0.62, baseY - bh);
        ctx.lineTo(cx, baseY - bh - h * 0.13);
        ctx.lineTo(cx + bw * 0.62, baseY - bh);
        ctx.closePath();
        ctx.fillStyle = '#8d4a3a';
        ctx.fill();
        // porte + fenêtres
        ctx.fillStyle = '#5a3a26';
        ctx.fillRect(cx - bw * 0.09, baseY - bh * 0.55, bw * 0.18, bh * 0.55);
        ctx.fillStyle = 'rgba(255, 236, 170, .9)';
        ctx.fillRect(cx - bw * 0.38, baseY - bh * 0.78, bw * 0.17, bh * 0.24);
        ctx.fillRect(cx + bw * 0.21, baseY - bh * 0.78, bw * 0.17, bh * 0.24);
        // fumée
        ctx.strokeStyle = 'rgba(220,220,225,.35)';
        ctx.lineWidth = Math.max(2, w * 0.005);
        const sx = cx + bw * 0.26;
        const sy = baseY - bh - h * 0.09;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        for (let k = 1; k <= 12; k++) {
          ctx.lineTo(sx + Math.sin(k * 0.7 + t * TAU * 2) * w * 0.008 * k * 0.3, sy - k * h * 0.012);
        }
        ctx.stroke();
      },
    },

    phare: {
      keywords: ['phare', 'fanal'],
      zone: 'ground',
      weight: 3,
      draw(ctx, w, h, t, d) {
        const baseY = h * 0.86;
        const cx = w * 0.74;
        const bh = h * 0.3;
        // corps
        const grad = ctx.createLinearGradient(cx - w * 0.05, 0, cx + w * 0.05, 0);
        grad.addColorStop(0, '#c9d2dc');
        grad.addColorStop(0.5, '#f2f6fa');
        grad.addColorStop(1, '#aab6c4');
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.045, baseY);
        ctx.lineTo(cx - w * 0.028, baseY - bh);
        ctx.lineTo(cx + w * 0.028, baseY - bh);
        ctx.lineTo(cx + w * 0.045, baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        // rayures
        ctx.fillStyle = '#c0453c';
        for (let i = 0; i < 3; i++) {
          const y0 = baseY - bh * (0.22 + i * 0.22);
          const ww = w * (0.021 + i * 0.002);
          ctx.fillRect(cx - ww, y0, ww * 2, bh * 0.075);
        }
        // lanterne
        ctx.fillStyle = '#2b3038';
        ctx.fillRect(cx - w * 0.032, baseY - bh - h * 0.045, w * 0.064, h * 0.045);
        ctx.fillStyle = 'rgba(255, 236, 150, .95)';
        ctx.fillRect(cx - w * 0.022, baseY - bh - h * 0.038, w * 0.044, h * 0.03);
        // faisceau tournant
        const angle = t * TAU;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const beam = ctx.createLinearGradient(cx, baseY - bh - h * 0.03, cx + Math.cos(angle) * w * 0.5, baseY - bh - h * 0.03 + Math.sin(angle) * h * 0.12);
        beam.addColorStop(0, 'rgba(255, 246, 190, .42)');
        beam.addColorStop(1, 'rgba(255, 246, 190, 0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(cx, baseY - bh - h * 0.03);
        ctx.lineTo(cx + Math.cos(angle) * w * 0.55, baseY - bh - h * 0.03 + Math.sin(angle) * h * 0.14 - h * 0.05);
        ctx.lineTo(cx + Math.cos(angle) * w * 0.55, baseY - bh - h * 0.03 + Math.sin(angle) * h * 0.14 + h * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      },
    },

    fleurs: {
      keywords: ['fleur', 'fleurs', 'champ de fleurs', 'tulipe', 'rose', 'tournesol'],
      zone: 'ground',
      weight: 3,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 13) ^ 0x77);
        const baseY = h * 0.92;
        const colors = ['#ff6b9d', '#ffd166', '#f472b6', '#c084fc', '#f87171', '#fef3c7'];
        for (let i = 0; i < 46; i++) {
          const x = rand() * w;
          const y = baseY - rand() * h * 0.1;
          const s = Math.min(w, h) * (0.008 + rand() * 0.012);
          const sway = Math.sin(t * TAU * 1.2 + i * 0.6) * w * 0.003;
          ctx.strokeStyle = '#3f7d4e';
          ctx.lineWidth = Math.max(1, s * 0.35);
          ctx.beginPath();
          ctx.moveTo(x, y + s * 3);
          ctx.quadraticCurveTo(x + sway * 0.5, y + s, x + sway, y);
          ctx.stroke();
          ctx.fillStyle = colors[i % colors.length];
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * TAU + i;
            ctx.beginPath();
            ctx.arc(x + sway + Math.cos(a) * s * 0.62, y + Math.sin(a) * s * 0.62, s * 0.46, 0, TAU);
            ctx.fill();
          }
          ctx.fillStyle = '#ffe08a';
          ctx.beginPath();
          ctx.arc(x + sway, y, s * 0.32, 0, TAU);
          ctx.fill();
        }
      },
    },

    ville: {
      keywords: ['ville', 'immeubles', 'gratte-ciel', 'buildings', 'métropole', 'city'],
      zone: 'ground',
      weight: 3,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 17) ^ 0x33);
        const baseY = h * 0.9;
        for (let layer = 0; layer < 2; layer++) {
          const count = 9 + layer * 4;
          for (let i = 0; i < count; i++) {
            const bw = (w / count) * (0.55 + rand() * 0.5);
            const bx = (i / count) * w;
            const bh = h * (layer ? 0.12 : 0.2) * (0.5 + rand() * 0.9);
            ctx.fillStyle = layer ? '#151b26' : '#0d1219';
            ctx.fillRect(bx, baseY - bh, bw, bh);
            if (layer === 0) {
              ctx.fillStyle = 'rgba(255, 210, 120, ' + (0.4 + rand() * 0.5) + ')';
              for (let c = 0; c < 3; c++) {
                for (let r = 0; r < Math.max(1, Math.floor(bh / (h * 0.035))); r++) {
                  if (rand() < 0.45) continue;
                  ctx.fillRect(
                    bx + bw * (0.14 + c * 0.28),
                    baseY - bh + h * 0.012 + r * h * 0.032,
                    Math.max(1.5, bw * 0.11),
                    Math.max(1.5, h * 0.011)
                  );
                }
              }
            }
          }
        }
        void t;
      },
    },

    // ---------- EAU ----------
    bateau: {
      keywords: ['bateau', 'voilier', 'navire', 'bateaux', 'voile', 'yacht'],
      zone: 'water',
      weight: 5,
      draw(ctx, w, h, t, d) {
        const x = w * 0.5 + Math.sin(t * TAU * 0.5) * w * 0.04;
        const y = h * 0.72 + Math.sin(t * TAU) * h * 0.006;
        const s = Math.min(w, h) * 0.1;
        // coque
        ctx.beginPath();
        ctx.moveTo(x - s, y);
        ctx.quadraticCurveTo(x, y + s * 0.55, x + s, y);
        ctx.lineTo(x + s * 0.82, y - s * 0.08);
        ctx.lineTo(x - s * 0.82, y - s * 0.08);
        ctx.closePath();
        ctx.fillStyle = '#5b3a26';
        ctx.fill();
        ctx.fillStyle = '#8c5a33';
        ctx.fillRect(x - s * 0.8, y - s * 0.16, s * 1.6, s * 0.09);
        // mât
        ctx.strokeStyle = '#3d2b1c';
        ctx.lineWidth = Math.max(1.6, s * 0.05);
        ctx.beginPath();
        ctx.moveTo(x, y - s * 0.12);
        ctx.lineTo(x, y - s * 1.35);
        ctx.stroke();
        // voiles (gonflées par le vent)
        const bulge = 0.16 + 0.04 * Math.sin(t * TAU * 1.4);
        ctx.fillStyle = '#f7f3e8';
        ctx.beginPath();
        ctx.moveTo(x + s * 0.04, y - s * 1.3);
        ctx.quadraticCurveTo(x + s * (bulge + 0.55), y - s * 0.75, x + s * 0.04, y - s * 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x - s * 0.04, y - s * 1.22);
        ctx.quadraticCurveTo(x - s * (bulge + 0.38), y - s * 0.7, x - s * 0.04, y - s * 0.2);
        ctx.closePath();
        ctx.fillStyle = '#e8e2d2';
        ctx.fill();
        // reflet
        ctx.fillStyle = 'rgba(255,255,255,.16)';
        ctx.beginPath();
        ctx.ellipse(x, y + s * 0.2, s * 0.9, s * 0.09, 0, 0, TAU);
        ctx.fill();
      },
    },

    poisson: {
      keywords: ['poisson', 'poissons', 'baleine', 'dauphin', 'requin'],
      zone: 'water',
      weight: 2,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 19) ^ 0x55);
        for (let i = 0; i < 6; i++) {
          const speed = 0.03 + rand() * 0.04;
          const x = (((t * speed + rand()) % 1) * 1.3 - 0.15) * w;
          const y = h * (0.62 + rand() * 0.32);
          const s = Math.min(w, h) * (0.02 + rand() * 0.022);
          const dir = i % 2 ? 1 : -1;
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(dir, 1);
          ctx.fillStyle = i % 3 === 0 ? '#f4a261' : i % 3 === 1 ? '#4ecdc4' : '#7aa7ff';
          ctx.beginPath();
          ctx.ellipse(0, 0, s * 1.5, s * 0.72, 0, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-s * 1.4, 0);
          ctx.lineTo(-s * 2.2, -s * 0.62);
          ctx.lineTo(-s * 2.2, s * 0.62);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#10161f';
          ctx.beginPath();
          ctx.arc(s * 0.75, -s * 0.14, s * 0.16, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      },
    },

    plage: {
      keywords: ['plage', 'sable', 'dune', 'dunes', 'côte'],
      zone: 'water',
      weight: 3,
      draw(ctx, w, h, t, d) {
        const y = h * 0.78;
        const grad = ctx.createLinearGradient(0, y, 0, h);
        grad.addColorStop(0, '#f4e3c3');
        grad.addColorStop(1, '#d9bd93');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, y + Math.sin(t * TAU * 0.4) * h * 0.006);
        ctx.quadraticCurveTo(w * 0.5, y - h * 0.05, w, y + h * 0.012);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fill();
        // écume
        ctx.strokeStyle = 'rgba(255,255,255,.7)';
        ctx.lineWidth = Math.max(2, w * 0.004);
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
          const yy = y - h * 0.012 + Math.sin(x / (w * 0.12) + t * TAU) * h * 0.008;
          if (x === 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      },
    },

    // ---------- TOUT TERRAIN ----------
    chat: {
      keywords: ['chat', 'chatons', 'chaton', 'minou'],
      zone: 'any',
      weight: 6,
      draw(ctx, w, h, t, d) {
        const cx = w * 0.5;
        const cy = h * 0.62;
        const s = Math.min(w, h) * 0.16;
        const fur = (d && d.palette && d.palette[4]) || '#e8b47a';
        const furDark = shadeHex(fur, 0.72);
        // corps
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.72, s * 0.62, s * 0.46, 0, 0, TAU);
        ctx.fill();
        // queue qui remue
        const tailWave = Math.sin(t * TAU * 1.6) * 0.5;
        ctx.strokeStyle = fur;
        ctx.lineWidth = s * 0.16;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + s * 0.55, cy + s * 0.85);
        ctx.quadraticCurveTo(cx + s * 1.05, cy + s * (0.6 + tailWave * 0.2), cx + s * 0.85, cy + s * (0.15 + tailWave * 0.3));
        ctx.stroke();
        // tête
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.56, 0, TAU);
        ctx.fill();
        // oreilles
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(cx + side * s * 0.46, cy - s * 0.28);
          ctx.lineTo(cx + side * s * 0.62, cy - s * 0.82);
          ctx.lineTo(cx + side * s * 0.16, cy - s * 0.5);
          ctx.closePath();
          ctx.fillStyle = fur;
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(cx + side * s * 0.42, cy - s * 0.36);
          ctx.lineTo(cx + side * s * 0.55, cy - s * 0.7);
          ctx.lineTo(cx + side * s * 0.26, cy - s * 0.48);
          ctx.closePath();
          ctx.fillStyle = '#f0a8b8';
          ctx.fill();
        }
        // yeux
        const blink = Math.sin(t * TAU * 1.4) > 0.93 ? 0.12 : 1;
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#f7f4ea';
          ctx.beginPath();
          ctx.ellipse(cx + side * s * 0.22, cy - s * 0.02, s * 0.13, s * 0.15 * blink, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#20303a';
          ctx.beginPath();
          ctx.ellipse(cx + side * s * 0.22, cy - s * 0.02, s * 0.055, s * 0.13 * blink, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.9)';
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.24, cy - s * 0.08, s * 0.026, 0, TAU);
          ctx.fill();
        }
        // nez + bouche
        ctx.fillStyle = '#e5837f';
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.06, cy + s * 0.18);
        ctx.lineTo(cx + s * 0.06, cy + s * 0.18);
        ctx.lineTo(cx, cy + s * 0.27);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = furDark;
        ctx.lineWidth = Math.max(1.2, s * 0.025);
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.27);
        ctx.lineTo(cx, cy + s * 0.34);
        ctx.moveTo(cx, cy + s * 0.34);
        ctx.quadraticCurveTo(cx - s * 0.1, cy + s * 0.42, cx - s * 0.16, cy + s * 0.3);
        ctx.moveTo(cx, cy + s * 0.34);
        ctx.quadraticCurveTo(cx + s * 0.1, cy + s * 0.42, cx + s * 0.16, cy + s * 0.3);
        ctx.stroke();
        // moustaches
        ctx.strokeStyle = 'rgba(255,255,255,.75)';
        ctx.lineWidth = Math.max(1, s * 0.015);
        for (const side of [-1, 1]) {
          for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            ctx.moveTo(cx + side * s * 0.1, cy + s * (0.24 + k * 0.06));
            ctx.quadraticCurveTo(cx + side * s * 0.5, cy + s * (0.16 + k * 0.1), cx + side * s * 0.66, cy + s * (0.12 + k * 0.14));
            ctx.stroke();
          }
        }
        // rayures
        ctx.strokeStyle = furDark;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = Math.max(1.5, s * 0.05);
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.moveTo(cx + s * (0.08 + k * 0.16), cy - s * 0.46);
          ctx.lineTo(cx + s * (0.14 + k * 0.16), cy - s * 0.34);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      },
    },

    chien: {
      keywords: ['chien', 'chiot', 'toutou', 'beagle', 'labrador'],
      zone: 'any',
      weight: 5,
      draw(ctx, w, h, t, d) {
        const cx = w * 0.5;
        const cy = h * 0.64;
        const s = Math.min(w, h) * 0.16;
        const fur = (d && d.palette && d.palette[4]) || '#c08a52';
        ctx.fillStyle = shadeHex(fur, 0.85);
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.7, s * 0.6, s * 0.44, 0, 0, TAU);
        ctx.fill();
        // oreilles tombantes
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(cx + side * s * 0.52, cy + s * 0.1, s * 0.2, s * 0.46, side * 0.22, 0, TAU);
          ctx.fillStyle = shadeHex(fur, 0.62);
          ctx.fill();
        }
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.54, 0, TAU);
        ctx.fill();
        // museau
        ctx.fillStyle = shadeHex(fur, 1.18);
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.24, s * 0.27, s * 0.2, 0, 0, TAU);
        ctx.fill();
        // yeux
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#2b2118';
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.2, cy - s * 0.06, s * 0.062, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.85)';
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.2 + s * 0.02, cy - s * 0.09, s * 0.02, 0, TAU);
          ctx.fill();
        }
        // truffe + langue
        ctx.fillStyle = '#241a14';
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.16, s * 0.09, s * 0.07, 0, 0, TAU);
        ctx.fill();
        const pant = Math.sin(t * TAU * 2.2) * 0.5 + 0.5;
        ctx.fillStyle = '#f07a86';
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.32 + pant * s * 0.02, s * 0.075, s * (0.05 + pant * 0.03), 0, 0, TAU);
        ctx.fill();
      },
    },

    ours: {
      keywords: ['ours', 'nounours', 'panda', 'ourson'],
      zone: 'any',
      weight: 5,
      draw(ctx, w, h, t, d) {
        const cx = w * 0.5;
        const cy = h * 0.62;
        const s = Math.min(w, h) * 0.16;
        const fur = '#8b6446';
        ctx.fillStyle = shadeHex(fur, 0.8);
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.74, s * 0.62, s * 0.46, 0, 0, TAU);
        ctx.fill();
        // oreilles rondes
        for (const side of [-1, 1]) {
          ctx.fillStyle = fur;
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.42, cy - s * 0.42, s * 0.2, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#c99a76';
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.42, cy - s * 0.42, s * 0.11, 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.56, 0, TAU);
        ctx.fill();
        // museau clair
        ctx.fillStyle = '#c99a76';
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.2, s * 0.26, s * 0.2, 0, 0, TAU);
        ctx.fill();
        // yeux
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#241a14';
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.22, cy - s * 0.1, s * 0.06, 0, TAU);
          ctx.fill();
        }
        // truffe
        ctx.fillStyle = '#241a14';
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.12, s * 0.08, s * 0.062, 0, 0, TAU);
        ctx.fill();
        // sourire
        ctx.strokeStyle = '#241a14';
        ctx.lineWidth = Math.max(1.4, s * 0.026);
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.18);
        ctx.lineTo(cx, cy + s * 0.26);
        ctx.quadraticCurveTo(cx - s * 0.12, cy + s * 0.34, cx - s * 0.16, cy + s * 0.2);
        ctx.moveTo(cx, cy + s * 0.26);
        ctx.quadraticCurveTo(cx + s * 0.12, cy + s * 0.34, cx + s * 0.16, cy + s * 0.2);
        ctx.stroke();
        void t;
      },
    },

    lapin: {
      keywords: ['lapin', 'lapins', 'lièvre', 'bunny'],
      zone: 'any',
      weight: 5,
      draw(ctx, w, h, t, d) {
        const cx = w * 0.5;
        const cy = h * 0.62;
        const s = Math.min(w, h) * 0.15;
        const fur = '#f2ece6';
        // oreilles
        for (const side of [-1, 1]) {
          const bend = Math.sin(t * TAU * 0.8 + side) * 0.1;
          ctx.fillStyle = fur;
          ctx.beginPath();
          ctx.ellipse(cx + side * s * 0.24, cy - s * 0.72, s * 0.13, s * 0.42, side * bend, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#f0b4bd';
          ctx.beginPath();
          ctx.ellipse(cx + side * s * 0.24, cy - s * 0.72, s * 0.07, s * 0.3, side * bend, 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.5, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.66, s * 0.52, s * 0.34, 0, 0, TAU);
        ctx.fill();
        // yeux
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#2a2420';
          ctx.beginPath();
          ctx.arc(cx + side * s * 0.19, cy - s * 0.04, s * 0.058, 0, TAU);
          ctx.fill();
        }
        // nez + dents
        ctx.fillStyle = '#e8838f';
        ctx.beginPath();
        ctx.arc(cx, cy + s * 0.12, s * 0.062, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(cx - s * 0.055, cy + s * 0.17, s * 0.05, s * 0.1);
        ctx.fillRect(cx + s * 0.005, cy + s * 0.17, s * 0.05, s * 0.1);
        ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.lineWidth = Math.max(1, s * 0.014);
        for (const side of [-1, 1]) {
          for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            ctx.moveTo(cx + side * s * 0.09, cy + s * (0.13 + k * 0.05));
            ctx.lineTo(cx + side * s * 0.48, cy + s * (0.08 + k * 0.1));
            ctx.stroke();
          }
        }
      },
    },

    dragon: {
      keywords: ['dragon', 'dragons', 'lézard géant'],
      zone: 'any',
      weight: 5,
      draw(ctx, w, h, t, d) {
        const cx = w * 0.5;
        const cy = h * 0.58;
        const s = Math.min(w, h) * 0.18;
        const body = '#2f7d5b';
        const belly = '#7fd6a4';
        // aile
        const flap = Math.sin(t * TAU * 0.9) * 0.12;
        ctx.fillStyle = 'rgba(38, 110, 82, .9)';
        ctx.beginPath();
        ctx.moveTo(cx + s * 0.18, cy - s * 0.18);
        ctx.quadraticCurveTo(cx + s * 0.95, cy - s * (0.85 + flap), cx + s * 1.05, cy - s * 0.1);
        ctx.quadraticCurveTo(cx + s * 0.7, cy - s * 0.05, cx + s * 0.18, cy + s * 0.12);
        ctx.closePath();
        ctx.fill();
        // corps
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(cx, cy + s * 0.28, s * 0.46, s * 0.34, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = belly;
        ctx.beginPath();
        ctx.ellipse(cx + s * 0.04, cy + s * 0.34, s * 0.26, s * 0.2, 0, 0, TAU);
        ctx.fill();
        // queue
        ctx.strokeStyle = body;
        ctx.lineWidth = s * 0.18;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.4, cy + s * 0.34);
        ctx.quadraticCurveTo(cx - s * 0.95, cy + s * 0.5, cx - s * 1.15, cy + s * 0.16 + Math.sin(t * TAU * 1.2) * s * 0.08);
        ctx.stroke();
        // tête
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(cx + s * 0.18, cy - s * 0.24, s * 0.3, s * 0.24, -0.16, 0, TAU);
        ctx.fill();
        // cornes
        ctx.strokeStyle = '#e9dfc4';
        ctx.lineWidth = s * 0.06;
        ctx.beginPath();
        ctx.moveTo(cx + s * 0.12, cy - s * 0.42);
        ctx.lineTo(cx + s * 0.02, cy - s * 0.68);
        ctx.moveTo(cx + s * 0.3, cy - s * 0.42);
        ctx.lineTo(cx + s * 0.36, cy - s * 0.66);
        ctx.stroke();
        // œil
        ctx.fillStyle = '#ffe066';
        ctx.beginPath();
        ctx.arc(cx + s * 0.24, cy - s * 0.28, s * 0.062, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#16241d';
        ctx.beginPath();
        ctx.arc(cx + s * 0.25, cy - s * 0.28, s * 0.028, 0, TAU);
        ctx.fill();
        // pattes
        ctx.fillStyle = body;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(cx + side * s * 0.24, cy + s * 0.58, s * 0.13, s * 0.09, 0, 0, TAU);
          ctx.fill();
        }
        // flammes
        const flame = Math.sin(t * TAU * 3) * 0.5 + 0.5;
        ctx.fillStyle = 'rgba(255, 160, 60, ' + (0.65 + flame * 0.35) + ')';
        ctx.beginPath();
        ctx.moveTo(cx + s * 0.48, cy - s * 0.2);
        ctx.quadraticCurveTo(cx + s * 0.85, cy - s * (0.24 + flame * 0.1), cx + s * 0.78, cy - s * 0.02);
        ctx.quadraticCurveTo(cx + s * 0.6, cy - s * 0.1, cx + s * 0.48, cy - s * 0.2);
        ctx.fill();
      },
    },

    coeur: {
      keywords: ['cœur', 'coeur', 'coeurs', 'cœurs', 'amour', 'heart'],
      zone: 'any',
      weight: 4,
      draw(ctx, w, h, t, d) {
        const rand = mulberry32(((d && d.layoutSeed) || 23) ^ 0x2a);
        for (let i = 0; i < 9; i++) {
          const x = (0.12 + rand() * 0.76) * w;
          const baseY = h * (0.35 + rand() * 0.5);
          const s = Math.min(w, h) * (0.02 + rand() * 0.035);
          // montée lente
          const rise = (t + rand()) % 1;
          const y = baseY - rise * h * 0.2;
          const alpha = 0.35 + 0.55 * Math.sin(rise * Math.PI);
          ctx.globalAlpha = Math.max(0.1, alpha);
          ctx.fillStyle = i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff6b9d' : '#ff4d6d';
          heartPath(ctx, x, y, s);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      },
    },

    montgolfiere: {
      keywords: ['montgolfière', 'montgolfiere', 'ballon', 'ballons'],
      zone: 'sky',
      weight: 4,
      draw(ctx, w, h, t, d) {
        const x = w * (0.3 + 0.4 * (0.5 + 0.5 * Math.sin(t * TAU * 0.25)));
        const y = h * (0.22 + Math.sin(t * TAU * 0.5) * 0.03);
        const s = Math.min(w, h) * 0.09;
        // enveloppe
        const colors = (d && d.palette) || ['#ff6b9d', '#fffc00', '#4ecdc4'];
        for (let i = 0; i < 5; i++) {
          const a0 = Math.PI + (i / 5) * Math.PI;
          const a1 = Math.PI + ((i + 1) / 5) * Math.PI;
          ctx.beginPath();
          ctx.moveTo(x, y + s * 0.55);
          ctx.arc(x, y, s, a0, a1);
          ctx.closePath();
          ctx.fillStyle = colors[i % colors.length];
          ctx.fill();
        }
        // panier
        ctx.strokeStyle = '#4a3520';
        ctx.lineWidth = Math.max(1, s * 0.05);
        ctx.beginPath();
        ctx.moveTo(x - s * 0.4, y + s * 0.5);
        ctx.lineTo(x - s * 0.22, y + s * 1.02);
        ctx.moveTo(x + s * 0.4, y + s * 0.5);
        ctx.lineTo(x + s * 0.22, y + s * 1.02);
        ctx.stroke();
        ctx.fillStyle = '#8a6234';
        ctx.fillRect(x - s * 0.24, y + s * 1.0, s * 0.48, s * 0.26);
      },
    },
  };

  // ------------------------------------------------------------------
  // Utilitaires de dessin
  // ------------------------------------------------------------------
  function heartPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.62);
    ctx.bezierCurveTo(x - s * 1.1, y - s * 0.2, x - s * 0.35, y - s * 0.95, x, y - s * 0.32);
    ctx.bezierCurveTo(x + s * 0.35, y - s * 0.95, x + s * 1.1, y - s * 0.2, x, y + s * 0.62);
    ctx.closePath();
  }

  function shadeHex(hex, amount) {
    const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16);
    if (!Number.isFinite(n)) return hex;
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

  // ------------------------------------------------------------------
  // Détection dans le prompt
  // ------------------------------------------------------------------
  // Renvoie la liste des objets cités, dans l'ordre d'apparition du prompt.
  function detect(prompt) {
    const p = ' ' + String(prompt || '').toLowerCase() + ' ';
    const found = [];
    for (const id of Object.keys(OBJECTS)) {
      const obj = OBJECTS[id];
      let bestAt = -1;
      for (const kw of obj.keywords) {
        const at = p.indexOf(kw);
        if (at === -1) continue;
        // évite les sous-chaînes accidentelles (« chat » dans « achat »)
        const before = p[at - 1] || ' ';
        const after = p[at + kw.length] || ' ';
        if (/[a-zà-ÿ]/.test(before) && kw.length <= 4) continue;
        if (/[a-zà-ÿ]/.test(after) && kw.length <= 4) continue;
        if (bestAt === -1 || at < bestAt) bestAt = at;
      }
      if (bestAt >= 0) found.push({ id, at: bestAt, weight: obj.weight || 1, zone: obj.zone || 'any' });
    }
    found.sort((a, b) => a.at - b.at);
    return found;
  }

  // Dessine les objets détectés, en respectant l'ordre et les zones du décor
  // Objets qui sont le SUJET de l'image : ils ont besoin d'un fond calme
  // pour être reconnaissables (un chat sur des rubans fluo devient illisible).
  const SUBJECTS = new Set(['chat', 'chien', 'ours', 'lapin', 'dragon']);

  function drawAll(ctx, w, h, t, objects, scene) {
    if (!objects || !objects.length) return;
    const style = (scene && (scene.style || (scene.info && scene.info.style))) || 'nebuleuse';
    const layer = LAYER_OF_STYLE[style] || 'any';
    // au plus 3 objets
    const list = objects.slice(0, 3);
    const hasSubject = list.some((o) => SUBJECTS.has(o.id));

    // Le sujet est dessiné sur un fond radouci : voile sombre + halo clair
    if (hasSubject) {
      ctx.save();
      ctx.fillStyle = 'rgba(8, 10, 16, 0.55)';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h * 0.58, 0, w / 2, h * 0.58, Math.min(w, h) * 0.62);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // sol doux pour poser le personnage
      const ground = ctx.createLinearGradient(0, h * 0.74, 0, h);
      ground.addColorStop(0, 'rgba(255,255,255,0.05)');
      ground.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = ground;
      ctx.fillRect(0, h * 0.74, w, h * 0.26);
      ctx.restore();
    }

    for (const item of list) {
      const obj = OBJECTS[item.id];
      if (!obj) continue;
      ctx.save();
      // Un objet « sol » dans un décor de ciel se pose en bas de l'image
      if (item.zone === 'ground' && layer === 'sky') {
        ctx.translate(0, h * 0.02);
      }
      // Les sujets sont un peu agrandis et centrés verticalement
      if (SUBJECTS.has(item.id)) {
        const scale = 1.12;
        ctx.translate(w / 2, h * 0.5);
        ctx.scale(scale, scale);
        ctx.translate(-w / 2, -h * 0.5 + h * 0.02);
      }
      obj.draw(ctx, w, h, t, scene);
      ctx.restore();
    }
  }

  // Texte de description lisible de ce qui a été reconnu
  function labels(objects) {
    const NAMES = {
      lune: 'Lune', soleil: 'Soleil', etoiles: 'Étoiles', nuages: 'Nuages', avion: 'Avion',
      oiseaux: 'Oiseaux', montagne: 'Montagnes', arbre: 'Arbres', palmier: 'Palmiers',
      chateau: 'Château', maison: 'Maison', phare: 'Phare', fleurs: 'Fleurs', ville: 'Ville',
      bateau: 'Bateau', poisson: 'Poissons', plage: 'Plage', chat: 'Chat', chien: 'Chien',
      ours: 'Ours', lapin: 'Lapin', dragon: 'Dragon', coeur: 'Cœurs', montgolfiere: 'Montgolfière',
    };
    return (objects || []).map((o) => NAMES[o.id] || o.id);
  }

  window.SnapGenObjects = {
    OBJECTS,
    detect,
    drawAll,
    labels,
    LAYER_OF_STYLE,
  };
})();
