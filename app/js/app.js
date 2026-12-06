// app/js/app.js — Logique principale de l'interface Snaap
(function () {
  'use strict';

  const $ = UI.$;
  const $$ = UI.$$;
  const API = window.SnaapAPI;

  const state = {
    view: 'camera',
    friends: [],
    incoming: [],
    outgoing: [],
    friendCode: '',
    activeChat: null, // id de l'ami
    chatMessages: [],
    storyGroups: [],
    inbox: [],
    sendData: null, // dataURL du snap en attente d'envoi
    storyData: null,
    viewer: {
      items: [], index: 0, timer: null, startedAt: 0, duration: 5, onClose: null,
      serverDeadline: 0, // destruction armée côté serveur
      durationMs: 0,
    },
    unreadTotal: 0,
    receiptsExpanded: false, // tableau de reçus : 4 snaps ou tous
    settingsDraft: {},
    typingTimer: null,
    typingHideTimer: null,
    studioOnly: false,
    bitmojiDraft: null,
  };

  const AVATAR_COLORS = ['#FFFC00', '#FF6B6B', '#4ECDC4', '#A78BFA', '#F472B6', '#60A5FA', '#FBBF24', '#34D399', '#FB923C', '#38BDF8'];
  const AVATAR_EMOJIS = ['😀', '😎', '🥳', '🔥', '✨', '🌈', '🍕', '🎧', '🐙', '🍀', '💫', '🎈', '🦊', '🐼', '🚀', '🎸', '🧋', '🌵'];

  // ====================================================================
  // Démarrage
  // ====================================================================
  document.addEventListener('DOMContentLoaded', init);

  // Notification native (fenêtre de bureau) si disponible
  function notify(title, body) {
    try {
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body, silent: false });
      }
    } catch {
      /* notifications non disponibles */
    }
  }

  async function askNotifications() {
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
    } catch {
      /* ignore */
    }
  }

  async function init() {
    $('#auth-version').textContent = 'v1.5.6';
    bindAuth();
    bindFrameGuard();
    bindNavigation();
    bindCameraView();
    bindChatView();
    bindStoriesView();
    bindFriendsView();
    bindSettings();
    bindOverlay();
    bindMap();
    bindReadReceipts();
    bindStudio();

    API.onEvent(handleRealtime);
    if (API.state.panelId) document.body.classList.add('is-duo-pane');
    if (!API.state.token) announceToDuo('');

    if (API.state.token) {
      try {
        const me = await API.get('/api/me');
        enterApp(me.user, me.friendCode);
        return;
      } catch {
        API.clearSession();
      }
    }
    // ?studio=1 (ou le bouton « Essayer sans compte ») ouvre le Studio IA seul
    if (new URLSearchParams(location.search).get('studio') === '1') {
      startStudioOnly();
      return;
    }
    showAuth();
  }

  // ====================================================================
  // Aperçu intégré : signaler que la caméra y est bloquée
  // ====================================================================
  const frameGuard = { armed: false, shown: false };

  // Affiche le bandeau « caméra bloquée » (une fois) : appelé seulement quand
  // getUserMedia a réellement échoué dans un cadre.
  function showFrameGuard() {
    if (!frameGuard.armed || frameGuard.shown) return;
    const warning = $('#frame-warning');
    if (!warning) return;
    frameGuard.shown = true;
    warning.hidden = false;
  }

  function bindFrameGuard() {
    const warning = $('#frame-warning');
    if (!warning) return;
    // Dans un cadre (iframe) sans permission caméra, on prévient une seule fois
    let inFrame = false;
    try {
      inFrame = window.self !== window.top;
    } catch {
      inFrame = true;
    }
    if (!inFrame) return;
    if (sessionStorage.getItem('snaap.frameWarnDismissed') === '1') return;
    frameGuard.armed = true;
    // L'adresse est affichée dans le bandeau : si le navigateur bloque l'ouverture
    // d'un onglet depuis un cadre, l'utilisateur peut la copier à la main.
    const target = location.origin + location.pathname + (API.state.token ? '' : '?studio=1');
    const urlEl = $('#frame-warning-url');
    if (urlEl) urlEl.textContent = target;
    $('#frame-warning-open').addEventListener('click', () => {
      let opened = null;
      try {
        opened = window.open(target, '_blank', 'noopener');
      } catch {
        opened = null;
      }
      if (!opened) {
        // popup bloquée : on affiche l'adresse et on la copie
        if (urlEl) urlEl.hidden = false;
        try {
          navigator.clipboard.writeText(target);
          UI.toast('Adresse copiée : colle-la dans un nouvel onglet pour activer la caméra.', 'ok');
        } catch {
          UI.toast('Copie l’adresse affichée dans un nouvel onglet pour activer la caméra.', 'err');
        }
      }
    });
    $('#frame-warning-close').addEventListener('click', () => {
      sessionStorage.setItem('snaap.frameWarnDismissed', '1');
      warning.hidden = true;
    });
  }

  // ====================================================================
  // Mode « Studio libre » : créer des images sans compte
  // ====================================================================
  function startStudioOnly() {
    $('#auth-screen').hidden = true;
    $('#app').hidden = false;
    document.body.classList.add('studio-only');
    state.studioOnly = true;
    document.title = 'Snaap — Studio IA';
    // Le pseudo affiché reste neutre : aucun compte n'est créé
    $('#me-displayname').textContent = 'Studio IA';
    $('#me-username').textContent = 'sans compte — 100 % local';
    $('#me-avatar').textContent = '🪄';
    $('#btn-settings').hidden = true;
    $('#conn-label').textContent = 'Local';
    switchView('studio');
  }

  // Quitter le mode libre : on retourne à l'écran de connexion
  function leaveStudioOnly() {
    document.body.classList.remove('studio-only');
    state.studioOnly = false;
    showAuth();
  }

  // ====================================================================
  // Authentification
  // ====================================================================
  let authMode = 'login';

  function bindAuth() {
    const studioLink = $('#auth-studio-open');
    if (studioLink) {
      studioLink.addEventListener('click', () => {
        history.replaceState(null, '', location.pathname + '?studio=1');
        startStudioOnly();
      });
    }
    for (const tab of $$('.auth-tab')) {
      tab.addEventListener('click', () => switchAuthMode(tab.dataset.mode));
    }
    $('#toggle-password').addEventListener('click', () => {
      const input = $('#auth-password');
      input.type = input.type === 'password' ? 'text' : 'password';
      $('#toggle-password').textContent = input.type === 'password' ? '👁️' : '🙈';
    });
    $('#auth-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      await submitAuth();
    });
    $('#auth-username').addEventListener('input', (e) => {
      const cleaned = e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (cleaned !== e.target.value) e.target.value = cleaned;
    });
  }

  function switchAuthMode(mode) {
    authMode = mode;
    for (const tab of $$('.auth-tab')) tab.classList.toggle('is-active', tab.dataset.mode === mode);
    $('#field-pseudo').hidden = mode !== 'register';
    $('#auth-submit').textContent = mode === 'register' ? 'Créer mon compte' : 'Se connecter';
    $('#auth-password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
    $('#auth-error').textContent = '';
  }

  // ====================================================================
  // Problème de synchronisation : un encart PERSISTANT, pas un toast.
  // Un toast de bienvenue remplaçait aussitôt le message d'échec : on croyait
  // le compte en ligne créé alors qu'il ne l'était pas.
  // ====================================================================
  function showSyncAlert(message) {
    const alert = $('#sync-alert');
    if (!alert) {
      UI.toast(message, 'err');
      return;
    }
    $('#sync-alert-text').textContent = message;
    alert.hidden = false;
  }

  function hideSyncAlert() {
    const alert = $('#sync-alert');
    if (alert) alert.hidden = true;
  }

  function bindSyncAlert() {
    const alert = $('#sync-alert');
    if (!alert) return;
    $('#sync-alert-close').addEventListener('click', hideSyncAlert);
    $('#sync-alert-open').addEventListener('click', () => {
      hideSyncAlert();
      openSettings();
      const box = $('#sync-box');
      if (box) {
        box.open = true;
        box.scrollIntoView({ block: 'center' });
      }
    });
  }

  // Crée le compte en ligne (même nom, même mot de passe). Ne bloque jamais
  // l'inscription locale : en cas d'échec, on prévient sans interrompre.
  async function registerOnlineIfPossible(user, password) {
    const accounts = window.SnaapAccounts;
    if (!accounts || !accounts.isConfigured()) return;
    try {
      await accounts.register({
        username: user.username,
        password: password,
        displayName: user.displayName,
        localUser: { id: user.id, username: user.username },
      });
      hideSyncAlert();
      UI.toast('Compte enregistré : connecte-toi partout avec @' + user.username, 'ok');
    } catch (error) {
      // Message court : le détail est dans Réglages → Synchronisation.
      let cause = String(error.message || '');
      if (/connexion à github impossible/i.test(cause)) cause = 'pas de connexion Internet';
      else if (/refuse l'accès|jeton/i.test(cause)) cause = 'jeton GitHub refusé';
      else if (/mal configuré|forme/i.test(cause)) cause = 'dépôt mal configuré';
      showSyncAlert('Compte partagé non créé (' + cause + ').');
    }
  }

  async function submitAuth() {
    const username = $('#auth-username').value.trim();
    const password = $('#auth-password').value;
    const displayName = $('#auth-pseudo').value.trim();
    const errorEl = $('#auth-error');
    errorEl.textContent = '';
    if (username.length < 3) {
      errorEl.textContent = "Ton nom d'utilisateur doit faire au moins 3 caractères.";
      return;
    }
    if (password.length < 4) {
      errorEl.textContent = 'Ton mot de passe doit faire au moins 4 caractères.';
      return;
    }
    const button = $('#auth-submit');
    button.disabled = true;
    button.textContent = authMode === 'register' ? 'Création…' : 'Connexion…';
    try {
      const path = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const result = await API.post(path, { username, password, displayName });
      API.setSession(result.token, result.user, result.friendCode);
      $('#auth-form').reset();
      // Compte partagé entre appareils : si un dépôt de comptes est configuré,
      // on réserve tout de suite le nom en ligne pour pouvoir se connecter
      // depuis un autre téléphone ou depuis Windows.
      if (authMode === 'register') {
        await registerOnlineIfPossible(result.user, password);
      }
      enterApp(result.user, result.friendCode);
      UI.toast(authMode === 'register' ? 'Bienvenue sur Snaap, @' + result.user.username + ' ! 🎉' : 'Content de te revoir ! 👋', 'ok');
    } catch (error) {
      errorEl.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = authMode === 'register' ? 'Créer mon compte' : 'Se connecter';
    }
  }

  function showAuth() {
    API.disconnectRealtime();
    if (state.studioOnly) {
      // on quitte le mode « sans compte » proprement
      document.body.classList.remove('studio-only');
      state.studioOnly = false;
      if (window.Studio) window.Studio.stopLoop();
      $('#btn-settings').hidden = false;
    }
    $('#app').hidden = true;
    $('#auth-screen').hidden = false;
    switchAuthMode('login');
    setTimeout(() => $('#auth-username').focus(), 150);
  }

  async function enterApp(user, friendCode) {
    API.state.user = user;
    document.body.classList.remove('studio-only');
    state.studioOnly = false;
    $('#btn-settings').hidden = false;
    if (location.search.includes('studio=1')) history.replaceState(null, '', location.pathname);
    $('#auth-screen').hidden = true;
    $('#app').hidden = false;
    applyMe();
    state.friendCode = friendCode || '';
    $('#friend-code-text').textContent = 'Ton code ami : ' + (state.friendCode || '—');
    $('#settings-code').textContent = state.friendCode || '—';
    API.connectRealtime();
    askNotifications();
    await refreshFriends();
    await switchView('camera');
    await refreshStories();
    if (window.Studio) {
      const active = state.view === 'studio';
      if (active) window.Studio.refresh();
    }
  }

  function applyMe() {
    const user = API.state.user;
    if (!user) return;
    $('#me-displayname').textContent = user.displayName;
    $('#me-username').textContent = '@' + user.username + (user.bio ? ' · ' + user.bio : '');
    UI.applyAvatar($('#me-avatar'), user);
    document.title = 'Snaap — @' + user.username;
    announceToDuo(user.username);
  }

  // En mode double compte, prévenir la fenêtre mère du compte actif
  function announceToDuo(username) {
    if (window.parent === window || !API.state.panelId) return;
    try {
      window.parent.postMessage(
        { snaapDuo: true, side: API.state.panelId, username: username || '' },
        window.location.origin
      );
    } catch {
      /* parent inaccessible */
    }
  }

  async function logout() {
    try {
      await API.post('/api/auth/logout');
    } catch {
      /* la session est peut-être déjà fermée */
    }
    UI.closeModals();
    UI.hideOverlayIfEmpty();
    Camera.stop();
    API.clearSession();
    API.disconnectRealtime();
    state.activeChat = null;
    state.friends = [];
    state.chatMessages = [];
    announceToDuo('');
    showAuth();
    UI.toast('À bientôt sur Snaap ! 👋');
  }

  // ====================================================================
  // Navigation
  // ====================================================================
  function bindNavigation() {
    for (const item of $$('.nav-item')) {
      item.addEventListener('click', () => switchView(item.dataset.view));
    }
    for (const link of $$('[data-goto]')) {
      link.addEventListener('click', () => switchView(link.dataset.goto));
    }
    observeCameraStage();
    $('#btn-settings').addEventListener('click', openSettings);
    $('#me-avatar').addEventListener('click', openSettings);
    bindSyncAlert();
  }

  async function switchView(view) {
    // Les réglages ne sont pas une « vue » : c'est une fenêtre modale.
    if (view === 'settings') {
      openSettings();
      return;
    }
    state.view = view;
    for (const item of $$('.nav-item')) {
      if (item.dataset.view === 'settings') continue;
      item.classList.toggle('is-active', item.dataset.view === view);
    }
    for (const section of $$('.view')) section.classList.toggle('is-active', section.id === 'view-' + view);
    if (view !== 'camera') {
      $('#fx-panel').hidden = true;
    }
    // Le Studio IA ne tourne que lorsqu'il est visible (économie de batterie)
    if (window.Studio) {
      if (view === 'studio') window.Studio.refresh();
      else window.Studio.stopLoop();
    }
    // La carte ne se rafraîchit que lorsqu'elle est affichée
    if (window.MapView) {
      if (view === 'map') window.MapView.enter();
      if (view === 'chats') refreshReadReceipts();
      if (window.MapView.state && window.MapView.state.timer) {
        clearInterval(window.MapView.state.timer);
        window.MapView.state.timer = setInterval(() => {
          if (document.querySelector('#view-map.is-active')) window.MapView.draw();
        }, 1000);
      }
    }
    // En mode libre, seules les vues locales existent : on revient au studio
    if (state.studioOnly && view !== 'studio') {
      state.view = 'studio';
      for (const item of $$('.nav-item')) item.classList.toggle('is-active', item.dataset.view === 'studio');
      for (const section of $$('.view')) section.classList.toggle('is-active', section.id === 'view-studio');
      if (window.Studio) window.Studio.refresh();
    }
    if (view !== 'camera' && Camera.isRunning()) {
      Camera.stop();
      camera.active = false;
      $('#camera-preview').hidden = true;
      $('#camera-preview').classList.remove('is-live');
      $('#camera-live').hidden = true;
      if (!camera.captured) {
        $('#camera-empty').hidden = false;
        $('#camera-toolbar').hidden = true;
        $('#camera-topbar').hidden = true;
      }
    }

    if (view === 'chats') await refreshFriends({ keepChat: true });
    if (view === 'stories') await refreshStories();
    if (view === 'friends') await refreshFriends();
  }

  // ====================================================================
  // Vue : Appareil photo
  // ====================================================================
  const camera = {
    active: false,
    captured: null, // dataURL en attente
  };

  function bindCameraView() {
    $('#btn-camera-start').addEventListener('click', activateCamera);
    $('#file-input').addEventListener('change', onImportFile);
    $('#file-input-2').addEventListener('change', onImportFile);
    $('#btn-switch').addEventListener('click', async () => {
      try {
        await Camera.switchCamera();
      } catch {
        UI.toast('Impossible de changer de caméra.', 'err');
      }
    });
    $('#btn-shutter').addEventListener('click', takePhoto);
    $('#btn-timer').addEventListener('click', () => {
      Camera.state.timer = Camera.state.timer === 0 ? 3 : Camera.state.timer === 3 ? 5 : 0;
      $('#timer-label').textContent = Camera.state.timer ? Camera.state.timer + ' s' : 'Off';
      $('#btn-timer').classList.toggle('is-on', Camera.state.timer > 0);
    });
    $('#btn-flash').addEventListener('click', () => {
      Camera.state.flash = !Camera.state.flash;
      $('#btn-flash').classList.toggle('is-on', Camera.state.flash);
    });
    $('#btn-filter').addEventListener('click', () => {
      const next = Camera.applyFilterValue((Camera.state.filterIndex + 1) % Camera.FILTERS.length);
      syncFilterUI(next);
    });
    $('#btn-effects').addEventListener('click', () => toggleFxPanel());
    $('#fx-close').addEventListener('click', () => toggleFxPanel(false));
    $('#btn-cam-settings').addEventListener('click', openCameraSettings);
    $('#fx-advanced').addEventListener('click', enableAdvancedIA);
    $('#btn-ar-toggle').addEventListener('click', () => {
      const enabled = Camera.setArEnabled(!Camera.state.arEnabled);
      $('#ar-label').textContent = enabled ? 'AR active' : 'AR coupée';
      $('#btn-ar-toggle').classList.toggle('is-off', !enabled);
      UI.toast(enabled ? 'Réalité augmentée activée.' : 'Réalité augmentée coupée.', 'ok');
    });
    $('#cam-mirror').addEventListener('change', (e) => Camera.setMirror(e.target.checked));
    $('#cam-track').addEventListener('change', (e) => Camera.setTrackFace(e.target.checked));
    $('#cam-ar').addEventListener('change', (e) => {
      Camera.setArEnabled(e.target.checked);
      $('#ar-label').textContent = e.target.checked ? 'AR active' : 'AR coupée';
      $('#btn-ar-toggle').classList.toggle('is-off', !e.target.checked);
    });
    $('#cam-quality').addEventListener('change', (e) => {
      Camera.setQuality(Number(e.target.value));
      // Le réglage est appliqué immédiatement ; le toast n'apparaît que si la
      // caméra tourne (sinon il recouvrait les boutons de l'écran de connexion).
      if (Camera.isRunning()) {
        UI.toast('Fluidité : ' + e.target.options[e.target.selectedIndex].text, 'ok');
      }
    });
    $('#cam-device-select').addEventListener('change', async (e) => {
      try {
        await Camera.start({ deviceId: e.target.value });
        UI.toast('Caméra changée.', 'ok');
      } catch (error) {
        UI.toast(Camera.describeError(error), 'err');
      }
    });
    $('#btn-cam-retry').addEventListener('click', async () => {
      UI.closeModal && UI.closeModal('modal-camera-settings');
      await activateCamera();
      await fillCameraDevices();
    });
    $('#btn-cam-diagnose').addEventListener('click', runCameraDiagnostic);
    buildFxList();
    $('#btn-retake').addEventListener('click', resetCapture);
    $('#btn-send-snap').addEventListener('click', () => openSendModal(camera.captured));
    $('#btn-confirm-send').addEventListener('click', confirmSendSnap);
    $('#camera-stage').addEventListener('dragover', (event) => {
      event.preventDefault();
      $('#camera-stage').classList.add('drag-over');
    });
    $('#camera-stage').addEventListener('dragleave', () => $('#camera-stage').classList.remove('drag-over'));
    $('#camera-stage').addEventListener('drop', async (event) => {
      event.preventDefault();
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) await importImage(file);
    });
  }

  async function activateCamera() {
    const startButton = $('#btn-camera-start');
    if (startButton) {
      startButton.disabled = true;
      startButton.textContent = 'Démarrage de la caméra…';
    }
    try {
      if (window.SnapIA && !window.SnapIA.isReady()) {
        try { window.SnapIA.init(); } catch (e) { void e; }
      }
      await Camera.start();
      camera.active = true;
      $('#camera-preview').hidden = false;
      $('#camera-preview').classList.add('is-live');
      $('#camera-empty').hidden = true;
      $('#camera-photo').hidden = true;
      $('#camera-photo').removeAttribute('src');
      $('#camera-live').hidden = true; // la vidéo est rendue dans le canvas
      $('#camera-toolbar').hidden = false;
      $('#camera-topbar').hidden = false;
      $('#camera-caption').hidden = true;
      $('#camera-fallback-note') && ($('#camera-fallback-note').hidden = true);
      updateProviderBadge();
      adaptQualityToStage();
      await fillCameraDevices();
      const note = $('#camera-fallback-note');
      if (note) note.hidden = true;
    } catch (error) {
      camera.active = false;
      $('#camera-preview').hidden = true;
      $('#camera-preview').classList.remove('is-live');
      $('#camera-empty').hidden = false;
      $('#camera-toolbar').hidden = true;
      $('#camera-topbar').hidden = true;
      $('#fx-panel').hidden = true;
      cameraFallbackMessage(Camera.describeError(error));
      UI.toast(Camera.describeError(error), 'err');
      if (error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) showFrameGuard();
      openCameraSettings({ quiet: true });
      const out = $('#cam-diag-out');
      if (out) out.textContent = 'Dernière erreur : ' + Camera.describeError(error);
    } finally {
      if (startButton) {
        startButton.disabled = false;
        startButton.textContent = 'Activer la webcam';
      }
    }
  }

  // Libellé du moteur affiché sur l'aperçu
  function updateProviderBadge() {
    const badge = $('#cam-provider');
    if (!badge) return;
    const provider = (window.SnapIA && window.SnapIA.provider) || 'local';
    badge.textContent = provider === 'mediapipe' ? 'IA avancée (MediaPipe) + moteur AR' : 'Moteur AR et IA locaux';
    badge.hidden = false;
  }

  // --- Effets : carrousel -------------------------------------------------
  function buildFxList() {
    const list = $('#fx-list');
    if (!list) return;
    const tags = {
      'Classiques': 'Filtre',
      'Réalité augmentée': '3D',
      'Intelligence artificielle': 'IA',
    };
    list.innerHTML = Camera.FILTERS.map((f, i) => {
      return (
        '<button class="fx-item' + (i === Camera.state.filterIndex ? ' is-active' : '') + '" data-fx="' + i + '">' +
        '<span class="fx-emoji">' + f.emoji + '</span>' +
        '<span class="fx-name">' + UI.escapeHtml(f.label) + '</span>' +
        '<span class="fx-tag">' + (tags[f.group] || f.group) + '</span>' +
        '</button>'
      );
    }).join('');
    for (const item of $$('.fx-item', list)) {
      item.addEventListener('click', () => {
        const index = Number(item.dataset.fx);
        Camera.applyFilterValue(index);
        syncFilterUI(index);
        const effect = Camera.FILTERS[index];
        const needs = effect.group !== 'Classiques';
        if (needs && !Camera.state.trackFace) {
          UI.toast('Active le suivi du visage dans les réglages pour cet effet.', 'err');
        }
        for (const el of $$('.fx-item', list)) el.classList.toggle('is-active', Number(el.dataset.fx) === index);
      });
    }
  }

  function syncFilterUI(index) {
    const effect = Camera.FILTERS[index] || Camera.FILTERS[0];
    $('#filter-label').textContent = effect.label;
    $('#btn-filter').classList.toggle('is-on', index !== 0);
    for (const el of $$('.fx-item')) el.classList.toggle('is-active', Number(el.dataset.fx) === index);
  }

  function toggleFxPanel(force) {
    const panel = $('#fx-panel');
    if (!panel) return;
    const show = force === undefined ? panel.hidden : force;
    panel.hidden = !show;
    if (show) {
      // On recentre le carrousel sur l'effet courant
      const active = $('.fx-item.is-active');
      if (active && active.scrollIntoView) active.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
  }

  // --- Réglages caméra + diagnostic ---------------------------------------
  async function openCameraSettings(options = {}) {
    $('#cam-mirror').checked = Camera.state.mirror;
    $('#cam-track').checked = Camera.state.trackFace;
    $('#cam-ar').checked = Camera.state.arEnabled;
    $('#cam-quality').value = String(Camera.state.quality);
    await fillCameraDevices();
    if (!options.quiet) UI.openModal('modal-camera-settings');
    else UI.openModal('modal-camera-settings');
  }

  async function fillCameraDevices() {
    const select = $('#cam-device-select');
    if (!select) return;
    const devices = await Camera.listDevices();
    if (!devices.length) {
      select.innerHTML = '<option value="">Aucune caméra détectée</option>';
      return;
    }
    select.innerHTML = devices
      .map((d, i) => {
        const label = d.label || 'Caméra ' + (i + 1);
        const selected = d.deviceId && d.deviceId === Camera.state.deviceId ? ' selected' : '';
        return '<option value="' + UI.escapeHtml(d.deviceId) + '"' + selected + '>' + UI.escapeHtml(label) + '</option>';
      })
      .join('');
  }

  async function runCameraDiagnostic() {
    const out = $('#cam-diag-out');
    if (out) out.textContent = 'Test en cours…';
    try {
      const report = await Camera.diagnose();
      const lines = [
        'Contexte        : ' + report.contexte,
        'API caméra      : ' + (report.mediaDevices ? 'disponible ✔' : 'indisponible ✘'),
        'Moteur AR       : ' + (report.moteurAR ? 'chargé ✔' : 'absent ✘'),
        'Moteur IA       : ' + (report.moteurIA ? 'chargé ✔' : 'absent ✘'),
        'Caméras         : ' + (report.caméras.length ? '' : 'aucune'),
        ...report.caméras.map((c) => '  ' + c.index + '. ' + c.nom + '  ' + c.id),
        'Flux vidéo      : ' + report.flux,
        'Résolution      : ' + report.image,
        'Erreur          : ' + (report.erreur || 'aucune'),
      ];
      if (out) out.textContent = lines.join('\n');
    } catch (error) {
      if (out) out.textContent = 'Le test a échoué : ' + (error && error.message ? error.message : error);
    }
  }

  // --- IA avancée à la demande ------------------------------------------
  async function enableAdvancedIA() {
    const status = $('#fx-status');
    const button = $('#fx-advanced');
    if (!window.SnapIA || !window.SnapIA.loadAdvanced) {
      UI.toast("L'IA avancée n'est pas disponible dans cette version.", 'err');
      return;
    }
    button.disabled = true;
    const previous = status.textContent;
    status.textContent = 'Téléchargement du modèle de visage (une seule fois)…';
    try {
      await window.SnapIA.loadAdvanced();
      window.SnapIA.setMode('auto');
      updateProviderBadge();
      status.textContent = 'IA avancée active : suivi précis du visage. Le traitement reste sur ton PC.';
      UI.toast('IA avancée activée : suivi du visage plus précis.', 'ok');
    } catch (error) {
      window.SnapIA.setMode('local');
      status.textContent = previous;
      UI.toast("IA avancée indisponible (hors ligne ?). On garde le moteur local.", 'err');
      void error;
    } finally {
      button.disabled = false;
    }
  }

  // Propose clairement le secours « importer une image » quand la caméra échoue
  function cameraFallbackMessage(message) {
    const el = $('#camera-empty');
    if (!el) return;
    let note = $('#camera-fallback-note');
    if (!note) {
      note = document.createElement('p');
      note.id = 'camera-fallback-note';
      note.className = 'camera-fallback-note';
      const actions = el.querySelector('.camera-actions');
      if (actions) actions.insertAdjacentElement('afterend', note);
      else el.appendChild(note);
    }
    note.textContent = message || 'Caméra indisponible ? Tu peux importer une image ou glisser-déposer une photo ici.';
    note.hidden = false;
    // Bouton « Réessayer » à côté de l'import
    let retry = $('#btn-camera-retry');
    if (!retry) {
      retry = document.createElement('button');
      retry.id = 'btn-camera-retry';
      retry.className = 'btn btn-soft';
      retry.textContent = 'Réessayer';
      retry.addEventListener('click', () => activateCamera());
      const actions = el.querySelector('.camera-actions');
      if (actions) actions.appendChild(retry);
    }
  }

  async function onImportFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) await importImage(file);
  }

  async function importImage(file) {
    try {
      const dataUrl = await UI.fileToDataUrl(file);
      showCapture(dataUrl);
    } catch (error) {
      UI.toast(error.message, 'err');
    }
  }

  async function takePhoto() {
    if (!camera.active) {
      await activateCamera();
      if (!camera.active) return;
    }
    const countdownEl = $('#countdown');
    try {
      const dataUrl = await Camera.countdownThenCapture(Camera.state.timer, (remaining) => {
        if (remaining > 0) {
          countdownEl.hidden = false;
          countdownEl.textContent = String(remaining);
        } else {
          countdownEl.hidden = true;
        }
      });
      countdownEl.hidden = true;
      Camera.triggerFlash();
      showCapture(dataUrl);
    } catch (error) {
      countdownEl.hidden = true;
      UI.toast(error.message, 'err');
    }
  }

  function showCapture(dataUrl) {
    Camera.stop();
    camera.active = false;
    $('#fx-panel').hidden = true;
    camera.captured = dataUrl;
    // Si l'import vient d'ailleurs (glisser-déposer, autre vue), on revient
    // sur l'appareil photo pour montrer la capture et le bouton « Envoyer ».
    if (state.view !== 'camera' || !$('#view-camera').classList.contains('is-active')) {
      for (const item of $$('.nav-item')) item.classList.toggle('is-active', item.dataset.view === 'camera');
      for (const section of $$('.view')) section.classList.toggle('is-active', section.id === 'view-camera');
      state.view = 'camera';
    }
    $('#camera-preview').hidden = false;
    $('#camera-preview').classList.remove('is-live');
    $('#camera-live').hidden = true;
    const badge = $('#cam-provider');
    if (badge) badge.hidden = true;
    const photo = $('#camera-photo');
    photo.src = dataUrl;
    photo.hidden = false;
    $('#camera-empty').hidden = true;
    $('#camera-toolbar').hidden = true;
    $('#camera-topbar').hidden = true;
    $('#camera-caption').hidden = false;
    $('#caption-input').value = '';
    $('#btn-send-snap').disabled = false;
    const note = $('#camera-fallback-note');
    if (note) note.hidden = true;
  }

  function resetCapture() {
    camera.captured = null;
    $('#camera-photo').hidden = true;
    $('#camera-photo').removeAttribute('src');
    $('#camera-caption').hidden = true;
    $('#camera-empty').hidden = false;
    $('#camera-preview').hidden = false;
    activateCamera();
  }

  // Adapte automatiquement la charge quand la fenêtre est étroite
  // (mode Duo, petite fenêtre) : le rendu AR reste fluide sur tout PC.
  function adaptQualityToStage() {
    const stage = $('#camera-stage');
    if (!stage) return;
    const w = stage.getBoundingClientRect().width;
    const isDuo = document.body.classList.contains('is-duo-pane');
    const small = w < 560 || isDuo;
    if (!small) return;
    // Très petit panneau : mode économique, sinon mode équilibré.
    const level = w < 470 ? 0.25 : 0.5;
    if (Camera.state.quality !== level) {
      Camera.setQuality(level);
      const select = $('#cam-quality');
      if (select) select.value = String(level);
    }
  }

  // Redimensionnement : le canvas d'aperçu doit suivre la taille de la scène
  function observeCameraStage() {
    const stage = $('#camera-stage');
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!Camera.isRunning()) return;
      // Redessine immédiatement avec la bonne taille
      if (Camera.state.renderer) {
        const canvas = $('#camera-canvas');
        const rect = stage.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const h = Math.max(320, Math.round(rect.height * dpr));
        const w = Math.round((h * 3) / 4);
        if (canvas && (canvas.width !== w || canvas.height !== h)) {
          canvas.width = w;
          canvas.height = h;
        }
      }
    });
    observer.observe(stage);
  }

  // --- Envoi de snap ----------------------------------------------------
  function openSendModal(dataUrl) {
    if (!dataUrl) return;
    if (!state.friends.length) {
      UI.toast('Ajoute d’abord un ami pour lui envoyer un snap.', 'err');
      switchView('friends');
      return;
    }
    state.sendData = dataUrl;
    $('#send-feedback').textContent = '';
    $('#send-preview').src = dataUrl;
    $('#send-preview').hidden = false;
    const pick = $('#send-friend-pick');
    pick.innerHTML = state.friends
      .map(
        (friend) =>
          '<label class="pick-row" data-id="' + friend.id + '">' +
          '<input type="checkbox" value="' + friend.id + '" />' +
          UI.avatarHtml(friend, 'sm') +
          '<span class="pick-row-meta"><strong>' + UI.escapeHtml(friend.displayName) + '</strong>' +
          '<span>@' + UI.escapeHtml(friend.username) + '</span></span>' +
          '</label>'
      )
      .join('');
    for (const row of $$('.pick-row', pick)) {
      const input = $('input', row);
      if (state.snapTargets && state.snapTargets.includes(input.value)) {
        input.checked = true;
        row.classList.add('is-picked');
      }
      input.addEventListener('change', () => row.classList.toggle('is-picked', input.checked));
    }
    UI.openModal('modal-send');
  }

  async function confirmSendSnap() {
    const picked = $$('#send-friend-pick input:checked').map((i) => i.value);
    if (!picked.length) {
      UI.feedback('send-feedback', 'Choisis au moins un ami.', 'err');
      return;
    }
    const caption = $('#caption-input').value.trim();
    const duration = Number($('#send-duration').value);
    const button = $('#btn-confirm-send');
    button.disabled = true;
    button.textContent = 'Envoi…';
    try {
      await API.post('/api/snaps', { to: picked, data: state.sendData, caption, duration });
      state.snapTargets = null;
      UI.closeModals();
      UI.hideOverlayIfEmpty();
      UI.toast('Snap envoyé à ' + picked.length + ' ami' + (picked.length > 1 ? 's' : '') + ' ! 📸', 'ok');
      setTimeout(() => refreshReadReceipts(), 600);
      resetCapture();
      await refreshStories(false);
    } catch (error) {
      UI.feedback('send-feedback', error.message, 'err');
    } finally {
      button.disabled = false;
      button.textContent = 'Envoyer';
    }
  }

  // ====================================================================
  // Vue : Carte des amis
  // ====================================================================
  function bindMap() {
    if (!window.MapView) return;
    window.MapView.init();
    // Depuis la fiche d'un ami : ouvrir la discussion
    window.addEventListener('snaap:open-chat', (event) => {
      const friendId = event.detail && event.detail.friendId;
      if (!friendId) return;
      switchView('chats');
      openChat(friendId);
    });
  }

  // ====================================================================
  // Vue : Studio IA génératif
  // ====================================================================
  function bindStudio() {
    if (!window.Studio) return;
    window.Studio.init();
    // « Envoyer en snap » : le studio produit une image, on ouvre la modale d'envoi
    window.addEventListener('snaap:studio-snap', (event) => {
      const dataUrl = event.detail && event.detail.dataUrl;
      if (!dataUrl) return;
      if (state.studioOnly) {
        UI.toast('Crée un compte (gratuit) pour envoyer tes créations en snap. Le téléchargement, lui, marche déjà.', 'err');
        return;
      }
      openSendModal(dataUrl);
    });
  }

  // ====================================================================
  // Vue : Discussions
  // ====================================================================
  // -------------------------------------------------------------------
  // Reçus de lecture : pour chaque snap envoyé, on affiche qui l'a ouvert
  // et quand. Mis à jour en direct grâce à l'événement « snap-opened ».
  // -------------------------------------------------------------------
  async function refreshReadReceipts() {
    const host = $('#read-receipts-body');
    if (!host || !API.state.token) return;
    try {
      const data = await API.get('/api/snaps/sent');
      const all = data.snaps || [];
      if (!all.length) {
        host.innerHTML = '<p class="read-receipts-empty">Aucun snap envoyé pour l\'instant.</p>';
        return;
      }
      // Résumé global : « 3 tout lus · 1 ouvert · 2 en attente »
      let readTotal = 0;
      let readOpened = 0;
      let snapAllRead = 0;
      for (const snap of all) {
        const total = (snap.toUsers || []).length;
        const opened = snap.openedCount || 0;
        readTotal += total;
        readOpened += Math.min(opened, total);
        if (total > 0 && opened >= total) snapAllRead += 1;
      }
      const destroyed = all.filter((s) => s.destroyed).length;
      const summary = '<p class="read-receipts-summary">' +
        snapAllRead + ' sur ' + all.length + ' snap' + (all.length > 1 ? 's' : '') + ' tout lu' +
        (readOpened > 0 ? ' · ' + readOpened + '/' + readTotal + ' lecture' + (readTotal > 1 ? 's' : '') : '') +
        (destroyed ? ' · ' + destroyed + ' détruit' + (destroyed > 1 ? 's' : '') : '') +
        '</p>';
      // On garde les 4 plus récents visibles, et un dépliage si besoin.
      const list = state.receiptsExpanded ? all : all.slice(0, 4);
      host.innerHTML = summary + list
        .map((snap) => {
          const opened = snap.openedCount || 0;
          const total = (snap.toUsers || []).length;
          const names = (snap.toUsers || []).map((u) => UI.escapeHtml(u.displayName)).join(', ');
          let state = total === 0 ? '' : opened >= total ? 'Tout lu' : opened ? opened + '/' + total + ' lu' : 'Pas encore ouvert';
          let cls = opened >= total && total > 0 ? 'is-read' : opened ? 'is-partial' : 'is-sent';
          // Snap détruit par le serveur : le contenu n'existe plus, le reçu reste.
          if (snap.destroyed) {
            state = opened > 0 ? 'Lu puis détruit' : 'Détruit sans lecture';
            cls = 'is-destroyed';
          }
          const mine = snap.from === API.state.user.id;
          void mine;
          return (
            '<div class="read-receipt' + (snap.destroyed ? ' is-destroyed-row' : '') + '" data-snap="' + UI.escapeHtml(snap.id) + '">' +
            '<span class="read-receipt-dot ' + cls + '"></span>' +
            '<span class="read-receipt-meta"><strong>' + names + '</strong>' +
            '<small>' + timeAgoShort(snap.createdAt) + '</small></span>' +
            '<span class="read-receipt-state ' + cls + '">' + state + '</span>' +
            '</div>'
          );
        })
        .join('') +
        (all.length > 4
          ? '<button class="read-receipts-more" id="read-receipts-more">' +
            (state.receiptsExpanded ? 'Voir moins' : 'Voir les ' + all.length + ' snaps') +
            '</button>'
          : '');
      const more = $('#read-receipts-more');
      if (more) {
        more.addEventListener('click', () => {
          state.receiptsExpanded = !state.receiptsExpanded;
          refreshReadReceipts();
        });
      }
    } catch {
      host.innerHTML = '';
    }
  }

  function timeAgoShort(at) {
    const s = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (s < 60) return "à l'instant";
    const m = Math.round(s / 60);
    if (m < 60) return 'il y a ' + m + ' min';
    const h = Math.round(m / 60);
    if (h < 24) return 'il y a ' + h + ' h';
    return 'il y a ' + Math.round(h / 24) + ' j';
  }

  function bindReadReceipts() {
    const toggle = $('#read-receipts-toggle');
    const section = $('#read-receipts');
    if (!toggle || !section) return;
    toggle.addEventListener('click', () => {
      const collapsed = section.classList.toggle('is-collapsed');
      toggle.textContent = collapsed ? 'Déplier' : 'Replier';
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });
  }

  function bindChatView() {
    $('#chat-search').addEventListener('input', renderChatList);
    $('#chat-form').addEventListener('submit', sendMessage);
    $('#btn-chat-back').addEventListener('click', () => {
      $('.view-chats').classList.remove('chat-open');
    });
    $('#btn-chat-unfriend').addEventListener('click', async () => {
      if (!state.activeChat) return;
      const friend = friendById(state.activeChat);
      if (!friend) return;
      if (!confirm('Retirer ' + friend.displayName + ' de tes amis ?')) return;
      try {
        await API.post('/api/friends/remove', { userId: friend.id });
        UI.toast(friend.displayName + ' a été retiré de tes amis.');
        state.activeChat = null;
        $('#chat').hidden = true;
        $('#chat-placeholder').hidden = false;
        $('.view-chats').classList.remove('chat-open');
        await refreshFriends();
        await refreshStories(false);
      } catch (error) {
        UI.toast(error.message, 'err');
      }
    });
    $('#btn-new-chat').addEventListener('click', () => switchView('friends'));

    // Émojis
    const picker = $('#emoji-picker');
    picker.innerHTML = ['😀', '😂', '😍', '😎', '🥳', '😭', '😡', '👍', '🙏', '🔥', '💛', '💬', '🎉', '😴', '🍕', '☀️', '🌙', '⚡']
      .map((emoji) => '<button type="button">' + emoji + '</button>')
      .join('');
    picker.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const input = $('#chat-input');
      input.value += button.textContent;
      input.focus();
    });
    $('#btn-emojis').addEventListener('click', (event) => {
      event.stopPropagation();
      picker.hidden = !picker.hidden;
    });
    document.addEventListener('click', (event) => {
      if (!picker.hidden && !picker.contains(event.target) && event.target.id !== 'btn-emojis') picker.hidden = true;
    });

    // Indicateur « écrit… »
    $('#chat-input').addEventListener('input', () => {
      if (!state.activeChat) return;
      API.send({ type: 'typing', to: state.activeChat });
    });
  }

  function friendById(id) {
    return state.friends.find((f) => f.id === id) || null;
  }

  function renderChatList() {
    const query = $('#chat-search').value.trim().toLowerCase();
    const list = $('#chat-list');
    const friends = state.friends
      .filter((f) => !query || f.displayName.toLowerCase().includes(query) || f.username.toLowerCase().includes(query))
      .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
    $('#chat-empty').hidden = state.friends.length > 0;
    list.innerHTML = friends
      .map((friend) => {
        const active = friend.id === state.activeChat;
        return (
          '<button class="chat-row' + (active ? ' is-active' : '') + '" data-id="' + friend.id + '">' +
          UI.avatarHtml(friend) +
          '<span class="chat-row-meta">' +
          '<span class="chat-row-top"><strong>' + UI.escapeHtml(friend.displayName) + '</strong>' +
          '<time>' + (friend.lastActivity ? UI.timeAgo(friend.lastActivity) : '') + '</time></span>' +
          '<span class="chat-row-preview">' + UI.escapeHtml(friend.lastMessagePreview || 'Dit bonjour ! 👋') + '</span>' +
          '</span>' +
          (friend.unread ? '<span class="badge">' + friend.unread + '</span>' : '') +
          '</button>'
        );
      })
      .join('');
    for (const row of $$('.chat-row', list)) {
      row.addEventListener('click', () => openChat(row.dataset.id));
    }
  }

  async function openChat(friendId) {
    const friend = friendById(friendId);
    if (!friend) return;
    state.activeChat = friendId;
    renderChatList();
    $('#chat-placeholder').hidden = true;
    $('#chat').hidden = false;
    $('.view-chats').classList.add('chat-open');
    UI.applyAvatar($('#chat-friend-avatar'), friend);
    $('#chat-friend-name').textContent = friend.displayName;
    $('#chat-friend-status').textContent = '@' + friend.username;
    $('#chat-body').innerHTML = '<p class="msg system">Chargement…</p>';
    $('#btn-chat-unfriend').hidden = false;
    try {
      const data = await API.get('/api/chats/' + friendId);
      state.chatMessages = data.messages;
      renderMessages();
      await renderPendingSnaps(data.pendingSnaps, friend);
      await refreshFriends({ keepChat: true });
    } catch (error) {
      $('#chat-body').innerHTML = '';
      UI.toast(error.message, 'err');
    }
  }

  function renderMessages() {
    const body = $('#chat-body');
    if (!state.chatMessages.length) {
      body.innerHTML = '<p class="msg system">C’est le début de votre discussion. Envoie le premier message ! ✨</p>';
      return;
    }
    body.innerHTML = state.chatMessages
      .map((message) => {
        const mine = message.from === API.state.user.id;
        return (
          '<div class="msg ' + (mine ? 'me' : 'them') + '" data-id="' + message.id + '">' +
          '<div class="msg-bubble">' + UI.escapeHtml(message.text) + '</div>' +
          '<time>' + UI.clock(message.createdAt) + (mine && message.readAt ? ' · vu' : '') + '</time>' +
          '</div>'
        );
      })
      .join('');
    body.scrollTop = body.scrollHeight;
  }

  async function renderPendingSnaps(snaps, sender) {
    if (!snaps || !snaps.length) return;
    for (const snap of snaps) {
      if (!snap.fromUser && sender) snap.fromUser = sender;
    }
    const body = $('#chat-body');
    const header = document.createElement('div');
    header.className = 'msg system';
    header.textContent = snaps.length + ' snap' + (snaps.length > 1 ? 's' : '') + ' en attente — touche pour ouvrir';
    body.appendChild(header);
    for (const snap of snaps) {
      const el = document.createElement('div');
      el.className = 'msg them';
      el.innerHTML =
        '<button class="msg-snap">' +
        '<span class="snap-ico">📸</span>' +
        '<span><strong>Snap de ' + UI.escapeHtml(snap.fromUser ? snap.fromUser.displayName : 'ton ami') + '</strong>' +
        '<small>' + (snap.viewed ? 'Déjà ouvert · touche pour voir' : 'Touche pour ouvrir') + '</small></span>' +
        '</button>';
      el.querySelector('.msg-snap').addEventListener('click', () => openSnapViewer([snap], 0));
      body.appendChild(el);
    }
    body.scrollTop = body.scrollHeight;
  }

  async function sendMessage(event) {
    event.preventDefault();
    const input = $('#chat-input');
    const text = input.value.trim();
    if (!text || !state.activeChat) return;
    input.value = '';
    const optimistic = {
      id: 'optimistic-' + Date.now(),
      from: API.state.user.id,
      to: state.activeChat,
      text,
      createdAt: Date.now(),
    };
    state.chatMessages.push(optimistic);
    renderMessages();
    try {
      const data = await API.post('/api/chats/' + state.activeChat, { text });
      const index = state.chatMessages.findIndex((m) => m.id === optimistic.id);
      if (index !== -1) state.chatMessages[index] = data.message;
      renderMessages();
      await refreshFriends({ keepChat: true });
    } catch (error) {
      state.chatMessages = state.chatMessages.filter((m) => m.id !== optimistic.id);
      renderMessages();
      UI.toast(error.message, 'err');
    }
  }

  function handleRealtime(payload) {
    if (!payload || !payload.type) return;
    if (payload.type === 'message') {
      const message = payload.message;
      if (state.activeChat && message.from === state.activeChat) {
        state.chatMessages.push(message);
        renderMessages();
        $('#typing').hidden = true;
        if (state.view === 'chats') {
          // Lu immédiatement : on recharge pour accuser réception
          API.get('/api/chats/' + state.activeChat).then((data) => {
            state.chatMessages = data.messages;
            renderMessages();
          }).catch(() => {});
        }
        if (document.hidden) UI.toast(payload.fromUser.displayName + ' : ' + message.text);
        notify(payload.fromUser.displayName, message.text);
      } else if (message.from !== API.state.user.id) {
        UI.toast(payload.fromUser.displayName + ' : ' + message.text);
        notify(payload.fromUser.displayName, message.text);
      }
      refreshFriends({ keepChat: true });
      return;
    }
    if (payload.type === 'typing') {
      if (state.activeChat && payload.from === state.activeChat) {
        const el = $('#typing');
        el.hidden = false;
        clearTimeout(state.typingHideTimer);
        state.typingHideTimer = setTimeout(() => { el.hidden = true; }, 3000);
      }
      return;
    }
    if (payload.type === 'snap') {
      if (payload.snap && payload.snap.fromUser) {
        UI.toast('📸 Nouveau snap de ' + payload.snap.fromUser.displayName + ' !');
        notify('Nouveau snap de ' + payload.snap.fromUser.displayName, 'Ouvre Snaap pour le découvrir — il disparaît après lecture.');
        if (state.activeChat === payload.snap.from) {
          const body = $('#chat-body');
          const el = document.createElement('div');
          el.className = 'msg them';
          el.innerHTML =
            '<button class="msg-snap"><span class="snap-ico">📸</span>' +
            '<span><strong>Nouveau snap</strong><small>Touche pour ouvrir</small></span></button>';
          el.querySelector('.msg-snap').addEventListener('click', () => openSnapViewer([payload.snap], 0));
          body.appendChild(el);
          body.scrollTop = body.scrollHeight;
        }
      }
      refreshStories(false);
      return;
    }
    if (payload.type === 'friend-request') {
      UI.toast('👋 ' + payload.from.displayName + ' veut t’ajouter en ami !', 'ok');
      refreshFriends();
      return;
    }
    if (payload.type === 'friend-accepted') {
      UI.toast(payload.user.displayName + ' a accepté ton invitation ! 🎉', 'ok');
      refreshFriends();
      refreshStories(false);
      return;
    }
    if (payload.type === 'friend-declined') {
      UI.toast(payload.user.displayName + ' a refusé ton invitation.');
      refreshFriends();
      return;
    }
    if (payload.type === 'snap-opened') {
      // Reçu de lecture en direct : l'expéditeur voit l'ouverture aussitôt.
      if (payload.byName) UI.toast('👀 ' + payload.byName + ' a ouvert ton snap', 'ok');
      refreshReadReceipts();
      return;
    }
    if (payload.type === 'snap-destroyed' || payload.type === 'snap-gone') {
      // Le serveur a détruit le snap (échéance atteinte) : le reçu se met à jour.
      refreshReadReceipts();
      return;
    }
    if (payload.type === 'location-updated') {
      // Un ami vient de partager, de bouger ou d'arrêter : la carte se met à
      // jour toute seule (sans recharger la page).
      if (window.MapView && payload.from !== API.state.user.id) {
        window.MapView.onRemoteLocation();
      }
      return;
    }
    if (payload.type === 'hello') {
      // rien à faire, simple confirmation
    }
  }

  // ====================================================================
  // Vue : Stories
  // ====================================================================
  function bindStoriesView() {
    $('#btn-new-story').addEventListener('click', openStoryModal);
    $('#story-file').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      try {
        state.storyData = await UI.fileToDataUrl(file, 1440, 0.88);
        const preview = $('#story-preview');
        preview.src = state.storyData;
        preview.hidden = false;
        $('#btn-publish-story').disabled = false;
        UI.feedback('story-feedback', '');
      } catch (error) {
        UI.feedback('story-feedback', error.message, 'err');
      }
    });
    const drop = $('#story-drop');
    drop.addEventListener('dragover', (event) => {
      event.preventDefault();
      drop.classList.add('is-over');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', async (event) => {
      event.preventDefault();
      drop.classList.remove('is-over');
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file) return;
      try {
        state.storyData = await UI.fileToDataUrl(file, 1440, 0.88);
        const preview = $('#story-preview');
        preview.src = state.storyData;
        preview.hidden = false;
        $('#btn-publish-story').disabled = false;
      } catch (error) {
        UI.feedback('story-feedback', error.message, 'err');
      }
    });
    $('#btn-publish-story').addEventListener('click', publishStory);
  }

  function openStoryModal() {
    state.storyData = null;
    $('#story-preview').hidden = true;
    $('#story-preview').removeAttribute('src');
    $('#story-caption').value = '';
    $('#btn-publish-story').disabled = true;
    UI.feedback('story-feedback', '');
    UI.openModal('modal-story');
  }

  async function publishStory() {
    if (!state.storyData) return;
    const button = $('#btn-publish-story');
    button.disabled = true;
    button.textContent = 'Publication…';
    try {
      await API.post('/api/stories', {
        data: state.storyData,
        caption: $('#story-caption').value.trim(),
      });
      UI.closeModals();
      UI.hideOverlayIfEmpty();
      UI.toast('Story publiée ! Elle sera visible 24 h. ✨', 'ok');
      await refreshStories();
      switchView('stories');
    } catch (error) {
      UI.feedback('story-feedback', error.message, 'err');
    } finally {
      button.disabled = false;
      button.textContent = 'Publier';
    }
  }

  async function refreshStories(render = true) {
    try {
      const data = await API.get('/api/feed');
      state.storyGroups = data.storyGroups || [];
      state.inbox = data.recentSnaps || [];
      if (render) renderStories();
      renderInboxBadge();
    } catch {
      /* hors ligne : on garde l'affichage précédent */
    }
  }

  function renderStories() {
    const grid = $('#stories-grid');
    const addCard =
      '<button class="story-card add-story" id="story-add-card">' +
      '<div><span>＋</span><p>Ajouter une story</p></div></button>';
    const cards = state.storyGroups
      .map((group, groupIndex) => {
        const first = group.stories[0];
        const author = group.user;
        return (
          '<button class="story-card' + (group.allViewed ? ' is-seen' : '') + '" data-group="' + groupIndex + '">' +
          '<img src="' + API.mediaUrl(first.mediaUrl) + '" alt="Story de ' + UI.escapeHtml(author.displayName) + '" loading="lazy" />' +
          (group.mine
            ? '<span class="story-viewers">👁️ ' + new Set(group.stories.flatMap((s) => s.viewers || [])).size + '</span>'
            : '') +
          '<div class="story-card-foot">' +
          UI.avatarHtml(author, 'xs') +
          '<div><strong>' + (group.mine ? 'Ta story' : UI.escapeHtml(author.displayName)) + '</strong>' +
          '<small>' + UI.timeAgo(first.createdAt) + ' · ' + group.stories.length + ' photo' + (group.stories.length > 1 ? 's' : '') + '</small></div>' +
          '</div></button>'
        );
      })
      .join('');
    grid.innerHTML = addCard + cards;
    $('#stories-empty').hidden = state.storyGroups.length > 0;
    $('#story-add-card').addEventListener('click', openStoryModal);
    for (const card of $$('.story-card[data-group]', grid)) {
      card.addEventListener('click', () => {
        const group = state.storyGroups[Number(card.dataset.group)];
        if (!group) return;
        openSnapViewer(group.stories, 0, {
          title: group.mine ? 'Ta story' : group.user.displayName,
          onClose: () => group.mine && showStoryViewers(group),
        });
      });
    }
  }

  // --- Snaps en attente (badge dans la barre latérale) -----------------
  function renderInboxBadge() {
    const pending = state.inbox.filter((s) => s.to && s.to.includes(API.state.user.id) && !s.viewed);
    const badge = $('#badge-unread');
    const unreadMessages = state.friends.reduce((sum, f) => sum + (f.unread || 0), 0);
    const total = pending.length + unreadMessages;
    badge.hidden = total === 0;
    badge.textContent = String(total);
  }

  // --- Lecteur de snaps / stories --------------------------------------
  function openSnapViewer(items, index, options = {}) {
    const overlayEl = $('#overlay');
    overlayEl.hidden = false;
    for (const modal of $$('.modal', overlayEl)) modal.hidden = true;
    $('#snap-viewer').hidden = false;
    state.viewer.items = items;
    state.viewer.index = index || 0;
    state.viewer.onClose = options.onClose || null;
    state.viewer.duration = (items[state.viewer.index] && items[state.viewer.index].duration) || 5;
    const first = items[0] || {};
    const isStory = !!first.userId;
    const author = first.fromUser || first.author || (isStory ? { displayName: 'Story', emoji: '✨', avatarColor: '#FFFC00' } : null);
    $('#snap-author-name').textContent = options.title || (author ? author.displayName : 'Snap');
    $('#snap-author-sub').textContent = options.subtitle ||
      (isStory ? 'Story · visible 24 h' : 'Disparaît après lecture');
    if (author) UI.applyAvatar($('#snap-author-avatar'), author);
    showViewerItem();
  }

  function showViewerItem() {
    const { items, index } = state.viewer;
    const item = items[index];
    if (!item) return closeSnapViewer();
    const img = $('#snap-img');
    const vid = $('#snap-vid');
    const caption = $('#snap-caption');
    const counter = $('#snap-counter');
    const nav = $('.snap-nav');
    const actions = $('#snap-actions');
    const replay = $('#snap-replay');
    const segsHost = $('#snap-progress');
    segsHost.innerHTML = items.map(() => '<div class="snap-seg"><span></span></div>').join('');
    const segs = $$('.snap-seg', segsHost);
    segs.forEach((seg, i) => {
      if (i < index) seg.classList.add('done');
      else seg.classList.remove('done');
    });
    const progress = segs[index] ? segs[index].querySelector('span') : null;

    clearInterval(state.viewer.timer);
    vid.pause();
    vid.hidden = true;
    img.hidden = true;
    replay.hidden = true;
    actions.hidden = true;
    state.viewer.durationMs = 0;
    state.viewer.serverDeadline = 0;
    const badge = $('#snap-countdown');
    if (badge) badge.hidden = true;

    const mediaUrl = API.mediaUrl(item.mediaUrl || item.mediaId ? item.mediaUrl || '/api/media/' + item.mediaId : '');
    const isVideo = (item.kind === 'video') || /\.(webm|mp4|ogg)$/i.test(item.mediaUrl || '');
    if (isVideo) {
      vid.src = mediaUrl;
      vid.hidden = false;
      vid.play().catch(() => {});
    } else {
      img.src = mediaUrl;
      img.hidden = false;
    }
    if (item.caption) {
      caption.textContent = item.caption;
      caption.hidden = false;
    } else {
      caption.hidden = true;
    }
    counter.textContent = items.length > 1 ? index + 1 + ' / ' + items.length : '';
    nav.hidden = items.length < 2;

    const duration = Math.max(1, item.duration || (item.userId ? 5 : 6)) * 1000;
    state.viewer.startedAt = Date.now();
    state.viewer.duration = duration;
    state.viewer.paused = false;
    if (progress) progress.style.width = '0%';
    const backdrop = $('#snap-backdrop');
    const isImage = !isVideo;
    if (isImage) {
      backdrop.style.backgroundImage = 'url("' + mediaUrl.replace(/"/g, '%22') + '")';
    } else {
      backdrop.style.backgroundImage = '';
    }

    // Marque comme ouvert (snap) ou vue (story)
    if (item.userId) {
      API.post('/api/stories/' + item.id + '/view').catch(() => {});
    } else if (item.id && item.to) {
      API.post('/api/snaps/' + item.id + '/open')
        .then((res) => {
          // Le serveur a armé la destruction : on s'aligne sur son minuteur.
          if (res && typeof res.remainingMs === 'number' && res.remainingMs > 0) {
            state.viewer.serverDeadline = Date.now() + res.remainingMs;
            state.viewer.startedAt = Date.now();
            state.viewer.duration = Math.max(900, res.remainingMs);
          }
        })
        .catch(() => {});
    }

    const tick = () => {
      if (state.viewer.paused) return;
      // Durée réelle : celle du serveur s'il a armé la destruction.
      const total = state.viewer.durationMs || duration * 1000;
      const elapsed = Date.now() - state.viewer.startedAt;
      const ratio = Math.min(1, elapsed / total);
      // Compte à rebours visible : « 4 s » avant disparition.
      const left = Math.max(0, Math.ceil((total - elapsed) / 1000));
      const badge = $('#snap-countdown');
      if (badge && item.to) {
        badge.hidden = false;
        badge.textContent = left + ' s';
        badge.classList.toggle('is-soon', left <= 2);
      }
      if (progress) progress.style.width = ratio * 100 + '%';
      if (ratio >= 1) {
        clearInterval(state.viewer.timer);
        if (index < items.length - 1) {
          state.viewer.index += 1;
          showViewerItem();
        } else if (item.to) {
          API.post('/api/snaps/' + item.id + '/close').catch(() => {});
          actions.hidden = false;
          replay.hidden = false;
          replay.onclick = () => {
            actions.hidden = true;
            showViewerItem();
          };
        } else {
          closeSnapViewer();
        }
      }
    };
    state.viewer.timer = setInterval(tick, 100);

    const content = $('#snap-content');
    content.onpointerdown = () => {
      if (!state.viewer.timer || state.viewer.paused) return;
      state.viewer.paused = true;
      state.viewer.pausedAt = Date.now();
      if (!vid.hidden) vid.pause();
    };
    const resume = () => {
      if (!state.viewer.paused) return;
      state.viewer.startedAt += Date.now() - (state.viewer.pausedAt || Date.now());
      state.viewer.paused = false;
      if (!vid.hidden) vid.play().catch(() => {});
    };
    content.onpointerup = resume;
    content.onpointerleave = resume;

    $('#snap-next').onclick = () => {
      if (index < items.length - 1) {
        state.viewer.index += 1;
        showViewerItem();
      } else closeSnapViewer();
    };
    $('#snap-prev').onclick = () => {
      if (index > 0) {
        state.viewer.index -= 1;
        showViewerItem();
      }
    };
  }

  function closeSnapViewer() {
    clearInterval(state.viewer.timer);
    const vid = $('#snap-vid');
    vid.pause();
    vid.removeAttribute('src');
    $('#snap-viewer').hidden = true;
    const onClose = state.viewer.onClose;
    state.viewer.onClose = null;
    if (onClose) {
      setTimeout(() => {
        onClose();
        UI.hideOverlayIfEmpty();
      }, 150);
    } else {
      UI.hideOverlayIfEmpty();
      if (state.activeChat && state.view === 'chats') openChat(state.activeChat);
    }
    refreshStories(state.view === 'stories');
  }

  async function showStoryViewers(group) {
    const story = group.stories[group.stories.length - 1];
    if (!story) return;
    const list = $('#viewers-list');
    list.innerHTML = '<p class="help">Chargement…</p>';
    UI.openModal('modal-viewers');
    try {
      const data = await API.get('/api/stories/' + story.id + '/viewers');
      if (!data.viewers.length) {
        list.innerHTML = '<p class="help">Personne ne l’a encore vue. Reviens plus tard&nbsp;!</p>';
        return;
      }
      list.innerHTML = data.viewers
        .map((viewer) =>
          '<div class="friend-row">' + UI.avatarHtml(viewer, 'sm') +
          '<div class="friend-row-meta"><strong>' + UI.escapeHtml(viewer.displayName) + '</strong>' +
          '<span>@' + UI.escapeHtml(viewer.username) + '</span></div></div>')
        .join('');
    } catch (error) {
      list.innerHTML = '<p class="help">' + UI.escapeHtml(error.message) + '</p>';
    }
  }

  // ====================================================================
  // Vue : Amis
  // ====================================================================
  function bindFriendsView() {
    $('#btn-add-friend').addEventListener('click', addFriend);
    $('#add-friend-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') addFriend();
    });
    $('#btn-copy-code').addEventListener('click', async () => {
      const ok = await UI.copyText(state.friendCode);
      UI.toast(ok ? 'Code ami copié !' : state.friendCode, ok ? 'ok' : '');
    });
    $('#btn-copy-code-2').addEventListener('click', async () => {
      const ok = await UI.copyText(state.friendCode);
      UI.toast(ok ? 'Code ami copié !' : state.friendCode, ok ? 'ok' : '');
    });
  }

  async function refreshFriends(options = {}) {
    try {
      const data = await API.get('/api/friends');
      state.friends = data.friends || [];
      state.incoming = data.incoming || [];
      state.outgoing = data.outgoing || [];
      state.friendCode = data.friendCode || state.friendCode;
      renderFriends();
      renderSidebarFriends();
      renderChatList();
      renderInboxBadge();
      $('#friend-code-text').textContent = 'Ton code ami : ' + state.friendCode;
      $('#settings-code').textContent = state.friendCode;
      const requests = state.incoming.length;
      $('#badge-requests').hidden = requests === 0;
      $('#badge-requests').textContent = String(requests);
      if (options.keepChat && state.activeChat && !friendById(state.activeChat)) {
        state.activeChat = null;
        $('#chat').hidden = true;
        $('#chat-placeholder').hidden = false;
      }
    } catch (error) {
      if (error.status === 401) return;
      UI.toast(error.message, 'err');
    }
  }

  function renderFriends() {
    // Demandes reçues
    const incoming = $('#incoming-list');
    incoming.innerHTML = state.incoming
      .map(
        (item) =>
          '<div class="friend-row" data-user="' + item.user.id + '">' +
          UI.avatarHtml(item.user, 'sm') +
          '<div class="friend-row-meta"><strong>' + UI.escapeHtml(item.user.displayName) + '</strong>' +
          '<span>@' + UI.escapeHtml(item.user.username) + '</span></div>' +
          '<div class="friend-row-actions">' +
          '<button class="btn btn-primary btn-sm" data-action="accept">Accepter</button>' +
          '<button class="btn btn-soft btn-sm" data-action="refuse">Refuser</button>' +
          '</div></div>'
      )
      .join('');
    for (const row of $$('.friend-row', incoming)) {
      const userId = row.dataset.user;
      $('[data-action="accept"]', row).addEventListener('click', () => respondFriend(userId, true));
      $('[data-action="refuse"]', row).addEventListener('click', () => respondFriend(userId, false));
    }
    $('#incoming-empty').hidden = state.incoming.length > 0;
    $('#count-incoming').textContent = String(state.incoming.length);

    // Amis
    const list = $('#friends-list');
    list.innerHTML = state.friends
      .map(
        (friend) =>
          '<div class="friend-row" data-user="' + friend.id + '">' +
          UI.avatarHtml(friend, 'sm') +
          '<div class="friend-row-meta"><strong>' + UI.escapeHtml(friend.displayName) + '</strong>' +
          '<span>@' + UI.escapeHtml(friend.username) + '</span></div>' +
          '<div class="friend-row-actions">' +
          '<button class="btn btn-soft btn-sm" data-action="chat">Discuter</button>' +
          '<button class="btn btn-soft btn-sm" data-action="snap">📸</button>' +
          '</div></div>'
      )
      .join('');
    for (const row of $$('.friend-row', list)) {
      const friend = friendById(row.dataset.user);
      $('[data-action="chat"]', row).addEventListener('click', async () => {
        await switchView('chats');
        openChat(friend.id);
      });
      $('[data-action="snap"]', row).addEventListener('click', () => {
        switchView('camera');
        state.snapTargets = [friend.id];
        UI.toast('Prends un snap : ' + friend.displayName + ' est déjà sélectionné. 📸');
      });
    }
    $('#friends-empty').hidden = state.friends.length > 0;
    $('#count-friends').textContent = String(state.friends.length);

    // Invitations envoyées
    const outgoing = $('#outgoing-list');
    outgoing.innerHTML = state.outgoing
      .map(
        (item) =>
          '<div class="friend-row" data-user="' + item.user.id + '">' +
          UI.avatarHtml(item.user, 'sm') +
          '<div class="friend-row-meta"><strong>' + UI.escapeHtml(item.user.displayName) + '</strong>' +
          '<span>En attente…</span></div>' +
          '<div class="friend-row-actions"><button class="btn btn-soft btn-sm" data-action="cancel">Annuler</button></div>' +
          '</div>'
      )
      .join('');
    for (const row of $$('.friend-row', outgoing)) {
      const userId = row.dataset.user;
      $('[data-action="cancel"]', row).addEventListener('click', async () => {
        try {
          await API.post('/api/friends/remove', { userId });
          UI.toast('Invitation annulée.');
          refreshFriends();
        } catch (error) {
          UI.toast(error.message, 'err');
        }
      });
    }
    $('#outgoing-empty').hidden = state.outgoing.length > 0;
    $('#count-outgoing').textContent = String(state.outgoing.length);
  }

  function renderSidebarFriends() {
    const host = $('#sidebar-friends');
    if (!state.friends.length) {
      host.innerHTML = '<h4>Mes amis</h4><p class="help" style="padding:0 10px">Aucun ami pour l’instant.</p>';
      return;
    }
    host.innerHTML =
      '<h4>Mes amis · ' + state.friends.length + '</h4>' +
      state.friends
        .map(
          (friend) =>
            '<button class="mini-friend" data-id="' + friend.id + '">' +
            UI.avatarHtml(friend, 'xs') +
            '<span style="font-size:13.5px;font-weight:600">' + UI.escapeHtml(friend.displayName) + '</span>' +
            (friend.unread ? '<span class="badge">' + friend.unread + '</span>' : '<span class="presence"></span>') +
            '</button>'
        )
        .join('');
    for (const button of $$('.mini-friend', host)) {
      button.addEventListener('click', async () => {
        await switchView('chats');
        openChat(button.dataset.id);
      });
    }
  }

  async function addFriend() {
    const input = $('#add-friend-input');
    const value = input.value.trim();
    if (!value) return;
    UI.feedback('add-friend-feedback', 'Recherche…');
    try {
      const data = await API.post('/api/friends/add', { usernameOrCode: value });
      if (data.accepted) {
        UI.feedback('add-friend-feedback', 'Vous êtes maintenant amis avec @' + data.friend.username + ' ! 🎉', 'ok');
      } else {
        UI.feedback('add-friend-feedback', 'Invitation envoyée à @' + data.invitation.user.username + ' ✔', 'ok');
      }
      input.value = '';
      await refreshFriends();
      await refreshStories(false);
    } catch (error) {
      UI.feedback('add-friend-feedback', error.message, 'err');
    }
  }

  async function respondFriend(userId, accept) {
    try {
      await API.post('/api/friends/respond', { userId, accept });
      UI.toast(accept ? 'Amitié acceptée ! 🎉' : 'Demande refusée.');
      await refreshFriends();
      await refreshStories(false);
    } catch (error) {
      UI.toast(error.message, 'err');
    }
  }

  // ====================================================================
  // Paramètres / profil
  // ====================================================================
  // ====================================================================
  // Bitmoji : éditeur du profil
  // ====================================================================
  const BITMOJI_GROUPS = [
    { host: '#bitmoji-skins', option: 'skins', key: 'skin', type: 'swatch' },
    { host: '#bitmoji-hairs', option: 'hairs', key: 'hair', type: 'swatch' },
    { host: '#bitmoji-hairstyles', option: 'hairstyles', key: 'hairstyle', type: 'pill' },
    { host: '#bitmoji-shirts', option: 'shirts', key: 'shirt', type: 'swatch' },
    { host: '#bitmoji-accessories', option: 'accessories', key: 'accessory', type: 'pill' },
    { host: '#bitmoji-moods', option: 'moods', key: 'mood', type: 'pill' },
  ];

  function openBitmojiEditor() {
    if (!window.SnapBitmoji) return;
    const me = API.state.user || {};
    state.bitmojiDraft = window.SnapBitmoji.normalizeLook(
      (me.bitmoji && Object.keys(me.bitmoji).length ? me.bitmoji : window.SnapBitmoji.defaultLook(me.username || 'snaap')),
      (me.id || '') + (me.username || '')
    );
    for (const group of BITMOJI_GROUPS) {
      const host = $(group.host);
      if (!host) continue;
      const values = window.SnapBitmoji.OPTIONS[group.option] || [];
      host.innerHTML = values
        .map((value) => {
          const id = typeof value === 'string' ? value : value.id;
          const label = typeof value === 'string' ? id : value.label;
          if (group.type === 'swatch') {
            return '<button type="button" class="bitmoji-swatch" data-value="' + id + '" style="background:' + id + '" aria-label="' + label + '"></button>';
          }
          return '<button type="button" class="bitmoji-pill" data-value="' + id + '">' + label + '</button>';
        })
        .join('');
      for (const btn of $$('button', host)) {
        btn.addEventListener('click', () => {
          state.bitmojiDraft[group.key] = btn.dataset.value;
          paintBitmojiEditor();
        });
      }
    }
    paintBitmojiEditor();
  }

  function paintBitmojiEditor() {
    if (!state.bitmojiDraft || !window.SnapBitmoji) return;
    window.SnapBitmoji.render($('#settings-bitmoji'), state.bitmojiDraft, { background: 'transparent' });
    for (const group of BITMOJI_GROUPS) {
      const host = $(group.host);
      if (!host) continue;
      const value = state.bitmojiDraft[group.key];
      for (const btn of $$('button', host)) {
        btn.classList.toggle('is-active', btn.dataset.value === value);
      }
    }
  }

  function randomBitmoji() {
    if (!window.SnapBitmoji) return;
    const seed = Math.random().toString(36).slice(2);
    state.bitmojiDraft = window.SnapBitmoji.defaultLook(seed);
    paintBitmojiEditor();
  }

  function bindSettings() {
    // Les anciens sélecteurs emoji/couleur ne sont plus affichés (le Bitmoji
    // les remplace) : on ne les remplit que s'ils existent encore.
    const colorsHost = $('#avatar-colors');
    if (colorsHost) {
      colorsHost.innerHTML = AVATAR_COLORS
        .map((color) => '<button class="swatch" data-color="' + color + '" style="background:' + color + '" aria-label="Couleur ' + color + '"></button>')
        .join('');
      for (const button of $$('#avatar-colors .swatch')) {
        button.addEventListener('click', () => {
          state.settingsDraft.avatarColor = button.dataset.color;
          if ($('#settings-avatar')) $('#settings-avatar').style.background = button.dataset.color;
          markSettingsSelection();
        });
      }
    }
    const emojisHost = $('#avatar-emojis');
    if (emojisHost) {
      emojisHost.innerHTML = AVATAR_EMOJIS.map((emoji) => '<button data-emoji="' + emoji + '">' + emoji + '</button>').join('');
      for (const button of $$('#avatar-emojis button')) {
        button.addEventListener('click', () => {
          state.settingsDraft.emoji = button.dataset.emoji;
          if ($('#settings-avatar')) $('#settings-avatar').textContent = button.dataset.emoji;
          markSettingsSelection();
        });
      }
    }
    $('#btn-save-profile').addEventListener('click', saveProfile);
    $('#btn-logout').addEventListener('click', logout);
  }

  function markSettingsSelection() {
    for (const button of $$('#avatar-colors .swatch')) {
      button.classList.toggle('is-active', button.dataset.color === state.settingsDraft.avatarColor);
    }
    for (const button of $$('#avatar-emojis button')) {
      button.classList.toggle('is-active', button.dataset.emoji === state.settingsDraft.emoji);
    }
  }

  function openSettings() {
    openBitmojiEditor();
    const randomBtn = $('#settings-bitmoji-random');
    if (randomBtn && !randomBtn.dataset.bound) {
      randomBtn.dataset.bound = '1';
      randomBtn.addEventListener('click', randomBitmoji);
    }
    const editBtn = $('#settings-bitmoji-edit');
    if (editBtn && !editBtn.dataset.bound) {
      editBtn.dataset.bound = '1';
      editBtn.addEventListener('click', () => {
        const editor = $('#bitmoji-editor');
        editor.hidden = !editor.hidden;
        editBtn.textContent = editor.hidden ? 'Personnaliser' : 'Terminer';
        if (!editor.hidden) editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
    // On repart d'un éditeur replié à chaque ouverture
    const editor = $('#bitmoji-editor');
    if (editor) editor.hidden = true;
    if (editBtn) editBtn.textContent = 'Personnaliser';
    const user = API.state.user;
    if (!user) return;
    state.settingsDraft = {
      displayName: user.displayName,
      bio: user.bio || '',
      emoji: user.emoji,
      avatarColor: user.avatarColor,
    };
    $('#settings-name').value = user.displayName;
    $('#settings-bio').value = user.bio || '';
    const legacyAvatar = $('#settings-avatar');
    if (legacyAvatar) {
      legacyAvatar.textContent = user.emoji;
      legacyAvatar.style.background = user.avatarColor;
    }
    $('#settings-code').textContent = state.friendCode || '—';
    UI.feedback('settings-feedback', '');
    markSettingsSelection();
    syncUI.load();
    UI.openModal('modal-settings');
  }

  // ====================================================================
  // Synchronisation entre appareils (serveur de comptes)
  // ====================================================================
  const syncUI = {
    loaded: false,
    bind() {
      if (this.loaded) return;
      this.loaded = true;
      const save = $('#btn-sync-save');
      if (save) save.addEventListener('click', () => this.saveConfig());
      const create = $('#btn-sync-create');
      if (create) create.addEventListener('click', () => this.createOnline());
      const now = $('#btn-sync-now');
      if (now) now.addEventListener('click', () => this.syncNow());
      const login = $('#btn-sync-login');
      if (login) login.addEventListener('click', () => this.loginOnline());
    },
    // Remplit les champs avec la configuration enregistrée sur cet appareil.
    load() {
      this.bind();
      const accounts = window.SnaapAccounts;
      if (!accounts) return;
      const config = accounts.loadConfig();
      const repo = $('#sync-repo');
      const token = $('#sync-token');
      if (repo) repo.value = config.repo || '';
      if (token) token.value = config.token || '';
      this.refreshSummary();
    },
    async refreshSummary() {
      const accounts = window.SnaapAccounts;
      const summary = $('#sync-summary');
      if (!accounts || !summary) return;
      if (!accounts.isConfigured()) {
        summary.textContent = 'Pour retrouver ce compte sur un autre téléphone ou sur Windows.';
        return;
      }
      const status = await accounts.status();
      if (accounts.state.session) {
        summary.textContent = 'Connecté à « ' + accounts.state.session.username + ' » — compte partagé entre appareils.';
        const box = $('#sync-box');
        if (box) box.classList.add('is-ok');
      } else if (status.configured) {
        summary.textContent = 'Dépôt prêt : connecte ton compte en ligne pour synchroniser.';
      } else {
        summary.textContent = 'Configuration enregistrée, en attente du dépôt.';
      }
    },
    readConfig() {
      const repoInput = $('#sync-repo');
      const repo = (repoInput ? repoInput.value : '').trim();
      const tokenInput = $('#sync-token');
      const token = (tokenInput ? tokenInput.value : '').trim();
      if (!/^[^\/\s]+\/[^\/\s]+$/.test(repo)) {
        UI.feedback('sync-feedback', 'Le dépôt doit être de la forme « ton-compte/snaap-accounts ».', 'err');
        return null;
      }
      return { repo: repo, token: token };
    },
    async saveConfig() {
      const config = this.readConfig();
      if (!config) return;
      // Stockage local (filet de sécurité) puis enregistrement sur l'appareil.
      window.SnaapAccounts.saveConfig(config);
      try {
        await window.SnaapAccounts.saveConfigRemote(config);
        UI.feedback('sync-feedback', 'Configuration enregistrée sur cet appareil.', 'ok');
      } catch (error) {
        UI.feedback('sync-feedback', 'Enregistrée dans ce navigateur, mais pas sur l’appareil : ' + error.message, 'err');
      }
      this.refreshSummary();
    },
    async createOnline() {
      const config = this.readConfig();
      if (!config) return;
      window.SnaapAccounts.saveConfig(config);
      try { await window.SnaapAccounts.saveConfigRemote(config); } catch { /* déjà en local */ }
      const user = API.state.user;
      const passwordInput = $('#sync-password');
      const password = passwordInput ? passwordInput.value : '';
      if (!user) return UI.feedback('sync-feedback', 'Connecte-toi à ton compte local d\'abord.', 'err');
      if (password.length < 4) {
        return UI.feedback('sync-feedback', 'Saisis ton mot de passe Snaap (au moins 4 caractères).', 'err');
      }
      UI.feedback('sync-feedback', 'Création du compte en ligne…');
      try {
        await window.SnaapAccounts.register({
          username: user.username,
          password: password,
          displayName: user.displayName,
          localUser: { id: user.id, username: user.username },
        });
        UI.feedback('sync-feedback', 'Compte en ligne créé : connecte-toi avec @' + user.username + ' sur un autre appareil.', 'ok');
        UI.toast('Compte partagé entre appareils', 'ok');
        this.refreshSummary();
      } catch (error) {
        UI.feedback('sync-feedback', error.message, 'err');
      }
    },
    async loginOnline() {
      const config = this.readConfig();
      if (!config) return;
      window.SnaapAccounts.saveConfig(config);
      try { await window.SnaapAccounts.saveConfigRemote(config); } catch { /* déjà en local */ }
      const user = API.state.user;
      const passwordInput = $('#sync-password');
      const password = passwordInput ? passwordInput.value : '';
      if (!user || !password) {
        return UI.feedback('sync-feedback', 'Saisis le mot de passe de ton compte en ligne.', 'err');
      }
      UI.feedback('sync-feedback', 'Connexion au compte en ligne…');
      try {
        await window.SnaapAccounts.login({ username: user.username, password: password });
        UI.feedback('sync-feedback', 'Connecté : lance une synchronisation pour récupérer tes données.', 'ok');
        this.refreshSummary();
      } catch (error) {
        UI.feedback('sync-feedback', error.message, 'err');
      }
    },
    async syncNow() {
      const session = window.SnaapAccounts && window.SnaapAccounts.state.session;
      if (!session) {
        return UI.feedback('sync-feedback', 'Connecte d\'abord ton compte en ligne (bouton juste au-dessus).', 'err');
      }
      UI.feedback('sync-feedback', 'Synchronisation…');
      try {
        const result = await window.SnaapAccounts.sync();
        UI.feedback(
          'sync-feedback',
          'Synchronisé : ' + (result.snaps || 0) + ' snaps, ' + (result.messages || 0) + ' messages, ' +
            (result.stories || 0) + ' stories.',
          'ok'
        );
        await refreshFriends({ keepChat: true });
        await refreshStories();
        UI.toast('Synchronisation terminée', 'ok');
      } catch (error) {
        UI.feedback('sync-feedback', error.message, 'err');
      }
    },
  };

  async function saveProfile() {
    const name = $('#settings-name').value.trim();
    if (!name) {
      UI.feedback('settings-feedback', 'Le nom affiché ne peut pas être vide.', 'err');
      return;
    }
    try {
      const data = await API.patch('/api/me', {
        displayName: name,
        bio: $('#settings-bio').value.trim(),
        emoji: state.settingsDraft.emoji,
        avatarColor: state.settingsDraft.avatarColor,
        bitmoji: state.bitmojiDraft,
      });
      API.state.user = data.user;
      applyMe();
      UI.closeModals();
      UI.hideOverlayIfEmpty();
      UI.toast('Profil enregistré ✔', 'ok');
    } catch (error) {
      UI.feedback('settings-feedback', error.message, 'err');
    }
  }

  // ====================================================================
  // Superposition / fermeture
  // ====================================================================
  function bindOverlay() {
    for (const button of $$('[data-back]')) {
      button.addEventListener('click', () => {
        const modal = button.closest('.modal');
        UI.closeModals();
        UI.hideOverlayIfEmpty();
        void modal;
      });
    }
    for (const button of $$('[data-close]')) {
      button.addEventListener('click', () => {
        UI.closeModals();
        UI.hideOverlayIfEmpty();
      });
    }
    $('#overlay').addEventListener('click', (event) => {
      if (event.target.id === 'overlay') {
        UI.closeModals();
        UI.hideOverlayIfEmpty();
      }
    });
    $('#snap-close').addEventListener('click', closeSnapViewer);
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!$('#snap-viewer').hidden) closeSnapViewer();
      else {
        UI.closeModals();
        UI.hideOverlayIfEmpty();
      }
    });
    window.addEventListener('beforeunload', () => {
      Camera.stop();
      if (window.Studio) window.Studio.stopLoop();
    });

    window.addEventListener('snaap:session-expired', () => {
      UI.toast('Ta session a expiré. Reconnecte-toi.', 'err');
      showAuth();
    });
    window.addEventListener('snaap:connection', (event) => {
      const online = event.detail.online;
      $('#conn-dot').classList.toggle('off', !online);
      $('#conn-label').textContent = online ? 'Connecté' : 'Hors ligne';
    });
  }
})();
