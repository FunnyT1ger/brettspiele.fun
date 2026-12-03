/* Tessera — 3D-Welt (three.js r164, klassisch über window.THREE aus three-global.js).

   Reine Darstellung: liest den Spielstand und zeigt ihn. Keine Regeln hier (logik.js),
   kein Netz (game.js). Was eine Welt aussehen lässt, kommt aus dem Skin (skins/<id>.js).

   Kein Tisch: jedes gelegte Plättchen wird zu einem Geländestück. Das Gelände entsteht aus
   der Gebietskarte des Plättchens (welche Stelle gehört zu welchem Gebiet) — deshalb passen
   die Übergänge zwischen Plättchen nahtlos: Kanten mit gleicher Art sehen gleich aus.

   Leistung: Gelände je Plättchen ein Mesh (Vertex-Farben, ~800 Dreiecke), Deko per InstancedMesh
   (eine Instanzliste je Art für die ganze Welt), weit weg (Mosaik-Ansicht) wird die Deko
   ausgeblendet und die Fugen erscheinen.

   API (window.Tessera3D): mount(canvas), sync(view), zentriere(), gebietsansicht(an), musik(an),
     klang(name, opt), figurenBilder(o), farbe(i), kachelBild(typ, r, px, skin) → <canvas>, beschaeftigt()
   view = { modus: "menu"|"lobby"|"spiel", skin, st, ich (Spielerindex | -1), lobby: [{name, fig, bot, bereit}],
            auswahl: {x,y,r} | null, figurWahl: Gebiet | null, onFeld(x,y), onFigur(s), onVorschau() } */
(function () {
  "use strict";
  var THREE = window.THREE;
  if (!THREE || !window.BFTisch3D || !window.TesseraLogik) { window.Tessera3D = null; window.dispatchEvent(new CustomEvent("tessera3d-fehlt")); return; }
  var L = window.TesseraLogik, SKINS = window.TesseraSkins || {};
  var T = window.BFTisch3D.create(THREE, { GLTFLoader: THREE.GLTFLoader });
  var HANDY = matchMedia("(pointer: coarse)").matches || Math.min(screen.width, screen.height) < 700;
  var PI = Math.PI, clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
  var K = 2;                // Kantenlänge eines Plättchens in Welt-Einheiten
  var RES = 32;             // Auflösung der Gebietskarte je Plättchen
  var NV = HANDY ? 20 : 26; // Gitter des Geländes (Quads je Seite)
  var FIG_H = 0.62;         // Höhe einer Spielfigur
  var FARBEN = ["#e8433a", "#2f6fe0", "#f5c518", "#9b5de5", "#ff8c1a", "#ff5fa2"];

  // ======================================================================
  // Gebietskarte je Plättchen-Typ (ungedreht): welche Zelle gehört zu welchem Gebiet
  // ======================================================================
  var karten = {};
  var MITTE = { x: 0.5, y: 0.5 };
  function seitenMitte(s) { return [{ x: 0.5, y: 0 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }, { x: 0, y: 0.5 }][s]; }
  function portPunkt(p) {
    var s = Math.floor(p / 3), t = [0.2, 0.5, 0.8][p % 3], e = 0.6 / RES;
    return [{ x: t, y: e }, { x: 1 - e, y: t }, { x: 1 - t, y: 1 - e }, { x: e, y: 1 - t }][s];
  }
  function bezierAbstand(px, py, a, c, b) {
    var best = 9, bt = 0;
    for (var i = 0; i <= 24; i++) {
      var t = i / 24, u = 1 - t;
      var x = u * u * a.x + 2 * u * t * c.x + t * t * b.x, y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
      var d = Math.hypot(px - x, py - y); if (d < best) { best = d; bt = t; }
    }
    return { d: best, t: bt };
  }
  function strecke(px, py, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, t = clamp(((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
    return { d: Math.hypot(px - a.x - t * dx, py - a.y - t * dy), t: t };
  }
  // Weg-Verlauf eines Weg-Gebiets: Liste von Punkten (für Bojen, Boote, Figuren)
  function wegPfad(gb) {
    var seiten = gb.ports.map(function (p) { return Math.floor(p / 3); });
    var pts = [];
    if (seiten.length === 2) {
      var a = seitenMitte(seiten[0]), b = seitenMitte(seiten[1]);
      for (var i = 0; i <= 16; i++) { var t = i / 16, u = 1 - t; pts.push({ x: u * u * a.x + 2 * u * t * 0.5 + t * t * b.x, y: u * u * a.y + 2 * u * t * 0.5 + t * t * b.y }); }
    } else {
      var s = seitenMitte(seiten[0]);
      for (var j = 0; j <= 8; j++) { var k = j / 8; pts.push({ x: lerp(s.x, 0.5, k), y: lerp(s.y, 0.5, k) }); }
    }
    return pts;
  }
  function karte(tid) {
    if (karten[tid]) return karten[tid];
    var Ty = L.typ(tid), G = Ty.gebiete, n = RES * RES, seg = new Int16Array(n).fill(-1);
    var sInfo = G.map(function (gb) {
      if (gb.a !== "S") return null;
      var seiten = [0, 1, 2, 3].filter(function (s) { return gb.ports.indexOf(s * 3 + 1) >= 0; });
      var gegen = seiten.some(function (s) { return seiten.indexOf((s + 2) % 4) >= 0; });
      return { seiten: seiten, k: seiten.length === 1 ? 0.5 : (gegen || seiten.length >= 3) ? 1.25 : 0.8 };
    });
    var wInfo = G.map(function (gb) {
      if (gb.a !== "W") return null;
      var seiten = gb.ports.map(function (p) { return Math.floor(p / 3); });
      return { seiten: seiten, a: seitenMitte(seiten[0]), b: seiten.length > 1 ? seitenMitte(seiten[1]) : MITTE };
    });
    var hatM = G.some(function (gb) { return gb.a === "M"; });
    for (var cy = 0; cy < RES; cy++) for (var cx = 0; cx < RES; cx++) {
      var u = (cx + 0.5) / RES, v = (cy + 0.5) / RES, d = [v, 1 - u, 1 - v, u], i = cy * RES + cx, s;
      for (s = 0; s < G.length && seg[i] < 0; s++) {
        var si = sInfo[s]; if (!si) continue;
        if (si.seiten.length === 4) { seg[i] = s; break; }
        var innen = 9, aussen = 9;
        for (var q = 0; q < 4; q++) { if (si.seiten.indexOf(q) >= 0) innen = Math.min(innen, d[q]); else aussen = Math.min(aussen, d[q]); }
        if (innen < si.k * aussen) seg[i] = s;
      }
      if (seg[i] >= 0) continue;
      if (hatM && Math.hypot(u - 0.5, v - 0.5) < 0.19) { seg[i] = G.findIndex(function (gb) { return gb.a === "M"; }); continue; }
      var best = 0.085, bs = -1;
      for (s = 0; s < G.length; s++) {
        var wi = wInfo[s]; if (!wi) continue;
        var dd = wi.seiten.length > 1 ? bezierAbstand(u, v, wi.a, MITTE, wi.b).d : strecke(u, v, wi.a, MITTE).d;
        if (dd < best) { best = dd; bs = s; }
      }
      if (bs >= 0) seg[i] = bs;
    }
    // Land: Zusammenhangskomponenten → Land-Gebiet über die Anschlüsse
    var komp = new Int16Array(n).fill(-1), nk = 0;
    for (var start = 0; start < n; start++) {
      if (seg[start] >= 0 || komp[start] >= 0) continue;
      var stapel = [start]; komp[start] = nk;
      while (stapel.length) {
        var c = stapel.pop(), x = c % RES, y = (c - x) / RES;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
          var X = x + o[0], Y = y + o[1]; if (X < 0 || Y < 0 || X >= RES || Y >= RES) return;
          var j = Y * RES + X; if (seg[j] < 0 && komp[j] < 0) { komp[j] = nk; stapel.push(j); }
        });
      }
      nk++;
    }
    var kompSeg = {};
    G.forEach(function (gb, s) {
      if (gb.a !== "L") return;
      gb.ports.forEach(function (p) {
        var pp = portPunkt(p), c = Math.min(RES - 1, Math.floor(pp.y * RES)) * RES + Math.min(RES - 1, Math.floor(pp.x * RES));
        if (komp[c] >= 0 && kompSeg[komp[c]] == null) kompSeg[komp[c]] = s;
      });
    });
    var ersatz = G.findIndex(function (gb) { return gb.a === "L"; });
    for (var z = 0; z < n; z++) if (seg[z] < 0) seg[z] = kompSeg[komp[z]] != null ? kompSeg[komp[z]] : ersatz;
    // Abstand zum Rand des eigenen Gebiets (in Zellen; Plättchenkante zählt nicht als Rand)
    var tiefe = new Float32Array(n).fill(99);
    for (var c2 = 0; c2 < n; c2++) {
      var x2 = c2 % RES, y2 = (c2 - x2) / RES;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (o) { var X = x2 + o[0], Y = y2 + o[1]; return X >= 0 && Y >= 0 && X < RES && Y < RES && seg[Y * RES + X] !== seg[c2]; })) tiefe[c2] = 0;
    }
    for (var pass = 0; pass < 2; pass++) for (var c3 = 0; c3 < n; c3++) {
      var i3 = pass ? n - 1 - c3 : c3, x3 = i3 % RES, y3 = (i3 - x3) / RES;
      [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].forEach(function (o) {
        var X = x3 + o[0], Y = y3 + o[1]; if (X < 0 || Y < 0 || X >= RES || Y >= RES) return;
        var j = Y * RES + X; if (seg[j] === seg[i3]) tiefe[i3] = Math.min(tiefe[i3], tiefe[j] + (o[0] && o[1] ? 1.41 : 1));
      });
    }
    // Ankerpunkte: wohin eine Figur gestellt wird
    var anker = G.map(function (gb, s) {
      if (gb.a === "M") return { x: 0.68, y: 0.62 };
      if (gb.a === "W") {
        var pf = wegPfad(gb); return pf.length > 9 ? pf[Math.floor(pf.length / 2)] : pf[Math.floor(pf.length * 0.45)];
      }
      var bt = -1, bp = null;
      for (var c4 = 0; c4 < n; c4++) if (seg[c4] === s) {
        var x4 = c4 % RES, y4 = (c4 - x4) / RES;
        var mitteMalus = gb.a === "L" ? Math.hypot(x4 / RES - 0.5, y4 / RES - 0.5) * 2 : 0;
        var randAbst = Math.min(x4 + 0.5, y4 + 0.5, RES - x4 - 0.5, RES - y4 - 0.5) * 0.9;
        var w = Math.min(tiefe[c4], randAbst, 7) - mitteMalus;
        if (w > bt) { bt = w; bp = { x: (x4 + 0.5) / RES, y: (y4 + 0.5) / RES }; }
      }
      return bp || { x: 0.5, y: 0.5 };
    });
    var pfade = G.map(function (gb) { return gb.a === "W" ? wegPfad(gb) : null; });
    return (karten[tid] = { seg: seg, tiefe: tiefe, anker: anker, pfade: pfade, typ: Ty });
  }
  function zelle(K2, u, v) { return Math.min(RES - 1, Math.max(0, Math.floor(v * RES))) * RES + Math.min(RES - 1, Math.max(0, Math.floor(u * RES))); }
  // Lokal (ungedreht, 0..1) → Welt für Plättchen x,y mit Drehung r
  function lokalNachWelt(x, y, r, u, v, h) {
    var a = u - 0.5, b = v - 0.5;
    for (var i = 0; i < r; i++) { var t = a; a = -b; b = t; }
    return new THREE.Vector3((x + a) * K, h || 0, (y + b) * K);
  }

  // ======================================================================
  // Gelände-Geometrie je Typ (ungedreht, zentriert), Farben aus dem Skin
  // ======================================================================
  var geoCache = {};
  function hex(c) { return new THREE.Color(c); }
  function rauschen(x, y) { var s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); }
  function gelaendeGeo(tid, skin) {
    var ck = skin.id + ":" + tid;
    if (geoCache[ck]) return geoCache[ck];
    var Kt = karte(tid), G = Kt.typ.gebiete, B = skin.boden;
    var N = NV, pos = [], col = [], segV = [], idx = [];
    var cL = hex(B.L.farbe), cL2 = hex(B.L.farbe2 || B.L.farbe), cLr = hex(B.Lrand ? B.Lrand.farbe : B.L.farbe);
    var cW = hex(B.W.farbe), cW2 = hex(B.W.farbe2 || B.W.farbe), cS = hex(B.S.farbe), cS2 = hex(B.S.farbe2 || B.S.farbe);
    var cM = hex(B.M.farbe), cM2 = hex(B.M.farbe2 || B.M.farbe);
    function hoeheBei(u, v) {
      // weich: Mittel über 5×5 Zellen um den Punkt (am Plättchenrand gespiegelt → nahtlos)
      var h = 0, n = 0;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
        var c = Kt.seg[zelle(null, u + dx / RES, v + dy / RES)], a = G[c].a;
        h += a === "S" ? B.S.hoehe : a === "M" ? B.M.hoehe : a === "W" ? B.W.hoehe : B.L.hoehe; n++;
      }
      return h / n;
    }
    var c = new THREE.Color(), cp = new THREE.Color();
    // Farbe an einem Punkt (eine Gebietsart) — die Ecke bekommt den Mittelwert aus 3×3 Stichproben,
    // damit Wege/Ufer weich statt treppenförmig auslaufen
    function farbeAn(u, v, out) {
      var ci = zelle(null, u, v), a = G[Kt.seg[ci]].a, t = Kt.tiefe[ci];
      if (a === "S") out.copy(cS).lerp(cS2, clamp((t - 2) / 3, 0, 1));
      else if (a === "M") out.copy(cM).lerp(cM2, rauschen(u * 5, v * 7));
      else if (a === "W") out.copy(cW).lerp(cW2, rauschen(u * 3, v * 3));
      else {
        out.copy(cL).lerp(cL2, rauschen(Math.floor(u * 6), Math.floor(v * 6)) * 0.8);
        // Riffkante: Land direkt neben einer Siedlung
        var nahS = false;
        for (var q = -2; q <= 2 && !nahS; q++) for (var w = -2; w <= 2; w++) if (G[Kt.seg[zelle(null, u + q / RES, v + w / RES)]].a === "S") { nahS = true; break; }
        if (nahS) out.lerp(cLr, 0.75);
      }
      return out;
    }
    var dS = 0.5 / N;
    for (var j = 0; j <= N; j++) for (var i = 0; i <= N; i++) {
      var u = i / N, v = j / N, ci = zelle(null, u, v), s = Kt.seg[ci], a = G[s].a, t = Kt.tiefe[ci];
      var h = hoeheBei(u, v);
      if (a === "S") h += Math.min(t, 6) * 0.006;
      else if (a === "M") h += rauschen(u * 9, v * 9) * 0.05;
      c.setRGB(0, 0, 0);
      for (var sy = -1; sy <= 1; sy++) for (var sx = -1; sx <= 1; sx++) {
        farbeAn(clamp(u + sx * dS, 0, 0.9999), clamp(v + sy * dS, 0, 0.9999), cp);
        c.r += cp.r / 9; c.g += cp.g / 9; c.b += cp.b / 9;
      }
      var var_ = (rauschen(u * 31, v * 17) - 0.5) * 0.06;
      c.offsetHSL(0, 0, var_);
      pos.push((u - 0.5) * K, h, (v - 0.5) * K);
      col.push(c.r, c.g, c.b); segV.push(s);
    }
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var a0 = y * (N + 1) + x, b0 = a0 + 1, c0 = a0 + N + 1, d0 = c0 + 1;
      idx.push(a0, c0, b0, b0, c0, d0);
    }
    // Sockel (Riffwand) rundherum bis zum Meeresgrund
    var tiefeM = skin.welt.meeresgrund ? skin.welt.meeresgrund.tiefe : -1.2, cSo = hex(B.sockel);
    function rand(ia, ib) {
      var base = pos.length / 3;
      [ia, ib].forEach(function (k) { pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); col.push(cSo.r, cSo.g, cSo.b); segV.push(-1); });
      [ia, ib].forEach(function (k) { pos.push(pos[k * 3], tiefeM, pos[k * 3 + 2]); col.push(cSo.r * 0.45, cSo.g * 0.45, cSo.b * 0.5); segV.push(-1); });
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    for (var e = 0; e < N; e++) {
      rand(e + 1, e);                                     // Nord
      rand((e + 1) * (N + 1) + N, e * (N + 1) + N);       // Ost
      rand(N * (N + 1) + e, N * (N + 1) + e + 1);         // Süd
      rand(e * (N + 1), (e + 1) * (N + 1));               // West
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.userData.seg = segV;
    return (geoCache[ck] = geo);
  }

  // Kleines Bild eines Plättchens (HUD, Stapelübersicht)
  function kachelBild(tid, r, px, skinId) {
    // Klares Plättchenbild (Hand, Stapel): kräftige Flächen mit dunklem Rand, Wege als breite Bänder,
    // Symbole für Siedlung, Wahrzeichen und Bonus. Farben/Symbole je Skin aus skin.plan (sonst Bodenfarben).
    var skin = SKINS[skinId] || SKINS.insel, B = skin.boden, P = skin.plan || {}, Kt = karte(tid), G = Kt.typ.gebiete;
    var cv = document.createElement("canvas"); cv.width = cv.height = px || 64;
    var c = cv.getContext("2d"), Wd = cv.width, z = Wd / RES;
    var col = { L: P.L || B.L.farbe, S: P.S || B.S.farbe2 || B.S.farbe, W: P.W || B.W.farbe, M: P.M || B.M.farbe, rand: P.rand || "#1d2a33" };
    c.save(); c.translate(Wd / 2, Wd / 2); c.rotate((r || 0) * PI / 2); c.translate(-Wd / 2, -Wd / 2);
    c.fillStyle = col.L; c.fillRect(0, 0, Wd, Wd);
    // Wege: dunkler Rand, dann Farbe, dann helle Mittellinie
    var lw = Wd * 0.13;
    function wege(breite, farbe, strich) {
      c.lineCap = "round"; c.lineJoin = "round"; c.lineWidth = breite; c.strokeStyle = farbe; c.setLineDash(strich || []);
      G.forEach(function (gb, s) {
        var pf = Kt.pfade[s]; if (!pf || pf.length < 2) return;
        c.beginPath(); c.moveTo(pf[0].x * Wd, pf[0].y * Wd);
        for (var k = 1; k < pf.length; k++) c.lineTo(pf[k].x * Wd, pf[k].y * Wd);
        c.stroke();
      });
      c.setLineDash([]);
    }
    wege(lw + Wd * 0.05, col.rand); wege(lw, col.W); wege(Wd * 0.018, "rgba(255,255,255,.75)", [Wd * 0.05, Wd * 0.05]);
    // Flächen (Siedlung, Wahrzeichen) als runde Zellen: erst Rand, dann Füllung → weiche, klar umrandete Form
    function flaeche(art, farbe, extra) {
      c.fillStyle = farbe;
      for (var i = 0; i < RES * RES; i++) {
        if (G[Kt.seg[i]].a !== art) continue;
        var x = i % RES, y = (i - x) / RES;
        c.beginPath(); c.arc((x + 0.5) * z, (y + 0.5) * z, z * 0.78 + extra, 0, 2 * PI); c.fill();
      }
    }
    flaeche("S", col.rand, Wd * 0.03); flaeche("S", col.S, 0);
    flaeche("M", col.rand, Wd * 0.03); flaeche("M", col.M, 0);
    c.restore();
    // Symbole (nicht mitgedreht, damit sie aufrecht stehen)
    function punkt(an) {
      var a = an.x - 0.5, b = an.y - 0.5, rr = (r || 0) % 4;
      for (var q = 0; q < rr; q++) { var t = a; a = -b; b = t; }
      var m = 0.17;                                   // Symbole ganz im Bild halten
      return { x: clamp(a + 0.5, m, 1 - m) * Wd, y: clamp(b + 0.5, m, 1 - m) * Wd };
    }
    function symbol(txt, x, y, gr, grund) {
      if (grund) { c.beginPath(); c.arc(x, y, gr * 0.62, 0, 2 * PI); c.fillStyle = grund; c.fill(); c.lineWidth = Math.max(1, Wd * 0.02); c.strokeStyle = col.rand; c.stroke(); }
      c.font = Math.round(gr) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(txt, x, y + gr * 0.04);
    }
    var gr = Wd * 0.26;
    G.forEach(function (gb, s) {
      if (gb.a === "S") {
        var p = punkt(Kt.anker[s]);
        symbol(P.iconS || "🏠", p.x, p.y, gr);
        if (gb.b) symbol(P.iconB || skin.symbol || "★", Math.min(Wd - gr * 0.4, p.x + gr * 0.62), Math.max(gr * 0.4, p.y - gr * 0.5), gr * 0.62, "#ffffff");
      } else if (gb.a === "M") symbol(P.iconM || "★", Wd / 2, Wd / 2, gr * 1.05);
    });
    c.strokeStyle = "rgba(0,0,0,.45)"; c.lineWidth = Math.max(1, Wd / 36); c.strokeRect(0.5, 0.5, Wd - 1, Wd - 1);
    return cv;
  }

  // ======================================================================
  // Instanzen (Deko): eine InstancedMesh-Liste je Art für die ganze Welt
  // ======================================================================
  function Instanzen(name, kapazitaet) {
    this.name = name; this.kap = kapazitaet; this.teile = null; this.matrizen = []; this.gruppe = new THREE.Group(); this.gruppe.name = "inst-" + name;
  }
  Instanzen.prototype.vorlage = function (obj) {
    var teile = [];
    obj.updateMatrixWorld(true);
    obj.traverse(function (o) {
      if (!o.isMesh) return;
      var geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      teile.push({ geo: geo, mat: mats[0] });
    });
    var self = this;
    this.teile = teile.map(function (t) {
      var im = new THREE.InstancedMesh(t.geo, t.mat, self.kap);
      im.count = 0; im.castShadow = true; im.receiveShadow = false; im.frustumCulled = false;
      self.gruppe.add(im);
      return im;
    });
    this.matrizen.forEach(function (m, i) { self.setze(i, m); });
    this.teile.forEach(function (im) { im.count = self.matrizen.length; im.instanceMatrix.needsUpdate = true; });
  };
  Instanzen.prototype.neu = function (m) {
    if (this.matrizen.length >= this.kap) return -1;
    var i = this.matrizen.length; this.matrizen.push(m.clone());
    if (this.teile) { this.setze(i, m); this.teile.forEach(function (im) { im.count = i + 1; }); }
    return i;
  };
  Instanzen.prototype.setze = function (i, m) {
    if (i < 0) return;
    this.matrizen[i].copy(m);
    if (this.teile) this.teile.forEach(function (im) { im.setMatrixAt(i, m); im.instanceMatrix.needsUpdate = true; });
  };
  Instanzen.prototype.leeren = function () {
    this.matrizen = [];
    if (this.teile) this.teile.forEach(function (im) { im.count = 0; });
  };

  // ======================================================================
  // Zustand
  // ======================================================================
  var renderer, scene, camera, canvas, uhr = new THREE.Clock(), zeit = 0;
  var skin = null, skinId = "", welt = null;          // welt = alles, was zum Skin gehört (Wasser, Licht …)
  var bausteine = {}, modelle = {}, inst = {};
  var brettGruppe, figurGruppe, effektGruppe, markGruppe;
  var kacheln = {};       // key → { mesh, x, y, r, t, deko: [{art, i, m}], wz: Wahrzeichen, wachs }
  var figuren = {};       // key → Figur-Objekt (auf dem Brett)
  var lobbyFiguren = [];
  var view = null, ersteSync = true, spielSig = "", gezeigtWertung = -1, gezeigtEnde = false;
  var tweens = [], fugen = null, fugenMat = null, mosaik = 0;
  var vorschau = null, vorschauTyp = "", vorschauZiel = null;
  var kandidaten = null, kandSig = "", optionen = [], optSig = "";
  var gebieteAn = false, gebieteSig = "";
  var boote = [], belebtSig = "";
  var sonne, voegel = [];

  function ease(k) { k = clamp(k, 0, 1); return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
  function tween(d, fn, verz, fertig) { tweens.push({ t0: zeit + (verz || 0), d: d, fn: fn, fertig: fertig }); }
  function tweenTick() {
    for (var i = tweens.length - 1; i >= 0; i--) {
      var tw = tweens[i], k = (zeit - tw.t0) / tw.d;
      if (k < 0) continue;
      tw.fn(Math.min(1, k));
      if (k >= 1) { tweens.splice(i, 1); if (tw.fertig) tw.fertig(); }
    }
  }
  function zufallFuer(seed) { var s = 0; for (var i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function farbeVon(i) { return FARBEN[((i % FARBEN.length) + FARBEN.length) % FARBEN.length]; }

  // ======================================================================
  // Welt (Skin): Himmel, Licht, Wasser, Meeresgrund, Vögel
  // ======================================================================
  function ladeModell(name, url) {
    if (modelle[url]) return modelle[url];          // Schlüssel = Datei (gleiche Namen in mehreren Skins)
    return (modelle[url] = new Promise(function (ok, fehl) {
      new THREE.GLTFLoader().load(url, function (gltf) {
        var roh = gltf.scene, box = new THREE.Box3().setFromObject(roh), h = Math.max(0.001, box.max.y - box.min.y);
        var innen = new THREE.Group(); innen.add(roh);
        roh.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
        var hülle = new THREE.Group(); hülle.add(innen); hülle.scale.setScalar(1 / h);
        ok(hülle);
      }, undefined, fehl);
    }));
  }
  // Vorlage nach Namen: prozeduraler Baustein des Skins oder GLB aus der Sammlung (Höhe 1)
  function vorlageVon(name) {
    if (name && bausteine && bausteine[name]) return Promise.resolve(bausteine[name]);
    if (name && skin.modelle && skin.modelle[name]) return ladeModell(name, skin.modelle[name]);
    return Promise.reject(new Error("keine Vorlage " + name));
  }
  function himmelTextur(farben) {
    var cv = document.createElement("canvas"); cv.width = 4; cv.height = 256;
    var c = cv.getContext("2d"), gr = c.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, farben[0]); gr.addColorStop(0.55, farben[1]); gr.addColorStop(1, farben[2]);
    c.fillStyle = gr; c.fillRect(0, 0, 4, 256);
    var t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function wellenTextur() {
    var n = 128, cv = document.createElement("canvas"); cv.width = cv.height = n;
    var c = cv.getContext("2d"), img = c.createImageData(n, n);
    function h(x, y) { return Math.sin(x * 0.35 + Math.sin(y * 0.21) * 2) * 0.5 + Math.sin(y * 0.29 + x * 0.13) * 0.5 + Math.sin((x + y) * 0.61) * 0.25; }
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var dx = h((x + 1) % n * 2 * PI / n * 8, y * 2 * PI / n * 8) - h(x * 2 * PI / n * 8, y * 2 * PI / n * 8);
      var dy = h(x * 2 * PI / n * 8, (y + 1) % n * 2 * PI / n * 8) - h(x * 2 * PI / n * 8, y * 2 * PI / n * 8);
      var i = (y * n + x) * 4;
      img.data[i] = 128 + dx * 90; img.data[i + 1] = 128 + dy * 90; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    var t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60, 60); return t;
  }
  function baueWelt(id) {
    if (welt) { scene.remove(welt.gruppe); }
    if (buehne) { scene.remove(buehne); buehne = null; }
    skinId = id; skin = SKINS[id] || SKINS.insel;
    var W = skin.welt, gr = new THREE.Group();
    scene.background = himmelTextur(W.himmel);
    scene.fog = new THREE.Fog(W.nebel.farbe, W.nebel.nah, W.nebel.fern);
    var hl = new THREE.HemisphereLight(W.himmelLicht.oben, W.himmelLicht.unten, W.himmelLicht.staerke);
    gr.add(hl);
    sonne = new THREE.DirectionalLight(W.sonne.farbe, W.sonne.staerke);
    sonne.position.set(W.sonne.richtung[0] * 20, W.sonne.richtung[1] * 20, W.sonne.richtung[2] * 20);
    sonne.castShadow = true;
    sonne.shadow.mapSize.set(HANDY ? 1024 : 2048, HANDY ? 1024 : 2048);
    var sc = sonne.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 60;
    sonne.shadow.bias = -0.0008; sonne.shadow.normalBias = 0.02;
    gr.add(sonne, sonne.target);
    if (W.meeresgrund) {
      var grund = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: W.meeresgrund.farbe, roughness: 1 }));
      grund.rotation.x = -PI / 2; grund.position.y = W.meeresgrund.tiefe; gr.add(grund);
    }
    var wasser = null;
    if (W.wasser) {
      var wm = new THREE.MeshStandardMaterial({ color: W.wasser.farbe, transparent: true, opacity: W.wasser.deckkraft, roughness: 0.12, metalness: 0.15,
        normalMap: wellenTextur(), normalScale: new THREE.Vector2(0.35, 0.35), depthWrite: false });
      wasser = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), wm);
      wasser.rotation.x = -PI / 2; wasser.position.y = W.wasser.hoehe; wasser.renderOrder = 2; wasser.receiveShadow = true;
      gr.add(wasser);
    }
    // Vögel: ein paar Möwen kreisen
    voegel = [];
    var VG = W.voegel === false ? null : (W.voegel || {});
    var vMat = new THREE.MeshBasicMaterial({ color: (VG && VG.farbe) || "#ffffff", side: THREE.DoubleSide });
    for (var v = 0; VG && v < (VG.n || 5); v++) {
      var vg = new THREE.Group(), fl = new THREE.Shape();
      fl.moveTo(0, 0); fl.lineTo(0.35, 0.08); fl.lineTo(0.1, -0.02); fl.lineTo(0, 0);
      var g1 = new THREE.Mesh(new THREE.ShapeGeometry(fl), vMat), g2 = g1.clone(); g2.scale.x = -1;
      g1.rotation.x = g2.rotation.x = -PI / 2; vg.add(g1, g2);
      vg.scale.setScalar(0.6);
      vg.userData = { r: 6 + v * 2.3, h: 6.5 + v * 0.8, w: 0.12 + v * 0.03, p: v * 1.7, l: g1, rr: g2 };
      gr.add(vg); voegel.push(vg);
    }
    // Eigenes des Skins (Sterne, Planet, Fischschwärme, Lichtstrahlen …) mit .update(zeit, dt, C)
    var extra = null;
    if (typeof skin.extra === "function") {
      try { extra = skin.extra({ THREE: THREE, handy: HANDY }); if (extra) gr.add(extra); } catch (e) { extra = null; }
    }
    scene.add(gr);
    welt = { gruppe: gr, wasser: wasser, extra: extra };
    // Deko-Vorlagen
    Object.keys(inst).forEach(function (k) { brettGruppe.remove(inst[k].gruppe); });
    inst = {};
    bausteine = skin.bausteine({ THREE: THREE });
    var arten = {};
    skin.deko.forEach(function (d) { arten[d.art] = 1; });
    var lichtArt = skin.belebung && skin.belebung.licht;
    if (lichtArt) arten[lichtArt] = 1;
    Object.keys(arten).forEach(function (a) {
      var I = inst[a] = new Instanzen(a, (skin.kapazitaet && skin.kapazitaet[a]) || 800);
      brettGruppe.add(I.gruppe);
      if (bausteine[a]) I.vorlage(bausteine[a]);
      else if (skin.modelle[a]) ladeModell(a, skin.modelle[a]).then(function (m) { I.vorlage(m); }).catch(function () {});
    });
    if (lichtArt && inst[lichtArt]) inst[lichtArt].gruppe.children.forEach(function (im) { im.castShadow = false; });
  }

  // ======================================================================
  // Plättchen
  // ======================================================================
  var gelaendeMat = null;
  function material() {
    if (!gelaendeMat) gelaendeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    return gelaendeMat;
  }
  function baueKachel(k, pl, wachsen) {
    var p = L.xy(k), geo = gelaendeGeo(pl.t, skin).clone();
    geo.userData.seg = gelaendeGeo(pl.t, skin).userData.seg;
    geo.userData.farbe0 = geo.attributes.color.array.slice();
    var mesh = new THREE.Mesh(geo, material());
    mesh.position.set(p.x * K, 0, p.y * K);
    mesh.rotation.y = -pl.r * PI / 2;
    mesh.receiveShadow = true; mesh.castShadow = false;
    brettGruppe.add(mesh);
    var ka = { key: k, mesh: mesh, x: p.x, y: p.y, r: pl.r, t: pl.t, deko: [], wz: null, laternen: [] };
    kacheln[k] = ka;
    verteileDeko(ka);
    var Kt = karte(pl.t);
    Kt.typ.gebiete.forEach(function (gb, s) {
      if (gb.a === "M" && skin.wahrzeichen) {
        ka.wz = skin.wahrzeichen({ THREE: THREE });
        ka.wz.position.copy(lokalNachWelt(p.x, p.y, pl.r, 0.5, 0.5, 0));
        ka.wz.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
        brettGruppe.add(ka.wz);
      }
    });
    if (wachsen) {
      mesh.position.y = -1.4; mesh.scale.set(0.6, 1, 0.6);
      if (ka.wz) ka.wz.scale.setScalar(0.01);
      setzeDekoSkala(ka, 0.01);
      tween(0.75, function (q) {
        var e = ease(q), s = 0.6 + 0.4 * e + Math.sin(q * PI) * 0.05;
        mesh.position.y = -1.4 * (1 - e); mesh.scale.set(s, 1, s);
      });
      tween(0.55, function (q) { var e = ease(q); setzeDekoSkala(ka, e * (1 + Math.sin(q * PI) * 0.25)); if (ka.wz) ka.wz.scale.setScalar(Math.max(0.01, e)); }, 0.55);
      klang("legen", { volume: 0.7 });
      staub(lokalNachWelt(p.x, p.y, 0, 0.5, 0.5, 0.1), "#ffffff", 16);
    }
    fugenNeu();
  }
  function setzeDekoSkala(ka, f) {
    ka.deko.forEach(function (d) {
      if (!inst[d.art]) return;
      var m = d.m.clone(), sk = new THREE.Vector3(), q = new THREE.Quaternion(), ps = new THREE.Vector3();
      m.decompose(ps, q, sk); sk.multiplyScalar(Math.max(0.001, f)); m.compose(ps, q, sk);
      inst[d.art].setze(d.i, m);
    });
  }
  // Deko verteilen: Zellen der passenden Gebietsart, gleichmäßig mit Mindestabstand, je Plättchen fest (Saat = Lage)
  function verteileDeko(ka) {
    var Kt = karte(ka.t), G = Kt.typ.gebiete, zuf = zufallFuer(ka.key + ka.t), belegt = [];
    function nahS(c) {
      var x = c % RES, y = (c - x) / RES;
      for (var dy = -3; dy <= 3; dy++) for (var dx = -3; dx <= 3; dx++) {
        var X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= RES || Y >= RES) continue;
        if (G[Kt.seg[Y * RES + X]].a === "S") return true;
      }
      return false;
    }
    function nahW(c) {
      var x = c % RES, y = (c - x) / RES;
      for (var dy = -3; dy <= 3; dy++) for (var dx = -3; dx <= 3; dx++) {
        var X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= RES || Y >= RES) continue;
        if (G[Kt.seg[Y * RES + X]].a === "W") return true;
      }
      return false;
    }
    function passt(d, c) {
      var a = G[Kt.seg[c]].a, t = Kt.tiefe[c];
      var x = c % RES, y = (c - x) / RES;
      if (x < 1 || y < 1 || x > RES - 2 || y > RES - 2) return false;
      if (d.wo === "S") return a === "S" && t >= 3;
      if (d.wo === "Srand") return a === "S" && t >= 1 && t < 2.5;
      if (d.wo === "L") return a === "L" && t >= 3 && !nahS(c);
      if (d.wo === "Lrand") return a === "L" && t < 3 && nahS(c);
      if (d.wo === "Wrand") return a === "L" && t >= 1 && t < 2 && nahW(c) && !nahS(c);
      return false;
    }
    skin.deko.forEach(function (d) {
      var anzahl = d.n[0] + Math.floor(zuf() * (d.n[1] - d.n[0] + 1));
      for (var versuch = 0, gesetzt = 0; versuch < 60 && gesetzt < anzahl; versuch++) {
        var c = Math.floor(zuf() * RES * RES);
        if (!passt(d, c)) continue;
        var u = (c % RES + 0.5) / RES, v = (Math.floor(c / RES) + 0.5) / RES;
        if (belegt.some(function (b) { return Math.hypot(b.u - u, b.v - v) < (d.abstand || 0.15); })) continue;
        // Bonussymbol und Figur nicht zudecken
        if (G.some(function (gb, s) { var an = Kt.anker[s]; return Math.hypot(an.x - u, an.y - v) < 0.1; })) continue;
        belegt.push({ u: u, v: v });
        var hoehe = d.wasser ? (skin.welt.wasser ? skin.welt.wasser.hoehe : 0) : gelaendeHoehe(ka, u, v);
        var p = lokalNachWelt(ka.x, ka.y, ka.r, u, v, hoehe + (d.y || 0));
        var sk = d.skala[0] + zuf() * (d.skala[1] - d.skala[0]);
        var m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, zuf() * PI * 2, 0)),
          d.flach ? new THREE.Vector3(sk, 1, sk) : new THREE.Vector3(sk, sk, sk));
        var I = inst[d.art]; if (!I) continue;
        var i = I.neu(m);
        if (i >= 0) ka.deko.push({ art: d.art, i: i, m: m, seg: Kt.seg[c], u: u, v: v });
        gesetzt++;
      }
    });
    // Bonussymbole
    G.forEach(function (gb, s) {
      if (!gb.b || !inst.perle && !bausteine.perle) return;
      if (!inst.perle) { inst.perle = new Instanzen("perle", 80); brettGruppe.add(inst.perle.gruppe); inst.perle.vorlage(bausteine.perle); }
      var an = Kt.anker[s], u = clamp(an.x + 0.14, 0.1, 0.9), v = an.y;
      var p = lokalNachWelt(ka.x, ka.y, ka.r, u, v, gelaendeHoehe(ka, u, v));
      var m = new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(1.4, 1.4, 1.4));
      var i = inst.perle.neu(m); if (i >= 0) ka.deko.push({ art: "perle", i: i, m: m, seg: s });
    });
  }
  function gelaendeHoehe(ka, u, v) {
    var geo = gelaendeGeo(ka.t, skin), N = NV, i = Math.round(clamp(u, 0, 1) * N), j = Math.round(clamp(v, 0, 1) * N);
    return geo.attributes.position.getY(j * (N + 1) + i);
  }
  function hoeheWelt(x, y, r, u, v, t) { return gelaendeHoehe({ t: t }, u, v); }
  function fugenNeu() {
    if (fugen) { brettGruppe.remove(fugen); fugen.geometry.dispose(); }
    var pts = [];
    Object.keys(kacheln).forEach(function (k) {
      var ka = kacheln[k], x0 = (ka.x - 0.5) * K, z0 = (ka.y - 0.5) * K, y = 0.32;
      pts.push(x0, y, z0, x0 + K, y, z0, x0 + K, y, z0, x0 + K, y, z0 + K, x0 + K, y, z0 + K, x0, y, z0 + K, x0, y, z0 + K, x0, y, z0);
    });
    var geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    if (!fugenMat) fugenMat = new THREE.LineBasicMaterial({ color: skin.boden.fuge, transparent: true, opacity: 0, depthWrite: false });
    fugenMat.color.set(skin.boden.fuge);
    fugen = new THREE.LineSegments(geo, fugenMat); fugen.renderOrder = 4;
    brettGruppe.add(fugen);
  }
  function leereBrett() {
    Object.keys(kacheln).forEach(function (k) { var ka = kacheln[k]; brettGruppe.remove(ka.mesh); ka.mesh.geometry.dispose(); if (ka.wz) brettGruppe.remove(ka.wz); });
    kacheln = {};
    Object.keys(inst).forEach(function (a) { inst[a].leeren(); });
    Object.keys(figuren).forEach(function (k) { figurGruppe.remove(figuren[k].gruppe); });
    figuren = {};
    boote.forEach(function (b) { brettGruppe.remove(b.obj); }); boote = []; belebtSig = "";
    gebieteSig = ""; gezeigtWertung = -1; gezeigtEnde = false;
    fugenNeu();
  }

  // ======================================================================
  // Figuren (Meeples der Site, stehend; Farbe über Sockel-Ring)
  // ======================================================================
  function Figur(fig, farbe, bot) {
    var gr = new THREE.Group();
    var ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.035, 22), new THREE.MeshStandardMaterial({ color: farbe, emissive: farbe, emissiveIntensity: 0.35, roughness: 0.5 }));
    ring.position.y = 0.017; ring.castShadow = true;
    var halter = new THREE.Group(); halter.position.y = 0.035;
    gr.add(ring, halter);
    var obj = { gruppe: gr, ring: ring, halter: halter, fig: null, farbe: farbe, bot: bot, oben: FIG_H };
    var ersatz = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.3, 4, 10), new THREE.MeshStandardMaterial({ color: farbe }));
    ersatz.position.y = 0.27; halter.add(ersatz);
    T.stehend(fig || "pirat").then(function (m) {
      halter.remove(ersatz);
      m.scale.multiplyScalar(FIG_H / 0.85);
      m.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
      halter.add(m); obj.fig = m;
      var box = new THREE.Box3().setFromObject(m);
      obj.oben = box.max.y - gr.position.y;
      var acc = skin && skin.figur && skin.figur.accessoire && view && view.accessoires !== false ? skin.figur.accessoire({ THREE: THREE }) : null;
      var kopf = new THREE.Group(); kopf.position.y = FIG_H * 0.97; halter.add(kopf);
      if (acc) { acc.scale.setScalar(0.9); kopf.add(acc); }
      if (bot) {
        var ant = new THREE.Group();
        var stab = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), new THREE.MeshStandardMaterial({ color: "#666" }));
        stab.position.y = 0.08;
        var kugel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshStandardMaterial({ color: "#ff3b30", emissive: "#ff3b30", emissiveIntensity: 0.8 }));
        kugel.position.y = 0.17; ant.add(stab, kugel); ant.position.set(0.06, acc ? 0.06 : 0, 0);
        kopf.add(ant); obj.antenne = kugel;
      }
    }).catch(function () {});
    return obj;
  }
  function haltung(f, art) {
    var H = (skin.figur && skin.figur.haltung) || {};
    var h = H[art] || "stehen";
    f.halter.rotation.set(0, 0, 0); f.halter.position.set(0, 0.035, 0);
    if (f.fahrzeug) { f.gruppe.remove(f.fahrzeug); f.fahrzeug = null; }
    if (f.requisit) { f.gruppe.remove(f.requisit); f.requisit = null; }
    if (h === "liegen") { f.halter.rotation.x = -PI / 2; f.halter.position.set(0, 0.11, 0.24); }
    // Erkennungszeichen je Gebietsart (z. B. Schwimmring in der Lagune) — die Figur steht dabei
    var RQ = skin.figur && skin.figur.requisit && skin.figur.requisit[art];
    if (RQ) { try { f.requisit = RQ({ THREE: THREE }, f.farbe); if (f.requisit) f.gruppe.add(f.requisit); } catch (e) { f.requisit = null; } }
    var fz = skin.belebung && skin.belebung.fahrzeug;
    if (h === "fahrzeug" && fz) {
      vorlageVon(fz).then(function (b) {
        var F = skin.figur || {};
        var bt = b.clone(); bt.scale.multiplyScalar(F.fahrzeugSkala || 0.28); bt.rotation.y = F.fahrzeugDreh != null ? F.fahrzeugDreh : PI / 2; bt.position.y = F.fahrzeugY != null ? F.fahrzeugY : -0.05;
        bt.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
        f.fahrzeug = bt; f.gruppe.add(bt); f.halter.position.y = 0.06;
      }).catch(function () {});
    }
  }
  function figurPos(k, s) {
    var pl = view.st.brett[k] || (kacheln[k] && { t: kacheln[k].t, r: kacheln[k].r });
    var Kt = karte(pl.t), an = Kt.anker[s], p = L.xy(k), art = Kt.typ.gebiete[s].a;
    var y = art === "W" || art === "L" ? (skin.welt.wasser ? skin.welt.wasser.hoehe : 0) : gelaendeHoehe({ t: pl.t }, an.x, an.y);
    return lokalNachWelt(p.x, p.y, pl.r, an.x, an.y, y);
  }
  function setzeFigur(k, m, springen) {
    var st = view.st, sp = st.spieler[m.sp];
    var f = Figur(sp && sp.fig, farbeVon(m.sp), sp && sp.bot);
    f.key = k; f.s = m.s; f.sp = m.sp;
    var Kt = karte(st.brett[k].t), art = Kt.typ.gebiete[m.s].a;
    haltung(f, art);
    var ziel = figurPos(k, m.s);
    f.gruppe.rotation.y = PI + (Math.random() - 0.5) * 0.8;
    figurGruppe.add(f.gruppe);
    figuren[k] = f;
    if (springen) {
      var start = ziel.clone().add(new THREE.Vector3(0, 3.2, 0)).add(camera.position.clone().sub(ziel).setY(0).setLength(2.2));
      f.gruppe.position.copy(start);
      tween(0.7, function (q) {
        var e = ease(q);
        f.gruppe.position.lerpVectors(start, ziel, e);
        f.gruppe.position.y += Math.sin(q * PI) * 1.2;
        var sq = q > 0.85 ? 1 - Math.sin((q - 0.85) / 0.15 * PI) * 0.18 : 1;
        f.gruppe.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      }, 0, function () { f.gruppe.position.copy(ziel); f.gruppe.scale.set(1, 1, 1); staub(ziel, farbeVon(m.sp), 10); });
      klang("figur", { volume: 0.7 });
    } else f.gruppe.position.copy(ziel);
  }
  function figurZurueck(f) {
    delete figuren[f.key];
    var start = f.gruppe.position.clone();
    var ziel = camera.position.clone().add(new THREE.Vector3(0, 2.5, 0).applyQuaternion(camera.quaternion)).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(3));
    tween(1.1, function (q) {
      var e = ease(q);
      f.gruppe.position.lerpVectors(start, ziel, e); f.gruppe.position.y += Math.sin(q * PI) * 1.4;
      f.gruppe.rotation.y += 0.25;
      f.gruppe.scale.setScalar(Math.max(0.01, 1 - e * 0.85));
    }, 0.35, function () { figurGruppe.remove(f.gruppe); });
  }

  // ======================================================================
  // Effekte: Funken, Punkte, Aufleuchten, Gebietsansicht
  // ======================================================================
  var funken = [], funkenGeo = new THREE.SphereGeometry(0.03, 6, 4);
  function staub(pos, farbe, n) {
    var mat = new THREE.MeshBasicMaterial({ color: farbe, transparent: true });
    for (var i = 0; i < n; i++) {
      var m = new THREE.Mesh(funkenGeo, mat); m.position.copy(pos);
      var a = Math.random() * PI * 2, k = 0.8 + Math.random() * 1.6;
      funken.push({ m: m, v: new THREE.Vector3(Math.cos(a) * k, 1.2 + Math.random() * 1.8, Math.sin(a) * k), t: 0, d: 0.7 + Math.random() * 0.4 });
      effektGruppe.add(m);
    }
  }
  function funkenTick(dt) {
    for (var i = funken.length - 1; i >= 0; i--) {
      var f = funken[i]; f.t += dt;
      f.v.y -= 4 * dt; f.m.position.addScaledVector(f.v, dt);
      f.m.material.opacity = 1 - f.t / f.d;
      if (f.t >= f.d) { effektGruppe.remove(f.m); funken.splice(i, 1); }
    }
  }
  function textSprite(text, farbe, groesse) {
    var cv = document.createElement("canvas"); cv.width = 256; cv.height = 128;
    var c = cv.getContext("2d");
    c.font = "900 84px system-ui,sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.lineWidth = 12; c.strokeStyle = "rgba(10,30,45,.85)"; c.strokeText(text, 128, 66);
    c.fillStyle = farbe; c.fillText(text, 128, 66);
    var t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false }));
    sp.scale.set(groesse * 2, groesse, 1); sp.renderOrder = 10;
    return sp;
  }
  function punkteSchweben(pos, text, farbe, verz) {
    var sp = textSprite(text, farbe, 0.75); sp.position.copy(pos); sp.material.opacity = 0;
    effektGruppe.add(sp);
    tween(1.9, function (q) {
      sp.position.y = pos.y + 0.4 + ease(q) * 1.6;
      sp.material.opacity = q < 0.15 ? q / 0.15 : q > 0.75 ? (1 - q) / 0.25 : 1;
      var s = 0.75 * (1 + Math.sin(Math.min(1, q * 4) * PI) * 0.35); sp.scale.set(s * 2, s, 1);
    }, verz || 0, function () { effektGruppe.remove(sp); sp.material.map.dispose(); });
  }
  // Vertex-Farben eines Plättchens neu: Grundfarbe, Gebietsansicht, Aufleuchten
  var leuchten = {};   // key → { s: {seg: stärke}, farbe }
  function faerbe(ka) {
    var geo = ka.mesh.geometry, col = geo.attributes.color, f0 = geo.userData.farbe0, segV = geo.userData.seg;
    var ga = gebieteAn && gebietsFarben[ka.key], le = leuchten[ka.key], c = new THREE.Color(), z = new THREE.Color();
    for (var i = 0; i < segV.length; i++) {
      c.setRGB(f0[i * 3], f0[i * 3 + 1], f0[i * 3 + 2]);
      var s = segV[i];
      if (s >= 0 && ga && ga[s]) { z.set(ga[s]); c.lerp(z, 0.7); }
      else if (gebieteAn && s >= 0) c.multiplyScalar(0.55);
      if (s >= 0 && le && le.s[s]) { z.set(le.farbe); c.lerp(z, le.s[s]); }
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }
  function aufleuchten(segs, farbe, dauer) {
    var betroffen = {};
    segs.forEach(function (ks) {
      var k = ks[0]; if (!kacheln[k]) return;
      var le = leuchten[k] || (leuchten[k] = { s: {}, farbe: farbe });
      le.farbe = farbe; le.s[ks[1]] = 0; betroffen[k] = 1;
    });
    tween(dauer || 1.6, function (q) {
      var w = Math.sin(q * PI) * 0.75;
      Object.keys(betroffen).forEach(function (k) {
        var le = leuchten[k]; if (!le) return;
        segs.forEach(function (ks) { if (ks[0] === k) le.s[ks[1]] = w; });
        faerbe(kacheln[k]);
      });
    }, 0, function () { Object.keys(betroffen).forEach(function (k) { delete leuchten[k]; if (kacheln[k]) faerbe(kacheln[k]); }); });
  }
  var gebietsFarben = {};
  function gebieteAktualisieren() {
    var st = view && view.st;
    gebietsFarben = {};
    if (st && gebieteAn) {
      var A = L.analysiere(st.brett);
      Object.keys(A.gruppen).forEach(function (w) {
        var gr = A.gruppen[w], m = L.mehrheit(gr);
        if (!m.length) return;
        gr.segs.forEach(function (ks) { (gebietsFarben[ks[0]] = gebietsFarben[ks[0]] || {})[ks[1]] = farbeVon(m[0]); });
      });
    }
    Object.keys(kacheln).forEach(function (k) { faerbe(kacheln[k]); });
    Object.keys(inst).forEach(function (a) { inst[a].gruppe.visible = !gebieteAn; });
    // Wasser fast klar, damit die Farben der Lagunen und Routen gut zu sehen sind
    if (welt && welt.wasser) welt.wasser.material.opacity = gebieteAn ? 0.12 : skin.welt.wasser.deckkraft;
  }
  function mittelpunkt(segs) {
    var v = new THREE.Vector3(), n = 0;
    segs.forEach(function (ks) { if (!view.st.brett[ks[0]]) return; v.add(figurPos(ks[0], ks[1])); n++; });
    return n ? v.multiplyScalar(1 / n) : v;
  }
  function zeigeWertung(ev, verz, ende) {
    var pos = mittelpunkt(ev.segs).add(new THREE.Vector3(0, 0.5, 0));
    var farbe = ev.sieger.length ? farbeVon(ev.sieger[0]) : "#ffffff";
    setTimeout(function () {
      aufleuchten(ev.segs, ev.sieger.length ? farbe : "#fff6c0", 1.8);
      if (ev.punkte > 0 && ev.sieger.length) {
        ev.sieger.forEach(function (sp, i) { punkteSchweben(pos.clone().add(new THREE.Vector3(i * 0.5, 0, 0)), "+" + ev.punkte, farbeVon(sp), i * 0.15); });
        klang("wertung", { volume: 0.8 });
        staub(pos, farbe, 22);
      }
      ev.meeples.forEach(function (m) { var f = figuren[m.key]; if (f && f.s === m.s && !ende) figurZurueck(f); });
    }, (verz || 0) * 1000);
  }

  // Belebung fertiger Gebiete: Leuchtturm an, Laternen in Dörfern, Boote auf Routen
  function belebung() {
    var st = view && view.st; if (!st) return;
    var A = L.analysiere(st.brett), fertigeS = {}, fertigeW = [], sig = [];
    Object.keys(A.gruppen).forEach(function (w) {
      var gr = A.gruppen[w]; if (!L.fertig(gr)) return;
      sig.push(w + ":" + gr.nK);
      gr.segs.forEach(function (ks) {
        if (gr.art === "S") fertigeS[ks[0] + "#" + ks[1]] = 1;
        if (gr.art === "W") fertigeW.push(ks);
        if (gr.art === "M" && kacheln[ks[0]] && kacheln[ks[0]].wz) kacheln[ks[0]].wz.belebe(true);
      });
    });
    var s = sig.sort().join(",");
    if (s === belebtSig) return;
    belebtSig = s;
    // Laternen
    // Lichter an den Häusern fertiger Siedlungen (belebung.licht = Baustein, belebung.haus = Deko-Art)
    var BL = skin.belebung || {}, lichtI = BL.licht && inst[BL.licht], hausArt = BL.haus || "huette";
    if (lichtI) {
      lichtI.leeren();
      Object.keys(kacheln).forEach(function (k) {
        kacheln[k].deko.forEach(function (d) {
          if (d.art !== hausArt || !fertigeS[k + "#" + d.seg]) return;
          lichtI.neu(d.m);
        });
      });
    }
    // Boote: eins je Weg-Stück eines fertigen Weges (höchstens 40)
    var vorhanden = {};
    boote.forEach(function (b) { vorhanden[b.id] = b; });
    var neu = [];
    fertigeW.slice(0, 40).forEach(function (ks) {
      var id = ks[0] + "#" + ks[1];
      if (vorhanden[id]) { neu.push(vorhanden[id]); delete vorhanden[id]; return; }
      var fzName = skin.belebung && skin.belebung.fahrzeug;
      var ka = kacheln[ks[0]]; if (!ka || !fzName) return;
      var b = { id: id, ka: ka, pfad: karte(ka.t).pfade[ks[1]], obj: new THREE.Group(), p: Math.random(), richtung: 1 };
      vorlageVon(fzName).then(function (m) { var c = m.clone(); c.scale.multiplyScalar(skin.belebung.fahrzeugSkala || 0.3); if (skin.belebung.fahrzeugDreh) c.rotation.y = skin.belebung.fahrzeugDreh; b.obj.add(c); }).catch(function () {});
      brettGruppe.add(b.obj); neu.push(b);
    });
    Object.keys(vorhanden).forEach(function (id) { brettGruppe.remove(vorhanden[id].obj); });
    boote = neu;
  }
  function booteTick(dt) {
    var wh = skin.welt.wasser ? skin.welt.wasser.hoehe : 0;
    boote.forEach(function (b) {
      if (!b.pfad) return;
      b.p += dt * 0.12 * b.richtung;
      if (b.p > 1) { b.p = 1; b.richtung = -1; } if (b.p < 0) { b.p = 0; b.richtung = 1; }
      var n = b.pfad.length - 1, f = b.p * n, i = Math.min(n - 1, Math.floor(f)), k = f - i;
      var a = b.pfad[i], c = b.pfad[i + 1];
      var pa = lokalNachWelt(b.ka.x, b.ka.y, b.ka.r, lerp(a.x, c.x, k), lerp(a.y, c.y, k), wh);
      var pb = lokalNachWelt(b.ka.x, b.ka.y, b.ka.r, c.x, c.y, wh), pc = lokalNachWelt(b.ka.x, b.ka.y, b.ka.r, a.x, a.y, wh);
      b.obj.position.copy(pa); b.obj.position.y += Math.sin(zeit * 2 + b.p * 9) * 0.015 - 0.03;
      var dir = pb.sub(pc).multiplyScalar(b.richtung);
      b.obj.rotation.y = Math.atan2(dir.x, dir.z);
    });
  }

  // ======================================================================
  // Vorschau (gezogenes Plättchen), Kandidatenfelder, Figur-Optionen
  // ======================================================================
  var kandMesh = null, kandFarbe = new THREE.Color(), fremdSig = "", vorNah = null;
  function zeigeVorschau(st) {
    var z = st && st.phase === "spiel" && st.teil === "legen" && st.ziehung ? st.ziehung : null;
    if (!z) {
      if (vorschau) { var alt = vorschau; vorschau = null; vorschauTyp = ""; tween(0.25, function (q) { alt.scale.setScalar(Math.max(0.01, 1 - q)); }, 0, function () { scene.remove(alt); }); }
      return;
    }
    if (vorschauTyp !== z.t + ":" + z.nr) {
      if (vorschau) scene.remove(vorschau);
      vorschauTyp = z.t + ":" + z.nr;
      var geo = gelaendeGeo(z.t, skin).clone();
      vorschau = new THREE.Group();
      var mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: "#000000" });
      var mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true;
      vorschau.add(mesh);
      vorschau.userData = { mesh: mesh, mat: mat, rot: 0, r: 0 };
      var Kt = karte(z.t);
      Kt.typ.gebiete.forEach(function (gb) { if (gb.a === "M" && skin.wahrzeichen) { var wz = skin.wahrzeichen({ THREE: THREE }); wz.position.set(0, 0, 0); mesh.add(wz); } });
      // Rahmen
      var rahmen = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(K, 0.02, K)), new THREE.LineBasicMaterial({ color: "#ffffff" }));
      rahmen.position.y = 0.32; vorschau.add(rahmen); vorschau.userData.rahmen = rahmen;
      vorschau.scale.setScalar(0.01);
      var lz = st.letzte || { x: 0, y: 0 };
      vorschau.position.copy(view && view.ich === st.am ? schwebePunkt() : new THREE.Vector3(lz.x * K, 1.7, lz.y * K));
      scene.add(vorschau);
      vorschau.userData.wachsend = true;
      tween(0.4, function (q) { vorschau && vorschau.scale.setScalar(Math.max(0.01, ease(q) * 0.42)); }, 0, function () { if (vorschau) { vorschau.userData.wachsend = false; vorschau.userData.skala = 0.42; } });
    }
  }
  // Schwebend oben in der Bildmitte, vor der Kamera — unabhängig vom Zoom gleich groß
  function schwebePunkt() {
    var vor = camera.getWorldDirection(new THREE.Vector3()), oben = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    var hoch = canvas.clientHeight > canvas.clientWidth;
    return camera.position.clone().addScaledVector(vor, 6).addScaledVector(oben, hoch ? 1.55 : 1.05);
  }
  function vorschauTick(dt) {
    if (!vorschau || !view || !view.st) return;
    var st = view.st, U = vorschau.userData, ziel;
    var meinZug = view.ich === st.am;
    // Fremder Zug: das Plättchen hängt NICHT an der eigenen Kamera, sondern schwebt in der Welt —
    // über dem Feld, das der Spieler am Zug gerade gewählt hat (st.zeige), sonst über seinem letzten Plättchen.
    var fz = !meinZug && st.zeige && st.ziehung && st.zeige.nr === st.ziehung.nr ? st.zeige : null;
    var a = meinZug ? view.auswahl : fz, r = a ? a.r : (U.r || 0);
    var gueltig = a && meinZug ? L.passt(st.brett, st.ziehung.t, a.x, a.y, a.r) : true;
    var amFeld = !!a;
    if (a) ziel = new THREE.Vector3(a.x * K, (meinZug ? 0.55 : 0.8) + Math.sin(zeit * 2.4) * 0.05, a.y * K);
    else if (!meinZug) { var lz = st.letzte || { x: 0, y: 0 }; ziel = new THREE.Vector3(lz.x * K, 1.7 + Math.sin(zeit * 1.6) * 0.1, lz.y * K); }
    else ziel = schwebePunkt().add(new THREE.Vector3(0, Math.sin(zeit * 1.6) * 0.08, 0));
    vorschau.position.lerp(ziel, 1 - Math.pow(a && meinZug ? 0.00002 : 0.004, dt));
    var sollSkala = amFeld ? 1 : meinZug ? 0.42 : 0.6;
    U.skala = (U.skala == null ? sollSkala : U.skala) + (sollSkala - (U.skala == null ? sollSkala : U.skala)) * (1 - Math.pow(0.004, dt));
    if (!U.wachsend) vorschau.scale.setScalar(U.skala);
    U.mesh.castShadow = amFeld;
    U.r = r;
    var sollW = -r * PI / 2;
    while (sollW - U.rot > PI) sollW -= 2 * PI; while (sollW - U.rot < -PI) sollW += 2 * PI;
    U.rot += (sollW - U.rot) * (1 - Math.pow(0.0005, dt));
    U.mesh.rotation.y = U.rot;
    U.mat.emissive.set(a && !gueltig ? "#ff1a1a" : "#000000");
    U.mat.emissiveIntensity = a && !gueltig ? 0.9 + Math.sin(zeit * 8) * 0.25 : 0;
    U.mat.color.set(a && !gueltig ? "#ff9a9a" : "#ffffff");
    U.rahmen.material.color.set(!meinZug ? farbeVon(st.am) : a && !gueltig ? "#ff4d4d" : a ? "#7dffb0" : "#ffffff");
    // schwebend (Norden des Plättchens = Norden der Welt), leicht wiegend
    if (!a) { vorschau.rotation.set(0.35 + Math.sin(zeit * 0.9) * 0.05, 0, Math.sin(zeit * 0.7) * 0.06); }
    else { vorschau.rotation.x *= 0.8; vorschau.rotation.z *= 0.8; vorschau.rotation.y *= 0.85; }
  }
  function zeigeKandidaten(st) {
    var aktiv = st && st.phase === "spiel" && st.teil === "legen" && st.ziehung && view.ich === st.am;
    var sig = aktiv ? st.ziehung.nr + ":" + Object.keys(st.brett).length + ":" + (view.auswahl ? view.auswahl.x + "," + view.auswahl.y + "," + view.auswahl.r : "") : "";
    if (sig === kandSig) return;
    kandSig = sig;
    if (kandMesh) { markGruppe.remove(kandMesh); kandMesh = null; }
    kandidaten = null;
    if (!aktiv) return;
    var moegl = L.moeglichkeiten(st.brett, st.ziehung.t), felder = {};
    moegl.forEach(function (m) { (felder[m.x + "," + m.y] = felder[m.x + "," + m.y] || []).push(m.r); });
    kandidaten = felder;
    var keys = Object.keys(felder);
    var geo = new THREE.PlaneGeometry(K * 0.9, K * 0.9); geo.rotateX(-PI / 2);
    var mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false });
    kandMesh = new THREE.InstancedMesh(geo, mat, Math.max(1, keys.length));
    kandMesh.renderOrder = 6;
    var a = view.auswahl, m4 = new THREE.Matrix4();
    keys.forEach(function (k, i) {
      var p = L.xy(k), hier = a && a.x === p.x && a.y === p.y;
      m4.makeTranslation(p.x * K, 0.06, p.y * K);
      kandMesh.setMatrixAt(i, m4);
      var passtJetzt = !a || felder[k].indexOf(a.r) >= 0;
      kandFarbe.set(hier ? "#7dffb0" : passtJetzt ? "#ffffff" : "#cfe8ff");
      kandMesh.setColorAt(i, kandFarbe);
    });
    kandMesh.count = keys.length;
    markGruppe.add(kandMesh);
  }
  var optObjekte = [];
  function zeigeOptionen(st) {
    var aktiv = st && st.phase === "spiel" && st.teil === "figur" && view.ich === st.am;
    var sig = aktiv ? st.zugNr + ":" + (view.figurWahl == null ? "-" : view.figurWahl) : "";
    if (sig === optSig) return;
    optSig = sig;
    optObjekte.forEach(function (o) { markGruppe.remove(o.gruppe); }); optObjekte = [];
    if (optKey && leuchten[optKey] && leuchten[optKey].option) { delete leuchten[optKey]; if (kacheln[optKey]) faerbe(kacheln[optKey]); }
    optKey = null;
    if (geist) { figurGruppe.remove(geist.gruppe); geist = null; }
    optionen = [];
    if (!aktiv) return;
    optionen = L.figurOptionen(st);
    var k = L.key(st.letzte.x, st.letzte.y);
    optionen.forEach(function (s) {
      var pos = figurPos(k, s), gr = new THREE.Group(), gewaehlt = view.figurWahl === s;
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 28), new THREE.MeshBasicMaterial({ color: gewaehlt ? "#7dffb0" : "#ffffff", transparent: true, opacity: 0.95, depthTest: false }));
      ring.rotation.x = -PI / 2; ring.renderOrder = 8;
      var saeule = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.4, 20, 1, true), new THREE.MeshBasicMaterial({ color: gewaehlt ? "#7dffb0" : "#ffffff", transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
      saeule.position.y = 0.7;
      gr.add(ring, saeule); gr.position.copy(pos).add(new THREE.Vector3(0, 0.03, 0));
      markGruppe.add(gr);
      optObjekte.push({ gruppe: gr, s: s, pos: pos, ring: ring });
    });
    // Leuchtende Gebiete des neuen Plättchens
    if (kacheln[k]) {
      leuchten[k] = { s: {}, farbe: farbeVon(st.am), option: true }; optKey = k;
      optionen.forEach(function (s) { leuchten[k].s[s] = view.figurWahl === s ? 0.55 : 0.25; });
      faerbe(kacheln[k]);
    }
    if (view.figurWahl != null && optionen.indexOf(view.figurWahl) >= 0) {
      var sp = st.spieler[st.am];
      geist = Figur(sp.fig, farbeVon(st.am), sp.bot);
      haltung(geist, karte(st.brett[k].t).typ.gebiete[view.figurWahl].a);
      geist.gruppe.position.copy(figurPos(k, view.figurWahl)); geist.gruppe.rotation.y = PI;
      figurGruppe.add(geist.gruppe);
      var start = geist.gruppe.position.clone();
      tween(0.35, function (q) { if (geist) geist.gruppe.position.y = start.y + Math.sin(q * PI) * 0.5; });
      klang("figur", { volume: 0.4, rate: 1.2 });
    }
  }
  var geist = null, optKey = null;
  function optionenTick() {
    optObjekte.forEach(function (o, i) { var s = 1 + Math.sin(zeit * 4 + i) * 0.12; o.ring.scale.set(s, s, s); });
    if (kandMesh) kandMesh.material.opacity = 0.28 + Math.sin(zeit * 3) * 0.12;
  }

  // ======================================================================
  // Lobby-Bühne: Meeples aller Spieler nebeneinander auf einem Startplättchen
  // ======================================================================
  var lobbySig = "", schilder = [];
  function zeigeLobby(liste) {
    var sig = liste ? liste.map(function (p) { return p.name + ":" + p.fig + ":" + (p.bot ? 1 : 0) + ":" + (p.bereit ? 1 : 0); }).join("|") + "|" + (view && view.accessoires) : "";
    if (sig === lobbySig) return;
    lobbySig = sig;
    lobbyFiguren.forEach(function (f) { figurGruppe.remove(f.gruppe); }); lobbyFiguren = [];
    schilder.forEach(function (s) { figurGruppe.remove(s); }); schilder = [];
    if (!liste) { if (buehne) buehne.visible = false; return; }
    baueBuehne(); buehne.visible = true;
    var B = buehne.position;
    var n = liste.length, abst = Math.min(0.62, 3.4 / Math.max(1, n));
    liste.forEach(function (p, i) {
      var f = Figur(p.fig, farbeVon(i), p.bot);
      var x = (i - (n - 1) / 2) * abst;
      f.gruppe.position.set(B.x + x, B.y + 0.22, B.z + 0.25); f.gruppe.rotation.y = 0;
      f.gruppe.scale.setScalar(0.01);
      (function (gr, d) { tween(0.5, function (q) { gr.scale.setScalar(Math.max(0.01, ease(q) * (1 + Math.sin(q * PI) * 0.2))); }, d); })(f.gruppe, i * 0.08);
      figurGruppe.add(f.gruppe); lobbyFiguren.push(f);
      var schild = namensSchild((p.bot ? "🤖 " : "") + p.name, p.bereit === false ? "⏳" : "✓", farbeVon(i));
      schild.position.set(B.x + x, B.y + 1.08, B.z + 0.25);
      figurGruppe.add(schild); schilder.push(schild);
    });
  }
  // Kleine Insel südlich der Kulisse — dort stehen die Spieler in der Lobby
  var buehne = null;
  function baueBuehne() {
    if (buehne) return;
    buehne = new THREE.Group();
    var B = skin.boden;
    var sand = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.7, 1.8, 40), new THREE.MeshStandardMaterial({ color: (skin.buehne && skin.buehne.rand) || B.S.farbe, roughness: 0.95 }));
    sand.position.y = -0.68; sand.receiveShadow = true;
    var gras = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.1, 40), new THREE.MeshStandardMaterial({ color: (skin.buehne && skin.buehne.mitte) || B.S.farbe2, roughness: 0.95 }));
    gras.position.set(0, 0.2, -0.6); gras.receiveShadow = true;
    buehne.add(sand, gras);
    var BD = (skin.buehne && skin.buehne.deko) || [{ art: "palme", x: -1.7, z: -0.9, s: 0.95 }, { art: "palme", x: 1.8, z: -0.6, s: 0.8 }, { art: "palme", x: -0.4, z: -1.6, s: 0.7 }];
    var bu = buehne;
    BD.forEach(function (p) {
      vorlageVon(p.art).then(function (m) {
        var c = m.clone(); c.scale.multiplyScalar(p.s); c.position.set(p.x, 0.2, p.z); c.rotation.y = p.dreh || 0;
        c.traverse(function (o) { if (o.isMesh) o.castShadow = true; }); bu.add(c);
      }).catch(function () {});
    });
    var b = weltGrenzen();
    buehne.position.set(0, 0, b.max.z + K * 2.6);
    scene.add(buehne);
  }
  function namensSchild(name, zusatz, farbe) {
    var cv = document.createElement("canvas"); cv.width = 320; cv.height = 96;
    var c = cv.getContext("2d");
    T.roundRect(c, 6, 10, 308, 76, 30); c.fillStyle = "rgba(10,32,48,.82)"; c.fill();
    c.lineWidth = 6; c.strokeStyle = farbe; c.stroke();
    c.fillStyle = "#ffffff"; c.font = "700 34px system-ui,sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    var t = name.length > 13 ? name.slice(0, 12) + "…" : name;
    c.fillText(t + "  " + zusatz, 160, 50);
    var tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(0.62, 0.186, 1); sp.renderOrder = 9;
    return sp;
  }

  // ======================================================================
  // Kamera: drehen, zoomen, verschieben; folgt dem letzten Plättchen
  // ======================================================================
  var ziel = { t: new THREE.Vector3(), dist: 12, az: 0.6, el: 0.85 };
  var kam = { t: new THREE.Vector3(), dist: 12, az: 0.6, el: 0.85 };
  var letzteEingabe = -99, kulisse = true, versatz = { x: 0, y: 0 };
  function fokus(p, dist) {
    ziel.t.copy(p); if (dist) ziel.dist = dist;
  }
  function weltGrenzen() {
    var b = new THREE.Box3();
    Object.keys(kacheln).forEach(function (k) { var ka = kacheln[k]; b.expandByPoint(new THREE.Vector3(ka.x * K, 0, ka.y * K)); });
    if (b.isEmpty()) b.expandByPoint(new THREE.Vector3());
    return b;
  }
  function zentriere() {
    var b = weltGrenzen(), m = b.getCenter(new THREE.Vector3()), gr = b.getSize(new THREE.Vector3());
    var hoch = canvas && canvas.clientHeight > canvas.clientWidth;
    fokus(m, clamp(Math.max(gr.x, gr.z) * (hoch ? 1.35 : 0.95) + 7, 8, 70));
    ziel.el = Math.max(ziel.el, 0.85);
  }
  function kameraTick(dt) {
    var a = 1 - Math.pow(0.003, dt);
    if (kulisse) ziel.az += dt * 0.05;
    ziel.el = clamp(ziel.el, 0.25, 1.48);
    ziel.dist = clamp(ziel.dist, 3, 90);
    if (view && view.modus === "spiel") {
      var b = weltGrenzen().expandByScalar(K * 2);
      ziel.t.x = clamp(ziel.t.x, b.min.x, b.max.x); ziel.t.z = clamp(ziel.t.z, b.min.z, b.max.z);
    }
    kam.t.lerp(ziel.t, a); kam.dist = lerp(kam.dist, ziel.dist, a);
    kam.az = lerp(kam.az, ziel.az, a); kam.el = lerp(kam.el, ziel.el, a);
    // weit weg: von oben wie ein Mosaik
    mosaik = clamp((kam.dist - 22) / 18, 0, 1);
    var el = lerp(kam.el, 1.45, mosaik);
    var h = kam.dist * Math.cos(el);
    camera.position.set(kam.t.x + h * Math.sin(kam.az), kam.t.y + kam.dist * Math.sin(el), kam.t.z + h * Math.cos(kam.az));
    camera.lookAt(kam.t);
    camera.far = Math.max(150, kam.dist * 4);
    if (scene.fog) { scene.fog.near = (skin.welt.nebel.nah) + kam.dist * 0.8; scene.fog.far = skin.welt.nebel.fern + kam.dist * 1.6; }
    // Schatten folgt dem Blick
    if (sonne) {
      var d = skin.welt.sonne.richtung;
      sonne.position.set(kam.t.x + d[0] * 20, d[1] * 20, kam.t.z + d[2] * 20); sonne.target.position.copy(kam.t);
      var sz = clamp(kam.dist * 0.75, 8, 30); var sc = sonne.shadow.camera;
      if (Math.abs(sc.right - sz) > 0.5) { sc.left = -sz; sc.right = sz; sc.top = sz; sc.bottom = -sz; sc.updateProjectionMatrix(); }
    }
    // Mosaik-Ansicht: Deko aus, Fugen an
    var dekoSicht = mosaik < 0.6 && !gebieteAn;
    Object.keys(inst).forEach(function (k) { inst[k].gruppe.visible = dekoSicht; });
    if (fugenMat) fugenMat.opacity = Math.max(mosaik * 0.85, gebieteAn ? 0.6 : 0);
    // Blickpunkt verschieben (Lobby: Figuren neben/über dem Menü)
    var w = canvas.clientWidth, hh = canvas.clientHeight;
    if (versatz.x || versatz.y) camera.setViewOffset(w, hh, -versatz.x * w, -versatz.y * hh, w, hh); else camera.clearViewOffset();
  }
  function kameraEingabe() {
    var zeiger = {}, start = null, zweiAlt = null;
    function anzahl() { return Object.keys(zeiger).length; }
    function mitte() { var ks = Object.keys(zeiger), x = 0, y = 0; ks.forEach(function (k) { x += zeiger[k].x; y += zeiger[k].y; }); return { x: x / ks.length, y: y / ks.length }; }
    function abstand() { var ks = Object.keys(zeiger); var a = zeiger[ks[0]], b = zeiger[ks[1]]; return Math.hypot(a.x - b.x, a.y - b.y); }
    function winkel() { var ks = Object.keys(zeiger); var a = zeiger[ks[0]], b = zeiger[ks[1]]; return Math.atan2(b.y - a.y, b.x - a.x); }
    function schieben(dx, dy) {
      var s = ziel.dist * 0.0018;
      var vor = new THREE.Vector3(Math.sin(ziel.az), 0, Math.cos(ziel.az)), rechts = new THREE.Vector3(vor.z, 0, -vor.x);
      ziel.t.addScaledVector(rechts, -dx * s).addScaledVector(vor, -dy * s);
    }
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    // Ziehen des eigenen Plättchens: wer auf das gewählte Feld drückt, verschiebt das Plättchen statt der Ansicht
    var ziehen = false;
    canvas.addEventListener("pointerdown", function (e) {
      canvas.setPointerCapture(e.pointerId);
      zeiger[e.pointerId] = { x: e.clientX, y: e.clientY, knopf: e.button, shift: e.shiftKey };
      if (anzahl() === 1) {
        start = { x: e.clientX, y: e.clientY, t: performance.now() };
        var f = feldUnter(e.clientX, e.clientY), a = view && view.modus === "spiel" && view.auswahl;
        ziehen = !!(a && f && kandidaten && Math.abs(f.fx - a.x) < 0.62 && Math.abs(f.fy - a.y) < 0.62 && e.button === 0);
      } else { start = null; ziehen = false; zweiAlt = { d: abstand(), m: mitte(), w: winkel() }; }
    });
    canvas.addEventListener("pointermove", function (e) {
      var z = zeiger[e.pointerId]; if (!z) return;
      var dx = e.clientX - z.x, dy = e.clientY - z.y;
      z.x = e.clientX; z.y = e.clientY;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < (e.pointerType === "touch" ? 14 : 8)) return;
      letzteEingabe = zeit; kulisse = false;
      if (ziehen && anzahl() === 1) {
        start = null;
        var f = feldUnter(e.clientX, e.clientY);
        if (f && kandidaten[f.x + "," + f.y] && view.auswahl && (f.x !== view.auswahl.x || f.y !== view.auswahl.y) && view.onFeld) view.onFeld(f.x, f.y, kandidaten[f.x + "," + f.y], true);
        return;
      }
      if (anzahl() >= 2) {
        var d = abstand(), m = mitte(), w = winkel();
        if (zweiAlt) {
          ziel.dist *= zweiAlt.d / Math.max(1, d);
          schieben(m.x - zweiAlt.m.x, m.y - zweiAlt.m.y);
          var dw = w - zweiAlt.w; if (dw > PI) dw -= 2 * PI; if (dw < -PI) dw += 2 * PI;
          ziel.az += dw;
        }
        zweiAlt = { d: d, m: m, w: w };
        return;
      }
      // Touch: ein Finger schiebt (wie eine Karte), Maus: links dreht, rechts/Shift schiebt
      if (e.pointerType === "touch" || z.knopf === 2 || z.shift) { schieben(dx, dy); return; }
      ziel.az -= dx * 0.006;
      ziel.el += dy * 0.004;
    });
    function los(e) {
      var z = zeiger[e.pointerId];
      var tol = e.pointerType === "touch" ? 14 : 8;
      if (z && start && anzahl() === 1 && Math.hypot(e.clientX - start.x, e.clientY - start.y) < tol && performance.now() - start.t < 700) tippen(e);
      if (anzahl() <= 1) ziehen = false;
      delete zeiger[e.pointerId];
      zweiAlt = anzahl() >= 2 ? { d: abstand(), m: mitte(), w: winkel() } : null;
      if (!anzahl()) start = null;
    }
    canvas.addEventListener("pointerup", los);
    canvas.addEventListener("pointercancel", function (e) { delete zeiger[e.pointerId]; start = null; zweiAlt = null; });
    canvas.addEventListener("wheel", function (e) {
      e.preventDefault(); letzteEingabe = zeit; kulisse = false;
      ziel.dist *= Math.pow(1.0012, e.deltaY);
    }, { passive: false });
    window.addEventListener("keydown", function (e) {
      if (!view || view.modus !== "spiel" || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
      var k = e.key;
      if (k === "ArrowLeft") ziel.az += 0.12; else if (k === "ArrowRight") ziel.az -= 0.12;
      else if (k === "ArrowUp") ziel.el += 0.08; else if (k === "ArrowDown") ziel.el -= 0.08;
      else if (k === "+" || k === "=") ziel.dist *= 0.88; else if (k === "-") ziel.dist *= 1.14;
      else return;
      letzteEingabe = zeit; e.preventDefault();
    });
  }
  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ebene = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function tippen(e) {
    if (!view || view.modus !== "spiel" || !view.st) return;
    var r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    // Figur-Optionen: nächste auf dem Bildschirm (großzügig für Finger)
    if (optObjekte.length) {
      var best = null, bd = HANDY ? 60 : 44;
      optObjekte.forEach(function (o) {
        var p = o.pos.clone().add(new THREE.Vector3(0, 0.3, 0)).project(camera);
        var d = Math.hypot((p.x + 1) / 2 * r.width - mx, (1 - p.y) / 2 * r.height - my);
        if (d < bd) { bd = d; best = o; }
      });
      if (best && view.onFigur) view.onFigur(best.s);
      return;
    }
    var f = feldUnter(e.clientX, e.clientY);
    if (f && kandidaten && kandidaten[f.x + "," + f.y] && view.onFeld) view.onFeld(f.x, f.y, kandidaten[f.x + "," + f.y], false);
  }
  // Feld unter einem Bildschirmpunkt (Ebene knapp über dem Wasser)
  function feldUnter(cx, cy) {
    var r = canvas.getBoundingClientRect();
    ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    var p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ebene, p)) return null;
    return { x: Math.round(p.x / K), y: Math.round(p.z / K), fx: p.x / K, fy: p.z / K };
  }

  // ======================================================================
  // Klang
  // ======================================================================
  var musikObj = null, musikAn = false, musikUrl = "", naechsteWelle = 0, naechsteMoewe = 0;
  function klang(name, opt) {
    var S = window.BrettStudioSound, url = skin && skin.klang && skin.klang[name];
    if (S && url) try { S.play(url, opt || {}); } catch (e) {}
  }
  function musik(an) {
    musikAn = !!an;
    var S = window.BrettStudioSound, url = skin && skin.klang && skin.klang.musik;
    if (!S || !url) return;
    if (musikObj && musikUrl !== url) { musikObj.stop({ fade: 1 }); musikObj = null; }
    if (an && !musikObj) { musikUrl = url; S.load(url).then(function (m) { musikObj = m; if (musikAn) m.play({ fade: 2, volume: 0.5 }); }).catch(function () {}); }
    else if (an && musikObj) musikObj.play({ fade: 2, volume: 0.5 });
    else if (!an && musikObj) musikObj.stop({ fade: 1.5 });
  }
  function atmosphaere() {
    if (!musikAn) return;
    if (zeit > naechsteWelle) { naechsteWelle = zeit + 6 + Math.random() * 6; klang("welle", { volume: 0.35 }); }
    if (zeit > naechsteMoewe) { naechsteMoewe = zeit + 14 + Math.random() * 20; klang("moewe", { volume: 0.3, rate: 0.9 + Math.random() * 0.3 }); }
  }

  // ======================================================================
  // Synchronisieren
  // ======================================================================
  var kulisseSt = null;
  function kulissenBrett() {
    if (kulisseSt) return kulisseSt;
    var zuf = zufallFuer("tessera-kulisse");
    var st = L.neuesSpiel([{ id: "a" }, { id: "b" }], { start: 0 }, zuf);
    for (var i = 0; i < 16 && st.teil !== "fertig"; i++) {
      var z = L.botZug(st, 1, zuf), id = st.spieler[st.am].id;
      L.lege(st, id, z.x, z.y, z.r, zuf); if (st.teil === "figur") L.setze(st, id, -1, zuf);
    }
    for (var k in st.brett) st.brett[k].m = null;
    return (kulisseSt = st);
  }
  function brettAbgleich(st, animieren) {
    var sig = Object.keys(st.brett).length;
    // Neue Partie (weniger Plättchen als gezeigt) → alles neu
    var gezeigt = Object.keys(kacheln);
    if (gezeigt.some(function (k) { return !st.brett[k] || st.brett[k].t !== kacheln[k].t || st.brett[k].r !== kacheln[k].r; })) { leereBrett(); animieren = false; }
    var neu = Object.keys(st.brett).filter(function (k) { return !kacheln[k]; }).sort(function (a, b) { return st.brett[a].n - st.brett[b].n; });
    neu.forEach(function (k) {
      baueKachel(k, st.brett[k], animieren);
      if (animieren && zeit - letzteEingabe > 3) { var p = L.xy(k); fokus(new THREE.Vector3(p.x * K, 0, p.y * K)); }
    });
    return sig;
  }
  function figurenAbgleich(st, animieren) {
    var neueWertung = st.wertungNr !== gezeigtWertung && gezeigtWertung >= 0 && animieren;
    var zurueck = {};
    if (neueWertung) (st.wertungen || []).forEach(function (ev) { ev.meeples.forEach(function (m) { zurueck[m.key + "#" + m.s] = m; }); });
    // Figur dieses Zuges, die gleich gewertet wird: erst hinspringen lassen
    Object.keys(zurueck).forEach(function (id) {
      var m = zurueck[id];
      if (!figuren[m.key] && animieren) setzeFigur(m.key, { s: m.s, sp: m.sp }, true);
    });
    Object.keys(st.brett).forEach(function (k) {
      var m = st.brett[k].m, f = figuren[k];
      if (f && (!m || m.s !== f.s || m.sp !== f.sp) && !zurueck[k + "#" + f.s]) { figurGruppe.remove(f.gruppe); delete figuren[k]; f = null; }
      if (m && !f) setzeFigur(k, m, animieren);
    });
    Object.keys(figuren).forEach(function (k) { if (!st.brett[k]) { figurGruppe.remove(figuren[k].gruppe); delete figuren[k]; } });
    if (neueWertung) (st.wertungen || []).forEach(function (ev, i) { zeigeWertung(ev, 0.75 + i * 0.5); });
    gezeigtWertung = st.wertungNr;
    // Endwertung zeigt game.js Schritt für Schritt (endeSchritt), damit Rechnung + Punktestand mitlaufen
    if (st.teil === "fertig" && st.endwertung && !gezeigtEnde) gezeigtEnde = true;
  }
  function sync(v) {
    if (!scene) return;
    var vorher = view;
    view = v;
    var gewSkin = v.skin && SKINS[v.skin] ? v.skin : "insel";
    if (gewSkin !== skinId) { leereBrett(); baueWelt(gewSkin); spielSig = ""; ersteSync = true; lobbySig = ""; }
    if (v.modus !== "spiel") {
      var kb = kulissenBrett();
      if (spielSig !== "kulisse") { leereBrett(); spielSig = "kulisse"; view = Object.assign({}, v, { st: kb }); brettAbgleich(kb, false); view = v; }
      zeigeVorschau(null); zeigeKandidaten(null); zeigeOptionen(null);
      if (v.modus === "lobby") {
        kulisse = false;
        zeigeLobby(v.lobby || []);
        var hoch = canvas.clientHeight > canvas.clientWidth;
        if (zeit - letzteEingabe > 3) {
          fokus(buehne.position.clone().add(new THREE.Vector3(0, 0.62, 0.25)), hoch ? 5.4 : 4.6); ziel.el = 0.3;
          ziel.az = 0;
        }
        versatz = hoch ? { x: 0, y: -0.3 } : { x: 0.2, y: 0 };
      } else {
        zeigeLobby(null); kulisse = true; versatz = { x: 0, y: 0 };
        if (zeit - letzteEingabe > 3) { fokus(new THREE.Vector3(0, 0, 0), 13); ziel.el = 0.75; }
      }
      ersteSync = true; gebieteSig = "";
      return;
    }
    // Spiel
    zeigeLobby(null); kulisse = false; versatz = { x: 0, y: 0 };
    var st = v.st;
    if (spielSig === "kulisse") { leereBrett(); spielSig = ""; }
    var animieren = !ersteSync;
    brettAbgleich(st, animieren);
    figurenAbgleich(st, animieren);
    if (ersteSync) { ersteSync = false; zentriere(); kam.t.copy(ziel.t); kam.dist = ziel.dist; }
    spielSig = "spiel";
    zeigeVorschau(st); zeigeKandidaten(st); zeigeOptionen(st);
    var fz = st.teil === "legen" && view.ich !== st.am && st.zeige && st.ziehung && st.zeige.nr === st.ziehung.nr ? st.zeige : null;
    var fzSig = fz ? fz.nr + ":" + fz.x + "," + fz.y : "";
    if (fzSig !== fremdSig) { fremdSig = fzSig; if (fz && animieren && zeit - letzteEingabe > 3) fokus(new THREE.Vector3(fz.x * K, 0, fz.y * K)); }
    var gs = (gebieteAn ? 1 : 0) + ":" + Object.keys(st.brett).map(function (k) { var m = st.brett[k].m; return m ? k + m.s + m.sp : ""; }).join("");
    if (gs !== gebieteSig) { gebieteSig = gs; gebieteAktualisieren(); }
    belebung();
  }

  // ======================================================================
  // Schleife
  // ======================================================================
  function tick() {
    requestAnimationFrame(tick);
    if (!canvas || document.hidden) { uhr.getDelta(); return; }
    var dt = Math.min(0.1, uhr.getDelta());
    zeit += dt;
    tweenTick(); funkenTick(dt); vorschauTick(dt); optionenTick(); booteTick(dt); atmosphaere();
    if (welt && welt.extra && welt.extra.update) welt.extra.update(zeit, dt, { mitte: weltGrenzen().getCenter(new THREE.Vector3()), mosaik: mosaik, kamera: camera });
    Object.keys(kacheln).forEach(function (k) { var wz = kacheln[k].wz; if (wz && wz.update) wz.update(zeit, dt); });
    if (welt && welt.wasser) { var nm = welt.wasser.material.normalMap; nm.offset.x = zeit * 0.004; nm.offset.y = zeit * 0.0025; }
    voegel.forEach(function (v) {
      var u = v.userData, a = zeit * u.w + u.p, c = weltGrenzen().getCenter(new THREE.Vector3());
      v.position.set(c.x + Math.cos(a) * u.r, u.h + Math.sin(zeit * 0.7 + u.p) * 0.3, c.z + Math.sin(a) * u.r);
      v.rotation.y = -a; var fl = Math.sin(zeit * 7 + u.p) * 0.5; u.l.rotation.z = fl; u.rr.rotation.z = -fl;
      v.visible = mosaik < 0.8;
    });
    lobbyFiguren.forEach(function (f, i) { if (f.fig) f.halter.rotation.y = Math.sin(zeit * 0.8 + i) * 0.25; if (f.antenne) f.antenne.material.emissiveIntensity = 0.5 + Math.sin(zeit * 6 + i) * 0.4; });
    Object.keys(figuren).forEach(function (k) { var f = figuren[k]; if (f.fahrzeug && skin.welt.wasser) f.gruppe.position.y = skin.welt.wasser.hoehe + Math.sin(zeit * 2 + f.sp) * 0.012; if (f.antenne) f.antenne.material.emissiveIntensity = 0.5 + Math.sin(zeit * 6) * 0.4; });
    kameraTick(dt);
    renderer.render(scene, camera);
  }
  function groesse() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 60 : 45;
    camera.updateProjectionMatrix();
  }
  function mount(cv) {
    canvas = cv;
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: !HANDY || devicePixelRatio < 2, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, HANDY ? 1.6 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
    brettGruppe = new THREE.Group(); figurGruppe = new THREE.Group(); effektGruppe = new THREE.Group(); markGruppe = new THREE.Group();
    scene.add(brettGruppe, figurGruppe, effektGruppe, markGruppe);
    new ResizeObserver(groesse).observe(cv);
    groesse();
    kameraEingabe();
    baueWelt("insel");
    sync({ modus: "menu" });
    kam.t.copy(ziel.t); kam.dist = ziel.dist; kam.az = ziel.az; kam.el = ziel.el;
    tick();
  }

  window.Tessera3D = {
    mount: mount, sync: sync, musik: musik, klang: klang, farbe: farbeVon, FARBEN: FARBEN,
    zentriere: function () { letzteEingabe = -99; zentriere(); },
    // Ein Schritt der Endwertung: Kamera zum Gebiet, angrenzende fertige Siedlungen (Land) hell, Gebiet in
    // Gewinnerfarbe, „+N“ über jeder Gewinnerfigur
    endeSchritt: function (ev) {
      if (!view || !view.st || !ev) return;
      var pos = mittelpunkt(ev.segs), farbe = ev.sieger.length ? farbeVon(ev.sieger[0]) : "#fff6c0";
      var hoch = canvas && canvas.clientHeight > canvas.clientWidth;
      var b = new THREE.Box3(); b.expandByPoint(pos);
      (ev.nbSegs || []).forEach(function (sg) { b.expandByPoint(mittelpunkt(sg)); });
      ev.segs.forEach(function (ks) { var p = L.xy(ks[0]); b.expandByPoint(new THREE.Vector3(p.x * K, 0, p.y * K)); });
      var gr = b.getSize(new THREE.Vector3());
      letzteEingabe = -99;
      fokus(b.getCenter(new THREE.Vector3()), clamp(Math.max(gr.x, gr.z) * (hoch ? 1.5 : 1.1) + (hoch ? 8 : 6.5), 7, 34));
      ziel.el = Math.max(ziel.el, 0.95);
      (ev.nbSegs || []).forEach(function (sg, i) { setTimeout(function () { aufleuchten(sg, "#ffffff", 1.4); }, 150 + i * 120); });
      setTimeout(function () {
        aufleuchten(ev.segs, farbe, 1.5);
        var oben = pos.clone().add(new THREE.Vector3(0, 0.6, 0));
        if (ev.punkte > 0 && ev.sieger.length) {
          ev.sieger.forEach(function (sp, i) { punkteSchweben(oben.clone().add(new THREE.Vector3(i * 0.55, 0, 0)), "+" + ev.punkte, farbeVon(sp), i * 0.12); });
          staub(oben, farbe, 18);
          klang("wertung", { volume: 0.7 });
        } else punkteSchweben(oben, "0", "#ffffff", 0);
      }, ev.nbSegs && ev.nbSegs.length ? 520 : 250);
    },
    endeFertig: function () { klang("ende", { volume: 0.8 }); letzteEingabe = -99; zentriere(); },
    // Feld, auf das die Kamera gerade schaut
    blickpunkt: function () { return { x: ziel.t.x / K, y: ziel.t.z / K }; },
    // Kamera so stellen, dass alle angegebenen Felder (z. B. mögliche Anlegestellen) zu sehen sind
    zeigeFelder: function (liste) {
      if (!liste || !liste.length) return;
      var b = new THREE.Box3();
      liste.forEach(function (f) { b.expandByPoint(new THREE.Vector3(f.x * K, 0, f.y * K)); });
      var m = b.getCenter(new THREE.Vector3()), gr = b.getSize(new THREE.Vector3());
      var hoch = canvas && canvas.clientHeight > canvas.clientWidth;
      letzteEingabe = -99;
      fokus(m, clamp(Math.max(gr.x * (hoch ? 1.6 : 1), gr.z) * 1.05 + (hoch ? 9 : 7), 8, 60));
      ziel.el = Math.max(ziel.el, 0.95);
    },
    // Nah an ein Feld heran (Figur setzen: Ringe groß genug für den Finger)
    nahAn: function (x, y) {
      var hoch = canvas && canvas.clientHeight > canvas.clientWidth;
      if (!vorNah) vorNah = { dist: ziel.dist, el: ziel.el };
      letzteEingabe = -99; fokus(new THREE.Vector3(x * K, 0, y * K), hoch ? 6.2 : 5.4); ziel.el = Math.max(0.9, Math.min(ziel.el, 1.1));
    },
    // Nach dem Figur-Setzen wieder auf die Entfernung von vorher (zum Zusehen beim Gegner)
    nahEnde: function () {
      if (!vorNah) return;
      var v = vorNah; vorNah = null;
      if (zeit - letzteEingabe > 1.5) { ziel.dist = Math.max(v.dist, 9); ziel.el = v.el; }
    },
    zuFeld: function (x, y) { letzteEingabe = zeit; fokus(new THREE.Vector3(x * K, 0, y * K)); },
    _optionenBildschirm: function () { var r = canvas.getBoundingClientRect(); return optObjekte.map(function (o) { var p = o.pos.clone().add(new THREE.Vector3(0, 0.3, 0)).project(camera); return { s: o.s, x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }; }); },
    _bildschirm: function (x, y) { var p = new THREE.Vector3(x * K, 0, y * K).project(camera), r = canvas.getBoundingClientRect(); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }; },
    gebietsansicht: function (an) { gebieteAn = !!an; gebieteSig = ""; if (view) sync(view); return gebieteAn; },
    kachelBild: kachelBild,
    figurenBilder: function (o) { return T.figurenBilder(o); },
    beschaeftigt: function () { return tweens.length > 0; },
    _intern: function () { return { kamera: [ziel.dist.toFixed(1), kam.dist.toFixed(1)], kacheln: Object.keys(kacheln).length, figuren: Object.keys(figuren).length, lobby: lobbyFiguren.length, kandidaten: kandidaten ? Object.keys(kandidaten).length : 0, optionen: optionen.slice(), boote: boote.length, tweens: tweens.length, figurLagen: Object.keys(figuren).map(function (k) { var f = figuren[k]; return { k: k, sp: f.sp, art: karte(view.st.brett[k].t).typ.gebiete[f.s].a, rx: +f.halter.rotation.x.toFixed(2), fz: !!f.fahrzeug, fig: !!f.fig }; }), vorschau: vorschau ? [+(vorschau.position.x / K).toFixed(2), +vorschau.position.y.toFixed(2), +(vorschau.position.z / K).toFixed(2)] : null }; }
  };
  var cvEl = document.getElementById("welt3d");
  if (cvEl) {
    try { mount(cvEl); window.dispatchEvent(new CustomEvent("tessera3d-ready")); }
    catch (e) { console.warn("[tessera] 3D nicht verfügbar:", e); window.Tessera3D = null; window.dispatchEvent(new CustomEvent("tessera3d-fehlt")); }
  }
})();
