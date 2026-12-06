// app/js/ar-engine.js — Moteur de réalité augmentée « maison » de Snaap
// -----------------------------------------------------------------------------
// Moteur autonome (aucune dépendance) qui fait quatre choses :
//   1. suivi du VISAGE (détection de peau + centroïde, lissage temporel) ;
//   2. suivi des MAINS et POSE (heuristiques couleur / silhouette) ;
//   3. rendu 3D des accessoires de filtre (projection perspective + rotations) ;
//   4. moteur d'effets 2D (lunettes, couronne, chapeau, masque flou, néon, etc.).
// Tout est calculé dans le navigateur (CPU) : aucun réseau, aucun compte.
// Pour utiliser une IA plus lourde, voir SnapIA dans app/js/ai-engine.js.
(function () {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;

  // =====================================================================
  // 1. SUIVI DU VISAGE
  // =====================================================================
  // On analyse une version réduite de la frame (96 px de large, 1 pixel sur 2)
  // et on repère les pixels « couleur peau » de la YCbCr. Le centroïde pondéré
  // donne le visage ; on en déduit un cadre, puis on lisse dans le temps pour
  // éviter les tremblements.
  const SKIN = { cbMin: 77, cbMax: 131, crMin: 133, crMax: 177 }; // plages usuelles

  const max = (a, b) => (a > b ? a : b);

  function createFaceTracker() {
    const W = 96;
    const H = 72;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const state = {
      x: 0.5, // centre normalisé (0..1)
      y: 0.42,
      rx: 0.17, // demi-largeur / demi-hauteur normalisées
      ry: 0.24,
      roll: 0, // inclinaison de la tête (radians)
      confidence: 0,
      present: false,
      lastSeen: 0,
      eyeY: 0.34, // ligne des yeux (sourcils/yeux détectés)
      eyeL: null, // centre de l'œil gauche (normalisé) — pour aligner les accessoires
      eyeR: null, // centre de l'œil droit
      eyeSep: 0, // écart entre les deux yeux (normalisé)
      mouthY: 0, // ligne de la bouche, utile aux effets du bas du visage
    };

    // ------------------------------------------------------------------
    // Détection « visage » en trois temps, sans réseau ni modèle :
    //   1. masque de peau (YCbCr) + masque de sombre (cheveux, yeux, sourcils) ;
    //   2. fenêtre glissante : on cherche un amas de peau plausible ;
    //   3. score d'« anatomie » : un visage contient des zones sombres
    //      (sourcils/yeux) dans sa partie haute, contrairement à une lampe
    //      ou à un mur beige. On garde aussi la cohérence temporelle.
    // ------------------------------------------------------------------
    const GRID = { cols: 24, rows: 18 };
    const WIN = { cols: 8, rows: 10 }; // proportions ~ visage

    function analyze(video) {
      if (!video || video.readyState < 2 || !video.videoWidth) return state;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const target = 3 / 4;
      let sw = vw;
      let sh = vh;
      if (vw / vh > target) sw = Math.round(vh * target);
      else sh = Math.round(vw / target);
      const sx = Math.round((vw - sw) / 2);
      const sy = Math.round((vh - sh) / 2);
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
      const data = ctx.getImageData(0, 0, W, H).data;

      const skin = new Uint8Array(W * H);
      const dark = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const p = y * W + x;
          const i = p * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          if (max < 62) {
            dark[p] = 1;
            continue;
          }
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (cb < SKIN.cbMin || cb > SKIN.cbMax || cr < SKIN.crMin || cr > SKIN.crMax) continue;
          if (max - min > 115) continue; // bois/cuir/tissu trop saturés
          // Écarte les lumières chaudes : très claires ET peu saturées en bleu
          if (max > 235 && b > 170) continue;
          skin[p] = 1;
        }
      }

      // Fenêtre glissante sur la grille : meilleur candidat de peau
      const cw = W / GRID.cols;
      const ch = H / GRID.rows;
      const best = [];
      for (let gy = 0; gy <= GRID.rows - WIN.rows; gy++) {
        for (let gx = 0; gx <= GRID.cols - WIN.cols; gx++) {
          const x0 = Math.floor(gx * cw);
          const x1 = Math.ceil((gx + WIN.cols) * cw);
          const y0 = Math.floor(gy * ch);
          const y1 = Math.ceil((gy + WIN.rows) * ch);
          let skinN = 0;
          let darkEye = 0;
          let skinEye = 0;
          const eye0 = Math.floor(y0 + (y1 - y0) * 0.18);
          const eye1 = Math.floor(y0 + (y1 - y0) * 0.55);
          for (let y = y0; y < y1; y++) {
            const inEye = y >= eye0 && y <= eye1;
            for (let x = x0; x < x1; x++) {
              const p = y * W + x;
              if (skin[p]) {
                skinN++;
                if (inEye) skinEye++;
              } else if (dark[p] && inEye) {
                darkEye++;
              }
            }
          }
          const area = (x1 - x0) * (y1 - y0) || 1;
          const density = skinN / area;
          if (density < 0.28) continue; // trop peu de peau : pas un visage
          // Les épaules/le torse sont d'un seul bloc de peau : un visage a une
          // densité de peau *plus faible en bas* (cou, vêtements) qu'en haut.
          // On pénalise les fenêtres dont le bas est plein de peau.
          const low0 = Math.floor(y0 + (y1 - y0) * 0.72);
          let lowSkin = 0;
          let lowArea = 0;
          for (let y = low0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              lowArea++;
              if (skin[y * W + x]) lowSkin++;
            }
          }
          const lowDensity = lowSkin / (lowArea || 1);
          if (lowDensity > 0.92) continue; // bloc uniforme = torse, pas un visage
          // Un visage : beaucoup de peau ET des zones sombres dans la partie
          // haute (yeux/sourcils/cheveux). Une lampe n'en a pas.
          const eyeDarkRatio = darkEye / (skinEye + darkEye + 1);
          const anatomy = Math.min(1, eyeDarkRatio * 4.2);
          let score = density * (0.35 + 0.75 * anatomy);
          // un visage a des cheveux/vêtements en bas : on récompense le
          // contraste entre le haut (peau) et le bas (moins de peau)
          score *= 0.55 + 0.45 * (1 - lowDensity);
          // Cohérence temporelle : bonus si proche de la dernière position
          if (state.present) {
            const cx = (x0 + x1) / 2 / W;
            const cy = (y0 + y1) / 2 / H;
            const dist = Math.hypot(cx - state.x, cy - state.y);
            score *= 1 + 0.5 * Math.max(0, 1 - dist * 2.4);
          }
          best.push({ score, x0, x1, y0, y1, density, anatomy });
          if (best.length > 40) {
            best.sort((a, b2) => b2.score - a.score);
            best.length = 12;
          }
        }
      }
      best.sort((a, b2) => b2.score - a.score);
      const winner = best[0];
      const now = performance.now();
      const detected = winner && winner.score > 0.22;

      if (detected) {
        // La fenêtre gagnante (32×40 px) est plus grande qu'un visage : son
        // centre flotte. On mesure donc le visage par LIGNES de peau à
        // l'intérieur de la fenêtre : la rangée la plus large donne la largeur
        // réelle et le centre horizontal (au front/aux pommettes, le visage est
        // le plus large). C'est la même logique qu'un détecteur de repères.
        // On cherche les lignes sur toute l'image : un visage plus large que
        // la fenêtre (proche caméra) serait sinon tronqué, et son centre
        // décalé. Le torse, lui, est écarté en amont par le test de densité.
        const rx0 = 0;
        const rx1 = W;
        const ry0 = 0;
        const ry1 = H;
        let widestRow = -1;
        let widestLeft = 0;
        let widestRight = 0;
        let widestSpan = 0;
        for (let y = ry0; y < ry1; y++) {
          let first = -1;
          let last = -1;
          for (let x = rx0; x < rx1; x++) {
            if (!skin[y * W + x]) continue;
            if (first < 0) first = x;
            last = x;
          }
          if (first < 0) continue;
          const span = last - first;
          if (span > widestSpan) {
            widestSpan = span;
            widestRow = y;
            widestLeft = first;
            widestRight = last;
          }
        }
        let minX = widestLeft;
        let maxX = widestRight;
        let minY = ry0;
        let maxY = ry1;
        // Hauteur : on part du haut de la peau et on descend jusqu'à ce que la
        // ligne devienne très étroite (menton/cou).
        if (widestSpan > 0) {
          const widthFloor = Math.max(3, widestSpan * 0.35);
          for (let y = widestRow; y > ry0; y--) {
            let first = -1;
            let last = -1;
            for (let x = rx0; x < rx1; x++) {
              if (!skin[y * W + x]) continue;
              if (first < 0) first = x;
              last = x;
            }
            if (first < 0 || last - first < widthFloor) break;
            minY = y;
          }
          for (let y = widestRow; y < ry1 - 1; y++) {
            let first = -1;
            let last = -1;
            for (let x = rx0; x < rx1; x++) {
              if (!skin[y * W + x]) continue;
              if (first < 0) first = x;
              last = x;
            }
            if (first < 0 || last - first < widthFloor) break;
            maxY = y;
          }
        }

        let sum = 0;
        let sxSum = 0;
        let sySum = 0;
        let lMass = 0;
        let rMass = 0;
        // La peau du bas (cou, épaules, mains) ne doit pas tirer le centre
        // vers le bas : on limite la fenêtre au haut du visage.
        const bottomLimit = Math.min(winner.y1, Math.floor(winner.y0 + (winner.y1 - winner.y0) * 0.86));
        for (let y = winner.y0; y < bottomLimit; y++) {
          for (let x = winner.x0; x < winner.x1; x++) {
            if (!skin[y * W + x]) continue;
            const wgt = 1 + (1 - y / H) * 0.4;
            sum += wgt;
            sxSum += x * wgt;
            sySum += y * wgt;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (x < (winner.x0 + winner.x1) / 2) lMass++;
            else rMass++;
          }
        }
        const cx = sxSum / sum / W;
        let cy = sySum / sum / H;
        // ------------------------------------------------------------------
        // Géométrie du visage. On part de la boîte de peau (fiable) et on en
        // déduit les points d'ancrage par proportions humaines : les yeux sont
        // à ~42 % de la hauteur du visage, écartés de ~44 % de sa largeur.
        // Chercher les « taches sombres » ne marchait pas : cheveux, sourcils
        // et ombres donnent des lignes plus sombres que les yeux.
        // ------------------------------------------------------------------
        const rawW = Math.max(6, maxX - minX); // largeur de peau mesurée
        const fh = Math.max(6, maxY - minY); // hauteur de peau mesurée
        // Symétrisation : une joue éclairée ou maquillée peut sortir du masque
        // de peau et décaler la boîte d'un côté. Le visage est symétrique, on
        // recentre donc la largeur sur le centroïde de peau.
        // Milieu de la boîte de peau : le masque est symétrique, c'est le
        // repère le plus stable (le centroïde, lui, dérive avec le front).
        const faceCx = (minX + maxX) / 2;
        const fw = rawW;
        const eyeRowF = minY + fh * 0.44;

        // Raffinement : dans une bande étroite autour de l'estimation, on
        // garde la ligne la plus sombre SI elle est proche de la prédiction.
        // Ça suit les yeux quand ils sont très marqués, sans jamais partir
        // dans les cheveux.
        let eyeRow = Math.round(eyeRowF);
        let bestDark = 0;
        const bandLo = Math.max(minY, Math.floor(eyeRowF - fh * 0.09));
        const bandHi = Math.min(maxY, Math.ceil(eyeRowF + fh * 0.09));
        const innerX0 = Math.floor(faceCx - fw * 0.34);
        const innerX1 = Math.ceil(faceCx + fw * 0.34);
        for (let y = bandLo; y <= bandHi; y++) {
          let darkN = 0;
          for (let x = innerX0; x <= innerX1; x++) if (dark[y * W + x]) darkN++;
          if (darkN > bestDark) {
            bestDark = darkN;
            eyeRow = y;
          }
        }
        const refined = bestDark >= Math.max(2, (innerX1 - innerX0) * 0.35);
        const eyeYf = (refined ? eyeRow : eyeRowF) / H;

        // Écart des yeux : les yeux sont écartés d'environ 34 % de la largeur
        // du visage (un peu plus qu'un tiers de la largeur de peau mesurée).
        const halfSep = (fw * 0.17) / W; // de chaque côté du centre
        state.eyeY = eyeYf;
        state.eyeSep = halfSep * 2;
        state.eyeL = { x: faceCx / W - halfSep, y: eyeYf };
        state.eyeR = { x: faceCx / W + halfSep, y: eyeYf };
        state.mouthY = (minY + fh * 0.74) / H;
        // Centre du visage : sous les yeux, comme un vrai repère facial.
        const centerX = faceCx / W;
        state.x = centerX;
        state.y = (minY + fh * 0.55) / H;

        const bw = clamp(fw / W, 0.1, 0.55);
        const bh = clamp(fh / H, 0.14, 0.72);
        const first = !state.present;
        const k = first ? 1 : 0.45;
        state.rx = lerp(state.rx, clamp(bw * 0.56, 0.08, 0.3), first ? 1 : 0.3);
        state.ry = lerp(state.ry, clamp(bh * 0.56, 0.1, 0.42), first ? 1 : 0.3);
        state.roll = lerp(state.roll, clamp(((rMass - lMass) / (sum + 1)) * 0.8, -0.45, 0.45), 0.12);
        void k;
        state.confidence = clamp(winner.score * 1.3, 0, 1);
        state.present = true;
        state.lastSeen = now;
      } else {
        state.present = now - state.lastSeen < 650;
        state.confidence = lerp(state.confidence, 0, 0.2);
      }
      return state;
    }

    return { analyze, state };
  }

  // =====================================================================
  // 2. SUIVI DES MAINS (heuristique) & POINTS D'ANCRAGE
  // =====================================================================
  function createHandTracker() {
    const W = 64;
    const H = 48;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const hands = { left: { x: 0, y: 0, present: false }, right: { x: 0, y: 0, present: false } };

    function analyze(video) {
      if (!video || video.readyState < 2 || !video.videoWidth) return hands;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const target = 3 / 4;
      let sw = vw;
      let sh = vh;
      if (vw / vh > target) sw = Math.round(vh * target);
      else sh = Math.round(vw / target);
      const sx = Math.round((vw - sw) / 2);
      const sy = Math.round((vh - sh) / 2);
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
      const data = ctx.getImageData(0, 0, W, H).data;
      let lx = 0, ly = 0, lc = 0;
      let rx = 0, ry = 0, rc = 0;
      for (let y = Math.floor(H * 0.55); y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
          const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
          if (cb < SKIN.cbMin || cb > SKIN.cbMax || cr < SKIN.crMin || cr > SKIN.crMax) continue;
          if (Math.max(r, g, b) < 40) continue;
          if (x < W / 2) {
            lx += x; ly += y; lc++;
          } else {
            rx += x; ry += y; rc++;
          }
        }
      }
      hands.left.present = lc > 12;
      hands.right.present = rc > 12;
      if (lc) {
        hands.left.x = lerp(hands.left.x || lx / lc / W, lx / lc / W, 0.4);
        hands.left.y = lerp(hands.left.y || ly / lc / H, ly / lc / H, 0.4);
      }
      if (rc) {
        hands.right.x = lerp(hands.right.x || rx / rc / W, rx / rc / W, 0.4);
        hands.right.y = lerp(hands.right.y || ry / rc / H, ry / rc / H, 0.4);
      }
      return hands;
    }

    return { analyze, hands };
  }

  // =====================================================================
  // 3. MOTEUR 3D MAISON : projection perspective + primitives
  // =====================================================================
  // Mini-scène 3D : chaque objet est une liste de facettes (quads) avec une
  // normale ; on applique une rotation XYZ, une translation, puis une
  // projection perspective. La taille à l'écran est réglée par « scale »
  // (pixels par unité du monde).
  function rotate3(p, rx, ry, rz) {
    let [x, y, z] = p;
    // rotation X
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    // rotation Y
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    // rotation Z
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    return [x, y, z];
  }

  // Projette un point (cx0, cy0 = centre écran, f = distance focale en px)
  function project(p, cx0, cy0, f) {
    const z = p[2] + f;
    const s = f / (z <= 1 ? 1 : z);
    return [cx0 + p[0] * s, cy0 + p[1] * s];
  }

  // Fabrique une géométrie à partir de facettes décrites en coordonnées monde.
  // Chaque facette : { pts: [[x,y,z], ...], color, alpha, stroke }
  function drawMesh(ctx2, facets, opts) {
    // « scale » = pixels à l'écran pour une unité du monde.
    // La perspective est calculée avec la focale f, puis multipliée par scale.
    const { cx, cy, scale, rx = 0, ry = 0, rz = 0, light = [0.3, -0.6, 1] } = opts;
    const f = opts.f || 1400;
    const ll = Math.hypot(light[0], light[1], light[2]) || 1;
    const L = [light[0] / ll, light[1] / ll, light[2] / ll];

    // 1. Transformation de toutes les facettes une seule fois
    const prepared = facets.map((facet) => {
      const pts3 = facet.pts.map((p) => rotate3([p[0], p[1], p[2]], rx, ry, rz));
      let cz = 0;
      for (const p of pts3) cz += p[2];
      cz /= pts3.length;
      const pts2 = pts3.map((p) => {
        const q = project([p[0], p[1], p[2]], 0, 0, f);
        return [cx + q[0] * scale, cy + q[1] * scale];
      });
      return { facet, pts3, pts2, cz };
    });

    // 2. Tri du plus lointain au plus proche (algorithme du peintre) : en
    //    convention caméra, z négatif = proche. On dessine donc d'abord les
    //    z les plus grands.
    prepared.sort((a, b2) => b2.cz - a.cz);

    // 3. Dessin
    for (const { facet, pts2 } of prepared) {
      // Culling : uniquement les faces orientées vers l'arrière
      if (!facet.doubleSided && facet.normal) {
        const n = rotate3(facet.normal, rx, ry, rz);
        if (n[2] > 0.06) continue;
      }
      ctx2.beginPath();
      ctx2.moveTo(pts2[0][0], pts2[0][1]);
      for (let i = 1; i < pts2.length; i++) ctx2.lineTo(pts2[i][0], pts2[i][1]);
      ctx2.closePath();
      if (facet.color) {
        let color = facet.color;
        if (facet.normal) {
          const n = rotate3(facet.normal, rx, ry, rz);
          const dot = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
          const k = 0.62 + 0.38 * dot;
          const m = /^#([0-9a-f]{6})$/i.exec(color);
          if (m) {
            const num = parseInt(m[1], 16);
            const r = clamp(Math.round(((num >> 16) & 255) * k), 0, 255);
            const g = clamp(Math.round(((num >> 8) & 255) * k), 0, 255);
            const b = clamp(Math.round((num & 255) * k), 0, 255);
            color = 'rgb(' + r + ',' + g + ',' + b + ')';
          }
        }
        ctx2.fillStyle = color;
        ctx2.globalAlpha = facet.alpha == null ? 1 : facet.alpha;
        ctx2.fill();
        ctx2.globalAlpha = 1;
      }
      if (facet.stroke) {
        ctx2.strokeStyle = facet.stroke;
        ctx2.lineWidth = facet.lineWidth || 2;
        ctx2.stroke();
      }
    }
  }

  const MODELS = {};

  // --- Couronne 3D -------------------------------------------------------
  MODELS.crown = {
    build() {
      const facets = [];
      const R = 1;
      const N = 10;
      const gold = '#FFD24A';
      const goldDark = '#E0A800';
      // bandeau (cylindre ouvert)
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * TAU;
        const a1 = ((i + 1) / N) * TAU;
        const x0 = Math.sin(a0) * R, z0 = Math.cos(a0) * R;
        const x1 = Math.sin(a1) * R, z1 = Math.cos(a1) * R;
        const mid = (a0 + a1) / 2;
        facets.push({
          pts: [[x0, -0.18, z0], [x1, -0.18, z1], [x1, 0.18, z1], [x0, 0.18, z0]],
          color: i % 2 ? gold : goldDark,
          normal: [Math.sin(mid), 0, Math.cos(mid)],
        });
      }
      // pointes
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const a2 = a + 0.16;
        const a3 = a - 0.16;
        const h = i % 2 ? 0.42 : 0.3;
        facets.push({
          pts: [
            [Math.sin(a - 0.16) * R, 0.18, Math.cos(a - 0.16) * R],
            [Math.sin(a + 0.16) * R, 0.18, Math.cos(a + 0.16) * R],
            [Math.sin(a) * R, 0.18 + h, Math.cos(a) * R],
          ],
          color: gold,
          normal: [Math.sin(a), 0, Math.cos(a)],
          doubleSided: true,
        });
        void a2; void a3;
      }
      // perles
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU + TAU / N / 2;
        facets.push({
          pts: [
            [Math.sin(a) * R * 1.02, 0.02, Math.cos(a) * R * 1.02],
            [Math.sin(a + 0.1) * R * 1.02, 0.08, Math.cos(a + 0.1) * R * 1.02],
            [Math.sin(a) * R * 1.02, 0.14, Math.cos(a) * R * 1.02],
            [Math.sin(a - 0.1) * R * 1.02, 0.08, Math.cos(a - 0.1) * R * 1.02],
          ],
          color: i % 3 === 0 ? '#FF4D8D' : '#FFF3B0',
          normal: [Math.sin(a), 0, Math.cos(a)],
          doubleSided: true,
        });
      }
      return facets;
    },
  };

  // --- Chapeau haut-de-forme 3D -----------------------------------------
  MODELS.tophat = {
    build() {
      const facets = [];
      const N = 12;
      const dark = '#241b2f';
      const band = '#FF4D8D';
      // rebord
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * TAU;
        const a1 = ((i + 1) / N) * TAU;
        const r0 = 1.45, r1 = 0.92;
        const mid = (a0 + a1) / 2;
        facets.push({
          pts: [
            [Math.sin(a0) * r0, 0.06, Math.cos(a0) * r0],
            [Math.sin(a1) * r0, 0.06, Math.cos(a1) * r0],
            [Math.sin(a1) * r1, 0.06, Math.cos(a1) * r1],
            [Math.sin(a0) * r1, 0.06, Math.cos(a0) * r1],
          ],
          color: '#1a1424',
          normal: [0, -1, 0],
          doubleSided: true,
        });
        void mid;
        // cylindre
        facets.push({
          pts: [
            [Math.sin(a0) * 0.92, 0.06, Math.cos(a0) * 0.92],
            [Math.sin(a1) * 0.92, 0.06, Math.cos(a1) * 0.92],
            [Math.sin(a1) * 0.92, -0.95, Math.cos(a1) * 0.92],
            [Math.sin(a0) * 0.92, -0.95, Math.cos(a0) * 0.92],
          ],
          color: i % 2 ? dark : '#2e2440',
          normal: [Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)],
        });
        // galon rose
        facets.push({
          pts: [
            [Math.sin(a0) * 0.94, -0.05, Math.cos(a0) * 0.94],
            [Math.sin(a1) * 0.94, -0.05, Math.cos(a1) * 0.94],
            [Math.sin(a1) * 0.94, -0.24, Math.cos(a1) * 0.94],
            [Math.sin(a0) * 0.94, -0.24, Math.cos(a0) * 0.94],
          ],
          color: band,
          normal: [Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)],
        });
      }
      return facets;
    },
  };

  // --- Glasses / lunettes 3D (monture) ----------------------------------
  MODELS.glasses = {
    build() {
      const facets = [];
      const w = '#FFD24A';
      const lens = 'rgba(80, 190, 255, 0.30)';
      const box = (cx, cy, cz, sx, sy, sz, color) => {
        // 6 faces d'une boîte
        const X = sx, Y = sy, Z = sz;
        const v = [
          [-X, -Y, -Z], [X, -Y, -Z], [X, -Y, Z], [-X, -Y, Z],
          [-X, Y, -Z], [X, Y, -Z], [X, Y, Z], [-X, Y, Z],
        ].map((p) => [p[0] + cx, p[1] + cy, p[2] + cz]);
        const faces = [
          { i: [4, 5, 6, 7], n: [0, 1, 0] }, // dessus
          { i: [0, 1, 2, 3], n: [0, -1, 0] }, // dessous
          { i: [0, 1, 5, 4], n: [0, 0, -1] }, // avant
          { i: [3, 2, 6, 7], n: [0, 0, 1] }, // arrière
          { i: [0, 3, 7, 4], n: [-1, 0, 0] },
          { i: [1, 2, 6, 5], n: [1, 0, 0] },
        ];
        for (const f of faces) {
          facets.push({ pts: f.i.map((i) => v[i]), color: f.n[2] === -1 ? lens : color, normal: f.n });
        }
      };
      // deux verres + pont + branches
      box(-0.62, 0, 0, 0.42, 0.28, 0.12, w);
      box(0.62, 0, 0, 0.42, 0.28, 0.12, w);
      box(0, 0.06, 0, 0.22, 0.06, 0.1, w);
      box(-1.12, 0.02, 0.28, 0.06, 0.05, 0.34, w);
      box(1.12, 0.02, 0.28, 0.06, 0.05, 0.34, w);
      return facets;
    },
  };

  // --- Oreilles de lapin 3D + serre-tête --------------------------------
  MODELS.bunny = {
    build() {
      const facets = [];
      const fur = '#F6D7E8';
      const furDark = '#E7B7D2';
      const band = '#3b2c4a';
      const N = 14;
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * TAU;
        const a1 = ((i + 1) / N) * TAU;
        facets.push({
          pts: [
            [Math.sin(a0) * 1.05, 0, Math.cos(a0) * 1.05],
            [Math.sin(a1) * 1.05, 0, Math.cos(a1) * 1.05],
            [Math.sin(a1) * 1.05, 0.12, Math.cos(a1) * 1.05],
            [Math.sin(a0) * 1.05, 0.12, Math.cos(a0) * 1.05],
          ],
          color: band,
          normal: [Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)],
          doubleSided: true,
        });
      }
      const ear = (ox, tilt) => {
        const segs = 8;
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const w0 = Math.sin(Math.PI * t0) * 0.24 + 0.06;
          const w1 = Math.sin(Math.PI * t1) * 0.24 + 0.06;
          const y0 = 0.1 + t0 * 1.25;
          const y1 = 0.1 + t1 * 1.25;
          const z0 = t0 * t0 * 0.18;
          const z1 = t1 * t1 * 0.18;
          const x0 = ox + Math.sin(tilt) * t0 * 0.28;
          const x1 = ox + Math.sin(tilt) * t1 * 0.28;
          facets.push({
            pts: [
              [x0 - w0, y0, z0],
              [x0 + w0, y0, z0],
              [x1 + w1, y1, z1],
              [x1 - w1, y1, z1],
            ],
            color: i % 2 ? fur : furDark,
            normal: [0, 0, -1],
            doubleSided: true,
          });
        }
      };
      ear(-0.42, -0.22);
      ear(0.42, 0.22);
      return facets;
    },
  };

  // --- Masque / visière néon (pilote de course) -------------------------
  MODELS.visor = {
    build() {
      const facets = [];
      // Visière : portion de cylindre qui entoure le haut du visage.
      // a va de -75° à +75° (0 = plein devant la caméra).
      const N = 14;
      const aMin = -1.32;
      const aMax = 1.32;
      const radius = 1.02;
      for (let i = 0; i < N; i++) {
        const a0 = aMin + ((aMax - aMin) * i) / N;
        const a1 = aMin + ((aMax - aMin) * (i + 1)) / N;
        const mid = (a0 + a1) / 2;
        // Coordonnées : x = sin(a) (gauche/droite), z = -cos(a) (devant = -z)
        facets.push({
          pts: [
            [Math.sin(a0) * radius, 0.30, -Math.cos(a0) * radius],
            [Math.sin(a1) * radius, 0.30, -Math.cos(a1) * radius],
            [Math.sin(a1) * radius * 0.96, -0.26, -Math.cos(a1) * radius * 0.96],
            [Math.sin(a0) * radius * 0.96, -0.26, -Math.cos(a0) * radius * 0.96],
          ],
          color: i % 2 ? '#00E5FF' : '#1FB6FF',
          alpha: 0.55,
          normal: [Math.sin(mid), 0, -Math.cos(mid)],
          doubleSided: true,
        });
      }
      // Bordure lumineuse en haut et en bas
      for (let i = 0; i < N; i++) {
        const a0 = aMin + ((aMax - aMin) * i) / N;
        const a1 = aMin + ((aMax - aMin) * (i + 1)) / N;
        facets.push({
          pts: [
            [Math.sin(a0) * radius, 0.30, -Math.cos(a0) * radius],
            [Math.sin(a1) * radius, 0.30, -Math.cos(a1) * radius],
            [Math.sin(a1) * radius, 0.24, -Math.cos(a1) * radius],
            [Math.sin(a0) * radius, 0.24, -Math.cos(a0) * radius],
          ],
          color: '#8CF6FF',
          doubleSided: true,
        });
        facets.push({
          pts: [
            [Math.sin(a0) * radius * 0.96, -0.20, -Math.cos(a0) * radius * 0.96],
            [Math.sin(a1) * radius * 0.96, -0.20, -Math.cos(a1) * radius * 0.96],
            [Math.sin(a1) * radius * 0.96, -0.26, -Math.cos(a1) * radius * 0.96],
            [Math.sin(a0) * radius * 0.96, -0.26, -Math.cos(a0) * radius * 0.96],
          ],
          color: '#8CF6FF',
          doubleSided: true,
        });
      }
      return facets;
    },
  };

  function getModel(name) {
    const m = MODELS[name];
    if (!m) return null;
    if (!m.cache) m.cache = m.build();
    return m.cache;
  }

  // =====================================================================
  // 4. MOTEUR D'EFFETS 2D
  // =====================================================================
  // Chaque effet reçoit (ctx, frame) où frame contient :
  //   w, h        : taille du canvas (px)
  //   face        : état du suivi (x,y,rx,ry,roll,confidence,present)
  //   hands       : positions des mains
  //   t           : temps (s) pour les animations
  //   quality     : 0..1 (réglage de puissance)
  function roundRect(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  const EFFECTS = {};

  // ---------- Effets « filtre » classiques (rétrocompatibles) ----------
  EFFECTS.aucun = { label: 'Aucun', kind: 'filtre', draw() {} };
  EFFECTS.sepia = {
    label: 'Sépia', kind: 'filtre', css: 'sepia(0.45) saturate(1.5) contrast(1.05)', draw() {},
  };
  EFFECTS.nb = {
    label: 'Noir & blanc', kind: 'filtre', css: 'grayscale(1) contrast(1.18)', draw() {},
  };
  EFFECTS.vif = {
    label: 'Vif', kind: 'filtre', css: 'saturate(1.9) hue-rotate(-12deg)', draw() {},
  };
  EFFECTS.doux = {
    label: 'Doux', kind: 'filtre', css: 'contrast(1.2) brightness(1.08) saturate(0.85)', draw() {},
  };

  // ---------- Réalité augmentée 2D ----------
  function faceBox(frame) {
    const { w, h, face } = frame;
    const eyeNorm = typeof face.eyeY === 'number' ? face.eyeY : face.y - face.ry * 0.12;
    // Milieu réel des deux yeux : c'est le point d'ancrage des lunettes et du
    // masque. S'il n'est pas mesuré, on retombe sur le centre du visage.
    const eyeMidX =
      face.eyeL && face.eyeR ? ((face.eyeL.x + face.eyeR.x) / 2) * w : face.x * w;
    const eyeSep = face.eyeL && face.eyeR ? Math.abs(face.eyeR.x - face.eyeL.x) * w : face.rx * w * 0.44;
    return {
      cx: face.x * w,
      cy: face.y * h,
      rx: face.rx * w,
      ry: face.ry * h,
      eyeY: eyeNorm * h,
      eyeX: eyeMidX,
      eyeSep,
      mouthY: typeof face.mouthY === 'number' && face.mouthY > 0 ? face.mouthY * h : face.y * h + face.ry * h * 0.45,
      topY: (face.y - face.ry) * h,
    };
  }

  EFFECTS.couronne = {
    label: 'Couronne 3D', kind: 'ar', model: 'crown',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present || face.confidence < 0.1) return;
      const b = faceBox(frame);
      drawMesh(c, getModel('crown'), {
        cx: b.cx + Math.sin(frame.t * 0.9) * 2,
        cy: b.topY - b.ry * 0.02 + Math.sin(frame.t * 1.6) * 2,
        scale: b.rx * 0.72,
        rz: face.roll,
        ry: Math.sin(frame.t * 0.6) * 0.25,
        rx: Math.PI - 0.16,
        f: 1400,
      });
    },
  };

  EFFECTS.chapeau = {
    label: 'Chapeau 3D', kind: 'ar', model: 'tophat',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present || face.confidence < 0.1) return;
      const b = faceBox(frame);
      drawMesh(c, getModel('tophat'), {
        cx: b.cx,
        cy: b.topY - b.ry * 0.06,
        scale: b.rx * 0.52,
        rz: face.roll * 0.8,
        ry: Math.sin(frame.t * 0.5) * 0.3,
        rx: -0.22,
        f: 1400,
      });
    },
  };

  EFFECTS.lunettes = {
    label: 'Lunettes 3D', kind: 'ar', model: 'glasses',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present || face.confidence < 0.1) return;
      const b = faceBox(frame);
      drawMesh(c, getModel('glasses'), {
        cx: b.eyeX,
        cy: b.eyeY,
        scale: Math.max(b.rx * 0.44, b.eyeSep * 1.75),
        rz: face.roll,
        ry: Math.sin(frame.t * 0.4) * 0.12,
        rx: -0.05,
        f: 1500,
        light: [0.2, -0.5, -1],
      });
    },
  };

  EFFECTS.lapin = {
    label: 'Oreilles de lapin', kind: 'ar', model: 'bunny',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present || face.confidence < 0.1) return;
      const b = faceBox(frame);
      drawMesh(c, getModel('bunny'), {
        cx: b.cx,
        cy: b.topY + b.ry * 0.10,
        scale: b.rx * 0.55,
        rz: face.roll,
        ry: Math.sin(frame.t * 0.7) * 0.2,
        // Le modèle a les oreilles vers -Y ; on retourne pour qu'elles
        // pointent vers le haut de l'écran (comme la couronne).
        rx: Math.PI - 0.12,
        f: 1500,
      });
    },
  };

  // ---------- Réalité augmentée : éléments dessinés ----------
  EFFECTS.auréole = {
    label: 'Auréole', kind: 'ar',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present) return;
      const b = faceBox(frame);
      c.save();
      c.translate(b.cx, b.topY - b.ry * 0.28);
      c.rotate(face.roll);
      c.strokeStyle = '#FFE066';
      c.lineWidth = Math.max(3, b.rx * 0.11);
      c.shadowColor = '#FFD24A';
      c.shadowBlur = 24;
      c.beginPath();
      c.ellipse(0, 0, b.rx * 0.75, b.rx * 0.24, 0, 0, TAU);
      c.stroke();
      c.restore();
    },
  };

  EFFECTS.yeux = {
    label: 'Yeux de robot', kind: 'ar',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present) return;
      const b = faceBox(frame);
      const eyeW = b.rx * 0.42;
      const eyeH = b.rx * 0.2;
      const sep = b.eyeSep * 0.5;
      c.save();
      c.translate(b.eyeX, b.eyeY);
      c.rotate(face.roll);
      for (const s of [-1, 1]) {
        const x = s * sep - eyeW / 2;
        roundRect(c, x, -eyeH / 2, eyeW, eyeH, eyeH / 2);
        c.fillStyle = 'rgba(10, 14, 24, 0.85)';
        c.fill();
        c.strokeStyle = '#00E5FF';
        c.lineWidth = Math.max(2, b.rx * 0.05);
        c.shadowColor = '#00E5FF';
        c.shadowBlur = 16;
        c.stroke();
        c.shadowBlur = 0;
        // pupille animée
        const px = clamp(Math.sin(frame.t * 1.3 + s) * b.rx * 0.1, -eyeW / 2, eyeW / 2);
        c.beginPath();
        c.arc(x + eyeW / 2 + px, 0, eyeH * 0.28, 0, TAU);
        c.fillStyle = '#8CF6FF';
        c.fill();
      }
      c.restore();
    },
  };

  EFFECTS.masque = {
    label: 'Masque néon', kind: 'ar', model: 'visor',
    draw(c, frame) {
      const { face } = frame;
      if (!face.present) return;
      const b = faceBox(frame);
      drawMesh(c, getModel('visor'), {
        cx: b.eyeX,
        cy: b.eyeY + b.ry * 0.02,
        scale: b.rx * 0.94,
        rz: face.roll,
        ry: Math.sin(frame.t * 0.5) * 0.12,
        rx: 0.04,
        f: 1500,
      });
      // reflet animé
      c.save();
      c.globalAlpha = 0.35;
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.beginPath();
      const yy = b.eyeY + Math.sin(frame.t * 1.4) * b.ry * 0.12;
      c.moveTo(b.cx - b.rx * 0.9, yy);
      c.lineTo(b.cx + b.rx * 0.9, yy - b.ry * 0.1);
      c.stroke();
      c.restore();
    },
  };

  EFFECTS.explosion = {
    label: 'Explosion (main)', kind: 'ar',
    draw(c, frame) {
      const hd = frame.hands.right.present ? frame.hands.right : frame.hands.left.present ? frame.hands.left : null;
      if (!hd) return;
      const x = hd.x * frame.w;
      const y = hd.y * frame.h;
      const t = frame.t;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU + t * 2;
        const r = 20 + ((t * 90 + i * 13) % 70);
        const alpha = 1 - ((t * 90 + i * 13) % 70) / 70;
        c.save();
        c.globalAlpha = alpha * 0.85;
        c.fillStyle = i % 2 ? '#FFD24A' : '#FF4D8D';
        c.shadowColor = '#FFD24A';
        c.shadowBlur = 14;
        c.beginPath();
        c.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 4 + 7 * (1 - alpha), 0, TAU);
        c.fill();
        c.restore();
      }
      c.save();
      c.globalAlpha = 0.5;
      c.strokeStyle = '#FFD24A';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(x, y, 26 + Math.sin(t * 6) * 4, 0, TAU);
      c.stroke();
      c.restore();
    },
  };

  // ---------- Effets avec « IA » locale (segmentation / pixels) ----------
  // Le flou d'arrière-plan isole le visage : le centre reste net, le pourtour
  // est flouté. C'est notre « segmentation » maison, gratuite et hors ligne.
  // Portrait flou : segmentation douce par région d'intérêt. Le rendu
  // principal dessine l'image entière floutée puis le visage net (pipeline
  // « isolate ») ; aucun dessin supplémentaire n'est nécessaire ici.
  EFFECTS.portrait = {
    label: 'Portrait flou', kind: 'ia',
    isolate: true,
    draw() {},
  };

  EFFECTS.stickers = {
    label: 'Étoiles & étincelles', kind: 'ia',
    draw(c, frame) {
      const { face, w, h } = frame;
      const t = frame.t;
      const cx = face.present ? face.x * w : w / 2;
      const cy = face.present ? face.y * h : h / 2;
      const r = face.present ? face.rx * w * 1.5 : w * 0.3;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + t * 0.45;
        const x = cx + Math.cos(a) * r * (1.05 + 0.12 * Math.sin(t * 2 + i));
        const y = cy + Math.sin(a) * r * 0.78;
        const s = 7 + 5 * Math.sin(t * 3 + i * 1.7);
        c.save();
        c.translate(x, y);
        c.rotate(t * 1.2 + i);
        c.fillStyle = i % 3 === 0 ? '#FF4D8D' : i % 3 === 1 ? '#FFD24A' : '#6EF3FF';
        c.shadowColor = c.fillStyle;
        c.shadowBlur = 12;
        c.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * TAU;
          const ang2 = ang + TAU / 8;
          c.lineTo(Math.cos(ang) * s, Math.sin(ang) * s);
          c.lineTo(Math.cos(ang2) * s * 0.34, Math.sin(ang2) * s * 0.34);
        }
        c.closePath();
        c.fill();
        c.restore();
      }
    },
  };

  // Vision thermique « maison » : filtre pixel par pixel (petit et rapide).
  EFFECTS.thermique = {
    label: 'Vision thermique', kind: 'ia', pixel: true, thermal: true,
    draw(c, frame) {
      const { w, h, face } = frame;
      if (face.present) {
        // réticule sur le visage
        c.save();
        c.strokeStyle = 'rgba(255,255,255,0.8)';
        c.lineWidth = 2;
        const b = faceBox(frame);
        c.beginPath();
        c.arc(b.cx, b.cy, Math.max(b.rx, b.ry) * 1.1, 0, TAU);
        c.stroke();
        c.beginPath();
        c.moveTo(b.cx - b.rx * 1.3, b.cy);
        c.lineTo(b.cx - b.rx * 0.9, b.cy);
        c.moveTo(b.cx + b.rx * 0.9, b.cy);
        c.lineTo(b.cx + b.rx * 1.3, b.cy);
        c.stroke();
        c.restore();
      }
      void w; void h;
    },
  };

  EFFECTS.pixel = {
    label: 'Pixel art', kind: 'ia', pixel: true, mosaic: 10,
    draw() {},
  };

  EFFECTS.comic = {
    label: 'BD / Comic', kind: 'ia', pixel: true, comic: true,
    draw(c, frame) {
      const { w, h } = frame;
      // trame de points discrets pour l'effet imprimé
      c.save();
      c.globalAlpha = 0.08;
      c.fillStyle = '#000';
      for (let y = 0; y < h; y += 8) {
        for (let x = (y / 8) % 2 ? 0 : 4; x < w; x += 8) c.fillRect(x, y, 1.6, 1.6);
      }
      c.restore();
    },
  };

  // =====================================================================
  // 5. APPLICATEUR : le rendu complet d'une frame
  // =====================================================================
  function createRenderer(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const small = document.createElement('canvas');
    small.width = 160;
    small.height = 120;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    // Copie de travail : indispensable pour lire l'image du canvas principal
    // sans « drawImage(canvas, ...) » sur lui-même (source = destination).
    const work = document.createElement('canvas');
    work.width = 2;
    work.height = 2;
    const wctx = work.getContext('2d', { willReadFrequently: true });

    function applyPixelEffect(effect, w, h, t) {
      if (effect.id === 'thermique' || effect.thermal) {
        const sw = small.width;
        const sh = small.height;
        // On copie d'abord la frame dans un canvas de travail
        if (work.width !== canvas.width || work.height !== canvas.height) {
          work.width = canvas.width;
          work.height = canvas.height;
        }
        wctx.clearRect(0, 0, work.width, work.height);
        wctx.drawImage(canvas, 0, 0);
        sctx.imageSmoothingEnabled = true;
        sctx.drawImage(work, 0, 0, sw, sh);
        const img = sctx.getImageData(0, 0, sw, sh);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const v = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
          // palette froid → chaud
          d[i] = clamp(255 * Math.min(1, v * 1.9), 0, 255);
          d[i + 1] = clamp(255 * Math.max(0, v * 1.9 - 0.7), 0, 255);
          d[i + 2] = clamp(180 * Math.max(0, 0.75 - v * 1.4) + 30, 0, 255);
        }
        sctx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(small, 0, 0, w, h);
      } else if (effect.mosaic) {
        if (work.width !== canvas.width || work.height !== canvas.height) {
          work.width = canvas.width;
          work.height = canvas.height;
        }
        wctx.clearRect(0, 0, work.width, work.height);
        wctx.drawImage(canvas, 0, 0);
        sctx.imageSmoothingEnabled = false;
        sctx.drawImage(work, 0, 0, small.width, small.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
      } else if (effect.comic) {
        small.width = 240;
        small.height = 180;
        if (work.width !== canvas.width || work.height !== canvas.height) {
          work.width = canvas.width;
          work.height = canvas.height;
        }
        wctx.clearRect(0, 0, work.width, work.height);
        wctx.drawImage(canvas, 0, 0);
        sctx.drawImage(work, 0, 0, small.width, small.height);
        const img = sctx.getImageData(0, 0, small.width, small.height);
        const d = img.data;
        // seuillage par canal + contours sombres
        for (let i = 0; i < d.length; i += 4) {
          const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
          const q = v > 150 ? 255 : v > 90 ? 170 : v > 40 ? 90 : 20;
          d[i] = q; d[i + 1] = q; d[i + 2] = q;
        }
        sctx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        void t;
      }
    }

    // Dessine une frame vidéo avec l'effet courant.
    // opts : { w, h, mirror, effectId, face, hands, t }
    function render(video, opts) {
      const { w, h } = opts;
      const effectId = opts.effectId || 'aucun';
      const effect = EFFECTS[effectId] || EFFECTS.aucun;
      ctx.save();
      ctx.filter = 'none';

      // 1. Cadrage 3:4 de la source vidéo
      const vw = video.videoWidth || 4;
      const vh = video.videoHeight || 3;
      const target = 3 / 4;
      let sw = vw;
      let sh = vh;
      if (vw / vh > target) sw = Math.round(vh * target);
      else sh = Math.round(vw / target);
      const sx = Math.round((vw - sw) / 2);
      const sy = Math.round((vh - sh) / 2);

      // Dessine la vidéo (avec miroir éventuel) dans le contexte courant
      const drawVideo = (filter) => {
        ctx.save();
        ctx.filter = filter || 'none';
        if (opts.mirror) {
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
        ctx.restore();
      };

      if (effect.isolate) {
        // --- Portrait flou : tout flou, puis le visage redessiné net ---
        drawVideo((effect.css ? effect.css + ' ' : '') + 'blur(' + Math.round(w * 0.022) + 'px)');
        if (opts.face && opts.face.present) {
          const f = opts.face;
          const fc = opts.mirror ? 1 - f.x : f.x;
          const cx = fc * w;
          const cy = (typeof f.eyeY === 'number' ? f.eyeY : f.y) * h;
          const r = Math.max(f.rx * w, f.ry * h) * 1.45;
          // disque net
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(r, 12), 0, TAU);
          ctx.clip();
          drawVideo(effect.css || 'none');
          ctx.restore();
          // fondu progressif : entre 82 % et 100 % du rayon, on réintroduit
          // l'image floue pour éviter une transition en « pastille ».
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(r, 12), 0, TAU);
          ctx.arc(cx, cy, Math.max(r, 12) * 0.8, 0, TAU, true);
          ctx.clip('evenodd');
          ctx.filter = (effect.css ? effect.css + ' ' : '') + 'blur(' + Math.round(w * 0.022) + 'px)';
          if (opts.mirror) {
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
          ctx.restore();
        }
      } else {
        drawVideo(effect.css || 'none');
      }

      // 2. Effets « pixel » qui retraitent l'image déjà dessinée
      if (effect.pixel) {
        sctx.clearRect(0, 0, small.width, small.height);
        applyPixelEffect(effect, w, h, opts.t || 0);
      }

      // 4. Overlay AR (dans l'espace vidéo NON miroir → on dessert le miroir)
      const frame = {
        w, h,
        face: opts.face || { x: 0.5, y: 0.42, rx: 0.17, ry: 0.24, roll: 0, present: false, confidence: 0 },
        hands: opts.hands || { left: { present: false }, right: { present: false } },
        t: opts.t || 0,
      };
      // Les coordonnées du suivi sont calculées sur l'image non miroir.
      // Quand l'aperçu est en miroir, on inverse l'axe X des accessoires.
      if (opts.mirror) {
        const f = frame.face;
        frame.face = { ...f, x: 1 - f.x, roll: -f.roll };
        frame.hands = {
          left: { ...frame.hands.left, x: frame.hands.left.present ? 1 - frame.hands.left.x : 0 },
          right: { ...frame.hands.right, x: frame.hands.right.present ? 1 - frame.hands.right.x : 0 },
        };
      }
      if (effect.draw) effect.draw(ctx, frame);
      ctx.restore();
      return frame;
    }

    return { render, ctx, applyPixelEffect };
  }

  // =====================================================================
  // Export
  // =====================================================================
  window.AREngine = {
    version: '1.0.0',
    createFaceTracker,
    createHandTracker,
    createRenderer,
    getModel,
    MODELS,
    EFFECTS,
    drawMesh,
    helpers: { clamp, lerp, roundRect },
  };
})();
