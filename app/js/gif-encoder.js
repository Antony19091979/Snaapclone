// app/js/gif-encoder.js — Encodeur GIF89a maison (aucune dépendance)
// -----------------------------------------------------------------------------
// • quantification des couleurs par « median cut » sur un histogramme 5 bits ;
// • compression LZW conforme au format GIF (sous-blocs de 255 octets) ;
// • boucle infinie (extension NETSCAPE), délai par image en centièmes.
// Tout est calculé dans le navigateur : gratuit, hors ligne, sans bibliothèque.
(function () {
  'use strict';

  // ------------------------------------------------------------------
  // 1. Histogramme 5 bits par canal (32 × 32 × 32)
  // ------------------------------------------------------------------
  function buildHistogram(data) {
    const hist = new Uint32Array(32768);
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] >> 3;
      const g = data[i + 1] >> 3;
      const b = data[i + 2] >> 3;
      hist[(r << 10) | (g << 5) | b]++;
    }
    return hist;
  }

  // ------------------------------------------------------------------
  // 2. Median cut : découpe récursivement la boîte de couleurs la plus large
  // ------------------------------------------------------------------
  function medianCut(hist, maxColors) {
    const entries = [];
    for (let key = 0; key < 32768; key++) {
      const count = hist[key];
      if (!count) continue;
      entries.push({
        r: ((key >> 10) & 31) * 8 + 4,
        g: ((key >> 5) & 31) * 8 + 4,
        b: (key & 31) * 8 + 4,
        count,
      });
    }
    if (!entries.length) return [{ r: 0, g: 0, b: 0 }];

    let boxes = [{ colors: entries }];

    const rangeOf = (box) => {
      let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
      for (const c of box.colors) {
        if (c.r < rMin) rMin = c.r;
        if (c.r > rMax) rMax = c.r;
        if (c.g < gMin) gMin = c.g;
        if (c.g > gMax) gMax = c.g;
        if (c.b < bMin) bMin = c.b;
        if (c.b > bMax) bMax = c.b;
      }
      return { channel: rMax - rMin >= gMax - gMin && rMax - rMin >= bMax - bMin ? 'r' : gMax - gMin >= bMax - bMin ? 'g' : 'b', size: Math.max(rMax - rMin, gMax - gMin, bMax - bMin) };
    };

    while (boxes.length < maxColors) {
      let target = -1;
      let targetRange = null;
      let bestScore = 1;
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (box.colors.length < 2) continue;
        const range = rangeOf(box);
        // On privilégie les boîtes très peuplées et très étendues
        const score = range.size * Math.log2(box.colors.length + 1);
        if (score > bestScore) {
          bestScore = score;
          target = i;
          targetRange = range;
        }
      }
      if (target < 0) break;
      const box = boxes[target];
      const ch = targetRange.channel;
      box.colors.sort((a, b) => a[ch] - b[ch]);
      let total = 0;
      for (const c of box.colors) total += c.count;
      let acc = 0;
      let split = 0;
      for (let i = 0; i < box.colors.length; i++) {
        acc += box.colors[i].count;
        if (acc >= total / 2) {
          split = Math.min(box.colors.length - 1, Math.max(1, i));
          break;
        }
      }
      const left = box.colors.slice(0, split);
      const right = box.colors.slice(split);
      if (!left.length || !right.length) {
        boxes.splice(target, 1);
        if (left.length) boxes.push({ colors: left });
        if (right.length) boxes.push({ colors: right });
        continue;
      }
      boxes.splice(target, 1, { colors: left }, { colors: right });
    }

    // Couleur moyenne pondérée de chaque boîte
    return boxes.map((box) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (const c of box.colors) {
        r += c.r * c.count;
        g += c.g * c.count;
        b += c.b * c.count;
        n += c.count;
      }
      return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
    });
  }

  // ------------------------------------------------------------------
  // 3. Conversion pixels → indices de palette (cache 5 bits)
  // ------------------------------------------------------------------
  function mapPixels(data, palette) {
    const cache = new Int16Array(32768).fill(-1);
    const indices = new Uint8Array(data.length / 4);
    const n = palette.length;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let index = cache[key];
      if (index < 0) {
        let best = 0;
        let bestDist = Infinity;
        for (let k = 0; k < n; k++) {
          const pc = palette[k];
          const dr = r - pc.r;
          const dg = g - pc.g;
          const db = b - pc.b;
          const dist = dr * dr + dg * dg + db * db;
          if (dist < bestDist) {
            bestDist = dist;
            best = k;
            if (!dist) break;
          }
        }
        index = best;
        cache[key] = best;
      }
      indices[p] = index;
    }
    return indices;
  }

  // ------------------------------------------------------------------
  // 4. Compression LZW du format GIF
  // ------------------------------------------------------------------
  function lzwEncode(indices, minCodeSize) {
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    let nextCode = endCode + 1;
    let codeSize = minCodeSize + 1;
    let dict = new Map();
    const bytes = [];
    let bitBuffer = 0;
    let bitCount = 0;

    function emit(code) {
      bitBuffer |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        bytes.push(bitBuffer & 0xff);
        bitBuffer >>= 8;
        bitCount -= 8;
      }
    }

    emit(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = prefix * 4096 + k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (nextCode === 4096) {
        emit(clearCode);
        dict = new Map();
        nextCode = endCode + 1;
        codeSize = minCodeSize + 1;
      } else {
        if (nextCode >= 1 << codeSize) codeSize++;
        dict.set(key, nextCode++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(endCode);
    if (bitCount > 0) bytes.push(bitBuffer & 0xff);
    return bytes;
  }

  // Découpe en sous-blocs de 255 octets maximum
  function subBlocks(bytes) {
    const out = [];
    let i = 0;
    while (i < bytes.length) {
      const size = Math.min(255, bytes.length - i);
      out.push(size);
      for (let k = 0; k < size; k++) out.push(bytes[i + k]);
      i += size;
    }
    out.push(0);
    return out;
  }

  function bitsFor(count) {
    let bits = 1;
    while (1 << bits < count) bits++;
    return Math.max(2, bits);
  }

  // ------------------------------------------------------------------
  // 5. Assemblage du fichier GIF89a
  // ------------------------------------------------------------------
  // frames : [{ data: Uint8ClampedArray RGBA, delay: centièmes }]
  function encodeGIF({ width, height, frames, loop = 0, maxColors = 255 }) {
    if (!frames || !frames.length) throw new Error('Aucune image à encoder.');
    const out = [];
    const push = (...vals) => { for (const v of vals) out.push(v); };
    const pushStr = (s) => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
    const pushShort = (v) => { out.push(v & 0xff, (v >> 8) & 0xff); };

    pushStr('GIF89a');
    // Écran logique : pas de table globale (chaque image a la sienne)
    pushShort(width);
    pushShort(height);
    push(0x00, 0, 0);

    // Boucle infinie
    if (loop >= 0) {
      push(0x21, 0xff, 0x0b);
      pushStr('NETSCAPE2.0');
      push(0x03, 0x01);
      pushShort(loop);
      push(0x00);
    }

    for (const frame of frames) {
      const palette = medianCut(buildHistogram(frame.data), Math.min(maxColors, 255));
      const size = Math.max(2, palette.length);
      const bits = bitsFor(size);
      const tableSize = 1 << bits;
      const indices = mapPixels(frame.data, palette);

      // Contrôle graphique : délai
      const delay = Math.max(1, Math.round((frame.delay == null ? 10 : frame.delay)));
      push(0x21, 0xf9, 0x04, 0x00);
      pushShort(delay);
      push(0x00, 0x00);

      // Descripteur d'image avec table de couleurs locale
      push(0x2c);
      pushShort(0);
      pushShort(0);
      pushShort(width);
      pushShort(height);
      push(0x80 | (bits - 1));

      // Table locale
      for (let i = 0; i < tableSize; i++) {
        const c = palette[i] || { r: 0, g: 0, b: 0 };
        push(c.r, c.g, c.b);
      }

      const minCodeSize = Math.max(2, bits);
      push(minCodeSize);
      const compressed = lzwEncode(indices, minCodeSize);
      for (const b of subBlocks(compressed)) push(b);
    }

    push(0x3b); // fin de fichier
    return new Uint8Array(out);
  }

  // ------------------------------------------------------------------
  // 6. Décodage minimal (utile pour les tests et l'import)
  // ------------------------------------------------------------------
  function decodeGIFDecodeLZW(minCodeSize, bytes) {
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let dict = [];
    const reset = () => {
      dict = [];
      for (let i = 0; i < clearCode; i++) dict.push([i]);
      dict.push(null, null); // clair, fin
      codeSize = minCodeSize + 1;
    };
    reset();
    const out = [];
    let bitBuffer = 0;
    let bitCount = 0;
    let pos = 0;
    let prev = null;
    while (true) {
      while (bitCount < codeSize && pos < bytes.length) {
        bitBuffer |= bytes[pos++] << bitCount;
        bitCount += 8;
      }
      if (bitCount < codeSize) break;
      const code = bitBuffer & ((1 << codeSize) - 1);
      bitBuffer >>= codeSize;
      bitCount -= codeSize;
      if (code === clearCode) { reset(); prev = null; continue; }
      if (code === endCode) break;
      let entry;
      if (code < dict.length && dict[code]) entry = dict[code];
      else if (prev) entry = prev.concat([prev[0]]);
      else break;
      for (const v of entry) out.push(v);
      if (prev && dict.length < 4096) {
        dict.push(prev.concat([entry[0]]));
        if (dict.length === 1 << codeSize && codeSize < 12) codeSize++;
      }
      prev = entry;
    }
    return out;
  }

  window.GIFEncoder = { encodeGIF, medianCut, buildHistogram, mapPixels, lzwEncode, decodeGIFDecodeLZW };
})();
