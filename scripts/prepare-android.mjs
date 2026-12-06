// scripts/prepare-android.mjs
// Prépare l'APK : copie le serveur et l'interface Snaap dans les ressources
// Android, et vérifie qu'il ne reste aucun code incompatible avec Node 12
// (la version embarquée par nodejs-mobile).
//
// Usage : node scripts/prepare-android.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'android/app/src/main/nodejs');
const appAssets = path.join(assets, 'app');
const serverAssets = path.join(assets, 'server');

function copyDir(from, to, filter = () => true) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (!filter(src, entry)) continue;
    if (entry.isDirectory()) copyDir(src, dst, filter);
    else fs.copyFileSync(src, dst);
  }
}

// --- 1. Serveur (le même code que sur PC) --------------------------------
fs.mkdirSync(serverAssets, { recursive: true });
for (const file of ['app.js', 'store.js', 'realtime.js']) {
  fs.copyFileSync(path.join(root, 'server', file), path.join(assets, `server/${file}`));
}

// --- 2. Interface web complète ------------------------------------------
copyDir(path.join(root, 'app'), appAssets);

// Le Mode Duo ouvre une seconde page : elle est embarquée aussi.

// --- 3. Vérification de compatibilité Node 12 ---------------------------
const problems = [];
function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scan(full);
      continue;
    }
    if (!/\.(js|mjs)$/.test(entry.name)) continue;
    const code = fs.readFileSync(full, 'utf8');
    const lines = code.split('\n');
    lines.forEach((line, index) => {
      // Commentaires et chaînes d'URL exclus par prudence : on signale, on ne casse pas.
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (/\.at\(-?\d+\)/.test(line)) problems.push(`${full}:${index + 1} Array.at()`);
      if (/\?\?/.test(line)) problems.push(`${full}:${index + 1} ?? (nullish)`);
      if (/(\w)\?\.\w/.test(line) && !/http/.test(line)) problems.push(`${full}:${index + 1} optional chaining`);
      if (/replaceAll\(/.test(line)) problems.push(`${full}:${index + 1} replaceAll()`);
    });
  }
}
scan(assets);

if (problems.length) {
  console.error('Code incompatible avec Node 12 (nodejs-mobile) :');
  for (const p of problems) console.error('  ' + p.replace(root + '/', ''));
  process.exit(1);
}

// --- 4. Petit inventaire -------------------------------------------------
function size(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? size(full) : fs.statSync(full).size;
  }
  return total;
}
const kb = Math.round(size(assets) / 1024);
console.log(`Ressources Android prêtes : ${kb} Ko (serveur + interface, sans duplication).`);
console.log(`  ${path.relative(root, assets)}`);
