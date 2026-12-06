// scripts/screenshots.mjs — Génère les captures d'écran de la documentation
// Usage : npm run screenshots
// Nécessite un Chromium accessible (variable CHROME_PATH) ou Playwright installé.
'use strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs');
const port = 4517;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snaap-shots-'));

fs.mkdirSync(outDir, { recursive: true });

const server = spawn(process.execPath, [path.join(root, 'server', 'standalone.js')], {
  env: { ...process.env, PORT: String(port), SNAAP_DATA: dataDir },
  stdio: 'inherit',
});

const base = `http://127.0.0.1:${port}`;

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(base + '/api/status');
      if (response.ok) return;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Le serveur ne répond pas.');
}

function stopServer(code) {
  server.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(code);
}

try {
  await waitForServer();

  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    console.error('playwright-core est nécessaire : npm install');
    stopServer(1);
  }

  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 840 }, locale: 'fr-FR' });
  const page = await context.newPage();
  const shot = (name) => page.screenshot({ path: path.join(outDir, name) });

  const demoImage = async () =>
    page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 810;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 810, 1080);
      grad.addColorStop(0, '#FFFC00');
      grad.addColorStop(0.6, '#FFB347');
      grad.addColorStop(1, '#FF4D8D');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 810, 1080);
      ctx.fillStyle = 'rgba(12, 14, 20, .78)';
      ctx.beginPath();
      ctx.roundRect(70, 330, 670, 420, 48);
      ctx.fill();
      ctx.fillStyle = '#FFFC00';
      ctx.font = 'bold 74px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Coucou les amis !', 405, 500);
      ctx.font = '150px "Segoe UI Emoji", sans-serif';
      ctx.fillText('👋', 405, 660);
      return canvas.toDataURL('image/jpeg', 0.9);
    });

  async function injectFile(selector, dataUrl) {
    await page.evaluate(
      ({ sel, url }) => {
        const [header, body] = url.split(',');
        const mime = header.match(/data:([^;]+)/)[1];
        const bin = atob(body);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([bytes], 'image.jpg', { type: mime });
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = document.querySelector(sel);
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      },
      { sel: selector, url: dataUrl }
    );
  }

  async function register(username, name) {
    await page.click('#tab-register');
    await page.fill('#auth-pseudo', name);
    await page.fill('#auth-username', username);
    await page.fill('#auth-password', 'snaap1234');
    await page.click('#auth-submit');
    await page.waitForSelector('#app:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(700);
  }

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await shot('01-connexion.png');

  await register('camille', 'Camille');
  await shot('02-appareil-photo.png');

  const demo = await demoImage();
  await injectFile('#file-input', demo);
  await page.waitForTimeout(900);
  await page.fill('#caption-input', 'Le soleil de Lille ☀️');
  await shot('03-capture.png');

  // Deuxième compte pour montrer une vraie relation d'amitié
  await page.click('#me-avatar');
  await page.click('#btn-logout');
  await page.waitForSelector('#auth-screen:not([hidden])');
  await register('marc', 'Marc');
  await page.click('[data-view="friends"]');
  await page.fill('#add-friend-input', 'camille');
  await page.click('#btn-add-friend');
  await page.waitForTimeout(800);
  await shot('04-amis.png');

  // Retour sur Camille : accepte, publie une story et discute
  await page.click('#me-avatar');
  await page.click('#btn-logout');
  await page.waitForSelector('#auth-screen:not([hidden])');
  await page.click('#tab-login');
  await page.fill('#auth-username', 'camille');
  await page.fill('#auth-password', 'snaap1234');
  await page.click('#auth-submit');
  await page.waitForSelector('#app:not([hidden])');
  await page.waitForTimeout(600);
  await page.click('[data-view="friends"]');
  await page.waitForTimeout(500);
  const accept = await page.$('#incoming-list [data-action="accept"]');
  if (accept) await accept.click();
  await page.waitForTimeout(700);

  await page.click('[data-view="stories"]');
  await page.click('#btn-new-story');
  await injectFile('#story-file', demo);
  await page.waitForTimeout(500);
  await page.fill('#story-caption', 'Golden hour ✨');
  await page.click('#btn-publish-story');
  await page.waitForTimeout(1100);
  await shot('06-stories.png');

  await page.click('[data-view="chats"]');
  await page.waitForTimeout(600);
  const row = await page.$('.chat-row');
  if (row) {
    await row.click();
    await page.waitForTimeout(800);
    for (const text of ['Salut Marc ! 👋', 'Tu as vu ma story ?', 'On se voit demain ?']) {
      await page.fill('#chat-input', text);
      await page.press('#chat-input', 'Enter');
      await page.waitForTimeout(450);
    }
  }
  await shot('05-discussions.png');

  // Lecteur de snap : on envoie un snap à Marc depuis l'interface puis on l'ouvre
  await page.click('[data-view="camera"]');
  await page.waitForTimeout(400);
  await injectFile('#file-input', demo);
  await page.waitForTimeout(800);
  await page.fill('#caption-input', 'Surprise ! 🎁');
  await page.click('#btn-send-snap');
  await page.waitForTimeout(500);
  await page.click('#send-friend-pick input');
  await page.click('#btn-confirm-send');
  await page.waitForTimeout(1000);

  await page.click('#me-avatar');
  await page.click('#btn-logout');
  await page.waitForSelector('#auth-screen:not([hidden])');
  await page.click('#tab-login');
  await page.fill('#auth-username', 'marc');
  await page.fill('#auth-password', 'snaap1234');
  await page.click('#auth-submit');
  await page.waitForSelector('#app:not([hidden])');
  await page.waitForTimeout(800);
  await page.click('[data-view="chats"]');
  await page.waitForTimeout(800);
  const marсRow = await page.$('.chat-row');
  if (marсRow) {
    await marсRow.click();
    await page.waitForTimeout(800);
  }
  const snapCard = await page.$('.msg-snap');
  if (snapCard) {
    await snapCard.click();
    await page.waitForTimeout(800);
    await shot('07-lecteur-snap.png');
    await page.click('#snap-close');
    await page.waitForTimeout(400);
  }

  await page.click('#me-avatar');
  await page.waitForTimeout(400);
  await shot('08-profil.png');

  console.log('Captures enregistrées dans', outDir);
  await browser.close();
  stopServer(0);
} catch (error) {
  console.error('Échec des captures :', error);
  stopServer(1);
}
