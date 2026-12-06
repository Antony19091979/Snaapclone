// scripts/release-section.mjs
// Ajoute ou remplace UNE section du corps d'une release GitHub, sans jamais
// toucher aux autres. Nécessaire parce que les workflows Android et Windows
// publient en parallèle : sans cela, le dernier arrivé efface le texte de
// l'autre (l'APK disparaissait du corps de la v1.5.3).
//
// Usage : node scripts/release-section.mjs <tag> <section> <fichier.md>
//   node scripts/release-section.mjs v1.5.3 android android-release-body.md
//
// Les sections sont délimitées par des commentaires HTML invisibles :
//   <!-- SECTION:android --> … <!-- /SECTION:android -->
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const [tag, section, file] = process.argv.slice(2);

// En cas d'échec, un message lisible suffit : pas de pile d'exceptions.
process.on('uncaughtException', (error) => {
  console.error(String(error && error.message ? error.message : error));
  process.exit(1);
});
if (process.env.DEBUG_SECTION) console.log('cible :', process.env.GITHUB_REPOSITORY || ':owner/:repo');
if (!tag || !section || !file) {
  console.error('Usage : node scripts/release-section.mjs <tag> <section> <fichier>');
  process.exit(2);
}
// Le corps d'une release ne dépasse jamais cette taille : garde-fou.
const MAX_BODY = 120000;
if (!fs.existsSync(file)) {
  console.error(`Fichier introuvable : ${file}`);
  process.exit(2);
}

// « :owner/:repo » est résolu par gh d'après le dépôt courant.
const repo = process.env.GITHUB_REPOSITORY ? process.env.GITHUB_REPOSITORY : ':owner/:repo';
if (process.env.GITHUB_REPOSITORY && !process.env.GITHUB_REPOSITORY.includes('/')) {
  console.error('GITHUB_REPOSITORY invalide : ' + process.env.GITHUB_REPOSITORY);
  process.exit(2);
}
const open = `<!-- SECTION:${section} -->`;
const close = `<!-- /SECTION:${section} -->`;

function gh(args, input) {
  try {
    return execFileSync('gh', args, {
      encoding: 'utf8',
      input,
      env: process.env,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    const detail = String(error.stderr || error.message || '').trim();
    console.error(`gh ${args.slice(0, 3).join(' ')} : ${detail || 'échec'}`);
    throw new Error('Commande gh en échec.');
  }
}

// 1. Corps actuel de la release (vide si elle n'existe pas encore).
//    On interroge par tag PUIS on retente par identifiant : selon le contexte,
//    gh peut ne pas résoudre un tag qui ne pointe pas sur la branche courante.
let body = '';
function findRelease() {
  const queries = [
    `repos/${repo}/releases/tags/${tag}`,
    `repos/${repo}/releases?per_page=30`,
  ];
  for (const query of queries) {
    try {
      if (query.endsWith('per_page=30')) {
        const list = JSON.parse(gh(['api', query]));
        const found = list.find((item) => item.tag_name === tag);
        if (found) return found;
      } else {
        return JSON.parse(gh(['api', query]));
      }
    } catch {
      // On essaie la requête suivante.
    }
  }
  return null;
}

const release = findRelease();
let releaseId = release ? release.id : null;
body = release && release.body ? release.body.trim() : '';
let exists = Boolean(release);
if (!exists) {
  // On crée la release sans texte : l'autre workflow (ou cette section)
  // remplira le corps. Les fichiers sont joints par leurs workflows.
  gh(['release', 'create', tag, '--title', `Snaap ${tag.replace(/^v/, '')}`, '--notes', '']);
  const created = findRelease();
  if (created) releaseId = created.id;
  body = '';
}
if (!releaseId) {
  console.error(`Release ${tag} introuvable ou non créée.`);
  process.exit(1);
}

// 2. Retirer l'ancienne version de CETTE section (les autres restent).
if (body.includes(open) && body.includes(close)) {
  const before = body.slice(0, body.indexOf(open));
  const after = body.slice(body.indexOf(close) + close.length);
  body = (before + after).trim();
}

// 3. Ajouter la nouvelle section à la fin.
const content = fs.readFileSync(file, 'utf8').trim();
const merged = `${body}\n\n${open}\n${content}\n${close}\n`.replace(/^\n+/, '');

// 4. Écrire le corps (fichier temporaire : évite tout problème de quoting).
const tmp = 'release-body.tmp.md';
fs.writeFileSync(tmp, merged, 'utf8');
// On écrit par identifiant : indépendant de la branche courante.
gh(['api', '-X', 'PATCH', `repos/${repo}/releases/${releaseId}`, '-F', `body=@${tmp}`]);
fs.rmSync(tmp, { force: true });

console.log(`Section « ${section} » publiée dans la release ${tag} (${content.length} caractères).`);
