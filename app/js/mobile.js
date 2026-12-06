// app/js/mobile.js — Adaptation au téléphone (APK Android) et à l'aperçu mobile.
// Sur un petit écran tactile, la barre latérale devient une barre de navigation
// en bas de l'écran, et quelques libellés « souris/souris » changent de ton.
// Ce fichier ne change rien sur ordinateur : sans petit écran, il ne fait rien.
(function () {
  'use strict';

  const MOBILE_MAX = 720; // même seuil que les feuilles de style mobiles
  const standalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;

  function isMobile() {
    return window.matchMedia('(max-width: ' + MOBILE_MAX + 'px)').matches;
  }

  function isTouch() {
    return window.matchMedia('(pointer: coarse)').matches;
  }

  // ---------------------------------------------------------------------
  // Hauteur réelle de l'écran : la barre d'adresse et la barre de gestes
  // d'Android changent constamment. On publie --vh et --sab (safe area).
  // ---------------------------------------------------------------------
  function syncViewport() {
    const vh = window.innerHeight;
    document.documentElement.style.setProperty('--vh-app', vh + 'px');
    document.body.classList.toggle('is-mobile', isMobile());
    document.body.classList.toggle('is-touch', isTouch());
  }

  // ---------------------------------------------------------------------
  // La barre latérale existe déjà dans l'index : sur téléphone, elle devient
  // une barre d'onglets fixe en bas. On ajoute les libellés courts et l'ordinal
  // d'onglet, et on retire les éléments qui n'ont pas de sens sur un téléphone
  // (Mode Duo, liste latérale d'amis).
  // ---------------------------------------------------------------------
  const SHORT_LABELS = {
    camera: 'Caméra',
    map: 'Carte',
    studio: 'Studio',
    chats: 'Chat',
    stories: 'Stories',
    friends: 'Amis',
  };

  function prepareSidebar() {
    const nav = document.querySelector('.sidebar-nav');
    if (!nav) return;
    // Sur ordinateur, les libellés complets restent intacts : on ne touche
    // qu'aux petits écrans (barre d'onglets).
    if (!isMobile()) return;
    const items = [...nav.querySelectorAll('.nav-item')];
    items.forEach((item, index) => {
      item.style.setProperty('--tab-order', String(index));
      const view = item.dataset.view || '';
      const text = item.querySelector('span:not(.nav-ico):not(.badge)');
      if (text && SHORT_LABELS[view]) text.textContent = SHORT_LABELS[view];
      item.setAttribute('role', 'tab');
      item.setAttribute('aria-label', (item.textContent || '').trim() || view);
    });
    nav.setAttribute('role', 'tablist');
  }

  // Sur téléphone, certains textes parlent de webcam et de souris.
  function relabelForPhone() {
    const start = document.querySelector('#btn-camera-start');
    if (start) start.textContent = 'Activer la caméra';
    const headline = document.querySelector('.camera-empty p');
    if (headline) {
      headline.textContent =
        'Prends une photo avec la caméra de ton téléphone, importe une image ou dessine. ' +
        'Puis envoie-la à tes amis — elle s’effacera après lecture.';
    }
    // Les textes qui parlent de souris deviennent tactiles.
    const mapHint = document.querySelector('#map-hint');
    if (mapHint) {
      mapHint.textContent = 'Touche la carte à l’endroit de ta position';
    }
    document.querySelectorAll('.map-hint, .studio-hint').forEach((el) => {
      el.textContent = el.textContent.replace(/Clique/g, 'Touche').replace(/clique/g, 'touche');
    });
  }

  // ---------------------------------------------------------------------
  // Clavier Android : quand il s'ouvre, la barre du bas ne doit pas rester
  // au milieu de l'écran. On la masque pendant la saisie.
  // ---------------------------------------------------------------------
  function watchKeyboard() {
    document.addEventListener('focusin', (event) => {
      const el = event.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
        document.body.classList.add('keyboard-open');
      }
    });
    document.addEventListener('focusout', () => {
      document.body.classList.remove('keyboard-open');
    });
    if (window.visualViewport) {
      const viewport = window.visualViewport;
      const apply = () => {
        const shrink = window.innerHeight - viewport.height;
        document.documentElement.style.setProperty('--vh-app', viewport.height + 'px');
        document.body.classList.toggle('keyboard-open', shrink > 140);
      };
      viewport.addEventListener('resize', apply);
      viewport.addEventListener('scroll', apply);
    }
  }

  // ---------------------------------------------------------------------
  // Retour « physique » d'Android → retour au clavier ? Non : on laisse
  // l'application gérer la navigation interne (bouton retour des discussions).
  // ---------------------------------------------------------------------
  function hookBackButton() {
    if (!window.SnaapNative) return;
    // L'activité Android appelle window.SnaapNativeBack(). true = événement
    // consommé (on ne quitte pas l'application).
    window.SnaapNativeBack = function () {
      const chats = document.querySelector('#view-chats.is-active');
      if (chats && chats.classList.contains('chat-open')) {
        const back = document.querySelector('#btn-chat-back');
        if (back) {
          back.click();
          return true;
        }
      }
      const modal = document.querySelector('.modal.is-open');
      if (modal) {
        modal.classList.remove('is-open');
        return true;
      }
      return false;
    };
  }

  // Le sélecteur de caméra n'a pas de sens sur téléphone : on explique.
  function adaptCameraSettings() {
    const select = document.querySelector('#cam-device-select');
    if (!select) return;
    if (!isMobile()) return;
    select.innerHTML = '<option>Caméra avant / arrière (bouton ↻)</option>';
    const label = select.closest('.field');
    if (label) {
      const title = label.querySelector('span');
      if (title) title.textContent = 'Objectif';
    }
    const quality = document.querySelector('#cam-quality');
    if (quality) {
      quality.value = '0.5';
      // Pas d'événement ici : au démarrage, il affichait un toast
      // « Fluidité : … » par-dessus l'écran de connexion, ce qui masquait le
      // bouton « Créer mon compte » sur téléphone (toasts empilés en bas).
      // La valeur est lue directement par la caméra (voir Camera.start).
      const option = quality.querySelector('option[value="0.5"]');
      if (option) option.textContent = 'Équilibrée (recommandé sur téléphone)';
      const heavy = quality.querySelector('option[value="1"]');
      if (heavy) heavy.textContent = 'Élevée (téléphone puissant)';
      const low = quality.querySelector('option[value="0.25"]');
      if (low) low.textContent = 'Économique (téléphone ancien)';
    }
  }

  function relabelIfNeeded() {
    if (!isMobile()) return;
    prepareSidebar();
    relabelForPhone();
    adaptCameraSettings();
  }

  // Le pied de page annonçait « Windows 11 » même dans l'APK Android.
  function fixPlatformLabel() {
    const el = document.querySelector('#auth-platform');
    if (!el) return;
    const android = /Android/i.test(navigator.userAgent) || document.body.classList.contains('is-native');
    el.textContent = android ? 'Android' : 'Windows 11';
  }

  function init() {
    syncViewport();
    fixPlatformLabel();
    prepareSidebar();
    relabelForPhone();
    watchKeyboard();
    hookBackButton();
    adaptCameraSettings();
    window.addEventListener('resize', () => {
      syncViewport();
      relabelIfNeeded();
    });
    window.addEventListener('orientationchange', () => setTimeout(syncViewport, 120));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.SnaapMobile = {
    init,
    isMobile,
    isTouch,
    standalone,
    syncViewport,
  };
})();
