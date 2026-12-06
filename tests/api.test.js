// tests/api.test.js — Tests automatiques du serveur Snaap (sans dépendance externe)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createApp } = require('../server/app');

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snaap-test-'));
  const app = createApp({
    dataDir: path.join(dir, 'donnees'),
    appDir: path.join(__dirname, '..', 'app'),
  });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;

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

test('création de compte, connexion et doublons', async (t) => {
  const { app, call } = await startServer();
  t.after(() => app.close());

  const created = await call('POST', '/api/auth/register', {
    username: 'Camille',
    password: 'secret123',
    displayName: 'Camille',
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.user.username, 'camille');
  assert.match(created.data.friendCode, /^SNAAP-/);

  const duplicate = await call('POST', '/api/auth/register', {
    username: 'camille',
    password: 'autre123',
  });
  assert.equal(duplicate.status, 409);

  const wrong = await call('POST', '/api/auth/login', {
    username: 'camille',
    password: 'mauvais',
  });
  assert.equal(wrong.status, 401);

  const login = await call('POST', '/api/auth/login', {
    username: 'camille',
    password: 'secret123',
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);
});

test('demande d’ami, acceptation et discussion', async (t) => {
  const { app, call } = await startServer();
  t.after(() => app.close());

  const alice = (await call('POST', '/api/auth/register', { username: 'alice', password: 'test1234' })).data;
  const bob = (await call('POST', '/api/auth/register', { username: 'bob', password: 'test1234' })).data;

  const request = await call('POST', '/api/friends/add', { usernameOrCode: 'bob' }, alice.token);
  assert.equal(request.status, 200);
  assert.equal(request.data.accepted, false);

  const bobFriends = await call('GET', '/api/friends', undefined, bob.token);
  assert.equal(bobFriends.data.incoming.length, 1);

  const accept = await call('POST', '/api/friends/respond', { userId: alice.user.id, accept: true }, bob.token);
  assert.equal(accept.data.accepted, true);

  const message = await call('POST', '/api/chats/' + bob.user.id, { text: 'Salut Bob !' }, alice.token);
  assert.equal(message.status, 200);

  const chat = await call('GET', '/api/chats/' + alice.user.id, undefined, bob.token);
  assert.equal(chat.data.messages.length, 1);
  assert.equal(chat.data.messages[0].text, 'Salut Bob !');
  assert.ok(chat.data.messages[0].readAt, 'le message doit être marqué lu');

  const charlie = (await call('POST', '/api/auth/register', { username: 'charlie', password: 'test1234' })).data;
  const forbidden = await call('GET', '/api/chats/' + alice.user.id, undefined, charlie.token);
  assert.equal(forbidden.status, 403);
});

test('snaps : envoi, lecture unique et confidentialité', async (t) => {
  const { app, base, call } = await startServer();
  t.after(() => app.close());

  const alice = (await call('POST', '/api/auth/register', { username: 'alice', password: 'test1234' })).data;
  const bob = (await call('POST', '/api/auth/register', { username: 'bob', password: 'test1234' })).data;
  const charlie = (await call('POST', '/api/auth/register', { username: 'charlie', password: 'test1234' })).data;

  await call('POST', '/api/friends/add', { usernameOrCode: 'bob' }, alice.token);
  await call('POST', '/api/friends/respond', { userId: alice.user.id, accept: true }, bob.token);

  const snap = await call('POST', '/api/snaps', {
    to: [bob.user.id],
    data: PNG,
    caption: 'Coucou',
    duration: 5,
  }, alice.token);
  assert.equal(snap.status, 200);
  assert.equal(snap.data.snap.kind, 'photo');

  // Charlie n'est pas destinataire : aucun accès au média
  const denied = await fetch(base + '/api/media/' + snap.data.snap.mediaId, {
    headers: { Authorization: 'Bearer ' + charlie.token },
  });
  assert.equal(denied.status, 403);

  const inbox = await call('GET', '/api/snaps/inbox', undefined, bob.token);
  assert.equal(inbox.data.snaps.length, 1);
  assert.equal(inbox.data.snaps[0].viewed, false);

  const media = await fetch(base + '/api/media/' + snap.data.snap.mediaId, {
    headers: { Authorization: 'Bearer ' + bob.token },
  });
  assert.equal(media.status, 200);
  assert.match(media.headers.get('content-type'), /image\/png/);

  await call('POST', `/api/snaps/${snap.data.snap.id}/open`, {}, bob.token);
  await call('POST', `/api/snaps/${snap.data.snap.id}/close`, {}, bob.token);

  const after = await call('GET', '/api/snaps/inbox', undefined, bob.token);
  assert.equal(after.data.snaps.length, 0, 'le snap doit disparaître après lecture');
});

test('stories : visibles 24 h, réservées aux amis', async (t) => {
  const { app, base, call } = await startServer();
  t.after(() => app.close());

  const alice = (await call('POST', '/api/auth/register', { username: 'alice', password: 'test1234' })).data;
  const bob = (await call('POST', '/api/auth/register', { username: 'bob', password: 'test1234' })).data;
  const charlie = (await call('POST', '/api/auth/register', { username: 'charlie', password: 'test1234' })).data;

  const story = await call('POST', '/api/stories', { data: PNG, caption: 'Ma story' }, alice.token);
  assert.equal(story.status, 200);

  const charlieFeed = await call('GET', '/api/feed', undefined, charlie.token);
  assert.equal(charlieFeed.data.storyGroups.length, 0, 'un inconnu ne voit pas la story');

  const charlieMedia = await fetch(base + '/api/media/' + story.data.story.mediaId, {
    headers: { Authorization: 'Bearer ' + charlie.token },
  });
  assert.equal(charlieMedia.status, 403);

  await call('POST', '/api/friends/add', { usernameOrCode: 'bob' }, alice.token);
  await call('POST', '/api/friends/respond', { userId: alice.user.id, accept: true }, bob.token);

  const bobFeed = await call('GET', '/api/feed', undefined, bob.token);
  assert.equal(bobFeed.data.storyGroups.length, 1);

  await call('POST', `/api/stories/${story.data.story.id}/view`, {}, bob.token);
  const viewers = await call('GET', `/api/stories/${story.data.story.id}/viewers`, undefined, alice.token);
  assert.equal(viewers.data.viewers.length, 1);
  assert.equal(viewers.data.viewers[0].username, 'bob');
});

test('validation : noms d’utilisateur et mots de passe trop courts', async (t) => {
  const { app, call } = await startServer();
  t.after(() => app.close());

  assert.equal((await call('POST', '/api/auth/register', { username: 'ab', password: 'test1234' })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { username: 'abc', password: '12' })).status, 400);

  const unauthenticated = await call('GET', '/api/friends');
  assert.equal(unauthenticated.status, 401);

  const unknown = await call('GET', '/api/inexistant');
  assert.equal(unknown.status, 404);
});
