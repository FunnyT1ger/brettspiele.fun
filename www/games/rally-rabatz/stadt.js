/* ==========================================================================
 * Rally Rabatz — Stadtmodus („Rabatz-City“, freie Fahrt)
 * --------------------------------------------------------------------------
 * window.PKRStadt erzeugt eine große Stadt aus einem festen Startwert — bei allen
 * Mitspielern gleich, darum reist davon nichts im Netz. game.js übernimmt Spielregeln
 * (Münzen, Aufgaben, Bots, HUD); hier stehen nur:
 *   daten()                 Straßenraster, Blöcke, Gebäude, Hindernisse, Münzen, Boxen,
 *                           Schanzen, Wahrzeichen, Aufgaben, Straßengraph für Bots
 *   boden(C, x, y)          'road' | 'plaza' | 'side' | 'park'
 *   stoss(C, k, R)          schiebt ein Fahrzeug (Kreis R) aus Gebäuden/Mauern/Bäumen
 *   bauen(THREE, C, group)  3D-Stadt; gibt { frame(pt, info) } zurück
 *   karte(ctx, C, …)        Mini-Karte (mitlaufender Ausschnitt)
 * Welt: x nach rechts, y nach unten (= 3D-Z). Alles selbst gebaut, keine fremden Assets.
 * ========================================================================== */
(function () {
  'use strict';

  var N = 8, PITCH = 900, RW = 260, M = 520, SW = 40, ALLEY = 74;
  var W = 2 * M + N * PITCH, H = W;
  function rx(i) { return M + i * PITCH; }
  var E0 = rx(0) - RW / 2, E1 = rx(N) + RW / 2;          // Außenkante der Ringstraße
  var C2 = rx(N / 2);                                     // Stadtmitte (Fernsehturm)
  var P = { x0: rx(3) + RW / 2, y0: rx(3) + RW / 2, x1: rx(5) - RW / 2, y1: rx(5) - RW / 2 };   // großer Platz

  function rng(seed) {
    var a = seed | 0;
    return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function blockType(bi, bj) {
    if (bi >= 3 && bi <= 4 && bj >= 3 && bj <= 4) return 'platz';
    if (bi >= 5 && bi <= 6 && bj >= 1 && bj <= 2) return 'park';
    if (bi === 1 && bj === 5) return 'stadion';
    if (bi === 0 && bj === 2) return 'bahnhof';
    if (bi === 3 && bj === 2) return 'rathaus';
    if (bi >= 6 && bj >= 6) return 'hafen';
    var d = Math.max(Math.abs(bi - 3.5), Math.abs(bj - 3.5));
    return d <= 1.5 ? 'city' : d <= 2.5 ? 'mitte' : 'wohnen';
  }

  var cache = null;
  function daten() {
    if (cache) return cache;
    var R = rng(20261130);
    var C = { W: W, H: H, N: N, PITCH: PITCH, RW: RW, M: M, E0: E0, E1: E1, P: P, rx: rx, C2: C2,
      blocks: [], buildings: [], circles: [], rects: [], trees: [], lamps: [], lots: [], fountains: [],
      coins: [], boxes: [], ramps: [], lm: {}, tasks: [], cell: {} };
    var addRect = function (x0, y0, x1, y1) { C.rects.push({ x0: x0, y0: y0, x1: x1, y1: y1 }); };
    var addCirc = function (x, y, r) { C.circles.push({ x: x, y: y, r: r }); };

    // Stadtrand: Mauer/Kaimauer rings um die Ringstraße
    addRect(-3000, -3000, W + 3000, E0); addRect(-3000, E1, W + 3000, H + 3000);
    addRect(-3000, -3000, E0, H + 3000); addRect(E1, -3000, W + 3000, H + 3000);

    var PAL = {
      city: [0xdfe7f2, 0xc9d6e8, 0xe8e2d6, 0xb9c7d9, 0xd4dbe3, 0xf0ead8],
      mitte: [0xf1d9b5, 0xe6c3a0, 0xd9b7a2, 0xefe2c4, 0xc9b49a, 0xe9cdb0],
      wohnen: [0xf6c28b, 0xf3a683, 0xe8d38f, 0xb8d8b0, 0xa9c6e8, 0xf2b5b5, 0xffe0a8],
      hafen: [0x9aa5b1, 0xb5a58c, 0x8f9fae, 0xa88f7a]
    };
    for (var bj = 0; bj < N; bj++) for (var bi = 0; bi < N; bi++) {
      var b = { bi: bi, bj: bj, type: blockType(bi, bj), x0: rx(bi) + RW / 2, y0: rx(bj) + RW / 2, x1: rx(bi + 1) - RW / 2, y1: rx(bj + 1) - RW / 2 };
      C.blocks.push(b);
      var ix0 = b.x0 + SW, iy0 = b.y0 + SW, ix1 = b.x1 - SW, iy1 = b.y1 - SW, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      if (b.type !== 'platz' && b.type !== 'park') {   // Laternen an den Blockecken
        [[b.x0 + 16, b.y0 + 16], [b.x1 - 16, b.y0 + 16], [b.x0 + 16, b.y1 - 16], [b.x1 - 16, b.y1 - 16]].forEach(function (p) { C.lamps.push(p); addCirc(p[0], p[1], 6); });
      }
      if (b.type === 'platz' || b.type === 'park') continue;
      if (b.type === 'stadion') { C.lm.stadion = { x: cx, y: cy, r: 262 }; addCirc(cx, cy, 262); continue; }
      if (b.type === 'bahnhof') {
        var bh = { x0: ix0 + 40, y0: iy0 + 30, x1: ix1, y1: iy1 - 30, h: 70, c: 0xc98f6b, roof: 0x5f6b77, kind: 'halle' };
        C.buildings.push(bh); addRect(bh.x0, bh.y0, bh.x1, bh.y1);
        C.lm.bahnhof = { x: b.x1 + 10, y: cy, hx: bh.x0, hy: cy };
        continue;
      }
      if (b.type === 'rathaus') {
        var rh = { x0: ix0 + 60, y0: iy0 + 40, x1: ix1 - 60, y1: iy1 - 120, h: 120, c: 0xf2e2c2, roof: 0x9b4a3a, kind: 'rathaus' };
        C.buildings.push(rh); addRect(rh.x0, rh.y0, rh.x1, rh.y1);
        C.trees.push([cx - 170, iy1 - 50], [cx + 170, iy1 - 50]); addCirc(cx - 170, iy1 - 50, 18); addCirc(cx + 170, iy1 - 50, 18);
        C.lm.rathaus = { x: cx, y: iy1 - 40 };
        continue;
      }
      // normale Blöcke: ein, zwei oder vier Gebäude, dazwischen befahrbare Gassen
      var pat = b.type === 'city' ? (R() < 0.55 ? 1 : 2) : b.type === 'hafen' ? (R() < 0.5 ? 1 : 2) : b.type === 'mitte' ? (R() < 0.3 ? 2 : 4) : 4;
      var lots = [];
      var hx = (ix0 + ix1) / 2, hy = (iy0 + iy1) / 2, g = ALLEY / 2;
      if (pat === 1) lots.push([ix0, iy0, ix1, iy1]);
      else if (pat === 2) {
        if (R() < 0.5) lots.push([ix0, iy0, hx - g, iy1], [hx + g, iy0, ix1, iy1]);
        else lots.push([ix0, iy0, ix1, hy - g], [ix0, hy + g, ix1, iy1]);
      } else lots.push([ix0, iy0, hx - g, hy - g], [hx + g, iy0, ix1, hy - g], [ix0, hy + g, hx - g, iy1], [hx + g, hy + g, ix1, iy1]);
      var pal = PAL[b.type] || PAL.wohnen;
      lots.forEach(function (l, li) {
        if (pat === 4 && R() < 0.16) {   // Parkplatz/Hof: frei befahrbar, ein Baum
          C.lots.push(l);
          if (R() < 0.6) { var tx = (l[0] + l[2]) / 2, ty = (l[1] + l[3]) / 2; C.trees.push([tx, ty]); addCirc(tx, ty, 18); }
          return;
        }
        var ins = 6 + R() * 14;
        var hgt = b.type === 'city' ? 260 + R() * 420 : b.type === 'mitte' ? 120 + R() * 160 : b.type === 'hafen' ? 55 + R() * 35 : 55 + R() * 85;
        var bd = { x0: l[0] + ins, y0: l[1] + ins, x1: l[2] - ins, y1: l[3] - ins, h: Math.round(hgt),
          c: pal[Math.floor(R() * pal.length)], roof: b.type === 'wohnen' && R() < 0.6 ? 0xa4483a : 0x6d7480, kind: b.type };
        if (b.type === 'city' && R() < 0.45) bd.stufe = 0.55 + R() * 0.2;   // abgesetzte Spitze
        C.buildings.push(bd); addRect(bd.x0, bd.y0, bd.x1, bd.y1);
      });
    }
    // Park (2×2 Blöcke): Riesenrad, Teich, Bäume
    var pk = function (bi, bj) { return C.blocks[bj * N + bi]; };
    var b51 = pk(5, 1), b62 = pk(6, 2);
    var fw = { x: (b51.x0 + b51.x1) / 2, y: (b51.y0 + b51.y1) / 2 + 40 };
    C.lm.riesenrad = { x: fw.x, y: fw.y + 140 };
    C.ferris = fw; addRect(fw.x - 140, fw.y - 30, fw.x + 140, fw.y + 30);
    var pond = { x: (b62.x0 + b62.x1) / 2 + 40, y: (b62.y0 + b62.y1) / 2 + 30, r: 150 };
    C.pond = pond; addCirc(pond.x, pond.y, pond.r);
    [pk(5, 1), pk(6, 1), pk(5, 2), pk(6, 2)].forEach(function (b) {
      for (var i = 0; i < 16; i++) {
        var x = b.x0 + 40 + R() * (b.x1 - b.x0 - 80), y = b.y0 + 40 + R() * (b.y1 - b.y0 - 80);
        if (Math.hypot(x - fw.x, y - fw.y) < 240 || Math.hypot(x - pond.x, y - pond.y) < pond.r + 50) continue;
        C.trees.push([x, y]); addCirc(x, y, 18);
      }
    });
    // Großer Platz: Fernsehturm in der Mitte, vier Brunnen, Baumkreise, Schanzen
    C.lm.turm = { x: C2, y: C2, r: 76 };
    addCirc(C2, C2, 76);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
      var fx = C2 + s[0] * 520, fy = C2 + s[1] * 520;
      C.fountains.push([fx, fy]); addCirc(fx, fy, 52);
      for (var i = 0; i < 6; i++) {
        var a = i / 6 * Math.PI * 2 + 0.3, tx = fx + Math.cos(a) * 150, ty = fy + Math.sin(a) * 150;
        C.trees.push([tx, ty]); addCirc(tx, ty, 18);
      }
    });
    [0, 1, 2, 3].forEach(function (i) {
      var a = i * Math.PI / 2;
      C.ramps.push({ x: C2 + Math.cos(a) * 330, y: C2 + Math.sin(a) * 330, a: a, len: 120, w: 120 });
    });
    // Hafen: Leuchtturm im Wasser vor der Kaimauer
    C.lm.leuchtturm = { x: rx(7) - 120, y: E1 + 300 };
    C.lm.hafen = { x: rx(7) - 120, y: rx(8) };

    // Straßenabschnitte, Knoten (Kreuzungen) und Graph für die Bots
    var inPlaza = function (x, y) { return x > P.x0 - 1 && x < P.x1 + 1 && y > P.y0 - 1 && y < P.y1 + 1; };
    C.nodes = []; C.adj = {};
    var key = function (i, j) { return i + ',' + j; };
    for (var j = 0; j <= N; j++) for (var i = 0; i <= N; i++) {
      if (inPlaza(rx(i), rx(j))) continue;
      C.nodes.push([i, j]); C.adj[key(i, j)] = [];
    }
    C.segs = [];
    var link = function (a, b) {
      if (!C.adj[key(a[0], a[1])] || !C.adj[key(b[0], b[1])]) return;
      var mx = (rx(a[0]) + rx(b[0])) / 2, my = (rx(a[1]) + rx(b[1])) / 2;
      if (inPlaza(mx, my)) return;
      C.adj[key(a[0], a[1])].push(b); C.adj[key(b[0], b[1])].push(a);
      C.segs.push({ a: a, b: b, x0: rx(a[0]), y0: rx(a[1]), x1: rx(b[0]), y1: rx(b[1]) });
    };
    for (j = 0; j <= N; j++) for (i = 0; i <= N; i++) { if (i < N) link([i, j], [i + 1, j]); if (j < N) link([i, j], [i, j + 1]); }
    C.nodeKey = key;

    // Münzen in Reihen auf einigen Straßen, Item-Boxen quer über andere, Schanzen auf langen Geraden
    var used = {};
    C.segs.forEach(function (s, si) {
      var rr = R();
      var dx = (s.x1 - s.x0) / PITCH, dy = (s.y1 - s.y0) / PITCH, mx = (s.x0 + s.x1) / 2, my = (s.y0 + s.y1) / 2;
      if (rr < 0.3) {
        var lat = (R() < 0.5 ? -1 : 1) * 62;
        for (var c = -2; c <= 2; c++) C.coins.push([mx + dx * c * 75 - dy * lat, my + dy * c * 75 + dx * lat]);
      } else if (rr < 0.4) {
        for (var q = -1; q <= 1; q++) C.boxes.push([mx - dy * q * 78, my + dx * q * 78]);
      } else if (rr < 0.5 && s.a[0] > 0 && s.a[1] > 0 && s.b[0] < N && s.b[1] < N) {
        C.ramps.push({ x: mx, y: my, a: Math.atan2(dy, dx) + (R() < 0.5 ? 0 : Math.PI), len: 120, w: 130 });
      }
    });
    for (i = 0; i < 16; i++) { var ca = i / 16 * Math.PI * 2; C.coins.push([C2 + Math.cos(ca) * 230, C2 + Math.sin(ca) * 230]); }
    [pk(5, 2), pk(6, 1)].forEach(function (b) {
      for (var i = 0; i < 6; i++) C.coins.push([b.x0 + 120 + i * 80, (b.y0 + b.y1) / 2 - 150]);
    });
    // Startplätze auf dem Platz, südlich vom Turm, Blick nach Süden (zur Straße)
    C.spawn = function (idx) {
      var col = idx % 4, row = Math.floor(idx / 4);
      return { x: C2 + (col - 1.5) * 70, y: C2 + 470 + row * 80, a: Math.PI / 2 };
    };
    // Schleife über die Ringstraße (nur, damit Teile von game.js eine „Strecke“ haben)
    C.loop = [[rx(0), rx(0)], [rx(N), rx(0)], [rx(N), rx(N)], [rx(0), rx(N)]];

    // Aufgaben: Startring (x, y) → Ziel bzw. Ziel-Anzahl, Zeit in s
    var node = function (i, j) { return [rx(i), rx(j)]; };
    var lmPt = function (id) { return [C.lm[id].x, C.lm[id].y]; };
    var pathLen = function (pts) { var l = 0; for (var i = 1; i < pts.length; i++) l += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]); return l; };
    var T = function (id, type, at, o) { o.id = id; o.type = type; o.x = at[0]; o.y = at[1]; C.tasks.push(o); };
    var turmStart = [C2, P.y0 + 90];
    T('park', 'fahrt', turmStart, { to: 'riesenrad' });
    T('zug', 'fahrt', [C.lm.bahnhof.x + 60, C.lm.bahnhof.y - 200], { to: 'hafen' });
    T('anpfiff', 'fahrt', [C.lm.stadion.x, pk(1, 5).y0 + 10], { to: 'turm' });
    T('post', 'fahrt', [C.lm.hafen.x - 260, C.lm.hafen.y], { to: 'rathaus' });
    T('taler', 'muenzen', node(2, 1), { n: 12, time: 45 });
    T('regen', 'muenzen', node(6, 6), { n: 22, time: 75 });
    var sprint = [node(1, 1), node(4, 1), node(7, 1), node(7, 4), node(7, 7), node(5, 7)];
    T('sprint', 'tore', [rx(1) - 0, rx(0) + 10], { cps: sprint, time: Math.round(pathLen([[rx(1), rx(0)]].concat(sprint)) / 330 + 10) });
    var runde = [node(5, 8), node(2, 8), node(0, 8), node(0, 6), node(2, 6), node(2, 8)];
    T('hafenrunde', 'tore', node(7, 8), { cps: runde, time: Math.round(pathLen([node(7, 8)].concat(runde)) / 330 + 10) });
    T('drift', 'drift', node(1, 3), { n: 6, time: 40 });
    T('schanze', 'sprung', [C2 + 200, C2 + 200], { n: 3, time: 45 });
    T('boxen', 'boxen', node(5, 5), { n: 4, time: 45 });
    C.tasks.forEach(function (t) {
      if (t.type === 'fahrt') {
        var dest = lmPt(t.to);
        t.dx = dest[0]; t.dy = dest[1];
        t.time = Math.round((Math.abs(dest[0] - t.x) + Math.abs(dest[1] - t.y)) / 300 + 10);
      }
    });

    // Raster für schnelle Hindernis-Suche (Zellen in Blockgröße)
    var CELL = PITCH;
    var put = function (o, x0, y0, x1, y1) {
      for (var cy = Math.floor((y0 - 40) / CELL); cy <= Math.floor((y1 + 40) / CELL); cy++)
        for (var cx = Math.floor((x0 - 40) / CELL); cx <= Math.floor((x1 + 40) / CELL); cx++) {
          var k = cx + ',' + cy; (C.cell[k] || (C.cell[k] = [])).push(o);
        }
    };
    C.rects.forEach(function (r) { r.t = 'r'; put(r, Math.max(-CELL, r.x0), Math.max(-CELL, r.y0), Math.min(W + CELL, r.x1), Math.min(H + CELL, r.y1)); });
    C.circles.forEach(function (c) { c.t = 'c'; put(c, c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r); });
    C.CELL = CELL;
    // Münzen/Boxen, die in einem Hindernis stecken würden, fallen weg
    var frei = function (p) { return !stoss(C, { x: p[0], y: p[1], vang: 0, speed: 0 }, 20); };
    C.coins = C.coins.filter(frei); C.boxes = C.boxes.filter(frei);
    cache = C;
    return C;
  }

  function boden(C, x, y) {
    if (x > C.P.x0 && x < C.P.x1 && y > C.P.y0 && y < C.P.y1) return 'plaza';
    var lx = ((x - rx(0)) % PITCH + PITCH) % PITCH, ly = ((y - rx(0)) % PITCH + PITCH) % PITCH;
    if (lx <= RW / 2 || lx >= PITCH - RW / 2 || ly <= RW / 2 || ly >= PITCH - RW / 2) return 'road';
    var bi = Math.floor((x - rx(0)) / PITCH), bj = Math.floor((y - rx(0)) / PITCH);
    if (bi < 0 || bj < 0 || bi >= N || bj >= N) return 'road';
    return C.blocks[bj * N + bi].type === 'park' ? 'park' : 'side';
  }

  // Fahrzeug k (x, y, vang, speed) aus allen Hindernissen schieben. Rückgabe: true bei Berührung.
  function stoss(C, k, R) {
    var list = C.cell[Math.floor(k.x / C.CELL) + ',' + Math.floor(k.y / C.CELL)];
    if (!list) return false;
    var hit = false;
    for (var i = 0; i < list.length; i++) {
      var o = list[i], nx, ny, pen;
      if (o.t === 'c') {
        var dx = k.x - o.x, dy = k.y - o.y, d = Math.hypot(dx, dy), min = o.r + R;
        if (d >= min) continue;
        nx = d ? dx / d : 1; ny = d ? dy / d : 0; pen = min - d;
      } else {
        var cx = Math.max(o.x0, Math.min(o.x1, k.x)), cy = Math.max(o.y0, Math.min(o.y1, k.y));
        var ex = k.x - cx, ey = k.y - cy, e = Math.hypot(ex, ey);
        if (e >= R) continue;
        if (e > 1e-6) { nx = ex / e; ny = ey / e; pen = R - e; }
        else {   // Mitte steckt im Rechteck: zur nächsten Kante hinaus
          var l = k.x - o.x0, r = o.x1 - k.x, t = k.y - o.y0, b = o.y1 - k.y, m = Math.min(l, r, t, b);
          if (m === l) { nx = -1; ny = 0; } else if (m === r) { nx = 1; ny = 0; } else if (m === t) { nx = 0; ny = -1; } else { nx = 0; ny = 1; }
          pen = m + R;
        }
      }
      k.x += nx * pen; k.y += ny * pen; hit = true;
      var into = -(Math.cos(k.vang) * nx + Math.sin(k.vang) * ny);
      if (into > 0 && k.speed > 0) {
        k.speed *= 1 - 0.6 * into;
        var vx = Math.cos(k.vang) + into * nx, vy = Math.sin(k.vang) + into * ny;
        if (Math.hypot(vx, vy) > 0.05) k.vang = Math.atan2(vy, vx);
      } else if (k.speed < 0 && into < 0) k.speed *= 1 + 0.6 * into;
    }
    return hit;
  }

  // Liegt (x, y) in einem Gebäude/Hindernis (mit Rand pad)? Für die Kamera.
  function blockiert(C, x, y, pad) {
    var list = C.cell[Math.floor(x / C.CELL) + ',' + Math.floor(y / C.CELL)];
    if (!list) return false;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o.t === 'c') { if (o.r > 40 && Math.hypot(x - o.x, y - o.y) < o.r + pad) return true; }
      else if (x > o.x0 - pad && x < o.x1 + pad && y > o.y0 - pad && y < o.y1 + pad) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ 3D
  function bauen(THREE, C, group, opt) {
    opt = opt || {};
    var M3 = function (o) { return new THREE.MeshLambertMaterial(o); };
    var aniso = Math.min(4, opt.aniso || 4);
    function tex(w, h, draw, rep) {
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      draw(cv.getContext('2d'), w, h);
      var t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      if (rep) t.repeat.set(rep[0], rep[1]);
      return t;
    }
    function grain(c, w, h, amt) {
      var img = c.getImageData(0, 0, w, h), d = img.data, R = rng(7);
      for (var i = 0; i < d.length; i += 4) { var r = (R() - 0.5) * amt; d[i] += r; d[i + 1] += r; d[i + 2] += r; }
      c.putImageData(img, 0, 0);
    }
    var span = C.E1 - C.E0;
    // Fahrbahn: eine große Asphaltfläche unter allem
    var asph = tex(128, 128, function (c, w, h) { c.fillStyle = '#55585e'; c.fillRect(0, 0, w, h); grain(c, w, h, 22); }, [span / 160, span / 160]);
    var road = new THREE.Mesh(new THREE.PlaneGeometry(span, span), M3({ map: asph }));
    road.rotation.x = -Math.PI / 2; road.position.set((C.E0 + C.E1) / 2, 0.3, (C.E0 + C.E1) / 2); group.add(road);
    // Blöcke als flache Platten (Gehweg, Park, Platz)
    var pave = tex(128, 128, function (c, w, h) {
      c.fillStyle = '#b9b3a8'; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(80,74,66,.35)'; c.lineWidth = 2;
      for (var i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(0, i * 32); c.lineTo(w, i * 32); c.stroke(); c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32, h); c.stroke(); }
      grain(c, w, h, 14);
    });
    var cobble = tex(128, 128, function (c, w, h) {
      c.fillStyle = '#8f877b'; c.fillRect(0, 0, w, h);
      var R = rng(3);
      for (var y = 0; y < 8; y++) for (var x = 0; x < 8; x++) {
        var g = 150 + Math.floor(R() * 40);
        c.fillStyle = 'rgb(' + g + ',' + (g - 6) + ',' + (g - 16) + ')';
        c.beginPath(); c.ellipse(x * 16 + 8 + (y & 1) * 8, y * 16 + 8, 7, 6.5, 0, 0, 7); c.fill();
      }
    });
    var grass = tex(128, 128, function (c, w, h) { c.fillStyle = '#5c9e40'; c.fillRect(0, 0, w, h); grain(c, w, h, 26); });
    // Platten je Belag in EINER Geometrie (Oberseite in Weltmaß gekachelt, Bordstein-Kanten)
    function slabs(list, map, rep) {
      var P3 = [], U = [], HT = 1.6;
      function q(a, b2, c, d, ua, ub, uc, ud) { [a, b2, c, a, c, d].forEach(function (p) { P3.push(p[0], p[1], p[2]); }); [ua, ub, uc, ua, uc, ud].forEach(function (u) { U.push(u[0], u[1]); }); }
      list.forEach(function (r) {
        var x0 = r[0], z0 = r[1], x1 = r[2], z1 = r[3];
        q([x0, HT, z1], [x1, HT, z1], [x1, HT, z0], [x0, HT, z0], [x0 / rep, z1 / rep], [x1 / rep, z1 / rep], [x1 / rep, z0 / rep], [x0 / rep, z0 / rep]);
        var e = [0, 0], f = [0.05, 0.05];
        q([x0, 0, z1], [x1, 0, z1], [x1, HT, z1], [x0, HT, z1], e, e, f, f);
        q([x1, 0, z0], [x0, 0, z0], [x0, HT, z0], [x1, HT, z0], e, e, f, f);
        q([x1, 0, z1], [x1, 0, z0], [x1, HT, z0], [x1, HT, z1], e, e, f, f);
        q([x0, 0, z0], [x0, 0, z1], [x0, HT, z1], [x0, HT, z0], e, e, f, f);
      });
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.computeVertexNormals();
      group.add(new THREE.Mesh(g, M3({ map: map })));
    }
    var rectOf = function (b) { return [b.x0, b.y0, b.x1, b.y1]; };
    slabs(C.blocks.filter(function (b) { return b.type !== 'platz' && b.type !== 'park'; }).map(rectOf), pave, 64);
    slabs(C.blocks.filter(function (b) { return b.type === 'park'; }).map(rectOf), grass, 160);
    slabs([rectOf(C.P)], cobble, 70);
    // Parkplätze/Höfe: Asphalt mit Markierung
    var lotTex = tex(64, 64, function (c, w, h) { c.fillStyle = '#5d6066'; c.fillRect(0, 0, w, h); grain(c, w, h, 18); c.fillStyle = '#e8e8e8'; c.fillRect(0, 0, 3, h * 0.6); });
    C.lots.forEach(function (l) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(l[2] - l[0], l[3] - l[1]), M3({ map: lotTex }));
      lotTex.repeat.set(4, 4);
      m.rotation.x = -Math.PI / 2; m.position.set((l[0] + l[2]) / 2, 1.7, (l[1] + l[3]) / 2); group.add(m);
    });

    // Fahrbahnmarkierung: gestrichelte Mittellinie, Zebrastreifen
    var o3 = new THREE.Object3D();
    function inst(geo, mat, list, setup) {
      if (!list.length) return null;
      var m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach(function (p, i) { setup(o3, p); o3.updateMatrix(); m.setMatrixAt(i, o3.matrix); });
      group.add(m); return m;
    }
    var dashes = [], zebra = [];
    C.segs.forEach(function (s) {
      var horiz = s.y0 === s.y1, len = PITCH - RW;
      for (var d = -len / 2 + 30; d < len / 2 - 30; d += 70) {
        dashes.push(horiz ? [(s.x0 + s.x1) / 2 + d, s.y0, 0] : [s.x0, (s.y0 + s.y1) / 2 + d, Math.PI / 2]);
      }
      [-1, 1].forEach(function (e) {
        for (var z = -4; z <= 4; z++) {
          if (horiz) zebra.push([(e < 0 ? s.x0 : s.x1) - e * (RW / 2 + 22), s.y0 + z * 26, 0]);
          else zebra.push([s.x0 + z * 26, (e < 0 ? s.y0 : s.y1) - e * (RW / 2 + 22), Math.PI / 2]);
        }
      });
    });
    var white = new THREE.MeshBasicMaterial({ color: 0xeeeeea });
    inst(new THREE.BoxGeometry(36, 0.4, 5), white, dashes, function (o, p) { o.position.set(p[0], 0.55, p[1]); o.rotation.set(0, p[2], 0); });
    inst(new THREE.BoxGeometry(34, 0.4, 12), white, zebra, function (o, p) { o.position.set(p[0], 0.55, p[1]); o.rotation.set(0, p[2], 0); });

    // Gebäude: alles in EINER Geometrie, Wände mit Fenstertextur (in Weltmaß gekachelt), Dächer extra
    var win = tex(64, 64, function (c, w, h) {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      var gr = c.createLinearGradient(0, 14, 0, 50); gr.addColorStop(0, '#5f7894'); gr.addColorStop(1, '#2d3c4f');
      c.fillStyle = gr; c.fillRect(17, 16, 30, 28);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(19, 18, 8, 24);
      c.fillStyle = '#e4e4e4'; c.fillRect(15, 44, 34, 4);
    });
    var pos = [], uv = [], col = [], rpos = [], rcol = [];
    var tc = new THREE.Color();
    function quad(P0, P1, P2, P3, U, arrP, arrC, arrU, color) {
      [P0, P1, P2, P0, P2, P3].forEach(function (p, i) {
        arrP.push(p[0], p[1], p[2]); arrC.push(color.r, color.g, color.b);
        if (arrU) { var u = U[[0, 1, 2, 0, 2, 3][i]]; arrU.push(u[0], u[1]); }
      });
    }
    function box(x0, z0, x1, z1, y0, y1, c, roofC) {
      var TW = 44, TH = 40;
      tc.setHex(c);
      var w = x1 - x0, d = z1 - z0, v0 = y0 / TH, v1 = y1 / TH;
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [[0, v0], [w / TW, v0], [w / TW, v1], [0, v1]], pos, col, uv, tc);   // Süd
      quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [[0, v0], [w / TW, v0], [w / TW, v1], [0, v1]], pos, col, uv, tc);   // Nord
      quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [[0, v0], [d / TW, v0], [d / TW, v1], [0, v1]], pos, col, uv, tc);   // Ost
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [[0, v0], [d / TW, v0], [d / TW, v1], [0, v1]], pos, col, uv, tc);   // West
      tc.setHex(roofC);
      quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], null, rpos, rcol, null, tc);
    }
    C.buildings.forEach(function (b) {
      if (b.kind === 'halle') return;
      if (b.stufe) {
        box(b.x0, b.y0, b.x1, b.y1, 0, Math.round(b.h * b.stufe), b.c, b.roof);
        var ix = (b.x1 - b.x0) * 0.18, iz = (b.y1 - b.y0) * 0.18;
        box(b.x0 + ix, b.y0 + iz, b.x1 - ix, b.y1 - iz, Math.round(b.h * b.stufe), b.h, b.c, b.roof);
      } else box(b.x0, b.y0, b.x1, b.y1, 0, b.h, b.c, b.roof);
    });
    var gW = new THREE.BufferGeometry();
    gW.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    gW.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    gW.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    gW.computeVertexNormals();
    group.add(new THREE.Mesh(gW, M3({ map: win, vertexColors: true })));
    var gR = new THREE.BufferGeometry();
    gR.setAttribute('position', new THREE.Float32BufferAttribute(rpos, 3));
    gR.setAttribute('color', new THREE.Float32BufferAttribute(rcol, 3));
    gR.computeVertexNormals();
    group.add(new THREE.Mesh(gR, M3({ vertexColors: true })));

    // Bäume, Laternen
    var trunkM = M3({ color: 0x7a5534 }), crownM = M3({ color: 0x3f8f3a });
    inst(new THREE.CylinderGeometry(5, 7, 40, 6), trunkM, C.trees, function (o, p) { o.position.set(p[0], 20, p[1]); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); });
    inst(new THREE.IcosahedronGeometry(34, 0), crownM, C.trees, function (o, p) { o.position.set(p[0], 62, p[1]); o.rotation.set(0, p[0] % 3, 0); var s = 0.85 + ((p[0] * 7 + p[1]) % 30) / 100; o.scale.set(s, s, s); });
    var poleM = M3({ color: 0x3b4048 }), lampM = new THREE.MeshBasicMaterial({ color: 0xfff1b8 });
    inst(new THREE.CylinderGeometry(2.5, 3, 70, 6), poleM, C.lamps, function (o, p) { o.position.set(p[0], 35, p[1]); o.scale.set(1, 1, 1); });
    inst(new THREE.SphereGeometry(6, 8, 6), lampM, C.lamps, function (o, p) { o.position.set(p[0], 72, p[1]); });

    // Wahrzeichen ----------------------------------------------------------
    var red = M3({ color: 0xd9483b }), whiteM = M3({ color: 0xf2f2ee }), grey = M3({ color: 0x8b939c }), dark = M3({ color: 0x3a4048 });
    function add(geo, mat, x, y, z, ry) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (ry) m.rotation.y = ry; group.add(m); return m; }
    // Fernsehturm
    var T = C.lm.turm;
    add(new THREE.CylinderGeometry(70, 76, 26, 24), grey, T.x, 13, T.y);
    add(new THREE.CylinderGeometry(20, 34, 470, 16), whiteM, T.x, 260, T.y);
    add(new THREE.SphereGeometry(64, 24, 16), M3({ color: 0xb9c3cc }), T.x, 470, T.y);
    add(new THREE.CylinderGeometry(66, 66, 10, 24), red, T.x, 470, T.y);
    add(new THREE.CylinderGeometry(9, 12, 90, 8), whiteM, T.x, 570, T.y);
    add(new THREE.CylinderGeometry(3, 4, 120, 6), red, T.x, 675, T.y);
    // Brunnen
    var water = new THREE.MeshLambertMaterial({ color: 0x4aa3df, emissive: 0x0b2a44 });
    C.fountains.forEach(function (f) {
      add(new THREE.CylinderGeometry(52, 55, 14, 24), grey, f[0], 7, f[1]);
      add(new THREE.CylinderGeometry(46, 46, 2, 24), water, f[0], 13, f[1]);
      add(new THREE.CylinderGeometry(6, 9, 40, 8), grey, f[0], 30, f[1]);
      add(new THREE.SphereGeometry(14, 12, 8), water, f[0], 52, f[1]);
    });
    // Schanzen (Keil, steigt in Richtung a an)
    var wedge = new THREE.BufferGeometry();
    (function () {
      var L = 0.5, Wd = 0.5, Hh = 1;
      var v = [[-L, 0, -Wd], [L, 0, -Wd], [L, Hh, -Wd], [-L, 0, Wd], [L, 0, Wd], [L, Hh, Wd]];
      var f = [[0, 2, 1], [3, 4, 5], [0, 3, 5], [0, 5, 2], [1, 2, 5], [1, 5, 4], [0, 1, 4], [0, 4, 3]];
      var p = []; f.forEach(function (t) { t.forEach(function (i) { p.push(v[i][0], v[i][1], v[i][2]); }); });
      wedge.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); wedge.computeVertexNormals();
    })();
    var rampTex = tex(64, 64, function (c, w, h) { for (var i = 0; i < 8; i++) { c.fillStyle = i & 1 ? '#ffcf3f' : '#26282c'; c.fillRect(0, i * 8, w, 8); } });
    C.ramps.forEach(function (r) {
      var m = new THREE.Mesh(wedge, M3({ map: rampTex, side: THREE.DoubleSide }));
      m.scale.set(r.len, 26, r.w); m.position.set(r.x, 0.5, r.y); m.rotation.y = -r.a; group.add(m);
    });
    // Riesenrad (dreht sich, Gondeln bleiben aufrecht)
    var F = C.ferris, wheel = new THREE.Group(), cabins = [];
    wheel.position.set(F.x, 210, F.y); group.add(wheel);
    [-1, 1].forEach(function (s) {
      [-1, 1].forEach(function (z) {
        var leg = add(new THREE.BoxGeometry(10, 230, 10), dark, F.x + s * 70, 105, F.y + z * 24);
        leg.rotation.z = -s * 0.3;
      });
    });
    var rimM = M3({ color: 0xe8edf2 });
    [-14, 14].forEach(function (z) { var t = new THREE.Mesh(new THREE.TorusGeometry(170, 4, 6, 48), rimM); t.position.z = z; wheel.add(t); });
    for (var i = 0; i < 12; i++) {
      var a = i / 12 * Math.PI * 2;
      var sp = new THREE.Mesh(new THREE.BoxGeometry(170, 3, 3), rimM); sp.position.set(Math.cos(a) * 85, Math.sin(a) * 85, 0); sp.rotation.z = a; wheel.add(sp);
      var cab = new THREE.Mesh(new THREE.BoxGeometry(26, 24, 30), M3({ color: [0xff6b6b, 0xffd166, 0x4fd1c5, 0x8b5cf6][i % 4] }));
      cab.position.set(Math.cos(a) * 170, Math.sin(a) * 170 - 14, 0); wheel.add(cab); cabins.push(cab);
    }
    // Teich
    var pd = C.pond;
    add(new THREE.CylinderGeometry(pd.r, pd.r + 6, 2, 40), water, pd.x, 2, pd.y);
    // Stadion
    var S = C.lm.stadion;
    var bowl = add(new THREE.CylinderGeometry(S.r, S.r - 30, 70, 48, 1, true), M3({ color: 0xdfe3e8, side: THREE.DoubleSide }), S.x, 35, S.y);
    add(new THREE.CylinderGeometry(S.r - 30, S.r - 30, 2, 48), M3({ color: 0x4e9a3a }), S.x, 3, S.y);
    add(new THREE.TorusGeometry(S.r, 6, 6, 48), red, S.x, 70, S.y).rotation.x = Math.PI / 2;
    [0, 1, 2, 3].forEach(function (i) {
      var a = i * Math.PI / 2 + Math.PI / 4;
      add(new THREE.CylinderGeometry(4, 5, 160, 6), dark, S.x + Math.cos(a) * (S.r + 10), 80, S.y + Math.sin(a) * (S.r + 10));
      add(new THREE.BoxGeometry(30, 18, 8), lampM, S.x + Math.cos(a) * (S.r + 10), 162, S.y + Math.sin(a) * (S.r + 10), -a + Math.PI / 2);
    });
    void bowl;
    // Bahnhof: Halle mit Tonnendach, Uhrturm
    C.buildings.forEach(function (b) {
      var cx = (b.x0 + b.x1) / 2, cz = (b.y0 + b.y1) / 2, w = b.x1 - b.x0, d = b.y1 - b.y0;
      if (b.kind === 'halle') {
        add(new THREE.BoxGeometry(w, b.h, d), M3({ color: b.c }), cx, b.h / 2, cz);
        var rg = new THREE.CylinderGeometry(w / 2, w / 2, d, 24, 1, false, Math.PI / 2, Math.PI);   // Tonnendach entlang z
        rg.rotateX(Math.PI / 2); rg.scale(1, 0.4, 1);
        add(rg, M3({ color: 0x7d8a96, side: THREE.DoubleSide }), cx, b.h, cz);
        add(new THREE.BoxGeometry(46, 200, 46), M3({ color: 0xb9805e }), b.x1 - 30, 100, b.y0 + 30);
        add(new THREE.CylinderGeometry(16, 16, 3, 20), whiteM, b.x1 - 6, 170, b.y0 + 30).rotation.z = Math.PI / 2;
      }
      if (b.kind === 'rathaus') {
        add(new THREE.BoxGeometry(70, 150, 70), M3({ color: b.c }), cx, b.h + 75, cz);
        add(new THREE.ConeGeometry(56, 70, 4), M3({ color: b.roof }), cx, b.h + 185, cz, Math.PI / 4);
        add(new THREE.CylinderGeometry(20, 20, 3, 20), whiteM, cx, b.h + 110, cz + 36).rotation.x = Math.PI / 2;
      }
    });
    // Hafen: Wasser im Süden, Kaimauer, Leuchtturm; sonst niedrige Stadtmauer mit Hecke
    add(new THREE.BoxGeometry(span + 4000, 2, 3000), M3({ color: 0x2f7fb8 }), (C.E0 + C.E1) / 2, -0.6, C.E1 + 1530);
    var quay = add(new THREE.BoxGeometry(span + 40, 22, 30), grey, (C.E0 + C.E1) / 2, 6, C.E1 + 15); void quay;
    var hedge = M3({ color: 0x3d7a34 });
    add(new THREE.BoxGeometry(span + 60, 26, 30), hedge, (C.E0 + C.E1) / 2, 13, C.E0 - 15);
    add(new THREE.BoxGeometry(30, 26, span + 60), hedge, C.E0 - 15, 13, (C.E0 + C.E1) / 2);
    add(new THREE.BoxGeometry(30, 26, span + 60), hedge, C.E1 + 15, 13, (C.E0 + C.E1) / 2);
    var L = C.lm.leuchtturm;
    add(new THREE.CylinderGeometry(70, 90, 30, 10), M3({ color: 0x6b6f73 }), L.x, 10, L.y);
    for (i = 0; i < 6; i++) add(new THREE.CylinderGeometry(30 - i * 2, 32 - i * 2, 36, 16), i & 1 ? whiteM : red, L.x, 42 + i * 36, L.y);
    add(new THREE.CylinderGeometry(22, 22, 26, 12), M3({ color: 0xfff3b0, emissive: 0x8a6a00 }), L.x, 270, L.y);
    add(new THREE.ConeGeometry(26, 30, 12), red, L.x, 298, L.y);
    // Wald außerhalb der Stadt (nur Optik)
    var far = [], RR = rng(99);
    for (i = 0; i < 160; i++) {
      var side = i % 3, t = RR() * (span + 1600) + C.E0 - 800, off = 120 + RR() * 700;
      far.push(side === 0 ? [t, C.E0 - off] : side === 1 ? [C.E0 - off, t] : [C.E1 + off, t]);
    }
    inst(new THREE.ConeGeometry(42, 120, 7), M3({ color: 0x2f6e35 }), far, function (o, p) { o.position.set(p[0], 60, p[1]); var s = 0.8 + RR() * 0.8; o.scale.set(s, s, s); });

    // Münzen (Instanzen; eingesammelte bekommen Größe 0)
    var coinM = new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x7a4a00 });
    var coinMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(13, 13, 3.5, 18), coinM, C.coins.length);
    group.add(coinMesh);
    // Aufgaben-Ringe am Start, Ziel-Lichtsäule, Tor-Ring
    var ringM = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    var ringDone = new THREE.MeshBasicMaterial({ color: 0x5ee08a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
    var markers = C.tasks.map(function (t) {
      var g = new THREE.Group(); g.position.set(t.x, 0, t.y); group.add(g);
      var ring = new THREE.Mesh(new THREE.CylinderGeometry(70, 70, 34, 32, 1, true), ringM); ring.position.y = 17; g.add(ring);
      var ico = opt.icon ? opt.icon(t) : null;
      if (ico) { ico.position.y = 80; g.add(ico); }
      return { g: g, ring: ring, ico: ico };
    });
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(60, 60, 900, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
    beam.visible = false; group.add(beam);
    var gate = new THREE.Mesh(new THREE.TorusGeometry(115, 9, 8, 40), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    gate.visible = false; group.add(gate);
    var gate2 = new THREE.Mesh(gate.geometry, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.3 }));
    gate2.visible = false; group.add(gate2);

    var q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), v = new THREE.Vector3(), mtx = new THREE.Matrix4();
    function frame(pt, info) {
      info = info || {};
      // Riesenrad
      wheel.rotation.z = pt / 9000;
      cabins.forEach(function (c) { c.rotation.z = -wheel.rotation.z; });
      // Münzen drehen
      e.set(Math.PI / 2, 0, pt / 300);
      q.setFromEuler(e);
      var gone = info.coinGone || {};
      for (var i = 0; i < C.coins.length; i++) {
        var p = C.coins[i];
        v.set(p[0], 22 + Math.sin(pt / 400 + i) * 3, p[1]);
        mtx.compose(v, q, gone[i] ? zero : one);
        coinMesh.setMatrixAt(i, mtx);
      }
      coinMesh.instanceMatrix.needsUpdate = true;
      // Startringe pulsieren; erledigte grün, eigene laufende Aufgabe ausgeblendet
      var s = 1 + Math.sin(pt / 260) * 0.06;
      markers.forEach(function (m, j) {
        var t = C.tasks[j];
        m.g.visible = info.active !== t.id;
        m.ring.material = info.done && info.done.indexOf(t.id) >= 0 ? ringDone : ringM;
        m.ring.scale.set(s, 1, s);
        if (m.ico) m.ico.position.y = 80 + Math.sin(pt / 380 + j) * 6;
      });
      // Ziel (Fahrt) bzw. nächstes Tor
      beam.visible = !!info.beam;
      if (info.beam) { beam.position.set(info.beam[0], 450, info.beam[1]); beam.material.opacity = 0.22 + Math.sin(pt / 200) * 0.06; }
      gate.visible = !!info.gate; gate2.visible = !!info.gate2;
      if (info.gate) { gate.position.set(info.gate[0], 100, info.gate[1]); gate.rotation.y = info.gate[2] || 0; gate.material.color.setHSL(0.55, 0.9, 0.55 + Math.sin(pt / 180) * 0.1); }
      if (info.gate2) { gate2.position.set(info.gate2[0], 100, info.gate2[1]); gate2.rotation.y = info.gate2[2] || 0; }
    }
    return { frame: frame };
  }

  // ------------------------------------------------------------ Mini-Karte
  // Ausschnitt um (cx, cy) mit Radius rad (Welt), Norden oben.
  function karte(c, C, w, h, cx, cy, rad, extra) {
    var s = Math.min(w, h) / 2 / rad;
    var X = function (x) { return w / 2 + (x - cx) * s; }, Y = function (y) { return h / 2 + (y - cy) * s; };
    c.save();
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(70,120,60,.75)'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(47,127,184,.9)'; c.fillRect(0, Y(C.E1 + 30), w, h);
    c.fillStyle = 'rgba(95,98,104,.95)'; c.fillRect(X(C.E0), Y(C.E0), (C.E1 - C.E0) * s, (C.E1 - C.E0) * s);
    C.blocks.forEach(function (b) {
      if (b.type === 'platz') return;
      c.fillStyle = b.type === 'park' ? 'rgba(98,170,72,1)' : 'rgba(196,190,178,1)';
      c.fillRect(X(b.x0), Y(b.y0), (b.x1 - b.x0) * s, (b.y1 - b.y0) * s);
    });
    c.fillStyle = 'rgba(176,166,150,1)'; c.fillRect(X(C.P.x0), Y(C.P.y0), (C.P.x1 - C.P.x0) * s, (C.P.y1 - C.P.y0) * s);
    c.fillStyle = 'rgba(58,64,76,1)';
    C.buildings.forEach(function (b) { c.fillRect(X(b.x0), Y(b.y0), (b.x1 - b.x0) * s, (b.y1 - b.y0) * s); });
    c.beginPath(); c.arc(X(C.lm.stadion.x), Y(C.lm.stadion.y), C.lm.stadion.r * s, 0, 7); c.fill();
    c.fillStyle = 'rgba(74,163,223,1)'; c.beginPath(); c.arc(X(C.pond.x), Y(C.pond.y), C.pond.r * s, 0, 7); c.fill();
    c.fillStyle = '#d9483b'; c.beginPath(); c.arc(X(C.lm.turm.x), Y(C.lm.turm.y), Math.max(3, C.lm.turm.r * s), 0, 7); c.fill();
    if (extra) extra(X, Y, s);
    c.restore();
  }

  window.PKRStadt = { daten: daten, boden: boden, stoss: stoss, blockiert: blockiert, bauen: bauen, karte: karte };
})();
