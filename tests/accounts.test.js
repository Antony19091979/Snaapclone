// tests/accounts.test.js — Serveur de comptes et synchronisation entre appareils.
//
// Ces tests n'appellent PAS GitHub : un faux dépôt local (mini serveur HTTP)
// imite l'API « contents ». On vérifie le circuit complet :
//   création d'un compte → connexion depuis un « autre appareil » → fusion.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { createApp } = require('../server/app');
const { GitHubAccounts } = require('../server/accounts');
const { verifier, randomHex } = require('../server/account-crypto');
const { mergeState, applyState, exportState, canonicalId } = require('../server/sync');

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// --- Faux dépôt GitHub : GET/PUT/DELETE contents, avec gestion des sha ------
function startFakeRepo() {
  const files = new Map();
  let counter = 0;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const send = (code, payload) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      const match = new URL(req.url, 'http://x').pathname.match(/\/contents\/(.+)$/);
      if (!match) return send(404, { message: 'Not Found' });
      const file = decodeURIComponent(match[1]);

      if (req.method === 'GET') {
        const entry = files.get(file);
        if (!entry) return send(404, { message: 'Not Found' });
        return send(200, { content: entry.content, sha: entry.sha, path: file });
      }
      if (req.method === 'PUT') {
        const body = JSON.parse(raw || '{}');
        const entry = files.get(file);
        if (body.sha && (!entry || entry.sha !== body.sha)) return send(409, { message: 'sha mismatch' });
        if (!body.sha && entry) return send(422, { message: 'already exists' });
        counter += 1;
        const sha = 'sha' + counter;
        files.set(file, { content: body.content, sha });
        return send(201, { content: { sha }, commit: { sha: 'c' + sha } });
      }
      if (req.method === 'DELETE') {
        if (!files.has(file)) return send(404, { message: 'Not Found' });
        files.delete(file);
        return send(200, { commit: { sha: 'x' } });
      }
      return send(405, { message: 'Method' });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, files, port: server.address().port }));
  });
}

// Redirige les appels api.github.com vers le faux dépôt, le temps d'un test.
function withFakeGithub(port) {
  const original = globalThis.fetch;
  globalThis.fetch = (url, options) =>
    original(String(url).replace('https://api.github.com', 'http://127.0.0.1:' + port), options);
  return () => {
    globalThis.fetch = original;
  };
}

async function startServer(dataDir) {
  const app = createApp({
    dataDir,
    appDir: path.join(__dirname, '..', 'app'),
    accountsConfig: () => ({ repo: 'moi/snaap-accounts', token: 'faux', branch: 'main' }),
  });
  const address = await app.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + address.port;
  async function call(method, route, body, token) {
    const response = await fetch(base + route, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data };
  }
  return { app, base, call };
}

function freshDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'snaap-' + tag + '-'));
}

// =====================================================================
// 1. Le vérificateur ne dépend que du mot de passe et du sel
// =====================================================================
test('vérificateur PBKDF2 : stable, et différent pour un autre mot de passe', async () => {
  const salt = randomHex(16);
  const a = await verifier('motdepasse', salt);
  const b = await verifier('motdepasse', salt);
  const c = await verifier('autre-chose', salt);
  assert.equal(a, b, 'le même mot de passe doit donner le même vérificateur');
  assert.notEqual(a, c, 'un autre mot de passe doit donner un autre vérificateur');
  assert.equal(a.length, 64, 'SHA-256 → 64 caractères hexadécimaux');
  assert.match(a, /^[0-9a-f]+$/);
});

test('vérificateur : un sel différent change le résultat', async () => {
  const a = await verifier('motdepasse', randomHex(16));
  const b = await verifier('motdepasse', randomHex(16));
  assert.notEqual(a, b);
});

// =====================================================================
// 2. Service de comptes : création, doublon, recherche
// =====================================================================
test('service de comptes : création, refus du doublon, lecture', async () => {
  const fake = await startFakeRepo();
  const restore = withFakeGithub(fake.port);
  try {
    const service = new GitHubAccounts({ repo: 'moi/snaap-accounts', token: 'faux', branch: 'main' });
    const salt = randomHex(16);
    const proof = await verifier('secret', salt);

    await service.createAccount({
      version: 1,
      username: 'camille',
      displayName: 'Camille',
      salt,
      verifier: proof,
      vault: { salt: randomHex(16), iv: 'aa', data: 'bb' },
      createdAt: Date.now(),
    });
    assert.ok(fake.files.has('accounts/c/camille.json'), 'le compte doit être rangé par initiale');

    // Le mot de passe ne doit jamais être écrit tel quel.
    const stored = Buffer.from(fake.files.get('accounts/c/camille.json').content, 'base64').toString('utf8');
    assert.ok(!stored.includes('"secret"'), 'le mot de passe ne doit pas figurer dans le dépôt');
    assert.ok(stored.includes(proof), 'seul le vérificateur est stocké');

    await assert.rejects(
      () => service.createAccount({ version: 1, username: 'camille', salt, verifier: proof }),
      (error) => error.status === 409,
      'un second compte avec le même nom doit être refusé'
    );

    const found = await service.findAccount('camille');
    assert.equal(found.account.username, 'camille');
    assert.equal(found.account.verifier, proof);
  } finally {
    restore();
    fake.server.close();
  }
});

// =====================================================================
// 3. Fusion : la version la plus récente gagne, suppressions respectées
// =====================================================================
test('fusion : la version la plus récente gagne', () => {
  const merged = mergeState(
    { snaps: [{ id: 's1', createdAt: 100, caption: 'vieux' }], deleted: {} },
    { snaps: [{ id: 's1', updatedAt: 900, caption: 'récent' }, { id: 's2', createdAt: 50 }], deleted: {} }
  );
  assert.equal(merged.snaps.length, 2);
  assert.equal(merged.snaps.find((s) => s.id === 's1').caption, 'récent');
});

test('fusion : un élément supprimé sur un appareil ne revient pas', () => {
  const merged = mergeState(
    { snaps: [{ id: 's3', createdAt: 100 }], deleted: {} },
    { snaps: [], deleted: { s3: Date.now() } }
  );
  assert.equal(merged.snaps.length, 0);
});

test('fusion : les éléments invalides sont ignorés sans erreur', () => {
  const merged = mergeState({ snaps: [null, {}, { id: 'ok' }], deleted: {} }, {});
  assert.deepEqual(merged.snaps.map((s) => s.id), ['ok']);
});

test('application locale : le mot de passe local survit à la fusion', () => {
  const store = {
    users: [{ id: 'u1', username: 'camille', passwordHash: 'SECRET-LOCAL', salt: 'S' }],
    snaps: [],
    messages: [],
    stories: [],
    friendships: [],
    locations: [],
    receipts: [],
    persist() {
      this.persisted = true;
    },
    userById(id) {
      return this.users.find((u) => u.id === id) || null;
    },
  };
  applyState(
    store,
    { users: [{ id: 'u1', username: 'camille', bio: 'ailleurs' }, { id: 'u2', username: 'ami' }], snaps: [] },
    'u1'
  );
  assert.equal(store.users.find((u) => u.id === 'u1').passwordHash, 'SECRET-LOCAL');
  assert.equal(store.users.find((u) => u.id === 'u1').bio, 'ailleurs');
  assert.equal(store.users.length, 2, 'un ami venu d’un autre appareil est ajouté');
});

// =====================================================================
// 4. Identité stable entre appareils
// =====================================================================
test('export : l’identité locale devient une clé stable entre appareils', () => {
  const store = {
    users: [{ id: 'u_LOCAL', username: 'camille', createdAt: 1 }],
    friendships: [],
    snaps: [],
    messages: [],
    stories: [{ id: 'st1', userId: 'u_LOCAL', mediaId: 'm1', createdAt: 5 }],
    locations: [],
    receipts: [],
    userById(id) {
      return this.users.find((u) => u.id === id) || null;
    },
    friendIds() {
      return [];
    },
  };
  const state = exportState(store, 'u_LOCAL');
  assert.equal(state.owner, canonicalId('camille'));
  assert.equal(state.stories[0].userId, canonicalId('camille'));
  assert.ok(!JSON.stringify(state).includes('u_LOCAL'), 'aucun identifiant propre à l’appareil ne doit fuiter');
});

// =====================================================================
// 5. Circuit complet entre deux « appareils »
// =====================================================================
test('deux appareils : le compte en ligne et les données se retrouvent', async () => {
  const fake = await startFakeRepo();
  const restore = withFakeGithub(fake.port);
  const dirA = freshDir('appareil-a');
  const dirB = freshDir('appareil-b');
  const A = await startServer(path.join(dirA, 'data'));
  const B = await startServer(path.join(dirB, 'data'));
  try {
    // --- Appareil A : inscription + story avec image ---
    const regA = await A.call('POST', '/api/auth/register', { username: 'camille', password: 'motdepasse' });
    assert.equal(regA.status, 200);
    const salt = randomHex(16);
    const proof = await verifier('motdepasse', salt);
    const online = await A.call('POST', '/api/account/register', {
      username: 'camille',
      displayName: 'Camille',
      salt,
      verifier: proof,
      vault: { salt: randomHex(16), iv: 'aaaa', data: 'bbbb' },
    });
    assert.equal(online.status, 200);
    const story = await A.call('POST', '/api/stories', { data: PNG, caption: 'depuis le téléphone' }, regA.data.token);
    assert.equal(story.status, 200);

    const syncA = await A.call(
      'POST',
      '/api/sync/now',
      { username: 'camille', verifier: proof, mediaIds: [story.data.story.mediaId] },
      regA.data.token
    );
    assert.equal(syncA.status, 200, JSON.stringify(syncA.data));
    assert.equal(syncA.data.state.stories, 1);
    assert.equal(syncA.data.mediaSent, 1, 'le média doit être déposé une fois');

    // Le mot de passe ne doit jamais apparaître dans le dépôt.
    const allContent = [...fake.files.entries()]
      .map(([, entry]) => Buffer.from(entry.content, 'base64').toString('utf8'))
      .join('\n');
    assert.ok(!allContent.includes('motdepasse'), 'le mot de passe ne doit jamais être stocké');

    // --- Appareil B : compte local différent, puis synchronisation ---
    const regB = await B.call('POST', '/api/auth/register', { username: 'camille', password: 'motdepasse' });
    assert.equal(regB.status, 200);
    assert.notEqual(regB.data.user.id, regA.data.user.id, 'les identifiants locaux diffèrent entre appareils');

    // Connexion au compte en ligne avec le mot de passe (recalcul du vérificateur)
    const found = await new GitHubAccounts({ repo: 'moi/snaap-accounts', token: 'faux' }).findAccount('camille');
    const proofB = await verifier('motdepasse', found.account.salt);
    assert.equal(proofB, found.account.verifier, 'la connexion doit réussir depuis un autre appareil');

    const badProof = await verifier('mauvais', found.account.salt);
    assert.notEqual(badProof, found.account.verifier, 'un mauvais mot de passe doit être refusé');

    const syncB = await B.call(
      'POST',
      '/api/sync/now',
      { username: 'camille', verifier: proofB, mediaIds: [] },
      regB.data.token
    );
    assert.equal(syncB.status, 200, JSON.stringify(syncB.data));
    assert.equal(syncB.data.state.stories, 1, 'la story doit arriver sur le second appareil');
    assert.deepEqual(syncB.data.missingMedia, [story.data.story.mediaId], 'le média manquant est signalé');

    // Rapatriement du média, comme le fait le client.
    const media = await B.call(
      'GET',
      '/api/sync/media?username=camille&mediaId=' + story.data.story.mediaId,
      undefined,
      regB.data.token
    );
    assert.equal(media.status, 200);
    const put = await B.call(
      'POST',
      '/api/sync/media',
      { mediaId: story.data.story.mediaId, mime: media.data.mime, data: media.data.data },
      regB.data.token
    );
    assert.equal(put.status, 200);

    // Le média est maintenant servi par B, et rattaché au bon auteur local.
    const image = await fetch(B.base + '/api/media/' + story.data.story.mediaId, {
      headers: { Authorization: 'Bearer ' + regB.data.token },
    });
    assert.equal(image.status, 200);
    const feed = await B.call('GET', '/api/feed', undefined, regB.data.token);
    assert.equal(feed.data.storyGroups.length, 1, 'la story doit apparaître dans le fil de B');
    assert.equal(feed.data.storyGroups[0].user.username, 'camille');
    assert.equal(feed.data.storyGroups[0].stories[0].caption, 'depuis le téléphone');

    // Les dépôts locaux ne doivent pas contenir le mot de passe en clair.
    const usersB = fs.readFileSync(path.join(dirB, 'data', 'users.json'), 'utf8');
    assert.ok(!usersB.includes('motdepasse'));
  } finally {
    restore();
    await A.app.close();
    await B.app.close();
    fake.server.close();
  }
});

// =====================================================================
// 6. Garde-fous
// =====================================================================
test('synchronisation : refusée si le compte en ligne n’est pas celui de l’appareil', async () => {
  const fake = await startFakeRepo();
  const restore = withFakeGithub(fake.port);
  const dir = freshDir('garde-fou');
  const server = await startServer(path.join(dir, 'data'));
  try {
    const reg = await server.call('POST', '/api/auth/register', { username: 'camille', password: 'motdepasse' });
    const salt = randomHex(16);
    const proof = await verifier('motdepasse', salt);
    await server.call('POST', '/api/account/register', {
      username: 'autre-nom',
      salt,
      verifier: proof,
    });
    const attempt = await server.call(
      'POST',
      '/api/sync/now',
      { username: 'autre-nom', verifier: proof, mediaIds: [] },
      reg.data.token
    );
    assert.equal(attempt.status, 403, 'un appareil ne peut pas écrire dans le coffre d’un autre compte');
  } finally {
    restore();
    await server.app.close();
    fake.server.close();
  }
});

test('synchronisation : mot de passe en ligne incorrect → 401 explicite', async () => {
  const fake = await startFakeRepo();
  const restore = withFakeGithub(fake.port);
  const dir = freshDir('mauvais-mdp');
  const server = await startServer(path.join(dir, 'data'));
  try {
    const reg = await server.call('POST', '/api/auth/register', { username: 'camille', password: 'motdepasse' });
    const salt = randomHex(16);
    const proof = await verifier('motdepasse', salt);
    await server.call('POST', '/api/account/register', { username: 'camille', salt, verifier: proof });
    const attempt = await server.call(
      'POST',
      '/api/sync/now',
      { username: 'camille', verifier: 'faux-verificateur', mediaIds: [] },
      reg.data.token
    );
    assert.equal(attempt.status, 401);
    assert.match(String(attempt.data.error), /Mot de passe incorrect/);
  } finally {
    restore();
    await server.app.close();
    fake.server.close();
  }
});

test('coupure réseau : message explicite, jamais « Erreur interne »', async () => {
  // Panne de transport : c'était un 500 générique, incompréhensible pour
  // l'utilisateur (cause réelle du signalement « erreur interne »).
  const dir = freshDir('reseau');
  const app = createApp({
    dataDir: path.join(dir, 'data'),
    appDir: path.join(__dirname, '..', 'app'),
    accountsConfig: () => ({ repo: 'moi/snaap-accounts', token: 'faux', fetchImpl: () => Promise.reject(new TypeError('Failed to fetch')) }),
  });
  const address = await app.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const response = await fetch(base + '/api/account/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'camille', salt: 'aa', verifier: 'b'.repeat(64) }),
    });
    assert.equal(response.status, 502, 'une panne réseau doit être un 502, pas un 500');
    const data = await response.json();
    assert.match(data.error, /Connexion à GitHub impossible/);
    assert.match(data.error, /connexion Internet/i);
    assert.doesNotMatch(data.error, /Erreur interne/);
  } finally {
    await app.close();
  }
});

test('dépôt mal configuré : message explicite (400)', async () => {
  const dir = freshDir('depot-invalide');
  const app = createApp({
    dataDir: path.join(dir, 'data'),
    appDir: path.join(__dirname, '..', 'app'),
    accountsConfig: () => ({ repo: 'mon dépôt sans slash', token: 'x' }),
  });
  const address = await app.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const response = await fetch(base + '/api/account/status');
    assert.equal(response.status, 400);
    const data = await response.json();
    assert.match(data.error, /mal configuré/);
    assert.match(data.error, /ton-compte\/snaap-accounts/);
  } finally {
    await app.close();
  }
});

test('synchronisation : sans dépôt configuré, message clair (503)', async () => {
  const dir = freshDir('non-configure');
  const app = createApp({ dataDir: path.join(dir, 'data'), appDir: path.join(__dirname, '..', 'app') });
  const address = await app.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const status = await (await fetch(base + '/api/account/status')).json();
    assert.equal(status.configured, false);
    const response = await fetch(base + '/api/sync/now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'camille', verifier: 'x', mediaIds: [] }),
    });
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.match(data.error, /non configurée/);
  } finally {
    await app.close();
  }
});
