// app/js/map.js — Carte des amis avec Bitmoji (localisation partagée)
// -----------------------------------------------------------------------------
// • Fond de carte vectoriel maison (app/js/worldmap.js) : aucun réseau.
// • Bitmoji dessinés en SVG (app/js/bitmoji.js) : aucun service externe.
// • La position n'est envoyée au serveur que si l'utilisateur partage
//   explicitement ; les amis ne voient que ceux qui partagent, et le partage
//   expire tout seul.
// • Si la géolocalisation du navigateur est bloquée (aperçu intégré, refus),
//   on propose un repli immédiat : clic sur la carte ou recherche de ville.
(function () {
  'use strict';

  const $ = window.UI.$;
  const $$ = window.UI.$$;
  const API = window.SnaapAPI;

  // Villes connues : repli quand la géolocalisation est impossible
  const PLACES = [
    { name: 'Paris', lat: 48.8566, lon: 2.3522 },
    { name: 'Lille', lat: 50.6292, lon: 3.0573 },
    { name: 'Carvin', lat: 50.4919, lon: 2.9580 },
    { name: 'Lens', lat: 50.4292, lon: 2.8318 },
    { name: 'Arras', lat: 50.2910, lon: 2.7775 },
    { name: 'Bruxelles', lat: 50.8503, lon: 4.3517 },
    { name: 'Londres', lat: 51.5072, lon: -0.1276 },
    { name: 'Berlin', lat: 52.5200, lon: 13.4050 },
    { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
    { name: 'Rome', lat: 41.9028, lon: 12.4964 },
    { name: 'Marseille', lat: 43.2965, lon: 5.3698 },
    { name: 'Lyon', lat: 45.7640, lon: 4.8357 },
    { name: 'Bordeaux', lat: 44.8378, lon: -0.5792 },
    { name: 'Toulouse', lat: 43.6047, lon: 1.4442 },
    { name: 'Nantes', lat: 47.2184, lon: -1.5536 },
    { name: 'Strasbourg', lat: 48.5734, lon: 7.7521 },
    { name: 'Nice', lat: 43.7102, lon: 7.2620 },
    { name: 'Rennes', lat: 48.1173, lon: -1.6778 },
    { name: 'Grenoble', lat: 45.1885, lon: 5.7245 },
    { name: 'Montpellier', lat: 43.6108, lon: 3.8767 },
    { name: 'Rouen', lat: 49.4432, lon: 1.0999 },
    { name: 'Reims', lat: 49.2583, lon: 4.0317 },
    { name: 'Dijon', lat: 47.3220, lon: 5.0415 },
    { name: 'Clermont-Ferrand', lat: 45.7772, lon: 3.0870 },
    { name: 'Brest', lat: 48.3904, lon: -4.4861 },
    { name: 'Amiens', lat: 49.8941, lon: 2.2958 },
    { name: 'Metz', lat: 49.1193, lon: 6.1757 },
    { name: 'Tours', lat: 47.3941, lon: 0.6848 },
    { name: 'Angers', lat: 47.4784, lon: -0.5632 },
    { name: 'Limoges', lat: 45.8336, lon: 1.2611 },
    { name: 'Perpignan', lat: 42.6887, lon: 2.8948 },
    { name: 'Genève', lat: 46.2044, lon: 6.1432 },
    { name: 'Amsterdam', lat: 52.3676, lon: 4.9041 },
    { name: 'Lisbonne', lat: 38.7223, lon: -9.1393 },
    { name: 'New York', lat: 40.7128, lon: -74.0060 },
    { name: 'Montréal', lat: 45.5019, lon: -73.5674 },
    { name: 'Los Angeles', lat: 34.0522, lon: -118.2437 },
    { name: 'Mexico', lat: 19.4326, lon: -99.1332 },
    { name: 'São Paulo', lat: -23.5505, lon: -46.6333 },
    { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816 },
    { name: 'Dakar', lat: 14.7167, lon: -17.4677 },
    { name: 'Abidjan', lat: 5.3600, lon: -4.0083 },
    { name: 'Le Caire', lat: 30.0444, lon: 31.2357 },
    { name: 'Marrakech', lat: 31.6295, lon: -7.9811 },
    { name: 'Alger', lat: 36.7538, lon: 3.0588 },
    { name: 'Tunis', lat: 36.8065, lon: 10.1815 },
    { name: 'Istanbul', lat: 41.0082, lon: 28.9784 },
    { name: 'Moscou', lat: 55.7558, lon: 37.6173 },
    { name: 'Dubaï', lat: 25.2048, lon: 55.2708 },
    { name: 'Mumbai', lat: 19.0760, lon: 72.8777 },
    { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
    { name: 'Séoul', lat: 37.5665, lon: 126.9780 },
    { name: 'Shanghai', lat: 31.2304, lon: 121.4737 },
    { name: 'Bangkok', lat: 13.7563, lon: 100.5018 },
    { name: 'Singapour', lat: 1.3521, lon: 103.8198 },
    { name: 'Sydney', lat: -33.8688, lon: 151.2093 },
    { name: 'Melbourne', lat: -37.8136, lon: 144.9631 },
    { name: 'Auckland', lat: -36.8485, lon: 174.7633 },
  ];

  // Look par défaut du compte courant (utilisé pour le Bitmoji sur la carte)
  const state = {
    view: { center: [2.3522, 46.6], zoom: 3.1 },
    canvas: null,
    ctx: null,
    project: null,
    me: null, // { lat, lon, label, expiresAt, ghost }
    friends: [],
    selected: null,
    dragging: false,
    dragStart: null,
    didDrag: false,
    placing: false,
    watchId: 0,
    timer: 0,
    dpr: 1,
    // Suivi en direct : dernier envoi, dernier mouvement, état du GPS
    liveWanted: true, // case « Suivi en direct » cochée
    liveActive: false, // un watchPosition tourne
    lastPush: 0,
    lastFix: null, // { lat, lon, at, accuracy }
    gpsState: 'idle', // idle | requesting | ok | denied | unavailable
    gpsMessage: '',
    // Incrémenté à chaque entrée/sortie de la vue : un enter() ancien ne doit
    // pas recadrer la carte si l'utilisateur a déjà bougé (recherche, clic).
    session: 0,
  };

  // ==================================================================
  // Initialisation
  // ==================================================================
  let bound = false;
  function init() {
    const canvas = $('#map-canvas');
    if (!canvas) {
      // La vue n'est pas encore dans le DOM (injection tardive) : on réessaie.
      setTimeout(init, 60);
      return;
    }
    if (state.canvas && bound) return; // déjà prête
    state.canvas = canvas;
    state.ctx = canvas.getContext('2d');
    fillPlaceList();
    if (!bound) bind();
    bound = true;
    resize();
    window.addEventListener('resize', () => {
      if (isVisible()) {
        resize();
        draw();
      }
    });
    // Le conteneur peut changer de taille sans « resize » (panneau replié,
    // mise en page qui se stabilise) : on suit sa taille réelle.
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => {
        if (!isVisible()) return;
        const host = state.canvas && state.canvas.parentElement;
        if (!host) return;
        const rect = host.getBoundingClientRect();
        if (Math.abs(rect.width - state.cssW) > 1 || Math.abs(rect.height - state.cssH) > 1) {
          resize();
          draw();
        }
      });
      const host = state.canvas && state.canvas.parentElement;
      if (host) ro.observe(host);
      state.resizeObserver = ro;
    }
    state.timer = setInterval(() => {
      if (isVisible()) draw();
    }, 1000);
    render();
  }

  function isVisible() {
    const view = $('#view-map');
    return view && view.classList.contains('is-active');
  }

  function fillPlaceList() {
    const list = $('#map-place-list');
    if (!list) return;
    list.innerHTML = PLACES.map((p) => '<option value="' + p.name + '"></option>').join('');
  }

  // ==================================================================
  // Événements
  // ==================================================================
  function bind() {
    const canvas = state.canvas;

    // --- déplacement à la souris / au doigt ---
    const startDrag = (event) => {
      state.session += 1; // l'utilisateur prend la main : plus de recadrage auto
      const point = pointOf(event);
      state.dragging = true;
      state.didDrag = false;
      state.dragStart = { x: point.x, y: point.y, center: state.view.center.slice() };
      canvas.setPointerCapture && canvas.setPointerCapture(event.pointerId);
    };
    const moveDrag = (event) => {
      if (!state.dragging) return;
      const point = pointOf(event);
      const dx = point.x - state.dragStart.x;
      const dy = point.y - state.dragStart.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) state.didDrag = true;
      // déplacement inverse : on translate le centre
      const rect = canvas.getBoundingClientRect();
      const zoom = state.view.zoom;
      const scale = (256 * Math.pow(2, zoom)) / 360;
      const center = state.dragStart.center;
      const newLon = center[0] - dx / scale;
      // latitude : inverse de Mercator, approximation locale suffisante
      const newLat = center[1] + dy / scale / Math.cos((center[1] * Math.PI) / 180);
      state.view.center = [
        Math.max(-179, Math.min(179, newLon)),
        Math.max(-70, Math.min(75, newLat)),
      ];
      void rect;
      draw();
    };
    const endDrag = (event) => {
      if (!state.dragging) return;
      state.dragging = false;
      canvas.releasePointerCapture && canvas.releasePointerCapture(event.pointerId);
    };

    canvas.addEventListener('pointerdown', startDrag);
    canvas.addEventListener('pointermove', moveDrag);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', endDrag);

    // --- molette : zoom ---
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        setZoom(state.view.zoom + (event.deltaY < 0 ? 0.4 : -0.4));
      },
      { passive: false }
    );

    // --- clic : sélection d'un ami ou placement de sa position ---
    canvas.addEventListener('click', (event) => {
      if (state.didDrag) return;
      const point = pointOf(event);
      const hit = hitTest(point.x, point.y);
      if (hit) {
        showFriendCard(hit);
        return;
      }
      if (state.placing) {
        const rect = canvas.getBoundingClientRect();
        const [lon, lat] = window.SnapWorldMap.unproject(point.x, point.y, rect.width, rect.height, state.view);
        applyManualPosition(lat, lon);
        return;
      }
      hideFriendCard();
    });

    // --- recherches et boutons ---
    const placeInput = $('#map-place');
    placeInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      searchPlace(placeInput.value);
    });
    placeInput.addEventListener('change', () => searchPlace(placeInput.value));

    $('#map-locate').addEventListener('click', () => useBrowserLocation(true));
    $('#map-share').addEventListener('click', toggleShare);
    $('#map-share-toggle').addEventListener('click', toggleShare);
    $('#map-stop').addEventListener('click', stopSharing);
    $('#map-zoom-in').addEventListener('click', () => setZoom(state.view.zoom + 0.6));
    $('#map-zoom-out').addEventListener('click', () => setZoom(state.view.zoom - 0.6));
    $('#map-ghost').addEventListener('change', onGhostChange);
    const liveToggle = $('#map-live');
    if (liveToggle) {
      liveToggle.checked = state.liveWanted;
      liveToggle.addEventListener('change', () => {
        state.liveWanted = liveToggle.checked;
        if (state.liveWanted) {
          if (state.me) startLiveTracking();
          else useBrowserLocation(true);
        } else {
          stopLiveTracking();
          setGpsState('idle');
          window.UI.toast('Suivi en direct coupé : ta position reste celle du dernier envoi.');
        }
      });
    }
    $('#map-card-close').addEventListener('click', hideFriendCard);
    $('#map-card-chat').addEventListener('click', () => {
      if (!state.selected) return;
      // On mémorise l'ami avant de fermer la fiche : hideFriendCard() vide la sélection.
      const friendId = state.selected.user.id;
      hideFriendCard();
      window.dispatchEvent(new CustomEvent('snaap:open-chat', { detail: { friendId } }));
    });
  }

  function pointOf(event) {
    const rect = state.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function hitTest(x, y) {
    let best = null;
    let bestDistance = Infinity;
    for (const item of state.friends) {
      const pos = markerPosition(item);
      if (!pos) continue;
      const distance = Math.hypot(pos.x - x, pos.y - y);
      if (distance < bestDistance) {
        best = item;
        bestDistance = distance;
      }
    }
    // On prend le marqueur le plus proche ; le rayon se resserre quand les
    // amis sont proches, pour que chacun reste sélectionnable.
    if (!best) return null;
    let limit = 26;
    for (const item of state.friends) {
      if (item === best) continue;
      const pos = markerPosition(item);
      if (!pos) continue;
      const gap = Math.hypot(pos.x - x, pos.y - y) + bestDistance;
      if (gap < limit) limit = Math.max(10, gap / 2);
    }
    return bestDistance < limit ? best : null;
  }

  // ==================================================================
  // Rendu
  // ==================================================================
  function resize() {
    const canvas = state.canvas;
    const host = canvas.parentElement;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return; // vue cachée
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.dpr = dpr;
    // On dimensionne le canvas sur la taille RÉELLE du conteneur, et on fixe
    // aussi sa taille CSS en pixels : sans ça, le canvas pouvait dépasser sa
    // zone (décalage du dessin et zones mortes).
    const width = Math.max(320, Math.round(rect.width * dpr));
    const height = Math.max(240, Math.round(rect.height * dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    canvas.style.width = Math.round(rect.width) + 'px';
    canvas.style.height = Math.round(rect.height) + 'px';
  }

  function draw() {
    const canvas = state.canvas || $('#map-canvas');
    if (!canvas) return;
    if (canvas !== state.canvas) {
      state.canvas = canvas;
      state.ctx = canvas.getContext('2d');
    }
    const ctx = state.ctx;
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const dpr = state.dpr;
    // On dessine en pixels CSS : plus simple pour les marqueurs
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cssW = w / dpr;
    const cssH = h / dpr;
    state.project = window.SnapWorldMap.draw(ctx, cssW, cssH, state.view);
    state.cssW = cssW;
    state.cssH = cssH;

    // --- marqueur « moi » (position partagée) ---
    if (state.me) {
      const p = state.project(state.me.lon, state.me.lat);
      drawPulse(ctx, p[0], p[1], '#fffc00');
      drawBitmojiMarker(ctx, p[0], p[1], currentLook(), { ring: '#fffc00', me: true });
      // étiquette
      drawLabel(ctx, p[0], p[1] + 34, 'Moi', '#fffc00');
    }

    // --- amis ---
    for (const item of state.friends) {
      const pos = markerPosition(item);
      if (!pos) continue;
      drawPulse(ctx, pos.x, pos.y, '#4ecdc4');
      drawBitmojiMarker(ctx, pos.x, pos.y, window.SnapBitmoji.lookOf(item.user), { ring: '#4ecdc4' });
      drawLabel(ctx, pos.x, pos.y + 34, item.user.displayName || item.user.username, '#f4f6fb');
    }

    // --- invite de placement ---
    if (state.placing) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = 'rgba(255,252,0,.9)';
      ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      const tap = window.SnaapMobile && window.SnaapMobile.isTouch();
      ctx.fillText(tap ? 'Touche la carte à l’endroit de ta position' : 'Clique sur la carte à l’endroit de ta position', cssW / 2, cssH - 18);
    }
  }

  function currentLook() {
    const me = API.state.user;
    if (window.SnapBitmoji) return window.SnapBitmoji.lookOf(me);
    return {};
  }

  function markerPosition(item) {
    if (!state.project || !item.location) return null;
    const [x, y] = state.project(item.location.lon, item.location.lat);
    return { x, y };
  }

  // Bitmoji dessiné dans un cercle, avec une épingle
  function drawBitmojiMarker(ctx, x, y, look, options) {
    const opts = options || {};
    const r = 20;
    // épingle
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - 7, y + 12);
    ctx.lineTo(x, y + 28);
    ctx.lineTo(x + 7, y + 12);
    ctx.closePath();
    ctx.fillStyle = '#0d1119';
    ctx.fill();
    ctx.restore();

    // disque
    ctx.beginPath();
    ctx.arc(x, y, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#0d1119';
    ctx.fill();

    // avatar clippé
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#1d2230';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    drawLookInCircle(ctx, look, x, y, r * 2, r * 2, 5);
    ctx.restore();

    // anneau
    ctx.beginPath();
    ctx.arc(x, y, r + 2, 0, Math.PI * 2);
    ctx.strokeStyle = opts.ring || '#4ecdc4';
    ctx.lineWidth = 3;
    ctx.stroke();

    // pastille « moi »
    if (opts.me) {
      ctx.beginPath();
      ctx.arc(x + 15, y - 15, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#fffc00';
      ctx.fill();
      ctx.strokeStyle = '#0d1119';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Dessine le SVG du Bitmoji via une image rasterisée en cache
  const lookCache = new Map();
  function drawLookInCircle(ctx, look, x, y, w, h, offset) {
    const key = JSON.stringify(look);
    let entry = lookCache.get(key);
    if (!entry) {
      entry = { image: new Image(), ready: false };
      entry.image.onload = () => {
        entry.ready = true;
        draw();
      };
      entry.image.src = window.SnapBitmoji.dataUrl(look, { background: false });
      lookCache.set(key, entry);
    }
    if (entry.ready) {
      // le SVG fait 100×120 ; on remplit le cercle en gardant les proportions
      const scale = (w * 1.25) / 100;
      const dw = 100 * scale;
      const dh = 120 * scale;
      ctx.drawImage(entry.image, x - dw / 2, y - dh / 2 + offset, dw, dh);
    }
  }

  function drawPulse(ctx, x, y, color) {
    const t = (Date.now() % 2000) / 2000;
    ctx.beginPath();
    ctx.arc(x, y, 22 + t * 26, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(color, 0.35 * (1 - t));
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawLabel(ctx, x, y, text, color) {
    const label = String(text || '').slice(0, 24);
    ctx.font = '600 11.5px "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    const padX = 7;
    ctx.fillStyle = 'rgba(9, 12, 18, 0.86)';
    roundRect(ctx, x - tw / 2 - padX, y - 9, tw + padX * 2, 18, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function hexToRgba(hex, alpha) {
    const n = parseInt(hex.replace('#', ''), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  // ==================================================================
  // Position
  // ==================================================================
  // Distance en mètres entre deux points (formule de haversine).
  function distanceMeters(a, b) {
    const R = 6371000;
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
    const x = dLat;
    const y = dLon;
    return R * Math.sqrt(x * x + y * y);
  }

  // Décide s'il faut envoyer la nouvelle position au serveur. On limite les
  // écritures pour ne pas vider la batterie ni noyer le serveur : on envoie
  // si l'on a bougé de plus de 25 m, ou toutes les 45 s au minimum.
  function shouldPush(fix) {
    if (!state.me) return true;
    const moved = distanceMeters({ lat: state.me.lat, lon: state.me.lon }, fix);
    if (moved > 25) return true;
    return Date.now() - state.lastPush > 45000;
  }

  function setGpsState(kind, message) {
    state.gpsState = kind;
    state.gpsMessage = message || '';
    renderGpsStatus();
  }

  function renderGpsStatus() {
    const el = $('#map-gps');
    if (!el) return;
    const map = {
      idle: { text: '', cls: '' },
      requesting: { text: 'GPS : recherche de ta position…', cls: 'is-wait' },
      ok: { text: 'GPS : position exacte', cls: 'is-on' },
      denied: { text: 'GPS bloqué — cherche ta ville ou clique sur la carte.', cls: 'is-err' },
      unavailable: { text: 'GPS indisponible — cherche ta ville ou clique sur la carte.', cls: 'is-err' },
    };
    const info = map[state.gpsState] || map.idle;
    el.textContent = info.text;
    el.className = 'map-gps ' + info.cls;
    el.hidden = !info.text;
  }

  // Suivi continu : watchPosition met à jour la carte et prévient les amis.
  function startLiveTracking() {
    if (!navigator.geolocation) {
      setGpsState('unavailable');
      stopLiveTracking();
      return;
    }
    if (state.liveActive) return;
    state.liveActive = true;
    setGpsState('requesting');
    state.watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        const fix = { lat: latitude, lon: longitude, accuracy };
        state.lastFix = { ...fix, at: Date.now() };
        setGpsState('ok');
        // On ne remplace pas un emplacement choisi à la main par une position
        // GPS si l'utilisateur n'a pas demandé le suivi.
        if (!state.liveWanted) return;
        const label = guessLabel(latitude, longitude);
        const first = !state.me;
        setMe(latitude, longitude, label, '', accuracy);
        if (first) flyTo(latitude, longitude, 5.4);
        if (!state.me || shouldPush(fix)) {
          state.lastPush = Date.now();
          void pushLocation({ quiet: true });
        }
      },
      (error) => {
        const denied = error && (error.code === 1 || /denied|refus|bloqu/i.test(error.message || ''));
        // Un délai dépassé (code 3) est fréquent et passager : on garde la
        // dernière position connue et on ne casse pas le suivi.
        if (error && error.code === 3) {
          if (!state.me) setGpsState('unavailable');
          return;
        }
        if (denied) {
          setGpsState('denied');
          state.liveActive = false;
          if (state.watchId) {
            navigator.geolocation.clearWatch(state.watchId);
            state.watchId = 0;
          }
          render();
        } else if (!state.me) {
          setGpsState('unavailable');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  }

  function stopLiveTracking() {
    if (state.watchId) {
      navigator.geolocation && navigator.geolocation.clearWatch(state.watchId);
      state.watchId = 0;
    }
    state.liveActive = false;
  }

  function useBrowserLocation(showErrors) {
    if (!navigator.geolocation) {
      if (showErrors) {
        window.UI.toast('La géolocalisation n’est pas disponible ici. Cherche ta ville ou clique sur la carte.', 'err');
        state.placing = true;
        draw();
      }
      return;
    }
    state.placing = true;
    draw();
    navigator.geolocation.getCurrentPosition(
      (position) => {
        state.placing = false;
        const { latitude, longitude, accuracy } = position.coords;
        setMe(latitude, longitude, guessLabel(latitude, longitude), '', accuracy);
        flyTo(latitude, longitude, 5.4);
        saveLocation();
        // Une fois l'autorisation accordée, on entretient la position en
        // direct (l'utilisateur peut la refuser sans arrêter le partage).
        if (state.liveWanted) startLiveTracking();
      },
      (error) => {
        state.placing = false;
        const blocked = error && (error.code === 1 || /denied|bloqu/i.test(error.message || ''));
        setGpsState(blocked ? 'denied' : 'unavailable');
        if (!showErrors) return;
        window.UI.toast(
          blocked
            ? 'Position bloquée par le navigateur (aperçu intégré ou refus). Cherche ta ville ou clique directement sur la carte.'
            : 'Position introuvable. Cherche ta ville ou clique sur la carte.',
          'err'
        );
        // Repli immédiat : on arme le placement au clic si rien n'est partagé.
        if (!state.me) {
          state.placing = true;
          draw();
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  }

  function applyManualPosition(lat, lon) {
    state.placing = false;
    // Si l'utilisateur place sa position à la main, on s'arrête là : le GPS ne
    // doit pas reprendre la main sans qu'il le demande.
    if (state.gpsState === 'ok') setGpsState('idle');
    setMe(lat, lon, guessLabel(lat, lon), '');
    saveLocation();
  }

  function setMe(lat, lon, label, place, accuracy) {
    state.me = {
      lat,
      lon,
      label: label || '',
      place: place || '',
      accuracy: accuracy || null,
      updatedAt: Date.now(),
      expiresAt: Date.now() + (Number($('#map-hours').value) || 8) * 3600 * 1000,
      ghost: $('#map-ghost').checked,
    };
    render();
    draw();
  }

  function guessLabel(lat, lon) {
    let best = null;
    let bestDist = Infinity;
    for (const p of PLACES) {
      const d = Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos((lat * Math.PI) / 180));
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    if (!best) return '';
    return bestDist < 0.35 ? best.name : 'Près de ' + best.name;
  }

  function searchPlace(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return;
    const found = PLACES.find((p) => p.name.toLowerCase().startsWith(q)) || PLACES.find((p) => p.name.toLowerCase().includes(q));
    if (!found) {
      window.UI.toast('Ville inconnue. Clique directement sur la carte pour placer ta position.', 'err');
      return;
    }
    state.placing = false;
    flyTo(found.lat, found.lon, 5.2);
    setMe(found.lat, found.lon, found.name, found.name);
    saveLocation();
    window.UI.toast('Position placée à ' + found.name + '.', 'ok');
  }

  function flyTo(lat, lon, zoom) {
    state.session += 1; // un cadrage volontaire annule les enter() en attente
    state.view.center = [lon, lat];
    state.view.zoom = Math.max(2, Math.min(11, zoom));
    draw();
  }

  function setZoom(zoom) {
    state.session += 1;
    state.view.zoom = Math.max(1.6, Math.min(12, zoom));
    draw();
  }

  // ==================================================================
  // Partage
  // ==================================================================
  async function pushLocation(options) {
    if (!state.me) return;
    const quiet = !!(options && options.quiet);
    try {
      const hours = Number($('#map-hours').value) || 8;
      await API.post('/api/location', {
        lat: state.me.lat,
        lon: state.me.lon,
        label: state.me.label,
        place: state.me.place,
        accuracy: state.me.accuracy,
        hours,
        ghost: $('#map-ghost').checked,
      });
      state.me.expiresAt = Date.now() + hours * 3600 * 1000;
      if (!quiet) {
        window.UI.toast('Position partagée avec tes amis ' + (hours === 1 ? 'pendant 1 heure' : 'pendant ' + hours + ' heures') + '.', 'ok');
      }
      render();
      if (!quiet) await refresh();
    } catch (error) {
      if (!quiet) window.UI.toast('Partage impossible : ' + error.message, 'err');
    }
  }

  function saveLocation() {
    return pushLocation({ quiet: false });
  }

  async function toggleShare() {
    if (state.me) {
      // déjà partagé : on arrête
      await stopSharing();
      return;
    }
    // bouton principal : position du navigateur, avec repli manuel
    window.UI.toast('Recherche de ta position…');
    if (state.liveWanted) startLiveTracking();
    useBrowserLocation(true);
  }

  async function stopSharing() {
    try {
      stopLiveTracking();
      setGpsState('idle');
      await API.del('/api/location');
      state.me = null;
      state.placing = true;
      render();
      draw();
      window.UI.toast('Partage arrêté : tes amis ne voient plus ta position.');
    } catch (error) {
      window.UI.toast('Impossible d’arrêter le partage : ' + error.message, 'err');
    }
  }

  async function onGhostChange() {
    const ghost = $('#map-ghost').checked;
    state.placing = false;
    if (!state.me) {
      render();
      window.UI.toast(ghost ? 'Mode fantôme activé : tu resteras invisible.' : 'Mode fantôme désactivé.');
      return;
    }
    try {
      await API.post('/api/location', {
        lat: state.me.lat,
        lon: state.me.lon,
        label: state.me.label,
        place: state.me.place,
        hours: Number($('#map-hours').value) || 8,
        ghost,
      });
      window.UI.toast(ghost ? 'Mode fantôme : tu es invisible sur la carte.' : 'Tu es de nouveau visible.', 'ok');
      // en fantôme, le serveur ne renvoie plus ma position : on force l'affichage local
      state.me.ghost = ghost;
      render();
      await refresh();
    } catch (error) {
      window.UI.toast(error.message, 'err');
    }
  }

  // ==================================================================
  // Données
  // ==================================================================
  async function refresh() {
    if (!API.state.token) return;
    try {
      const data = await API.get('/api/location');
      state.friends = data.friends || [];
      if (data.me) {
        state.me = data.me;
      } else if (state.me && state.me.pending) {
        // envoi en cours : on ne clignote pas
      } else if (state.me && !data.me) {
        // Le partage a expiré côté serveur : on le dit clairement.
        if (state.me.expiresAt && state.me.expiresAt < Date.now()) {
          window.UI.toast('Ton partage a expiré : tes amis ne voient plus ta position.', 'err');
          state.me = null;
          setGpsState('idle');
          render();
        }
      }
      // On garde l'état du bouton cohérent avec le serveur. On ne redessine
      // pas ici : un refresh() en vol pouvait écraser le zoom demandé par
      // l'utilisateur (recherche de ville, clic sur un ami).
      render();
    } catch (error) {
      void error;
    }
  }

  // ==================================================================
  // Interface
  // ==================================================================
  function render() {
    const me = state.me;
    const shared = !!me;
    const ghost = $('#map-ghost').checked;

    $('#map-state').textContent = shared ? (ghost ? 'Fantôme' : 'Partagé') : 'Désactivé';
    $('#map-state').classList.toggle('is-on', shared && !ghost);
    $('#map-state').classList.toggle('is-ghost', shared && ghost);

    const avatarHost = $('#map-me-avatar');
    if (avatarHost && window.SnapBitmoji) {
      window.SnapBitmoji.render(avatarHost, currentLook(), { background: '#0d1119' });
    }
    const friendAvatar = $('#map-card-avatar');
    void friendAvatar;

    $('#map-share-label').textContent = shared ? 'Arrêter' : 'Partager';
    $('#map-share').classList.toggle('is-on', shared);
    $('#map-share-toggle').textContent = shared ? 'Mettre à jour ma position' : 'Partager ma position';
    $('#map-stop').hidden = !shared;
    $('#map-hint').hidden = shared;

    if (shared) {
      $('#map-me-place').textContent = me.label || me.place || 'Position partagée';
      const minutes = Math.max(0, Math.round((me.expiresAt - Date.now()) / 60000));
      const left = minutes >= 60 ? Math.round(minutes / 60) + ' h' : minutes + ' min';
      $('#map-me-sub').textContent = ghost ? 'Invisible — expire dans ' + left : 'Visible par tes amis — expire dans ' + left;
    } else {
      $('#map-me-place').textContent = 'Position non partagée';
      $('#map-me-sub').textContent = 'Tes amis ne voient pas où tu es.';
    }

    renderGpsStatus();

    // liste des amis
    const count = state.friends.length;
    $('#map-count').textContent = String(count);
    const host = $('#map-friends');
    if (!count) {
      host.innerHTML = '<p class="map-empty">Aucun ami ne partage sa position pour l’instant.</p>';
      return;
    }
    host.innerHTML = state.friends
      .map((item, index) => {
        const minutes = Math.max(0, Math.round((item.location.updatedAt + 0 - Date.now()) / 60000));
        void minutes;
        return (
          '<button class="map-friend" data-index="' + index + '">' +
          '<span class="map-friend-avatar" data-avatar="' + index + '"></span>' +
          '<span class="map-friend-meta"><strong>' + window.UI.escapeHtml(item.user.displayName) + '</strong>' +
          '<span>' + window.UI.escapeHtml(item.location.label || 'Position partagée') + '</span></span>' +
          '<span class="map-friend-time">' + timeAgo(item.location.updatedAt) + '</span>' +
          '</button>'
        );
      })
      .join('');
    for (const btn of $$('.map-friend', host)) {
      btn.addEventListener('click', () => {
        const item = state.friends[Number(btn.dataset.index)];
        if (!item) return;
        flyTo(item.location.lat, item.location.lon, 5.4);
        showFriendCard(item);
      });
    }
    for (const av of $$('[data-avatar]', host)) {
      const item = state.friends[Number(av.dataset.avatar)];
      if (item && window.SnapBitmoji) window.SnapBitmoji.render(av, window.SnapBitmoji.lookOf(item.user), { background: '#11141c' });
    }
  }

  function timeAgo(at) {
    const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (seconds < 60) return "à l'instant";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return 'il y a ' + minutes + ' min';
    const hours = Math.round(minutes / 60);
    return 'il y a ' + hours + ' h';
  }

  function showFriendCard(item) {
    state.selected = item;
    const card = $('#map-card');
    card.hidden = false;
    $('#map-card-name').textContent = item.user.displayName;
    $('#map-card-place').textContent = item.location.label || 'Position partagée';
    $('#map-card-time').textContent = timeAgo(item.location.updatedAt);
    if (window.SnapBitmoji) window.SnapBitmoji.render($('#map-card-avatar'), window.SnapBitmoji.lookOf(item.user), { background: '#11141c' });
  }

  function hideFriendCard() {
    state.selected = null;
    $('#map-card').hidden = true;
  }

  // ==================================================================
  // Entrée dans la vue
  // ==================================================================
  async function enter() {
    if (!state.canvas || !state.ctx) {
      init();
      if (!state.canvas) return;
    }
    const session = ++state.session;
    resize();
    draw();
    render();
    await refresh();
    // Si l'utilisateur a déjà changé de vue ou déplacé la carte pendant le
    // chargement, on ne recadre pas : son action gagne.
    if (session !== state.session) return;
    if (!state.me) {
      // On oriente tout de suite : géoloc si possible, sinon clic/recherche
      $('#map-hint').hidden = false;
    }
    // La position locale est conservée pour les prochains affichages
    if (state.me) flyTo(state.me.lat, state.me.lon, Math.max(4.6, Math.min(6, state.view.zoom)));
    // Reprend le suivi direct si le partage est actif
    if (state.me && state.liveWanted && !state.liveActive) startLiveTracking();
  }

  window.MapView = {
    init,
    enter,
    refresh,
    draw,
    state,
    PLACES,
    pushLocation,
    startLiveTracking,
    stopLiveTracking,
    // Appelé quand un ami partage ou arrête de partager : la carte se met à jour.
    onRemoteLocation: () => {
      refresh();
    },
    stop: () => {
      if (state.timer) clearInterval(state.timer);
      state.timer = 0;
    },
  };
})();
