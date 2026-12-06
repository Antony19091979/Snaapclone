// app/js/worldmap.js — Fond de carte mondial maison (aucune dépendance réseau)
// -----------------------------------------------------------------------------
// Les continents sont décrits par des suites de points [longitude, latitude]
// tracés à la main : la forme reste reconnaissable à l'échelle d'une carte de
// localisation, sans télécharger ni embarquer un jeu de données volumineux.
// L'interface fournit le zoom et le centre : on projette en Mercator.
(function () {
  'use strict';

  const TAU = Math.PI * 2;

  // --- Contours simplifiés [lon, lat] --------------------------------------
  const CONTINENTS = {
    afrique: [
      [-17.5, 14.8], [-16.0, 19.5], [-13.0, 27.5], [-9.8, 31.5], [-5.9, 35.8],
      [1.0, 36.5], [9.5, 37.3], [11.5, 33.5], [20.0, 32.8], [25.0, 31.5],
      [32.5, 31.3], [35.5, 28.0], [38.0, 21.0], [43.0, 12.5], [51.5, 11.8],
      [51.0, 5.0], [41.5, -1.5], [40.5, -10.5], [39.0, -17.0], [35.0, -24.0],
      [32.5, -28.5], [26.0, -33.8], [20.0, -34.8], [18.0, -32.0], [14.5, -22.5],
      [11.8, -17.0], [13.0, -8.5], [12.0, -5.0], [9.0, 4.0], [5.5, 5.5],
      [0.0, 5.5], [-7.5, 4.5], [-13.0, 8.0], [-16.5, 12.0],
    ],
    europe: [
      [-9.3, 43.2], [-8.9, 41.2], [-9.5, 38.7], [-8.8, 37.0], [-6.3, 36.0], [-2.0, 36.6],
      [-0.7, 37.6], [0.9, 38.8], [1.2, 41.1], [3.2, 41.9], [3.5, 43.3],
      [7.5, 43.8], [9.4, 44.2], [12.5, 45.0], [13.6, 45.7], [16.0, 43.5], [18.5, 42.2], [19.5, 40.0], [23.0, 37.8],
      [27.0, 36.0], [28.5, 41.0], [30.0, 45.5], [36.5, 45.3], [40.0, 48.0],
      [46.0, 44.0], [48.0, 47.5], [52.0, 50.5], [60.0, 55.0], [66.0, 60.0],
      [62.0, 65.5], [58.0, 68.0], [66.0, 71.0], [76.0, 73.0], [68.0, 76.5],
      [55.0, 74.0], [40.0, 72.0], [30.0, 71.0], [25.0, 71.0],
      [18.0, 69.0], [14.5, 68.0], [11.0, 65.0], [5.2, 62.0], [5.0, 58.5],
      [7.5, 58.0], [10.5, 59.5], [12.5, 56.5], [8.5, 55.0], [8.5, 53.5],
      [5.0, 53.0], [1.5, 51.0], [-1.5, 48.5], [-4.5, 48.5], [-1.3, 46.0], [-1.8, 43.4], [-9.0, 43.0],
    ],
    asie: [
      [26.5, 39.5], [30.0, 36.0], [35.0, 36.5], [36.0, 32.0], [43.0, 39.0],
      [48.0, 30.0], [56.0, 25.5], [60.0, 25.0], [66.5, 24.5], [71.0, 20.5],
      [73.0, 16.0], [77.5, 8.0], [80.0, 10.0], [85.0, 19.5], [90.0, 21.5],
      [92.5, 15.5], [98.0, 9.5], [104.0, 1.5], [104.5, 10.0], [109.0, 11.5],
      [109.5, 18.0], [113.5, 22.0], [120.0, 22.5], [122.0, 30.5], [121.0, 37.5],
      [126.5, 41.0], [129.5, 43.0], [135.0, 48.0], [141.0, 53.0], [155.0, 59.0],
      [162.0, 60.0], [170.0, 66.0], [180.0, 66.5], [180.0, 70.5], [170.0, 71.0],
      [155.0, 73.0], [140.0, 73.0], [130.0, 71.5], [120.0, 73.0], [100.0, 77.0],
      [80.0, 74.0], [70.0, 70.0], [60.0, 68.0], [50.0, 66.0], [45.0, 62.0],
      [40.0, 55.0], [45.0, 50.0], [40.0, 47.0], [36.0, 45.5], [30.0, 45.5],
      [28.5, 41.0],
    ],
    ameriqueNord: [
      [-168.0, 65.5], [-166.0, 60.0], [-162.0, 58.5], [-155.0, 58.0], [-150.0, 59.5],
      [-140.0, 59.5], [-132.0, 55.0], [-127.0, 50.5], [-124.0, 48.5], [-124.0, 41.0],
      [-120.0, 34.0], [-114.0, 31.0], [-110.0, 24.0], [-105.5, 20.5], [-96.0, 16.0],
      [-92.0, 14.5], [-87.0, 13.0], [-83.0, 9.0], [-79.0, 8.5], [-77.5, 9.5],
      [-83.0, 15.0], [-88.0, 16.0], [-91.0, 18.5], [-94.5, 18.5], [-97.5, 22.0],
      [-97.0, 26.0], [-94.0, 29.5], [-89.0, 30.0], [-84.0, 30.0], [-81.0, 25.0],
      [-80.0, 32.0], [-75.5, 35.5], [-74.0, 40.0], [-70.0, 42.0], [-66.0, 45.0],
      [-60.0, 47.0], [-55.5, 51.5], [-64.0, 60.0], [-78.0, 62.5], [-95.0, 61.0],
      [-85.0, 66.5], [-95.0, 68.5], [-110.0, 68.5], [-125.0, 70.0], [-140.0, 69.5],
      [-156.0, 71.5], [-166.0, 68.5],
    ],
    ameriqueSud: [
      [-81.0, 7.5], [-77.0, 8.0], [-72.0, 11.5], [-65.0, 10.5], [-60.0, 8.0],
      [-52.0, 4.5], [-50.0, 0.0], [-44.5, -2.5], [-38.0, -5.0], [-35.0, -8.0],
      [-38.5, -13.0], [-39.5, -20.0], [-44.0, -23.0], [-48.5, -26.0], [-53.0, -34.0],
      [-57.5, -38.0], [-62.0, -40.0], [-65.0, -45.0], [-68.0, -52.5], [-71.5, -54.0],
      [-74.5, -51.0], [-75.0, -45.0], [-73.5, -37.0], [-71.5, -30.0], [-70.5, -23.0],
      [-70.5, -18.5], [-76.0, -14.0], [-81.0, -6.0], [-81.0, -2.0], [-79.5, 1.0],
      [-77.0, 6.0],
    ],
    oceanie: [
      [113.0, -22.0], [114.5, -27.0], [115.5, -34.5], [120.0, -34.0], [129.0, -31.5],
      [135.0, -35.0], [140.0, -38.0], [146.0, -39.0], [150.0, -37.5], [153.5, -31.0],
      [153.0, -25.0], [146.0, -19.0], [142.5, -11.0], [136.0, -12.5], [131.0, -12.0],
      [129.0, -15.0], [122.0, -17.5], [114.0, -22.0],
    ],
    antarctide: [
      [-180.0, -70.0], [-150.0, -75.0], [-120.0, -73.0], [-90.0, -72.0], [-60.0, -70.0],
      [-30.0, -72.0], [0.0, -70.0], [30.0, -69.0], [60.0, -67.5], [90.0, -66.5],
      [120.0, -66.5], [150.0, -70.0], [180.0, -70.0], [180.0, -85.0], [-180.0, -85.0],
    ],
  };

  const FRANCE = [2.35, 48.85];
  // Détails : presqu'îles et îles marquantes (formes courtes, non fermées)
  const DETAILS = [
    // Bretagne
    [[-4.8, 48.4], [-4.2, 48.7], [-3.0, 48.8], [-1.6, 48.7], [-1.2, 48.6], [-1.6, 48.3], [-3.0, 47.9], [-4.4, 47.8]],
    // Cotentin
    [[-1.9, 49.6], [-1.3, 49.7], [-1.2, 49.3], [-1.7, 49.0]],
    // Italie
    [[7.5, 43.9], [9.5, 44.3], [12.0, 44.2], [13.6, 45.5], [15.5, 44.0], [18.4, 40.2], [16.3, 38.9], [15.6, 39.9], [14.0, 40.7], [12.3, 41.7], [10.5, 43.0], [8.8, 44.4]],
    // Grèce / Balkans
    [[19.5, 40.0], [21.0, 38.2], [22.5, 36.5], [24.0, 37.7], [26.0, 38.5], [26.5, 40.5], [24.0, 41.0], [22.0, 40.4], [20.0, 40.1]],
    // Danemark
    [[8.1, 55.0], [8.4, 56.7], [9.6, 57.6], [10.6, 57.5], [10.2, 56.2], [9.6, 55.0]],
    // Sicile / Sardaigne
    [[12.4, 37.8], [14.0, 38.2], [15.6, 38.2], [15.1, 37.2], [13.4, 37.3]],
    [[8.2, 41.2], [9.6, 41.2], [9.5, 39.2], [8.4, 39.0]],
    // Islande
    [[-24.0, 65.5], [-22.0, 66.4], [-18.0, 66.2], [-14.5, 66.0], [-13.5, 65.0], [-16.0, 64.0], [-19.0, 63.5], [-22.5, 63.9]],
    // Royaume-Uni / Irlande
    [[-5.7, 50.1], [-3.0, 50.4], [1.5, 51.2], [1.7, 52.6], [0.2, 53.5], [-1.3, 54.6], [-3.0, 55.9], [-2.0, 57.6], [-4.2, 58.5], [-6.2, 57.6], [-5.0, 55.0], [-3.5, 53.4], [-4.2, 51.6], [-5.7, 51.3]],
    [[-10.5, 51.6], [-6.2, 52.2], [-6.0, 54.0], [-8.0, 55.2], [-10.2, 54.2], [-9.8, 52.2]],
    // côte atlantique française détaillée
    [[-1.2, 46.2], [-1.8, 45.0], [-1.2, 44.0], [-1.3, 43.5], [-1.8, 43.4]],
  ];


  // Subdivision Catmull-Rom : adoucit les côtes sans changer le tracé d'origine.
  function smoothRing(points, iterations) {
    let pts = points.map((p) => [p[0], p[1]]);
    for (let it = 0; it < (iterations || 2); it++) {
      const out = [];
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n];
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        const p3 = pts[(i + 2) % n];
        out.push(p1);
        for (let t = 1; t < 4; t++) {
          const u = t / 4;
          const u2 = u * u;
          const u3 = u2 * u;
          const f = (a, b, c, d) =>
            0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
          out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
        }
      }
      pts = out;
    }
    return pts;
  }

  const SMOOTHED = {};
  function smoothedRing(name) {
    if (!SMOOTHED[name]) SMOOTHED[name] = smoothRing(CONTINENTS[name], 2);
    return SMOOTHED[name];
  }

  // --- Projection Mercator -------------------------------------------------
  function mercator(lat) {
    const clamped = Math.max(-85, Math.min(85, lat));
    return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360));
  }

  // Renvoie une fonction de projection (lon, lat) → [x, y] en pixels
  function makeProjection(center, zoom, width, height) {
    const scale = (255 * Math.pow(2, zoom)) / (2 * Math.PI); // échelle Mercator
    const [cLon, cLat] = center;
    const cX = ((cLon + 180) / 360) * 256 * Math.pow(2, zoom);
    const cY = ((1 - mercator(cLat) / Math.PI) / 2) * 256 * Math.pow(2, zoom);
    return (lon, lat) => {
      const x = ((lon + 180) / 360) * 256 * Math.pow(2, zoom);
      const y = ((1 - mercator(lat) / Math.PI) / 2) * 256 * Math.pow(2, zoom);
      return [width / 2 + (x - cX), height / 2 + (y - cY)];
    };
  }

  // --- Rendu de la carte ---------------------------------------------------
  function draw(ctx, width, height, view) {
    const center = view.center || FRANCE;
    const zoom = Number(view.zoom) || 3;
    const project = makeProjection(center, zoom, width, height);

    // océan
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#0a1a2e');
    grad.addColorStop(1, '#07131f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // grille (méridiens / parallèles)
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.10)';
    ctx.lineWidth = 1;
    const step = zoom >= 6 ? 5 : zoom >= 4 ? 10 : 20;
    for (let lon = -180; lon <= 180; lon += step) {
      const [x] = project(lon, 0);
      if (x < -2 || x > width + 2) continue;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let lat = -80; lat <= 80; lat += step) {
      const [, y] = project(0, lat);
      if (y < -2 || y > height + 2) continue;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // terres
    for (const name of Object.keys(CONTINENTS)) {
      const pts = smoothedRing(name);
      ctx.beginPath();
      pts.forEach(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = name === 'antarctide' ? '#e8f1f7' : '#1f3b52';
      ctx.fill();
      ctx.strokeStyle = name === 'antarctide' ? 'rgba(200,230,255,.6)' : 'rgba(126, 200, 227, 0.42)';
      ctx.lineWidth = Math.max(1, Math.min(2.2, width / 700));
      ctx.stroke();
    }

    // détails : presqu'îles et îles marquantes
    for (const ring of DETAILS) {
      ctx.beginPath();
      ring.forEach(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = '#1f3b52';
      ctx.fill();
      ctx.strokeStyle = 'rgba(126, 200, 227, 0.42)';
      ctx.lineWidth = Math.max(1, Math.min(2.2, width / 700));
      ctx.stroke();
    }

    // surbrillance du pays d'origine (France)
    try {
      const [fx, fy] = project(2.35, 47.5);
      const fg = ctx.createRadialGradient(fx, fy, 0, fx, fy, Math.min(width, height) * 0.34);
      fg.addColorStop(0, 'rgba(255, 252, 0, 0.10)');
      fg.addColorStop(1, 'rgba(255, 252, 0, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fx, fy, Math.min(width, height) * 0.34, 0, TAU);
      ctx.fill();
    } catch (error) {
      void error;
    }

    // halo sur les zones habitées proches (effet « dense »)
    ctx.globalCompositeOperation = 'lighter';
    const hubs = [
      [2.35, 48.85, 0.9], [-0.12, 51.5, 0.7], [-74, 40.7, 0.8], [-118.2, 34, 0.7],
      [139.7, 35.7, 0.8], [116.4, 39.9, 0.7], [77.2, 28.6, 0.6], [31.2, 30, 0.55],
      [-46.6, -23.5, 0.6], [151.2, -33.9, 0.55], [55.3, 25.2, 0.5], [37.6, 55.7, 0.5],
    ];
    for (const [lon, lat, weight] of hubs) {
      const [x, y] = project(lon, lat);
      if (x < -80 || x > width + 80 || y < -80 || y > height + 80) continue;
      const r = 26 + weight * 34;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255, 252, 0, ' + 0.12 * weight + ')');
      g.addColorStop(1, 'rgba(255, 252, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // vignette pour la profondeur
    const vg = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, width, height);

    return project;
  }

  // Convertit un clic sur la carte en coordonnées géographiques
  function unproject(x, y, width, height, view) {
    const zoom = Number(view.zoom) || 3;
    const [cLon, cLat] = view.center || FRANCE;
    const cX = ((cLon + 180) / 360) * 256 * Math.pow(2, zoom);
    const cY = ((1 - mercator(cLat) / Math.PI) / 2) * 256 * Math.pow(2, zoom);
    const wx = cX + (x - width / 2);
    const wy = cY + (y - height / 2);
    const lon = (wx / (256 * Math.pow(2, zoom))) * 360 - 180;
    const m = (1 - (wy / (256 * Math.pow(2, zoom))) * 2) * Math.PI;
    const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
    return [Math.max(-180, Math.min(180, lon)), Math.max(-85, Math.min(85, lat))];
  }

  window.SnapWorldMap = {
    CONTINENTS,
    FRANCE,
    draw,
    unproject,
    makeProjection,
    mercator,
  };
})();
