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

function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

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
// Tous les modules dont app.js a besoin : en oublier un donne un APK qui
// démarre puis répond « module introuvable » à la première requête.
fs.mkdirSync(serverAssets, { recursive: true });
for (const file of ['app.js', 'store.js', 'realtime.js', 'accounts.js', 'account-crypto.js', 'sync.js']) {
  fs.copyFileSync(path.join(root, 'server', file), path.join(assets, `server/${file}`));
}

// --- 1 bis. Dépendances npm embarquées ------------------------------------
// Le serveur utilise `ws` (temps réel). Dans l'APK il n'y a pas de
// `node_modules` à côté du script : le module doit être livré AVEC l'APK.
// On embarque ws 7 (dernière version compatible Node 12 et sans préfixe
// `node:`), déjà présent dans le dossier nodejs/node_modules du dépôt.
const wsFrom = path.join(root, 'node_modules/ws');
const wsTo = path.join(assets, 'node_modules/ws');
if (fs.existsSync(wsFrom)) {
  removeDir(wsTo);
  copyDir(wsFrom, wsTo, (src) => !/[/\\](test|tests|benchmark)[/\\]/.test(src));
} else if (!fs.existsSync(wsTo)) {
  console.error('Module « ws » introuvable : le temps réel ne fonctionnerait pas dans l\'APK.');
  process.exit(1);
}

// --- 2. Interface web complète ------------------------------------------
copyDir(path.join(root, 'app'), appAssets);

// Le Mode Duo ouvre une seconde page : elle est embarquée aussi.

// --- 3. Vérification de compatibilité Node 12 ---------------------------
// Vrai si la ligne `index` se trouve dans un bloc try { … }.
function insideTry(code, index) {
  const lines = code.split('\n');
  let depth = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const line = lines[i];
    // On remonte : on compte les accolades et on repère un « try { ».
    for (let c = line.length - 1; c >= 0; c -= 1) {
      if (line[c] === '}') depth += 1;
      else if (line[c] === '{') {
        if (depth === 0) {
          if (/\btry\s*$/.test(line.slice(0, c).trim())) return true;
          // Autre bloc : on sort du périmètre du try éventuel.
          if (/\b(function|if|for|while|else|switch|catch)\b\s*$/.test(line.slice(0, c).trim())) return false;
          depth += 1;
        } else depth -= 1;
      }
    }
    if (depth < 0) return false;
  }
  return false;
}

const problems = [];
// Modules fournis nativement par Node 12.
const BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto',
  'dgram', 'dns', 'domain', 'events', 'fs', 'http', 'https', 'module', 'net', 'os',
  'path', 'perf_hooks', 'process', 'punycode', 'querystring', 'readline', 'repl',
  'stream', 'string_decoder', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm',
  'worker_threads', 'zlib',
]);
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
      // Node 12 ne connaît pas le préfixe « node: » (node:fs, node:http…).
      if (/require\('node:/.test(line)) problems.push(`${full}:${index + 1} require('node:…)`);
      // Tout module externe requis HORS try/catch doit être livré avec l'APK.
      // (ws appelle bufferutil / utf-8-validate dans un try/catch : optionnels.)
      const external = line.match(/require\('([^.\/][^']*)'\)/);
      if (external && !insideTry(code, index)) {
        const name = external[1].split('/')[0];
        if (!BUILTINS.has(name) && !fs.existsSync(path.join(assets, 'node_modules', name))) {
          problems.push(`${full}:${index + 1} module « ${name} » absent de l'APK`);
        }
      }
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
