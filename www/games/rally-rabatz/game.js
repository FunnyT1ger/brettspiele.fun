/* ==========================================================================
 * Rally Rabatz — game.js
 * three.js r164 + GLTFLoader werden als ES-Modul aus /assets/vendor/three/
 * geladen (siehe index.html) und als window.THREE_LIB / window.BF_GLTFLoader
 * bereitgestellt; ensureThree() bindet sie beim ersten Rennframe. Kart-Modelle
 * kommen aus der Studio-Sammlung ../../modelle/ (siehe CHARS/KARTS, loadKartModel, fahrer.js).
 * ========================================================================== */

/* =============================================================================
 * Rally Rabatz — Spiellogik (3D)
 * -----------------------------------------------------------------------------
 * Echtzeit-Arcade-Kartrennen im host-autoritativen Snapshot-Modell, wie es alle
 * Mehrspieler-Spiele auf brettspiele.fun nutzen (siehe games/_template):
 *
 *   • Verbindung über den geteilten WebSocket-Relay unter  /ws
 *   • Der HOST hält den einzig gültigen `state` und rechnet die Physik (~16 Hz).
 *     Gäste schicken nur ihre Eingaben ({type:'input'} / {type:'useItem'}); der
 *     Host verrechnet sie und verteilt per {type:'snapshot'} den kompletten
 *     Zustand an alle. Gäste rendern nur — mit Interpolation zwischen Snapshots.
 *   • Der Relay merkt sich den letzten Snapshot je Raum und liefert ihn neuen
 *     bzw. wiederkehrenden Clients als {type:'sessionState'} → Beitritt mitten im
 *     Spiel und Reconnect funktionieren.
 *
 * Gerendert wird in 3D mit Three.js (Verfolgerkamera). Physik läuft auf der
 * Bodenebene x/y (= 3D-Ebene X/Z). ALLE 3D-Modelle sind hier prozedural aus
 * Primitiven gebaut (eigene, generische Low-Poly-Karts) — kein fremdes Asset,
 * kein Code, keine Marke. Inspiriert vom Genre, aber eigenständiges Werk.
 * ============================================================================= */
(function () {
  'use strict';

  var GAME = 'rally-rabatz';
  var $ = function (id) { return document.getElementById(id); };
  var I18N = window.BFI18N || null;
  var tr = function (key, vars, fb) { return I18N ? I18N.t(key, vars || {}, fb || '') : (fb || key); };
  var params = new URLSearchParams(location.search);

  // ---------------------------------------------------------------- Konstanten
  var LAPS = 3;
  var SIM_MS = 33;                 // Host-Simulationsschritt (~30 Hz)
  var NET_EVERY = 2;               // Snapshot nur jeden 2. Schritt senden (~15 Hz)
  var ROAD = 230;                  // Straßenbreite (Weltkoordinaten)
  var WORLD_DEF = { w: 2400, h: 1600 };
  var WORLD = WORLD_DEF;           // je Strecke umstellbar (arena.size)
  var GATE_R = 175;                // Radius, ab dem ein Tor als passiert gilt
  var COUNTDOWN = 3200;           // 3-2-1-GO in ms

  // Fahrphysik
  var MAX = 520, MAX_OFF = 200, MAX_BOOST = 820, MAX_REV = 190;
  var SPEED = 1;   // Tempo-Faktor der Strecke (opts.tempo in %), gesetzt in setTrack
  var ACCEL = 720, BRAKE = 900, ACCEL_RATE = 1.0, DRAG = 1.6, OFF_DRAG = 3.4;
  var TURN = 3.0;                  // rad/s bei voller Geschwindigkeit
  // Kollisionsform der Fahrzeuge (Kapsel, Weltkoordinaten) — passt zu KART_LEN (50)
  var KART_HL = 24, KART_HW = 15, KART_HW_BIKE = 9;   // halbe Länge, halbe Breite Kart / Motorrad
  var TRUCK_HL = 32, TRUCK_HW = 21;                    // Monstertruck (größer, s. TRUCK_LEN)
  var RAM_BOUNCE = 0.35;           // Rückprall beim Rammen (0 = klebt, 1 = Gummiball)

  // Streckenverlauf (Mittellinie, geschlossene Schleife). Die Wegpunkte sind
  // zugleich die Kontroll-Tore für Runden & Platzierung.
  var DEFAULT_WP = [
    [320, 780], [320, 460], [520, 300], [980, 300], [1360, 360],
    [1740, 300], [2080, 460], [2080, 900], [2080, 1160], [1740, 1300],
    [1360, 1240], [980, 1300], [520, 1300], [320, 1140]
  ];
  // Beläge: Fahrgefühl (grip = wie schnell die Fahrtrichtung der Nase folgt,
  // klein = rutschig), Tempo-/Beschleunigungsfaktor, Rand (wall = Banden halten
  // das Kart auf der Strecke) und Optik (Boden, Himmel, Minimap).
  var SURF = {
    asphalt: { grip: 14, top: 1, acc: 1, offTop: 1, wall: false, ground: 0x5aa83e, sky: 0x8ec3e6, mini: '#9aa3ad' },
    dirt: { grip: 5, top: 0.92, acc: 0.92, offTop: 1, wall: true, ground: 0x5f9e3c, sky: 0x9fcbe8, mini: '#c08457' },
    sand: { grip: 6.5, top: 0.86, acc: 0.86, offTop: 0.75, wall: false, ground: 0xdcb878, sky: 0xf0d9ae, mini: '#f1d9a0' },
    snow: { grip: 2.4, top: 1, acc: 0.8, offTop: 0.8, wall: true, ground: 0xeef3f8, sky: 0xc9dceb, mini: '#dbe9f5' },
    cobble: { grip: 10, top: 0.95, acc: 1, offTop: 1, wall: true, ground: 0x6a9a48, sky: 0xaec7da, mini: '#8d8a84' }
  };
  var SURF_IDS = ['asphalt', 'dirt', 'sand', 'snow', 'cobble'];   // Reihenfolge = arena.opts.belag 0…4
  // Eingebaute Strecken (Wert in der Lobby: '' = Grand Prix, sonst 'b:<id>').
  var BUILTIN = [
    { id: 'gp', surface: 'asphalt', points: DEFAULT_WP },
    { id: 'kies', surface: 'dirt', points: [
      [2080, 1150], [2080, 800], [2080, 450], [1900, 250], [1500, 250], [1000, 250], [550, 250], [300, 350],
      [330, 560], [600, 650], [1000, 650], [1400, 650], [1640, 760], [1600, 930], [1300, 1000], [900, 1000],
      [550, 1000], [320, 1100], [350, 1320], [700, 1380], [1150, 1380], [1600, 1380], [1950, 1340]] },
    { id: 'duene', surface: 'sand', points: [
      [400, 800], [420, 450], [700, 250], [1100, 330], [1400, 550], [1700, 330], [2050, 300], [2200, 600],
      [2050, 900], [1750, 1000], [1900, 1250], [1600, 1420], [1150, 1350], [800, 1400], [450, 1250]] },
    { id: 'gletscher', surface: 'snow', points: [
      [300, 800], [350, 450], [650, 250], [1100, 280], [1250, 550], [1150, 850], [1300, 1060], [1650, 1110],
      [1850, 900], [1800, 600], [1950, 330], [2200, 450], [2220, 900], [2100, 1300], [1700, 1440], [1100, 1440],
      [600, 1380], [330, 1150]] },
    { id: 'altstadt', surface: 'cobble', points: [
      [300, 1100], [300, 700], [300, 300], [700, 250], [1000, 300], [1050, 600], [1350, 700], [1700, 650],
      [1750, 300], [2100, 250], [2150, 650], [2150, 1050], [2050, 1350], [1600, 1380], [1450, 1100], [1100, 1050],
      [800, 1350], [450, 1380]] },
    { id: 'kueste', surface: 'asphalt', world: { w: 4800, h: 3000 }, long: true,
      arena: { sections: [{from: 4, belag: 0, breite: 0, banden: 0, bau: 1}, {from: 7, belag: 0, breite: 0, banden: 0, bau: 0}, {from: 17, belag: 0, breite: 0, banden: 0, bau: 2}, {from: 20, belag: 0, breite: 0, banden: 0, bau: 0}] },
      points: [[400, 2300], [400, 1800], [400, 1200], [500, 650], [900, 350], [1500, 300], [2100, 350], [2500, 650], [2700, 1100], [3100, 1300], [3600, 1100], [3900, 650], [4300, 450], [4500, 900], [4450, 1500], [4200, 2000], [3800, 2300], [3300, 2200], [2900, 1900], [2500, 1800], [2100, 2000], [1900, 2450], [1500, 2700], [900, 2700], [500, 2650]] },
    { id: 'bergpass', surface: 'dirt', world: { w: 4400, h: 3200 }, long: true,
      arena: { sections: [{from: 8, belag: 0, breite: 0, banden: 0, bau: 2}, {from: 10, belag: 0, breite: 0, banden: 0, bau: 0}, {from: 13, belag: 4, breite: 0, banden: 0, bau: 0}, {from: 20, belag: 0, breite: 0, banden: 0, bau: 0}] },
      points: [[600, 2800], [1200, 2850], [1800, 2850], [2400, 2800], [3000, 2850], [3600, 2800], [3950, 2500], [3700, 2200], [3100, 2150], [2750, 1900], [3000, 1600], [3600, 1550], [3950, 1250], [3800, 900], [3300, 750], [2700, 700], [2200, 500], [1600, 400], [1000, 450], [600, 750], [700, 1150], [1200, 1300], [1500, 1650], [1200, 2000], [700, 2050], [450, 2400]] },
    { id: 'wueste', surface: 'sand', world: { w: 5200, h: 3400 }, long: true,
      arena: { sections: [{from: 5, belag: 2, breite: 0, banden: 0, bau: 0}, {from: 10, belag: 0, breite: 0, banden: 0, bau: 0}, {from: 19, belag: 0, breite: 0, banden: 0, bau: 1}, {from: 21, belag: 0, breite: 0, banden: 0, bau: 0}] },
      points: [[500, 1700], [500, 1100], [800, 600], [1400, 400], [2000, 600], [2400, 1000], [2900, 800], [3400, 450], [4000, 400], [4600, 600], [4800, 1100], [4500, 1600], [4000, 1700], [3700, 2100], [4100, 2500], [4700, 2700], [4600, 3050], [3900, 3050], [3200, 2850], [2700, 2400], [2200, 2100], [1700, 2400], [1300, 2900], [800, 2950], [500, 2400]] },
    { id: 'acht', surface: 'cobble', world: { w: 4400, h: 3000 }, long: true,
      arena: { sections: [{from: 15, belag: 0, breite: 0, banden: 0, bau: 3}, {from: 18, belag: 0, breite: 0, banden: 0, bau: 0}] },
      points: [[3000, 2400], [3600, 2450], [4050, 2100], [4150, 1500], [3950, 900], [3400, 600], [2800, 750], [2450, 1210], [2000, 1790], [1600, 2300], [1100, 2500], [550, 2250], [300, 1500], [550, 750], [1100, 500], [1600, 700], [2000, 1210], [2450, 1790], [2650, 2150]] }
  ];
  // Abschnitte (Brücke, Tunnel, Überführung, Belagwechsel) eingebauter Strecken — wie bei Studio-Strecken,
  // aber fest im Code; Gäste holen sie über die Strecken-ID (syncTrack), nicht über den Snapshot.
  function builtinXt(b) { return b && b.arena ? (b._xt || (b._xt = parseExtras(b.arena, b.world || WORLD_DEF))) : null; }
  var TRACK_NAME = { gp: 'Grand Prix', kies: 'Kies & Erde Piste', duene: 'Dünenring', gletscher: 'Gletscher-Ring', altstadt: 'Altstadt-Pflaster',
    kueste: 'Küstenstraße', bergpass: 'Bergpass', wueste: 'Wüstenrallye', acht: 'Stadt-Acht' };
  var SURF_NAME = { asphalt: 'Asphalt', dirt: 'Kies & Erde', sand: 'Sand', snow: 'Schnee & Eis', cobble: 'Kopfsteinpflaster' };
  function trackName(id) { return tr('stk.track.' + id, {}, TRACK_NAME[id] || id); }
  function surfName(id) { return tr('stk.surf.' + id, {}, SURF_NAME[id] || id); }
  function builtin(id) { for (var i = 0; i < BUILTIN.length; i++) if (BUILTIN[i].id === id) return BUILTIN[i]; return null; }
  var WP = DEFAULT_WP;
  var G = WP.length;
  var SURFACE = 'asphalt', S = SURF.asphalt, TRACK_TITLE = 'Grand Prix';
  // Geglättete Mittellinie (Catmull-Rom durch die Wegpunkte) für Optik UND
  // Off-Track-Prüfung, damit Gras dort beginnt, wo man es sieht.
  var SUB = 10, CURB = 22;         // Unterteilung je Segment, Breite der Curbs
  var SP = smoothTrack();
  function smoothTrack() {
    var out = [];
    for (var i = 0; i < G; i++) {
      var p0 = WP[(i - 1 + G) % G], p1 = WP[i], p2 = WP[(i + 1) % G], p3 = WP[(i + 2) % G];
      for (var k = 0; k < SUB; k++) {
        var t = k / SUB, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(function (c) {
          return 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 +
            (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3);
        }));
      }
    }
    return out;
  }

  // Item-Boxen: Mittelpunkte einiger Segmente.
  var BOX = makeBoxes();
  function makeBoxes() {
    var placed = (XT || noExtras()).items.filter(function (o) { return o.t === 'box'; }).slice(0, 24);
    if (placed.length) return placed.map(function (o) { return [o.x, o.y]; });
    if (WP === DEFAULT_WP) return [mid(1, 2), mid(3, 4), mid(6, 7), mid(9, 10), mid(11, 12), mid(0, 1)];
    var len = 0; for (var q = 0; q < SP.length; q++) { var u = SP[q], v = SP[(q + 1) % SP.length]; len += Math.hypot(u[0] - v[0], u[1] - v[1]); }
    var n = Math.min(G, Math.max(6, Math.round(len / 1100))), out = [];   // lange Strecken → mehr Boxen
    for (var i = 0; i < n; i++) { var a = (Math.floor(i * G / n) + 1) % G; out.push(mid(a, (a + 1) % G)); }
    return out;
  }

  // Eigene Strecken aus dem Arena-Editor des Studios (arenas/<name>.json, Art
  // "track"): Wegpunkte in Fahrtrichtung, Punkt 0 = Start. arenas/index.json führt
  // der Server; arenas/schema.json sagt dem Editor, was sich bauen lässt. Der Host
  // wählt in der Lobby; die Punkte reisen als state.race.track im Snapshot mit,
  // damit alle dieselbe Strecke fahren. Ohne Auswahl bleibt es bei DEFAULT_WP.
  var TRACKS = [], trackCache = {}, trackKey = '';
  // Was eine Studio-Strecke außer dem Verlauf festlegt (alles freiwillig):
  //   arena.opts      breite, runden (0 = Standard, LAPS), banden (0 wie Belag · 1 an · 2 aus),
  //                   torbogen / autoDeko (0 aus · 1 an), proReihe, startAbstand
  //   arena.sections  [{from, belag, breite, banden, bau}] – gilt ab Wegpunkt from bis zum nächsten
  //                   (bau: 0 keiner · 1 Brücke · 2 Tunnel · 3 Überführung · 4 Unterführung)
  //                   Abschnitt; 0 heißt jeweils „wie die Strecke“, belag 1…5 = SURF_IDS[belag-1]
  //   arena.items     [{t, x, z, r, rot}] – gesetzte Objekte (Item-Boxen, Turbo-Felder, Deko …)
  //   arena.colors    {ground, sky} als "#rrggbb"
  // Gäste lesen das aus derselben Datei (state.race.track.file), damit es nicht in
  // jedem Snapshot mitreist; für die Sim zählt ohnehin nur der Host.
  var OBJ = {
    box: { r: 18 }, boost: { r: 40 }, oil: { r: 40 }, flag: { r: 10 },
    cone: { r: 12, solid: true }, rock: { r: 30, solid: true }, tires: { r: 22, solid: true },
    hay: { r: 20, solid: true }, house: { r: 60, solid: true }, tree: { r: 30, solid: true },
    pine: { r: 26, solid: true }, cactus: { r: 14, solid: true }
  };
  var XT = noExtras();
  buildSections();                  // Standardstrecke, bis eine gewählt wird
  function noExtras() { return { opts: {}, sections: [], items: [], colors: {} }; }
  function parseExtras(a, W) {
    var x = noExtras(), fin = function (v) { return typeof v === 'number' && isFinite(v); };
    if (!a) return x;
    var o = a.opts || {};
    ['breite', 'runden', 'banden', 'torbogen', 'autoDeko', 'proReihe', 'startAbstand', 'tempo'].forEach(function (k) { if (fin(o[k])) x.opts[k] = o[k]; });
    (Array.isArray(a.sections) ? a.sections : []).slice(0, 64).forEach(function (q) {
      if (q && fin(q.from)) x.sections.push({ from: q.from | 0, belag: +q.belag || 0, breite: +q.breite || 0, banden: +q.banden || 0, bau: clamp(+q.bau || 0, 0, 4) });
    });
    (Array.isArray(a.items) ? a.items : []).slice(0, 200).forEach(function (it) {
      if (!it || !OBJ[it.t] || !fin(it.x) || !fin(it.z)) return;
      x.items.push({ t: it.t, x: clamp(it.x, 0, W.w), y: clamp(it.z, 0, W.h),
        r: clamp(fin(it.r) ? it.r : OBJ[it.t].r, 4, 200), rot: (fin(it.rot) ? it.rot : 0) * Math.PI / 180 });
    });
    var c = a.colors || {};
    ['ground', 'sky'].forEach(function (k) { if (typeof c[k] === 'string' && /^#[0-9a-f]{6}$/i.test(c[k])) x.colors[k] = parseInt(c[k].slice(1), 16); });
    return x;
  }
  function keyOf(id, surf, pts, xt, world) { return String(id) + ':' + surf + ':' + pts.join(';') + (xt ? ':x' : '') + (world ? ':' + world.w + 'x' + world.h : ''); }
  // Spielfläche einer Studio-Strecke (arena.size {w, h}), sonst die Standardgröße
  function worldOf(a) {
    var z = a && a.size;
    return z && isFinite(z.w) && isFinite(z.h) ? { w: clamp(+z.w, 1200, 6000), h: clamp(+z.h, 900, 4000) } : WORLD_DEF;
  }
  function validTrack(doc, world) {
    var a = doc && doc.arena, pts = a && a.kind === 'track' && a.points, W = world || WORLD;
    if (!Array.isArray(pts) || pts.length < 3 || pts.length > 64) return null;
    var out = [];
    for (var i = 0; i < pts.length; i++) {
      var q = pts[i];
      if (!Array.isArray(q) || !isFinite(q[0]) || !isFinite(q[1])) return null;
      out.push([clamp(+q[0], 60, W.w - 60), clamp(+q[1], 60, W.h - 60)]);
    }
    return out;
  }
  function loadTrack(id, done) {
    if (!id) return done(null);
    if (/^b:/.test(id)) return done(chosenTrack(id));
    if (trackCache[id]) return done(trackCache[id]);
    fetch('arenas/' + encodeURIComponent(id) + '.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (doc) {
        var world = worldOf(doc && doc.arena), pts = validTrack(doc, world);
        var b = doc && doc.arena && doc.arena.opts && doc.arena.opts.belag;
        if (pts) trackCache[id] = { id: id, title: String((doc && doc.title) || id).slice(0, 40), points: pts,
          surface: SURF_IDS[clamp(Math.round(+b) || 0, 0, SURF_IDS.length - 1)], file: id, world: world, xt: parseExtras(doc.arena, world) };
        done(trackCache[id] || null);
      })
      .catch(function () { done(null); });
  }
  // Eine eingebaute Strecke lässt sich im Arena-Editor ändern: liegt dort eine
  // Strecke track-<id> (z.B. track-kies), fährt das Spiel diese Fassung.
  function override(bid) { return trackCache['track-' + bid] || null; }
  function isOverride(id) { return /^track-/.test(id) && !!builtin(id.slice(6)); }
  function loadTrackList() {
    fetch('arenas/index.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        TRACKS = ((d && Array.isArray(d.arenas)) ? d.arenas : []).filter(function (m) {
          return m && m.kind === 'track' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(m.id || '');
        }).slice(0, 60);
        TRACKS.forEach(function (m) { if (isOverride(m.id)) loadTrack(m.id, function () {}); });
        renderTrackSelect();
        var want = params.get('track');           // „Ausprobieren" aus dem Editor
        if (want && isOverride(want)) want = want === 'track-gp' ? '' : 'b:' + want.slice(6);
        if (want && $('trackSelect')) { $('trackSelect').value = want; markTrackCards(); loadTrack($('trackSelect').value, function () {}); }
      })
      .catch(function () {});
  }
  function renderTrackSelect() {
    var sel = $('trackSelect'), box = $('trackField');
    if (!sel || !box) return;
    var cur = sel.value;
    sel.textContent = '';
    BUILTIN.forEach(function (b) {
      sel.appendChild(new Option(trackName(b.id) + ' · ' + surfName(b.surface), b.id === 'gp' ? '' : 'b:' + b.id));
    });
    TRACKS.forEach(function (m) { if (!isOverride(m.id)) sel.appendChild(new Option(String(m.title || m.id).slice(0, 40), m.id)); });
    sel.value = cur;
    if (sel.selectedIndex < 0) sel.value = '';
    box.classList.remove('hidden');
    renderTrackCards();
  }
  // Streckenwahl als Kacheln mit gezeichneter Vorschau (das <select> bleibt als
  // Wertträger erhalten, ist aber versteckt). Studio-Strecken werden zum Zeichnen
  // nachgeladen; eingebaute (ggf. im Editor geänderte) sofort.
  function renderTrackCards() {
    var sel = $('trackSelect'), grid = $('trackCards');
    if (!sel || !grid) return;
    grid.textContent = '';
    Array.prototype.forEach.call(sel.options, function (o) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'track-card'; b.dataset.value = o.value;
      b.setAttribute('aria-pressed', o.value === sel.value ? 'true' : 'false');
      var cv = document.createElement('canvas'); cv.width = 240; cv.height = 160;
      var name = document.createElement('span'); name.className = 'track-card-name';
      var sub = document.createElement('span'); sub.className = 'track-card-sub';
      b.appendChild(cv); b.appendChild(name); b.appendChild(sub);
      var fill = function (t) {
        var surf = (t && SURF[t.surface]) ? t.surface : 'asphalt';
        var bid = /^b:/.test(o.value) ? o.value.slice(2) : o.value === '' ? 'gp' : '';
        name.textContent = bid && builtin(bid) && (!t || !t.title || t.title === TRACK_NAME[bid]) ? trackName(bid)
          : String((t && t.title) || o.textContent).slice(0, 40);
        sub.textContent = surfName(surf) + (bid && builtin(bid) && builtin(bid).long ? ' · ' + tr('stk.longTrack', {}, 'lang') : '');
        drawTrackPreview(cv, t || { points: DEFAULT_WP, surface: 'asphalt' });
      };
      var t = /^b:/.test(o.value) || o.value === '' ? chosenTrack(o.value) || builtin('gp') : trackCache[o.value];
      fill(t);
      if (!t) { name.textContent = o.textContent; sub.textContent = '…'; loadTrack(o.value, function (x) { if (x) fill(x); }); }
      b.addEventListener('click', function () {
        if (sel.value === o.value) return;
        sel.value = o.value;
        sel.dispatchEvent(new Event('change'));
        markTrackCards();
      });
      grid.appendChild(b);
    });
  }
  function markTrackCards() {
    var sel = $('trackSelect'), grid = $('trackCards');
    if (!sel || !grid) return;
    Array.prototype.forEach.call(grid.children, function (b) { b.setAttribute('aria-pressed', b.dataset.value === sel.value ? 'true' : 'false'); });
  }

  // ------------------------------------------------------- Renntempo (Lobby)
  // Globaler Geschwindigkeitsfaktor für JEDE Strecke, vom Host gesetzt. Liegt in
  // state.tempo (%) und reist im Snapshot mit (wie die Bot-Zahl). Wirkt in drive().
  var TEMPO_MIN = 50, TEMPO_MAX = 200, TEMPO_STEP = 25;
  function tempoMul() { return clamp(+state.tempo || 100, TEMPO_MIN, TEMPO_MAX) / 100; }
  function setTempo(v) {
    if (role !== 'host' || state.phase !== 'lobby') return;
    var n = clamp(Math.round(v / TEMPO_STEP) * TEMPO_STEP, TEMPO_MIN, TEMPO_MAX);
    if (n === state.tempo) return;
    state.tempo = n; persist(); render();
  }
  function renderTempo() {
    var box = $('tempoField'), val = $('tempoValue'), dn = $('tempoDown'), up = $('tempoUp');
    if (!box) return;
    if (state.phase !== 'lobby') { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var v = clamp(+state.tempo || 100, TEMPO_MIN, TEMPO_MAX), host = role === 'host';
    if (val) val.innerHTML = v + '&nbsp;%';
    if (dn) dn.disabled = !host || v <= TEMPO_MIN;
    if (up) up.disabled = !host || v >= TEMPO_MAX;
    box.classList.toggle('guest', !host);
  }

  // ------------------------------------------------------ Bot-Stärke (Lobby)
  // state.botLevel 0 leicht · 1 normal (= bisheriges Verhalten) · 2 schwer. Vom Host gesetzt,
  // reist im Snapshot mit; wirkt nur auf echte Bots (nicht auf AFK-Übernahmen).
  // top/acc = Faktor auf Höchsttempo/Beschleunigung, wob = Lenk-Unruhe, brk = bremst früher
  // vor Kurven (<1 = früher), item = Zögern bei Items, drift/boxes = nutzt Drift/sammelt
  // gezielt Boxen, catchUp = holt auf, wenn ein Mensch vorne liegt.
  var BOT_LV = [
    { top: 0.86, acc: 0.78, wob: 0.22, brk: 0.8, item: 2.2, drift: false, boxes: false, catchUp: 0 },
    { top: 1, acc: 1, wob: 0, brk: 1, item: 1, drift: true, boxes: true, catchUp: 0 },
    { top: 1.05, acc: 1.12, wob: 0, brk: 1.15, item: 0.6, drift: true, boxes: true, catchUp: 0.05 }
  ];
  function botLvIdx() { var v = state.botLevel; return v === 0 || v === 2 ? v : 1; }
  function botLv() { return BOT_LV[botLvIdx()]; }
  function setBotLevel(v) {
    if (role !== 'host' || state.phase !== 'lobby' || v === botLvIdx()) return;
    state.botLevel = v; persist(); render();
  }
  function renderBotLevel() {
    var box = $('botLvField'), grp = $('botLvChips');
    if (!box || !grp) return;
    if (state.phase !== 'lobby') { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var host = role === 'host', cur = botLvIdx();
    if (!grp.children.length) [0, 1, 2].forEach(function (v) {
      var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'gp-chip'; bt.dataset.lv = v;
      bt.addEventListener('click', function () { setBotLevel(v); });
      grp.appendChild(bt);
    });
    Array.prototype.forEach.call(grp.children, function (bt) {
      var v = +bt.dataset.lv;
      bt.textContent = tr('stk.botLv.' + v, {}, ['Leicht', 'Normal', 'Schwer'][v]);
      bt.setAttribute('aria-pressed', v === cur ? 'true' : 'false');
      bt.disabled = !host;
    });
    box.classList.toggle('guest', !host);
  }

  // ------------------------------------------------------ Grand Prix (Lobby)
  // state.gpRaces = Anzahl Rennen (1 = Einzelrennen). Beim Start legt der Host state.gp an:
  // { n, round, order:[Lobby-Werte der Strecken], pts:{id:Punkte}, info:{id:{name,bot}}, scored }.
  // Erste Strecke = Lobby-Wahl, danach die übrigen eingebauten in zufälliger Reihenfolge.
  // state.gpMode: '' = Einzelrennen, Cup-ID = vorgefertigter Grand Prix, 'zufall' = eigene Länge
  // (state.gpRaces) mit Lobby-Strecke zuerst und danach zufälligen eingebauten Strecken.
  var GP_MAX = 8, GP_POINTS = [15, 12, 10, 8, 6, 4, 3, 2, 1];
  var GP_CUPS = [
    { id: 'blitz', ico: '⚡', tracks: ['gp', 'kies', 'duene', 'gletscher'] },
    { id: 'stadt', ico: '🏙️', tracks: ['altstadt', 'kueste', 'gp', 'acht'] },
    { id: 'wild', ico: '🌵', tracks: ['kies', 'bergpass', 'duene', 'wueste'] },
    { id: 'meister', ico: '👑', tracks: ['kueste', 'bergpass', 'wueste', 'acht'] }
  ];
  function gpCup(id) { for (var i = 0; i < GP_CUPS.length; i++) if (GP_CUPS[i].id === id) return GP_CUPS[i]; return null; }
  function cupName(id) { var c = gpCup(id); return c ? c.ico + ' ' + tr('stk.cup.' + id, {}, id) : tr('stk.gpRandom', {}, 'Zufalls-GP'); }
  function trackValue(id) { return id === 'gp' ? '' : 'b:' + id; }
  // Kurzspiel (auch Minispiel in Gruftgesindel, assets/minispiele/kurzmodus.js): ein Rennen,
  // KURZ_LAPS Runden auf einer zufälligen kurzen eingebauten Strecke. ?kurz=1 wählt es vor.
  var KURZ = window.BFKurzmodus || { kurz: false, eingebettet: false, start: function () {}, ende: function () {} };
  var KURZ_LAPS = 2, KURZ_TRACKS = ['gp', 'kies', 'duene', 'gletscher', 'altstadt'];
  var kurzMap = null;   // eingebettet: Kart-ID → Spieler-ID des Gastgebers
  function kurzTrack() { return trackValue(KURZ_TRACKS[Math.floor(Math.random() * KURZ_TRACKS.length)]); }
  function kurzStart(d) {
    var sp = (d && d.spieler) || [];
    var me = sp.filter(function (x) { return !x.cpu; })[0] || null;
    // Ein Gerät, ein Lenkrad: weitere Menschen am selben Gerät fahren als Bot mit ihrem Namen.
    var others = sp.filter(function (x) { return x !== me; }).slice(0, SLOTS - 1);
    role = 'host'; state = initialState();
    state.room = 'kurz'; state.phase = 'lobby'; state.gpMode = 'kurz';
    state.players = me ? [{ id: clientId, name: String(me.name || '').slice(0, 24) || tr('stk.defaultName', {}, 'Fahrer') }] : [];
    state.bots = others.length; state.botNames = others.map(function (x) { return String(x.name || '').slice(0, 24); });
    kurzMap = {}; if (me) kurzMap[clientId] = me.id;
    others.forEach(function (x, i) { kurzMap['bot' + i] = x.id; });
    startGame();
  }
  function kurzEnde(r) {
    if (!KURZ.eingebettet || !kurzMap || !r.results) return;
    var erg = {};
    r.results.forEach(function (rr) {
      var sid = kurzMap[rr.id]; if (sid == null) return;
      erg[sid] = { score: GP_POINTS[rr.place - 1] || 0, scoreText: (rr.place === 1 ? '🥇 ' : rr.place === 2 ? '🥈 ' : rr.place === 3 ? '🥉 ' : '') + rr.place + '.' };
    });
    setTimeout(function () { KURZ.ende(erg); }, 3500);
  }
  function setGpMode(m) {
    if (role !== 'host' || state.phase !== 'lobby' || state.gpMode === m) return;
    state.gpMode = m; persist(); render();
  }
  function setGpRaces(v) {
    if (role !== 'host' || state.phase !== 'lobby') return;
    var n = clamp(Math.round(v), 2, GP_MAX);
    if (n === state.gpRaces) return;
    state.gpRaces = n; persist(); render();
  }
  function renderGp() {
    var box = $('gpField'), cups = $('gpCups'), stp = $('gpStepper'), val = $('gpValue'), dn = $('gpDown'), up = $('gpUp'), lst = $('gpTracks');
    if (!box) return;
    if (state.phase !== 'lobby') { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var host = role === 'host', mode = state.gpMode || '', n = clamp(+state.gpRaces || 4, 2, GP_MAX);
    if (cups && !cups.children.length) {
      ['', 'kurz', 'stadt'].concat(GP_CUPS.map(function (c) { return c.id; })).concat(['zufall']).forEach(function (id) {
        var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'gp-chip'; bt.dataset.mode = id;
        bt.addEventListener('click', function () { setGpMode(id); });
        cups.appendChild(bt);
      });
    }
    if (cups) Array.prototype.forEach.call(cups.children, function (bt) {
      var id = bt.dataset.mode;
      bt.textContent = id === '' ? tr('stk.gpSingle', {}, 'Einzelrennen') : id === 'kurz' ? '⏱ ' + tr('stk.kurz', {}, 'Kurzspiel') : id === 'stadt' ? '🏙 ' + tr('stk.city.mode', {}, 'Offene Stadt') : id === 'zufall' ? '🎲 ' + tr('stk.gpRandom', {}, 'Zufalls-GP') : cupName(id);
      bt.setAttribute('aria-pressed', id === mode ? 'true' : 'false');
      bt.disabled = !host;
    });
    if (stp) stp.classList.toggle('hidden', mode !== 'zufall');
    if (val) val.textContent = tr('stk.gpRaces', { n: n }, n + ' Rennen');
    if (dn) dn.disabled = !host || n <= 2;
    if (up) up.disabled = !host || n >= GP_MAX;
    var c = gpCup(mode);
    if (lst) {
      lst.classList.toggle('hidden', !c && mode !== 'kurz' && mode !== 'stadt');
      if (mode === 'stadt') lst.textContent = tr('stk.city.hint', {}, 'Freie Fahrt durch Rabatz-City: Münzen sammeln, Schanzen springen, Aufgaben in den gelben Ringen lösen. Beenden über ☰ → Zur Lobby.');
      else if (mode === 'kurz') lst.textContent = tr('stk.kurzHint', { n: KURZ_LAPS }, KURZ_LAPS + ' Runden auf einer zufälligen kurzen Strecke');
      else if (c) lst.textContent = c.tracks.map(function (id, i) { return (i + 1) + '. ' + trackName(id); }).join(' · ');
    }
    var tf = $('trackField'); if (tf) tf.classList.toggle('gp-dim', !!c || mode === 'kurz' || mode === 'stadt');   // Cup bringt eigene Strecken mit
    box.classList.toggle('guest', !host);
  }
  function initGp(first) {
    var mode = state.gpMode || '', c = gpCup(mode);
    if (!mode || mode === 'kurz' || mode === 'stadt') { state.gp = null; return; }
    var order;
    if (c) order = c.tracks.map(trackValue);
    else {
      var n = clamp(+state.gpRaces || 4, 2, GP_MAX);
      var pool = BUILTIN.map(function (b) { return trackValue(b.id); }).filter(function (v) { return v !== first; });
      for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = pool[i]; pool[i] = pool[j]; pool[j] = x; }
      order = [first];
      for (i = 0; order.length < n; i++) order.push(pool.length ? pool[i % pool.length] : first);
    }
    state.gp = { mode: mode, n: order.length, round: 1, order: order, pts: {}, info: {}, scored: 0 };
  }
  function gpDone() { return !!state.gp && state.gp.round >= state.gp.n && state.gp.scored === state.gp.round; }
  function scoreGp(r) {
    var g = state.gp; if (!g || g.scored === g.round || !r.results) return;
    g.scored = g.round;
    r.results.forEach(function (rr) {
      rr.pts = GP_POINTS[rr.place - 1] || 0;
      g.pts[rr.id] = (g.pts[rr.id] || 0) + rr.pts;
      g.info[rr.id] = { name: rr.name, bot: !!rr.bot };
      if (!g.last) g.last = {}; g.last[rr.id] = rr.place;
    });
  }
  function gpStandings() {
    var g = state.gp; if (!g) return [];
    return Object.keys(g.pts).map(function (id) { return { id: id, name: g.info[id].name, bot: g.info[id].bot, pts: g.pts[id], last: (g.last && g.last[id]) || 99 }; })
      .sort(function (a, b) { return b.pts - a.pts || a.last - b.last; });
  }

  // ------------------------------------------------- Fahrer- und Kartwahl (Lobby)
  // Jeder Spieler wählt erst seinen Charakter, dann sein Kart (je eine Kachelreihe).
  // Die Wahl liegt am Spieler (state.players[].char / .kart / .kartPicked) und reist
  // im Snapshot mit. Oben zeigt eine 3D-Vorschau (fahrer.js), wie der Charakter ins
  // gewählte Kart hüpft.
  function myIndex() { var ps = state.players || []; for (var i = 0; i < ps.length; i++) if (ps[i].id === clientId) return i; return 0; }
  function explicitChars() { var t = {}; (state.players || []).forEach(function (p) { if (p.char) t[p.char] = 1; }); return t; }
  function myChar() {
    var ps = state.players || [], me = ps[myIndex()];
    return (me && me.char) || freeChar(myIndex(), explicitChars());
  }
  function myKart() {
    var ps = state.players || [], me = ps[myIndex()];
    if (me && me.kart && kartByModel(me.kart)) return me.kart;
    var c = charByModel(myChar()); return (c && c.kart) || KARTS[0].model;
  }
  function makePickCard(model, name, color, emoji, pressed, taken, onPick) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'char-card' + (taken ? ' taken' : '');
    b.dataset.model = model;
    b.style.setProperty('--cc', color);
    b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    if (taken) { b.disabled = true; b.title = tr('stk.charTaken', {}, 'schon vergeben'); }
    var pic = document.createElement('span'); pic.className = 'char-pic';
    var ph = document.createElement('span'); ph.className = 'char-emoji'; ph.textContent = emoji || '🏎️';
    var img = document.createElement('img'); img.className = 'char-img'; img.loading = 'lazy'; img.alt = name;
    img.onerror = function () { img.remove(); };           // Vorschaubild fehlt → Emoji bleibt
    img.src = '../../modelle/' + model + '.png';
    pic.appendChild(ph); pic.appendChild(img);
    var nm = document.createElement('span'); nm.className = 'char-name'; nm.textContent = name;
    b.appendChild(pic); b.appendChild(nm);
    b.addEventListener('click', function () { onPick(model); });
    return b;
  }
  var pickSig = '';
  function renderCharCards() {
    var grid = $('charCards'), kgrid = $('kartCards'), box = $('charField');
    if (!grid || !box) return;
    if (state.phase !== 'lobby') { box.classList.add('hidden'); pickSig = ''; return; }
    box.classList.remove('hidden');
    var mine = myChar(), myK = myKart();
    var takenBy = {};
    (state.players || []).forEach(function (p) { if (p.char) takenBy[p.char] = p.id; });
    var col = (charByModel(mine) || 0).color || '#888';
    var sig = [mine, myK, JSON.stringify(takenBy), clientId, (window.BFI18N && BFI18N.lang) || ''].join('|');
    if (sig !== pickSig || !grid.firstChild) {
      pickSig = sig;
      var s1 = grid.scrollLeft, s2 = kgrid ? kgrid.scrollLeft : 0;
      grid.textContent = '';
      CHARS.forEach(function (c) {
        var taken = takenBy[c.model] && takenBy[c.model] !== clientId;
        var cc = makePickCard(c.model, c.name, c.color, c.emoji, c.model === mine, taken, chooseChar);
        // Fahrer unter dem Zeiger: seinen Einfluss auf das gewählte Fahrzeug zeigen
        cc.addEventListener('pointerenter', function (ev) { if (ev.pointerType === 'mouse') renderVehStats(kartByModel(myKart()), c.model !== myChar(), c.model); });
        cc.addEventListener('pointerleave', function () { renderVehStats(kartByModel(myKart()), false); });
        grid.appendChild(cc);
      });
      if (kgrid) {
        kgrid.textContent = '';
        KARTS.forEach(function (k) {
          var card = makePickCard(k.model, k.name, col, k.truck ? '🛻' : k.bike ? '🏍️' : '🏎️', k.model === myK, false, chooseKart);
          if (k.bike || k.truck) {
            var tag = document.createElement('span'); tag.className = 'veh-tag'; tag.textContent = k.truck ? '🛻' : '🏍️';
            card.querySelector('.char-pic').appendChild(tag);
          }
          card.title = k.name + ' — ' + statsText(k) + ' — ' + classText(k);
          // Werte der Kachel unter dem Zeiger zeigen, sonst die des gewählten Fahrzeugs
          card.addEventListener('pointerenter', function (ev) { if (ev.pointerType === 'mouse') renderVehStats(k, true); });
          card.addEventListener('pointerleave', function () { renderVehStats(kartByModel(myKart()), false); });
          card.addEventListener('focus', function () { renderVehStats(k, k.model !== myKart()); });
          card.addEventListener('blur', function () { renderVehStats(kartByModel(myKart()), false); });
          kgrid.appendChild(card);
        });
      }
      grid.scrollLeft = s1; if (kgrid) kgrid.scrollLeft = s2;
      var l1 = $('charPickLabel'), l2 = $('kartPickLabel');
      if (l1) l1.textContent = tr('stk.charPick', {}, '1. Charakter');
      if (l2) l2.textContent = tr('stk.kartPick', {}, '2. Fahrzeug');
      renderVehStats(kartByModel(myK), false);
      // Auswahl ins Blickfeld rollen (nur innerhalb der Reihe)
      [grid, kgrid].forEach(function (g) {
        var sel = g && g.querySelector('[aria-pressed="true"]');
        if (!sel || !g.clientWidth) return;
        var gr = g.getBoundingClientRect(), sr = sel.getBoundingClientRect();
        if (sr.left < gr.left || sr.right > gr.right) g.scrollLeft += (sr.left - gr.left) - (gr.width - sr.width) / 2;
      });
    }
    showPreview(mine, myK);
  }
  // Fahrzeugwerte unter den Kachelreihen (peek = nur angesehen, nicht gewählt).
  function statLabel(i) { return tr('stk.stat.' + STAT_KEYS[i], {}, STAT_KEYS[i]); }
  var CLASS_FALLBACK = { kart: 'Driftet am besten', bike: 'Spritzig, schnell, wendig – aber sehr leicht',
    truck: 'Träge und schwammig, aber schwer – fährt andere platt' };
  function classText(v) { var c = vclassOf(v); return tr('stk.cls.' + c, {}, CLASS_FALLBACK[c]); }
  function statsText(v) { return (v.st || []).map(function (n, i) { return statLabel(i) + ' ' + n + '/5'; }).join(' · '); }
  function renderVehStats(v, peek, charModel) {
    var box = $('vehStats'); if (!box || !v) return;
    var ch = charByModel(charModel || myChar()), mod = (ch && ch.mod) || [0, 0, 0, 0, 0];
    box.classList.toggle('peek', !!peek);
    var h = '<span class="vs-head"><span class="vs-name">' + esc(v.name) + '</span><span class="vs-type">' +
      esc(v.truck ? tr('stk.vehTruck', {}, 'Monstertruck') : v.bike ? tr('stk.vehBike', {}, 'Motorrad') : tr('stk.vehKart', {}, 'Kart')) + '</span></span>';
    (v.st || []).forEach(function (n, i) {
      var pips = ''; for (var j = 1; j <= 5; j++) pips += '<i' + (j <= n ? ' class="on"' : '') + '></i>';
      var md = mod[i], mk = md ? '<b class="vs-mod ' + (md > 0 ? 'up' : 'down') + '" title="' + esc(ch.name) + ' ' + (md > 0 ? '+' : '−') + '">' + (md > 0 ? '▲' : '▼') + '</b>' : '';
      var tt = n + '/5' + (md ? ' ' + (md > 0 ? '+' : '−') + ' ' + ch.name : '');
      h += '<span class="vs-l">' + STAT_ICON[i] + ' ' + esc(statLabel(i)) + '</span><span class="vs-pips" title="' + esc(tt) + '" aria-label="' + esc(tt) + '">' + pips + mk + '</span>';
    });
    h += '<span class="vs-cls">' + esc(classText(v)) + '</span>';
    box.innerHTML = h;
  }
  // 3D-Vorschau in der Lobby (eigener kleiner Renderer, erst wenn three.js da ist).
  var preview = null, previewWant = null;
  function showPreview(ch, kart) {
    previewWant = [ch, kart];
    var cv = $('fahrerVorschau');
    if (!cv) return;
    if (!preview) {
      var T = window.THREE_LIB, L = window.BF_GLTFLoader;
      if (!T || !L || !window.PKRFahrer || !PKRFahrer.vorschau) return;   // bf-three-ready holt das nach
      try { preview = PKRFahrer.vorschau(T, L, cv); }
      catch (err) { preview = false; if (window.console) console.warn('[pkr] Vorschau', err); return; }
    }
    if (preview) preview.zeige(ch, kart);
  }
  window.addEventListener('bf-three-ready', function () { if (previewWant && state.phase === 'lobby') showPreview(previewWant[0], previewWant[1]); });
  // Mini-Karte einer Strecke: Boden, Fahrbahn je Abschnitt (Belag, Breite, Brücke/
  // Tunnel), gesetzte Objekte, Start-/Ziellinie und Fahrtrichtung.
  var PREVIEW_OBJ = { tree: '#2f7d32', pine: '#1f5f3a', cactus: '#4c9a3a', house: '#a0522d', rock: '#8a8a8a',
    tires: '#222', hay: '#e0b84a', cone: '#ff7a1a', box: '#ffd166', boost: '#38bdf8', oil: '#111', flag: '#fff' };
  function drawTrackPreview(cv, t) {
    var c = cv.getContext && cv.getContext('2d'); if (!c) return;
    var W = cv.width, H = cv.height, world = t.world || WORLD_DEF, xt = t.xt || noExtras();
    var pts = t.points, n = pts.length, surf0 = SURF[t.surface] ? t.surface : 'asphalt';
    var hex = function (v) { return '#' + ('00000' + v.toString(16)).slice(-6); };
    c.fillStyle = hex(xt.colors.ground != null ? xt.colors.ground : SURF[surf0].ground);
    c.fillRect(0, 0, W, H);
    var s = Math.min(W / world.w, H / world.h), ox = (W - world.w * s) / 2, oy = (H - world.h * s) / 2;
    var X = function (x) { return ox + x * s; }, Y = function (y) { return oy + y * s; };
    // Abschnitte je Wegpunkt-Segment (wie buildSections)
    var baseW = xt.opts.breite >= 100 ? clamp(xt.opts.breite, 100, 600) : ROAD;
    var secs = xt.sections.filter(function (q) { return q.from >= 0 && q.from < n; }).sort(function (a, b) { return a.from - b.from; });
    var seg = [], cur = null, k = 0;
    for (var i = 0; i < n; i++) {
      while (k < secs.length && secs[k].from <= i) cur = secs[k++];
      seg.push({ surf: cur && cur.belag >= 1 && SURF_IDS[cur.belag - 1] ? SURF_IDS[cur.belag - 1] : surf0,
        w: cur && cur.breite >= 100 ? clamp(cur.breite, 100, 600) : baseW, bau: cur ? cur.bau | 0 : 0 });
    }
    // geglättete Mittellinie (Catmull-Rom wie smoothTrack)
    var sp = [];
    for (var a = 0; a < n; a++) {
      var p0 = pts[(a - 1 + n) % n], p1 = pts[a], p2 = pts[(a + 1) % n], p3 = pts[(a + 2) % n];
      for (var j = 0; j < SUB; j++) {
        var u = j / SUB, u2 = u * u, u3 = u2 * u;
        sp.push({ seg: seg[a], p: [0, 1].map(function (d) {
          return 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * u + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * u2 +
            (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * u3);
        }) });
      }
    }
    var stroke = function (color, extra, only) {
      c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = color;
      for (var q = 0; q < sp.length; q++) {
        var A = sp[q], B = sp[(q + 1) % sp.length];
        if (only && !only(A.seg)) continue;
        c.lineWidth = Math.max(2, (A.seg.w + extra) * s);
        c.beginPath(); c.moveTo(X(A.p[0]), Y(A.p[1])); c.lineTo(X(B.p[0]), Y(B.p[1])); c.stroke();
      }
    };
    stroke('#2f6fb3', 260, function (g) { return g.bau === 1; });      // Wasser unter Brücken
    stroke('rgba(0,0,0,.3)', CURB * 2 + 24, null);                       // Kontur (Schnee!)
    stroke('rgba(255,255,255,.85)', CURB * 2, null);                     // Rand
    c.globalAlpha = 1;
    var lv = function (g) { return g.bau === 3 ? 1 : g.bau === 4 ? -1 : 0; };
    var seq = sp.map(function (_, q) { return q; }).sort(function (a, b) { return lv(sp[a].seg) - lv(sp[b].seg); });
    seq.forEach(function (q) {                                           // Fahrbahn je Belag, Überführungen oben
      var A = sp[q], B = sp[(q + 1) % sp.length], l = lv(A.seg);
      if (l > 0) {
        c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = Math.max(3, (A.seg.w + CURB * 2 + 24) * s);
        c.beginPath(); c.moveTo(X(A.p[0]), Y(A.p[1])); c.lineTo(X(B.p[0]), Y(B.p[1])); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(2, (A.seg.w + CURB * 2) * s); c.stroke();
      }
      c.strokeStyle = SURF[A.seg.surf].mini; c.lineWidth = Math.max(2, A.seg.w * s);
      c.globalAlpha = l < 0 ? 0.6 : 1;
      c.beginPath(); c.moveTo(X(A.p[0]), Y(A.p[1])); c.lineTo(X(B.p[0]), Y(B.p[1])); c.stroke();
      c.globalAlpha = 1;
    });
    stroke('rgba(30,30,40,.7)', CURB * 2 + 20, function (g) { return g.bau === 2; });   // Tunnel
    xt.items.forEach(function (o) {
      c.fillStyle = PREVIEW_OBJ[o.t] || '#fff';
      c.beginPath(); c.arc(X(o.x), Y(o.y), Math.max(1.5, o.r * s), 0, Math.PI * 2); c.fill();
    });
    // Start-/Ziellinie quer zur Fahrtrichtung + Pfeil
    var s0 = sp[0].p, s1 = sp[2].p, dx = s1[0] - s0[0], dy = s1[1] - s0[1], L = Math.hypot(dx, dy) || 1;
    dx /= L; dy /= L;
    var hw = (sp[0].seg.w / 2 + CURB) * s;
    c.lineCap = 'butt'; c.lineWidth = 4;
    c.strokeStyle = '#111'; c.beginPath(); c.moveTo(X(s0[0]) - dy * hw, Y(s0[1]) + dx * hw); c.lineTo(X(s0[0]) + dy * hw, Y(s0[1]) - dx * hw); c.stroke();
    c.setLineDash([3, 3]); c.strokeStyle = '#fff'; c.stroke(); c.setLineDash([]);
    var tx = X(s0[0]) + dx * 14, ty = Y(s0[1]) + dy * 14;
    c.fillStyle = '#ff6a3d'; c.beginPath();
    c.moveTo(tx + dx * 7, ty + dy * 7); c.lineTo(tx - dx * 4 - dy * 5, ty - dy * 4 + dx * 5); c.lineTo(tx - dx * 4 + dy * 5, ty - dy * 4 - dx * 5);
    c.closePath(); c.fill();
  }
  // Strecke umstellen (null = Standard) und die 3D-Teile neu bauen.
  function setTrack(track) {
    if (CITY) leaveCity();
    WORLD = (track && track.world) || WORLD_DEF;
    WP = (track && track.points) || DEFAULT_WP;
    G = WP.length;
    SURFACE = (track && SURF[track.surface]) ? track.surface : 'asphalt';
    S = SURF[SURFACE];
    var bid = track && /^b:/.test(track.id) ? track.id.slice(2) : '';
    // Eingebaute Strecke: übersetzter Name, außer er wurde im Editor geändert.
    TRACK_TITLE = !track ? trackName('gp') : builtin(bid) && (!track.title || track.title === TRACK_NAME[bid]) ? trackName(bid)
      : String(track.title || track.id).slice(0, 40);
    SP = smoothTrack();
    XT = (track && track.xt) || noExtras();
    SPEED = XT.opts.tempo >= 25 ? clamp(XT.opts.tempo, 25, 250) / 100 : 1;   // Tempo-Regler der Strecke
    if (params.get('bautest')) injectBauTest();   // nur zum Ansehen ohne Editor
    buildSections();
    BOX = makeBoxes();
    BOX.forEach(function (b) { b[2] = levelAt(b[0], b[1]); });
    trackKey = track ? keyOf(track.id, SURFACE, track.points, track.xt, track.world) : '';
    if (THREEready && scene) {
      if (trackGroup) scene.remove(trackGroup);
      boxMeshes.forEach(function (m) { scene.remove(m); });
      buildTrack(); buildBoxes();
    }
  }
  // Lobby-Wert → Streckenangabe ('' = Grand Prix, 'b:<id>' = eingebaut, sonst Studio-Strecke)
  function chosenTrack(want) {
    if (!want && !override('gp')) return null;
    if (!want || /^b:/.test(want)) {
      var b = builtin(want ? want.slice(2) : 'gp'), o = b && override(b.id);
      if (o) return { id: 'b:' + b.id, title: o.title, points: o.points, surface: o.surface, file: o.file, world: o.world, xt: o.xt };
      return b ? { id: want, title: trackName(b.id), points: b.points, surface: b.surface, world: b.world, xt: builtinXt(b) } : null;
    }
    return trackCache[want] || null;
  }
  // Läuft das Rennen auf einer anderen Strecke als der gerade gebauten? (Gäste, Wiedereinstieg)
  function syncTrack() {
    if (state.race && state.race.mode === 'stadt') { if (trackKey !== 'stadt') enterCity(); return; }
    if (CITY) leaveCity();
    var t = state.race && state.race.track;
    var surf = t && SURF[t.surface] ? t.surface : 'asphalt';
    var file = t && typeof t.file === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(t.file) ? t.file : '';
    var xt = file && trackCache[file] ? trackCache[file].xt : null;
    if (!file && t && /^b:/.test(t.id || '')) xt = builtinXt(builtin(t.id.slice(2)));
    var world = t && Array.isArray(t.world) ? worldOf({ size: { w: t.world[0], h: t.world[1] } }) : null;
    var key = t && Array.isArray(t.points) ? keyOf(t.id, surf, t.points, xt, world) : '';
    if (file && !xt && !syncTrack.loading[file]) {        // Extras der Strecke nachladen, dann neu bauen
      syncTrack.loading[file] = true;
      loadTrack(file, function () { trackKey = ''; });
    }
    if (key === trackKey) return;
    var pts = t ? validTrack({ arena: { kind: 'track', points: t.points } }, world || WORLD_DEF) : null;
    setTrack(pts ? { id: t.id, title: t.title, points: pts, surface: surf, xt: xt, world: world } : null);
    if (!pts) trackKey = key;                       // unbrauchbare Angabe nicht bei jedem Bild neu prüfen
  }
  syncTrack.loading = {};
  // Je Abschnitt (Wegpunkt i → i+1) Belag, halbe Breite und Banden; je Stützpunkt
  // von SP abgelegt, die Breite geglättet, damit Wechsel weich verlaufen.
  var SP_HW, SP_SURF, SP_WALL, SP_DECO, SP_BAU;     // gefüllt von buildSections()
  // Höhe der Fahrbahn je Stützpunkt (Überführung hoch, Unterführung tief, sonst 0)
  // und ob dort eine tiefere Fahrbahn darunter durchführt (SP_OVER: Brückenplatte).
  var SP_Y = [], SP_OVER = [];
  var LIFT = 125, DIP = 90, RAMP = 320, DECK = 10, LEVEL = 50;
  function buildSections() {
    var baseW = XT.opts.breite >= 100 ? clamp(XT.opts.breite, 100, 600) : ROAD;
    var mode0 = XT.opts.banden | 0;
    var secs = XT.sections.filter(function (q) { return q.from >= 0 && q.from < G; }).sort(function (a, b) { return a.from - b.from; });
    var seg = [], cur = null, k = 0;
    for (var i = 0; i < G; i++) {
      while (k < secs.length && secs[k].from <= i) cur = secs[k++];
      var surf = cur && cur.belag >= 1 && SURF_IDS[cur.belag - 1] ? SURF_IDS[cur.belag - 1] : SURFACE;
      var mode = cur && cur.banden ? cur.banden : mode0;
      var bau = cur ? (cur.bau | 0) : 0;
      // Brücke/Tunnel: Banden ZWANGSWEISE an (sonst fährt man ins Wasser bzw. in die Tunnelwand).
      seg.push({ surf: surf, hw: (cur && cur.breite >= 100 ? clamp(cur.breite, 100, 600) : baseW) / 2,
        wall: bau ? true : mode === 1 ? true : mode === 2 ? false : SURF[surf].wall, deco: mode !== 2, bau: bau });
    }
    var n = SP.length, raw = [];
    SP_HW = []; SP_SURF = []; SP_WALL = []; SP_DECO = []; SP_BAU = [];
    for (var j = 0; j < n; j++) {
      var q = seg[Math.floor(j / SUB) % G];
      raw.push(q.hw); SP_SURF.push(q.surf); SP_WALL.push(q.wall); SP_DECO.push(q.deco); SP_BAU.push(q.bau);
    }
    for (var p = 0; p < n; p++) {
      var sum = 0;
      for (var d = -SUB; d <= SUB; d++) sum += raw[(p + d + n) % n];
      SP_HW.push(sum / (2 * SUB + 1));
    }
    buildHeights();
  }
  // Rampen: innerhalb des Abschnitts steigt (fällt) die Fahrbahn über RAMP
  // Weltkoordinaten weich auf ihre Höhe; an den Abschnittsgrenzen ist sie bei 0.
  function buildHeights() {
    var n = SP.length, tgt = SP_BAU.map(function (b) { return b === 3 ? LIFT : b === 4 ? -DIP : 0; });
    var step = function (i, j) { return Math.hypot(SP[j][0] - SP[i][0], SP[j][1] - SP[i][1]); };
    SP_Y = []; SP_OVER = [];
    for (var i = 0; i < n; i++) {
      if (!tgt[i]) { SP_Y.push(0); continue; }
      var near = RAMP;
      [1, -1].forEach(function (dir) {
        for (var k = 1, d = 0, j = i; k < n && d < near; k++) {
          var nj = (i + dir * k + n) % n;
          d += step(j, nj); j = nj;
          if (tgt[j] !== tgt[i]) { near = Math.min(near, d); break; }
        }
      });
      var f = clamp(near / RAMP, 0, 1);
      SP_Y.push(tgt[i] * f * f * (3 - 2 * f));
    }
    // Fahrbahn über einer tieferen: Brückenplatte drunter, Banden zwingend an
    for (var a = 0; a < n; a++) {
      var over = false;
      for (var b = 0; b < n && !over; b++) {
        if (SP_Y[b] > SP_Y[a] - LEVEL) continue;
        over = step(a, b) < SP_HW[a] + SP_HW[b] + CURB * 2 + 20;
      }
      SP_OVER.push(over);
      if (over || SP_Y[a]) SP_WALL[a] = true;
    }
    // Gesetzte Objekte liegen auf der Fahrbahn, auf der sie stehen (sonst am Boden)
    XT.items.forEach(function (o) { o.h = levelAt(o.x, o.y); });
  }
  function levelAt(x, y) {
    var n = nearTrack(x, y);
    return n.d <= (SP_HW[n.i] || ROAD / 2) + CURB + 10 ? n.y : 0;
  }
  function surfOf(k) { return SURF[k._surf] || S; }
  // Debug (?bautest=1): markiert zwei Abschnitte als Tunnel bzw. Brücke, um den
  // Aufbau ohne Studio-Editor/Server anzusehen. Ohne den Parameter wirkungslos.
  function injectBauTest() {
    var mode = params.get('bautest'), g = G, sec = function (from, bau) { XT.sections.push({ from: from, belag: 0, breite: 0, banden: 0, bau: bau }); };
    if (mode === 'tunnel') { sec(1, 2); sec(Math.min(g - 1, 4), 0); }
    else if (mode === 'bridge') { sec(1, 1); sec(Math.min(g - 1, 4), 0); }
    else if (mode === 'hoch') { sec(1, 3); sec(Math.min(g - 1, 5), 0); }
    else if (mode === 'tief') { sec(1, 4); sec(Math.min(g - 1, 5), 0); }
    else { sec(Math.max(1, Math.floor(g * 0.18)), 2); sec(Math.floor(g * 0.36), 0); sec(Math.floor(g * 0.58), 1); sec(Math.floor(g * 0.78), 0); }
  }
  // Mitte des Segments a→b auf der geglätteten Linie (b ist immer a+1)
  function mid(a, b) { return SP[(a * SUB + SUB / 2) % SP.length].slice(); }

  var COLORS = ['#ff5a3c', '#4fd1c5', '#ffd166', '#8b5cf6', '#38bdf8', '#f472b6', '#a3e635', '#fb923c'];
  // Fahrer + Kart aus der gemeinsamen Studio-Sammlung (../../modelle/<name>.glb).
  // Jeder Spieler wählt in der Lobby erst seinen Charakter (CHARS, je Charakter nur
  // einmal), dann ein Kart (KARTS, frei wählbar). fahrer.js setzt den Charakter ins
  // Kart. Ohne eigene Kart-Wahl fährt jeder Charakter sein eigenes Kart (kart).
  // name = Eigenname (sprachneutral), color = Minimap-/Label-Farbe, emoji = Platzhalter,
  // falls das Vorschaubild (<model>.png) fehlt. Die Modellnamen werden zur Laufzeit
  // zusammengesetzt → sie stehen zusätzlich in game.json unter "models".
  var CHARS = [
    { model: 'leon-abenteurer', kart: 'raketen-flitzer',      color: '#ff5a3c', name: 'Leon',      emoji: '🧒', mod: [0, 1, 0, -1, 0] },
    { model: 'rook-wolf',       kart: 'doppelturbo',      color: '#2f74e0', name: 'Rook',      emoji: '🐺', mod: [1, 0, 0, 0, -1] },
    { model: 'vega-pilotin',    kart: 'goldkaefer',      color: '#ffd166', name: 'Vega',      emoji: '👩‍✈️', mod: [1, 0, 0, -1, 0] },
    { model: 'lyra-magierin',   kart: 'amethyst-renner',      color: '#a855f7', name: 'Lyra',      emoji: '🧙', mod: [0, 0, 1, -1, 0] },
    { model: 'krag-kroko',      kart: 'tarn-quad',      color: '#57b949', name: 'Krag',      emoji: '🐊', mod: [0, -1, 0, 1, 0] },
    { model: 'finn-fuchs',      kart: 'mandarine',      color: '#fb923c', name: 'Finn',      emoji: '🦊', mod: [0, 1, 0, 0, -1] },
    { model: 'zed-roboter',     kart: 'polarpfeil',       color: '#4fd1c5', name: 'Zed',       emoji: '🤖', mod: [1, -1, 0, 1, -1] },
    { model: 'nova-heldin',     kart: 'sonnen-flitzer',     color: '#f472b6', name: 'Nova',      emoji: '🦸', mod: [1, -1, 0, 0, 0] },
    { model: 'seraphine-elfe',  kart: 'smaragd-pfeil', color: '#84cc16', name: 'Seraphine', emoji: '🧝', mod: [0, 0, 1, -1, 0] },
    { model: 'brom-zwerg',      kart: 'kupfer-quad',      color: '#92400e', name: 'Brom',      emoji: '🪓', mod: [-1, -1, 0, 1, 1] },
    { model: 'bruno-baer',      kart: 'blaubeere',     color: '#1e3a8a', name: 'Bruno',     emoji: '🐻', mod: [0, -1, -1, 1, 1] },
    { model: 'bao-panda',       kart: 'feuer-quad',      color: '#dc2626', name: 'Bao',       emoji: '🐼', mod: [0, -1, 0, 1, 0] },
    { model: 'falko-adler',     kart: 'himmelsstuermer',     color: '#818cf8', name: 'Falko',     emoji: '🦅', mod: [1, 0, 0, -1, 0] },
    { model: 'lina-mechi',      kart: 'wespe', color: '#facc15', name: 'Lina',      emoji: '🔧', mod: [0, 1, 0, 0, -1] },
    { model: 'grimm-eber',      kart: 'lila-hornisse',      color: '#7c3aed', name: 'Grimm',     emoji: '🐗', mod: [1, -1, 0, 1, -1] }
  ];
  // Fahrer-Einfluss (2026-11-29): mod = [Tempo, Beschl., Handling, Gewicht, Gelände] je -1/0/+1, Summe 0.
  // Wirkt mit DRIVER_MOD (Anteil eines Kart-Punkts) auf die Fahrzeugwerte: schwere Fahrer (Bär, Eber, Zwerg,
  // Kroko, Roboter …) schieben Leichte besser weg, beschleunigen dafür langsamer; Leichte umgekehrt.
  var DRIVER_MOD = 0.6;
  function combinedStats(kst, charModel) {
    var c = charByModel(charModel), m = (c && c.mod) || [0, 0, 0, 0, 0];
    return (kst || [3, 3, 3, 3, 3]).map(function (n, i) { return Math.round((n + m[i] * DRIVER_MOD) * 100) / 100; });
  }
  // Fahrzeuge: 15 Karts + 15 Quads (Studio-Gruppe „Quads“) + 13 Motorräder (alle aus der Studio-Sammlung, fahrerlos).
  // st = [Tempo, Beschleunigung, Handling, Gewicht, Gelände], je 1–5, Summe immer 15
  // (keins ist einfach besser, nur anders). Wirkung: vehStats() / drive().
  var KARTS = [
    { model: 'raketen-flitzer', name: 'Raketen-Flitzer', st: [5, 3, 2, 3, 2] },
    { model: 'doppelturbo', name: 'Doppelturbo', st: [5, 4, 2, 2, 2] },
    { model: 'goldkaefer', name: 'Goldkäfer', st: [3, 3, 3, 3, 3] },
    { model: 'amethyst-renner', name: 'Amethyst-Renner', st: [4, 3, 4, 2, 2] },
    { model: 'tarn-quad', name: 'Tarn-Quad', st: [2, 3, 2, 3, 5] },
    { model: 'mandarine', name: 'Mandarine', st: [3, 4, 4, 2, 2] },
    { model: 'polarpfeil', name: 'Polarpfeil', st: [4, 2, 3, 3, 3] },
    { model: 'sonnen-flitzer', name: 'Sonnen-Flitzer', st: [3, 5, 3, 2, 2] },
    { model: 'smaragd-pfeil', name: 'Smaragd-Pfeil', st: [4, 2, 5, 2, 2] },
    { model: 'kupfer-quad', name: 'Kupfer-Quad', st: [2, 2, 2, 5, 4] },
    { model: 'blaubeere', name: 'Blaubeere', st: [2, 4, 4, 3, 2] },
    { model: 'feuer-quad', name: 'Feuer-Quad', st: [3, 3, 2, 3, 4] },
    { model: 'himmelsstuermer', name: 'Himmelsstürmer', st: [5, 2, 3, 3, 2] },
    { model: 'wespe', name: 'Wespe', st: [3, 5, 4, 1, 2] },
    { model: 'lila-hornisse', name: 'Lila Hornisse', st: [4, 4, 3, 2, 2] },
    { model: 'bauern-quad', name: 'Bauern-Quad', st: [2, 3, 2, 4, 4] },
    { model: 'bergwacht-quad', name: 'Bergwacht-Quad', st: [2, 3, 3, 2, 5] },
    { model: 'bonbon-quad', name: 'Bonbon-Quad', st: [3, 5, 4, 1, 2] },
    { model: 'eis-quad', name: 'Eis-Quad', st: [3, 3, 4, 2, 3] },
    { model: 'feuerwehr-quad', name: 'Feuerwehr-Quad', st: [3, 2, 2, 5, 3] },
    { model: 'glut-quad', name: 'Glut-Quad', st: [4, 4, 2, 3, 2] },
    { model: 'gold-quad', name: 'Gold-Quad', st: [4, 3, 3, 3, 2] },
    { model: 'mond-quad', name: 'Mond-Quad', st: [3, 3, 3, 1, 5] },
    { model: 'neon-quad', name: 'Neon-Quad', st: [4, 4, 4, 1, 2] },
    { model: 'ozean-quad', name: 'Ozean-Quad', st: [3, 2, 4, 3, 3] },
    { model: 'polizei-quad', name: 'Polizei-Quad', st: [5, 3, 3, 2, 2] },
    { model: 'ranger-quad', name: 'Ranger-Quad', st: [2, 2, 3, 3, 5] },
    { model: 'renn-quad', name: 'Renn-Quad', st: [5, 4, 3, 1, 2] },
    { model: 'sumpf-quad', name: 'Sumpf-Quad', st: [1, 3, 3, 3, 5] },
    { model: 'wuesten-quad', name: 'Wüsten-Quad', st: [3, 3, 2, 2, 5] },
    { model: 'streetfighter', name: 'Streetfighter', bike: 1, st: [4, 5, 3, 1, 2] },
    { model: 'minz-roller', name: 'Minz-Roller', bike: 1, st: [2, 5, 5, 1, 2] },
    { model: 'kirsch-chopper', name: 'Kirsch-Chopper', bike: 1, st: [3, 2, 2, 5, 3] },
    { model: 'wildleder-cruiser', name: 'Wildleder-Cruiser', bike: 1, st: [4, 2, 2, 4, 3] },
    { model: 'tarn-enduro', name: 'Tarn-Enduro', bike: 1, st: [2, 4, 3, 1, 5] },
    { model: 'flammen-chopper', name: 'Flammen-Chopper', bike: 1, st: [5, 2, 2, 4, 2] },
    { model: 'safari-enduro', name: 'Safari-Enduro', bike: 1, st: [3, 3, 3, 2, 4] },
    { model: 'werkstatt-bike', name: 'Werkstatt-Bike', bike: 1, st: [3, 3, 3, 3, 3] },
    { model: 'reise-tourer', name: 'Reise-Tourer', bike: 1, st: [4, 2, 3, 4, 2] },
    { model: 'goldkapsel', name: 'Goldkapsel', bike: 1, st: [5, 3, 3, 2, 2] },
    { model: 'blauer-sturmvogel', name: 'Blauer Sturmvogel', bike: 1, st: [5, 4, 3, 1, 2] },
    { model: 'tuerkis-scrambler', name: 'Türkis-Scrambler', bike: 1, st: [3, 3, 4, 2, 3] },
    { model: 'robo-trike', name: 'Robo-Trike', bike: 1, st: [3, 3, 2, 4, 3] },
    { model: 'feuer-monstertruck', name: 'Feuer-Monster', truck: 1, st: [4, 3, 2, 4, 2] },
    { model: 'polizei-monstertruck', name: 'Polizei-Monster', truck: 1, st: [4, 3, 3, 3, 2] },
    { model: 'feuerwehr-monstertruck', name: 'Feuerwehr-Monster', truck: 1, st: [3, 2, 2, 5, 3] },
    { model: 'eis-monstertruck', name: 'Eis-Monster', truck: 1, st: [3, 3, 3, 3, 3] },
    { model: 'tarn-monstertruck', name: 'Tarn-Monster', truck: 1, st: [2, 2, 3, 3, 5] },
    { model: 'bonbon-monstertruck', name: 'Bonbon-Monster', truck: 1, st: [3, 4, 3, 2, 3] },
    { model: 'neon-monstertruck', name: 'Neon-Monster', truck: 1, st: [4, 4, 2, 2, 3] },
    { model: 'dino-monstertruck', name: 'Dino-Monster', truck: 1, st: [2, 3, 2, 5, 3] }
  ];
  // Fahrzeugklassen: wirken ZUSÄTZLICH zu den Einzelwerten (st). Quads zählen als Kart.
  //  Kart: driftet am besten (Funkenstufen schneller, längerer Boost, kaum Tempoverlust).
  //  Motorrad: schnell, spritzig, wendig – aber sehr leicht (wird weggeschubst, plattgefahren).
  //  Monstertruck: lahm beim Anfahren, weniger Spitze, schwammig (träge Lenkung, rutscht nach),
  //  dafür sehr schwer und fährt andere Klassen platt (FLAT_MS lang).
  var VCLASS = {
    kart: { top: 1, acc: 1, turn: 1, grip: 1, mass: 1, dCharge: 1.4, dBoost: 1.25, dDrag: 0.4, dGrip: 0.65, lag: 0 },
    bike: { top: 1.05, acc: 1.22, turn: 1.12, grip: 1.08, mass: 0.5, dCharge: 1, dBoost: 1, dDrag: 1, dGrip: 0.55, lag: 0 },
    truck: { top: 0.92, acc: 0.7, turn: 0.82, grip: 0.6, mass: 2.4, dCharge: 0.7, dBoost: 0.8, dDrag: 1.4, dGrip: 0.5, lag: 3.2 }
  };
  function vclassOf(v) { return v && v.truck ? 'truck' : v && v.bike ? 'bike' : 'kart'; }
  var FLAT_MS = 2800, FLAT_IMMUNE = 1200;   // plattgefahren: Dauer, danach kurz geschützt
  function isFlat(k, t) { return t < (k.flatUntil || 0); }
  var STAT_KEYS = ['speed', 'accel', 'handling', 'weight', 'offroad'];
  var STAT_ICON = ['🏁', '⚡', '🎯', '🏋️', '⛰️'];
  // Fahrzeugwerte → Faktoren für die Physik (3 = neutral).
  function vehStats(k) {
    var st = (k && k.st) || [3, 3, 3, 3, 3], c = VCLASS[vclassOf(k)];
    return {
      top: (1 + (st[0] - 3) * 0.045) * c.top,      // Höchsttempo ±9 %
      acc: (1 + (st[1] - 3) * 0.14) * c.acc,       // Beschleunigung ±28 %
      turn: (1 + (st[2] - 3) * 0.09) * c.turn,     // Lenkrate ±18 %
      grip: (1 + (st[2] - 3) * 0.12) * c.grip,     // Haftung (Fahrtrichtung folgt der Nase)
      mass: (0.6 + st[3] * 0.2) * c.mass,          // Kart-Stöße: schwer schiebt leicht weg
      off: (st[4] - 3),                             // Gelände: -2…+2
      cls: c
    };
  }
  function charByModel(m) {
    for (var i = 0; i < CHARS.length; i++) if (CHARS[i].model === m) return CHARS[i];
    return null;
  }
  function kartByModel(m) {
    for (var i = 0; i < KARTS.length; i++) if (KARTS[i].model === m) return KARTS[i];
    return null;
  }
  // Charakter für einen Bot wählen: möglichst den zum Startplatz passenden, sonst den
  // ersten noch freien (so doppelt sich ein Bot nicht mit einem gewählten Spieler).
  function freeChar(idx, taken) {
    var d = CHARS[idx % CHARS.length];
    if (d && !taken[d.model]) return d.model;
    for (var i = 0; i < CHARS.length; i++) if (!taken[CHARS[i].model]) return CHARS[i].model;
    return d ? d.model : null;
  }
  // Kart für einen Bot: das eigene des Charakters, falls frei, sonst ein freies.
  function freeKart(ch, used, cls) {
    var c = charByModel(ch), d = c && c.kart;
    if (cls === 'bike' || cls === 'truck') {   // Motorrad/Truck: eines, das noch keiner fährt (Startwert nach Charakter gestreut)
      var bs = KARTS.filter(function (v) { return vclassOf(v) === cls; }), o = Math.max(0, CHARS.indexOf(c));
      for (var j = 0; j < bs.length; j++) { var m = bs[(o + j) % bs.length].model; if (!used[m]) return m; }
    }
    if (d && !used[d]) return d;
    for (var i = 0; i < KARTS.length; i++) if (!used[KARTS[i].model]) return KARTS[i].model;
    return d || KARTS[0].model;
  }
  var ITEMS = ['boost', 'shield', 'oil', 'lightning', 'rocket', 'boost3', 'magnet', 'paint', 'spring', 'shock', 'nails'];
  var ITEM_ICON = { boost: '🚀', shield: '🛡️', oil: '🛢️', lightning: '⚡', rocket: '🧨', boost3: '🔥',
    magnet: '🧲', paint: '🎨', spring: '🦘', shock: '💥', nails: '📌' };
  // Wirkung der Gegenstände (Zeiten in ms). strong = eher für Hintere (Platzierungs-Gewichtung in randomItem).
  var ITEM_CFG = {
    boost: { weight: 1.2, dur: 1600, push: 1.4 },
    shield: { weight: 0.9, dur: 4500 },
    oil: { weight: 1, life: 9000, spin: 850, keep: 0.4, radius: 46 },
    lightning: { weight: 0.35, dur: 1600, slow: 0.5, strong: true },
    rocket: { weight: 0.9, speed: 820, turn: 4.2, life: 3200, hitR: 38, spin: 900, keep: 0.3, strong: true },  // Zielrakete auf den Vordermann
    boost3: { weight: 0.55, uses: 3, dur: 1000, strong: true },                    // Dreifach-Turbo (3 kurze Stöße)
    magnet: { weight: 0.7, dur: 3000, range: 750, top: 1.22, strong: true },        // zieht zum Kart voraus
    paint: { weight: 0.7, dur: 3200 },                                              // Farbbombe: kleckst Fahrern vor dir auf die Sicht
    spring: { weight: 0.8, dur: 750, height: 46, push: 1.12 },                      // Sprungfeder: hüpft über Fallen/Raketen/Karts
    shock: { weight: 0.7, radius: 240, spin: 650, keep: 0.45 },                     // Donnerschlag: wirft Karts im Umkreis aus der Bahn
    nails: { weight: 0.9, life: 10000, slow: 1500, radius: 44 }                     // Nagelbrett hinter dir: bremst statt zu drehen
  };
  var BOX_RESPAWN = 4000;
  // place01: 0 = Führender … 1 = Letzter. Starke Items öfter für Hintere, Verteidigung öfter vorn.
  function randomItem(place01) {
    var pl = place01 == null ? 0.5 : place01, ws = [], sum = 0;
    ITEMS.forEach(function (it) {
      var c = ITEM_CFG[it], w = c.weight * (c.strong ? 0.35 + pl * 1.3 : 1.15 - pl * 0.4);
      ws.push(w); sum += w;
    });
    if (sum <= 0) return null;
    var r = Math.random() * sum;
    for (var i = 0; i < ITEMS.length; i++) { r -= ws[i]; if (r < 0) return ITEMS[i]; }
    return ITEMS[ITEMS.length - 1];
  }

  var BOT_NAMES = ['Turbo', 'Nitro', 'Blitz', 'Rocket', 'Ziggy', 'Comet', 'Bolt', 'Dash'];

  // ------------------------------------------------------------------- Zustand
  // Wiedereinstieg (Neuladen; angemeldet auch nach Absturz in neuem Tab) über BFNetz — die alte ID kommt mit.
  var _wieder = window.BFNetz.wiedereinstieg(GAME);
  var clientId = (_wieder && _wieder.id) || sessionStorage.getItem('stk.clientId')
    || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
  sessionStorage.setItem('stk.clientId', clientId);

  var role = 'guest', ws = null, hasCreatedRoom = false;
  var joinTimer = null, reconnectTimer = null, simTimer = null, pingTimer = null;
  var botCount = 2;

  function initialState() {
    return { phase: 'menu', room: '', players: [], bots: 0, tempo: 100, botLevel: 1, gpMode: '', gpRaces: 4, gp: null, race: null };
  }
  var state = initialState();

  // Lokale Eingabe (Host wie Gast). Gast sendet Änderungen an den Host.
  var localInput = { steer: 0, throttle: 0, brake: 0, drift: 0 };
  var keyState = {};

  // Host: letzte Eingaben & Lebenszeichen je Client.
  var inputs = {};   // clientId -> {steer,throttle,brake}
  var lastSeen = {}; // clientId -> ms

  // Gast: Interpolationspuffer (Snapshots mit Host-Zeitstempel race.simT).
  var snapA = null, snapB = null, snapBuf = [], hostOff = null;
  // Host: Lage vor dem letzten Simulationsschritt → Zwischenbilder pro Frame.
  var hostPrev = {}, hostTickAt = 0, netTick = 0;

  // -------------------------------------------------------------------- Helfer
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var makeRoom = function () { return window.BFNetz.neuerRaum(); };
  var nameVal = function () { return ((menu && menu.wahl().name) || tr('stk.defaultName', {}, 'Fahrer')).trim().slice(0, 24); };
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
  function angLerp(a, b, t) { var d = b - a; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; return a + d * t; }
  function now() { return Date.now(); }
  function norm(x, y) { var l = Math.hypot(x, y) || 1; return [x / l, y / l]; }

  function toast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  // kleiner, selbstgebauter Klang (kein externer Asset)
  var AC = null;
  function beep(freq, dur, type, gain) {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.value = gain == null ? 0.05 : gain;
      o.connect(g); g.connect(AC.destination);
      o.start(); g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + (dur || 0.12));
      o.stop(AC.currentTime + (dur || 0.12) + 0.02);
    } catch (e) {}
  }

  // ----------------------------------------------------------- Studio-Töne
  // Musik + Effekte liegen als Rezept in sounds/*.json (im Ton-Studio
  // editierbar) und werden über BrettStudioSound erzeugt. Der Motor ist ein
  // mitlaufender Synth (Tonhöhe folgt flüssig dem Tempo) – das kann ein
  // Rezept-Loop nicht nahtlos –, nutzt aber denselben Ton-Bus, sodass
  // Stummschaltung und Lautstärkeregler der Seite greifen.
  var SND = (function () {
    var API = window.BrettStudioSound || null;
    var ALL = ['item', 'turbo', 'schild', 'blitz', 'oel', 'rempeln', 'kratzen', 'count', 'los', 'ziel', 'menu', 'rennen',
      'rakete', 'knall', 'feder', 'magnet', 'farbe', 'naegel', 'muenze', 'aufgabe'];
    if (API) { try { API.preload(ALL.map(function (n) { return 'sounds/' + n; })); } catch (e) {} }
    // Spiel-eigene Dämpfung ZUSÄTZLICH zu den Seiten-Lautstärkereglern: alles war
    // insgesamt zu laut (Nutzerwunsch 2026-10-22). Pro Kategorie nachjustierbar.
    var SFX_VOL = 0.5, MUSIC_VOL = 0.42, ENGINE_VOL = 0.4;
    var cool = {};
    function sfx(name, minGap) {
      if (!API) return;
      var t = performance.now();
      if (minGap && cool[name] && t - cool[name] < minGap) return;
      cool[name] = t;
      try { API.play('sounds/' + name, { volume: SFX_VOL }); } catch (e) {}
    }
    var curName = null, curHandle = null;
    function music(name) {
      if (!API || curName === name) return;
      curName = name;
      if (curHandle) { try { curHandle.stop(1.2); } catch (e) {} curHandle = null; }
      API.load('sounds/' + name).then(function (s) {
        if (curName !== name) { return; }
        try { curHandle = s.play({ loop: true, fade: 1.2, volume: MUSIC_VOL }); } catch (e) {}
      }).catch(function () {});
    }
    function stopMusic(fade) {
      curName = null;
      if (curHandle) { try { curHandle.stop(fade == null ? 1.5 : fade); } catch (e) {} curHandle = null; }
    }
    // --- Mitlaufender Motor + Drift-Reifen ---
    // Motor = Zündpuls-Modell eines Benzinmotors: eine Sägezahn-Pulsfolge mit
    // der Zündrate (Drehzahl) läuft durch Soft-Clip (Grit/Knall) und parallele
    // Bandpass-"Formanten" (Resonanzkörper = der Blechton des Auspuffs), dazu
    // im Takt der Zündung pulsierendes Auspuff-Rauschen. Bei niedriger Drehzahl
    // hört man einzelne Schläge ("brapp-brapp"), bei hoher verschmelzen sie zum
    // Schnarren. Liegt eine echte Aufnahme sounds/motor.json vor und MOTOR_CLIP
    // ist an, wird STATTDESSEN diese Schleife mit tempoabhängiger Abspielrate
    // genutzt (klingt wie ein echtes Kart) — siehe tryMotorClip().
    var MOTOR_CLIP = false;   // auf true, sobald sounds/motor.json (Aufnahme) existiert
    var ENG = null;
    function noiseBuf(ctx) {
      var b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return b;
    }
    function softCurve(k) {
      var n = 1024, c = new Float32Array(n);
      for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x); }
      return c;
    }
    // Ein Puffer aus 12 Zündschlägen (je 25 ms bei Rate 1), jeder leicht anders → kein steriler Ton.
    var CYC = null;
    function engineCycleBuf(ctx) {
      if (CYC && CYC.sampleRate === ctx.sampleRate) return CYC;
      var sr = ctx.sampleRate, per = Math.round(sr / 40), n = per * 12;
      var b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), TAU = Math.PI * 2;
      var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
      var lpN = 0;
      for (var c = 0; c < 12; c++) {
        var st = c * per + Math.round((rnd() - 0.5) * per * 0.06), amp = 0.82 + rnd() * 0.3;
        var f1 = 150 * (0.97 + rnd() * 0.06), f2 = 410 * (0.95 + rnd() * 0.1), f3 = 980 * (0.93 + rnd() * 0.14);
        for (var i = 0; i < per * 1.6; i++) {
          var j = st + i; if (j < 0) j += n; j %= n;
          var tt = i / sr;
          lpN += ((rnd() * 2 - 1) - lpN) * 0.35;                       // weiches Rauschen
          var v = Math.sin(TAU * f1 * tt) * Math.exp(-tt / 0.009) * 0.9   // Brust/Auspuff
                + Math.sin(TAU * f2 * tt + 0.6) * Math.exp(-tt / 0.0045) * 0.5
                + Math.sin(TAU * f3 * tt + 1.3) * Math.exp(-tt / 0.0018) * 0.22
                + lpN * Math.exp(-tt / 0.0025) * 0.35;                    // Zündknall
          d[j] += v * amp * 0.55;
        }
      }
      var pk = 0; for (var k = 0; k < n; k++) pk = Math.max(pk, Math.abs(d[k]));
      for (k = 0; k < n; k++) d[k] = Math.tanh(d[k] / pk * 1.3) * 0.8;      // sanft verdichten
      CYC = b; return b;
    }
    function engineStart() {
      if (!API || ENG || !API.engine) return;
      try {
        var E = API.engine, ctx = E.context(), dest = E.out('sfx');
        // 3. Fassung (2026-11-29, Nutzer: „ziemlich nervig“): kein Sägezahn-Schnarren und kein
        // Rechteck-Knattern mehr. Weiches, tiefes Brummen: zwei leicht verstimmte Dreiecke +
        // Sinus-Unterton, sanft pulsierend (Sinus statt Rechteck), dunkler Tiefpass, nur ein
        // Hauch Rau-Anteil. Leiser im Leerlauf, Tonhöhe steigt mit dem Tempo nur mäßig.
        // 4. Fassung (2026-11-30): die 3. war zu tief (25–140 Hz hinter 340-Hz-Tiefpass) → auf
        // Handy-/Laptop-Lautsprechern unhörbar. Jetzt liegt der hörbare Anteil bei 150–1500 Hz:
        // warmes Summen (Dreieck f + Sägezahn 2f, weich gefiltert, Tiefpass folgt der Drehzahl),
        // sanftes Pulsieren im Zündtakt, leises Luftrauschen. Weiterhin kein hartes Schnarren.
        // 5. Fassung (2026-11-30, Nutzer: „wieder derselbe, nervig“): KEINE Dauer-Oszillatoren mehr.
        // Arcade-Kart-Technik: ein kurzer Puffer mit einzelnen Zündschlägen eines kleinen
        // Einzylinders (gedämpfte Resonanzen + Rauschstoß, je Schlag leicht anders) läuft als
        // Schleife; das Tempo dreht nur die Abspielrate hoch („brrrm“ statt Summton). Gas = Last:
        // heller + lauter beim Beschleunigen, weich beim Rollen; konstantes Vollgas wird etwas leiser.
        var master = ctx.createGain(); master.gain.value = 0.0001; master.connect(dest);
        var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.5; lp.connect(master);
        var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 75; hp.Q.value = 0.5; hp.connect(lp);
        var cyc = ctx.createBufferSource(); cyc.buffer = engineCycleBuf(ctx); cyc.loop = true; cyc.connect(hp);
        // leises Luftrauschen (Ansaugen/Fahrtwind), steigt mit Tempo
        var nz = ctx.createBufferSource(); nz.buffer = noiseBuf(ctx); nz.loop = true;
        var nlp = ctx.createBiquadFilter(); nlp.type = 'bandpass'; nlp.frequency.value = 900; nlp.Q.value = 0.6; nz.connect(nlp);
        var air = ctx.createGain(); air.gain.value = 0.0; nlp.connect(air); air.connect(master);

        // Drift-Reifen (immer vorhanden, Pegel per skid)
        var sk = ctx.createGain(); sk.gain.value = 0.0001; sk.connect(dest);
        var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 4; bp.connect(sk);
        var dn = ctx.createBufferSource(); dn.buffer = noiseBuf(ctx); dn.loop = true; dn.connect(bp);

        // Handbremsen-Drift (2026-11-29): Reifenquietschen auf festem Belag = zwei enge
        // Rauschbänder + leiser, vibrierender Pfeifton; auf losem Belag (Kies/Sand/Schnee)
        // stattdessen ein körniges Schleifen. Pegel/Tonhöhe per driftUpdate().
        var dq = ctx.createGain(); dq.gain.value = 0.0001; dq.connect(dest);
        var dqLp = ctx.createBiquadFilter(); dqLp.type = 'lowpass'; dqLp.frequency.value = 3200; dqLp.Q.value = 0.4; dqLp.connect(dq);
        var dqN = ctx.createBufferSource(); dqN.buffer = noiseBuf(ctx); dqN.loop = true; dqN.playbackRate.value = 0.93;
        var dqB1 = ctx.createBiquadFilter(); dqB1.type = 'bandpass'; dqB1.frequency.value = 1150; dqB1.Q.value = 9;
        var dqB2 = ctx.createBiquadFilter(); dqB2.type = 'bandpass'; dqB2.frequency.value = 1720; dqB2.Q.value = 11;
        var dqG1 = ctx.createGain(); dqG1.gain.value = 1.6; var dqG2 = ctx.createGain(); dqG2.gain.value = 1.0;
        dqN.connect(dqB1); dqN.connect(dqB2); dqB1.connect(dqG1); dqB2.connect(dqG2); dqG1.connect(dqLp); dqG2.connect(dqLp);
        var dqT = ctx.createOscillator(); dqT.type = 'triangle'; dqT.frequency.value = 1150;
        var dqTg = ctx.createGain(); dqTg.gain.value = 0.05; dqT.connect(dqTg); dqTg.connect(dqLp);
        var dqV = ctx.createOscillator(); dqV.type = 'sine'; dqV.frequency.value = 7.5;
        var dqVg = ctx.createGain(); dqVg.gain.value = 22; dqV.connect(dqVg); dqVg.connect(dqT.frequency); dqVg.connect(dqB1.frequency);
        // unruhiges Flattern der Lautstärke (Reifen hakt/greift)
        var dqW = ctx.createOscillator(); dqW.type = 'sine'; dqW.frequency.value = 11;
        var dqWg = ctx.createGain(); dqWg.gain.value = 0.25; dqW.connect(dqWg);
        var dqAm = ctx.createGain(); dqAm.gain.value = 1; dqWg.connect(dqAm.gain);
        dqLp.disconnect(); dqLp.connect(dqAm); dqAm.connect(dq);
        var gr = ctx.createGain(); gr.gain.value = 0.0001; gr.connect(dest);
        var grN = ctx.createBufferSource(); grN.buffer = noiseBuf(ctx); grN.loop = true; grN.playbackRate.value = 0.6;
        var grLp = ctx.createBiquadFilter(); grLp.type = 'lowpass'; grLp.frequency.value = 1100; grLp.Q.value = 0.7;
        var grHp = ctx.createBiquadFilter(); grHp.type = 'highpass'; grHp.frequency.value = 180;
        var grAm = ctx.createGain(); grAm.gain.value = 0.8;
        var grO = ctx.createOscillator(); grO.type = 'sawtooth'; grO.frequency.value = 23;
        var grOg = ctx.createGain(); grOg.gain.value = 0.45; grO.connect(grOg); grOg.connect(grAm.gain);
        grN.connect(grHp); grHp.connect(grLp); grLp.connect(grAm); grAm.connect(gr);

        cyc.start(); nz.start(); dn.start();
        dqN.start(); dqT.start(); dqV.start(); dqW.start(); grN.start(); grO.start();
        ENG = { ctx: ctx, dest: dest, master: master, lp: lp, cyc: cyc, air: air, nlp: nlp, load: 0, lastSp: 0, steady: 0,
          lastT: ctx.currentTime, osc: [cyc, nz, dn, dqN, dqT, dqV, dqW, grN, grO],
          dq: dq, dqB1: dqB1, dqB2: dqB2, dqT: dqT, dqLp: dqLp, gr: gr, grLp: grLp, grO: grO,
          sk: sk, bp: bp, clip: null, clipTried: false };
        tryMotorClip();
      } catch (e) { ENG = null; }
    }
    // Optional: echte Motor-Aufnahme sounds/motor.json (kind "clip") als Schleife
    // mit tempoabhängiger Abspielrate; der Synth wird dann stumm gedreht.
    function tryMotorClip() {
      if (!ENG || !MOTOR_CLIP || ENG.clipTried) return;
      ENG.clipTried = true;
      API.load('sounds/motor').then(function (s) {
        if (!ENG || ENG.clip || !s || s.kind !== 'clip' || !s.buffer) return;
        var ctx = ENG.ctx, cg = ctx.createGain(); cg.gain.value = 0.0001; cg.connect(ENG.dest);
        var h = API.engine.playClipInto(ctx, s.buffer, s.def, cg, ctx.currentTime + 0.02, { loop: true, rate: 1 });
        try { ENG.master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25); } catch (e) {}
        ENG.clip = { src: h.src, gain: cg };
      }).catch(function () {});
    }
    function engineUpdate(sp01, boosting, skid01, gas) {
      if (!ENG) return;
      var ctx = ENG.ctx, t = ctx.currentTime;
      if (ENG.clip) {
        var rate = 0.7 + sp01 * 1.6 + (boosting ? 0.3 : 0);
        try { ENG.clip.src.playbackRate.setTargetAtTime(rate, t, 0.08); } catch (e) {}
        ENG.clip.gain.gain.setTargetAtTime((0.5 + sp01 * 0.5) * ENGINE_VOL, t, 0.1);
      } else {
        // Abspielrate 1 = 40 Zündungen/s (Leerlauf ~46/s, Vollgas ~118/s, Turbo ~132/s).
        var dt = Math.max(0.001, Math.min(0.2, t - ENG.lastT)); ENG.lastT = t;
        var acc = (sp01 - ENG.lastSp) / dt; ENG.lastSp = sp01;
        var want = gas ? 1 : Math.max(0, Math.min(1, acc * 2));
        ENG.load += (want - ENG.load) * Math.min(1, dt * 6);
        ENG.steady = (gas && sp01 > 0.85 && acc < 0.05) ? Math.min(1, ENG.steady + dt / 3) : Math.max(0, ENG.steady - dt * 2);
        var rate = 1.15 + sp01 * 1.8 + (boosting ? 0.35 : 0) + ENG.load * 0.08;
        ENG.cyc.playbackRate.setTargetAtTime(rate, t, 0.09);
        ENG.lp.frequency.setTargetAtTime(700 + sp01 * 900 + ENG.load * 900 + (boosting ? 500 : 0), t, 0.12);
        ENG.nlp.frequency.setTargetAtTime(700 + sp01 * 1300, t, 0.2);
        ENG.air.gain.setTargetAtTime(0.008 + sp01 * 0.04, t, 0.2);
        var lvl = (0.42 + sp01 * 0.18 + ENG.load * 0.22 + (boosting ? 0.08 : 0)) * (1 - ENG.steady * 0.3);
        ENG.master.gain.setTargetAtTime(lvl * ENGINE_VOL, t, 0.12);
      }
      var sk = Math.max(0, Math.min(1, skid01));
      ENG.sk.gain.setTargetAtTime(sk * 0.22 * ENGINE_VOL, t, sk > 0.05 ? 0.03 : 0.12);
      ENG.bp.frequency.setTargetAtTime(2200 + sk * 1400, t, 0.05);
    }
    // Drift-Geräusch: on = Handbremsen-Drift läuft, lvl 0…3 (Funkenstufe), loose = loser Belag.
    function driftUpdate(on, lvl, loose, sp01) {
      if (!ENG || !ENG.dq) return;
      var t = ENG.ctx.currentTime, v = on ? (0.55 + sp01 * 0.45) : 0;
      var sq = on && !loose ? v * (0.13 + lvl * 0.02) : 0, gv = on && loose ? v * 0.2 : 0;
      ENG.dq.gain.setTargetAtTime(Math.max(0.0001, sq * ENGINE_VOL * 2), t, on ? 0.04 : 0.09);
      ENG.gr.gain.setTargetAtTime(Math.max(0.0001, gv * ENGINE_VOL * 2), t, on ? 0.05 : 0.12);
      var f = 1050 + lvl * 140 + sp01 * 120;   // je Stufe etwas höher
      ENG.dqB1.frequency.setTargetAtTime(f, t, 0.1);
      ENG.dqB2.frequency.setTargetAtTime(f * 1.5, t, 0.1);
      ENG.dqT.frequency.setTargetAtTime(f, t, 0.1);
      ENG.grLp.frequency.setTargetAtTime(800 + sp01 * 700, t, 0.1);
      ENG.grO.frequency.setTargetAtTime(16 + sp01 * 18, t, 0.1);
    }
    // Kurzer heller „Pling“ beim Erreichen einer neuen Drift-Stufe (Boost geladen).
    function driftPing(lvl) {
      if (!ENG) return;
      try {
        var ctx = ENG.ctx, t = ctx.currentTime, g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09 * ENGINE_VOL * 2, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32); g.connect(ENG.dest);
        [1, 1.5].forEach(function (m, i) {
          var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = (660 + lvl * 220) * m;
          var og = ctx.createGain(); og.gain.value = i ? 0.35 : 0.8; o.connect(og); og.connect(g);
          o.start(t + i * 0.05); o.stop(t + 0.4);
        });
      } catch (e) {}
    }
    function engineStop() {
      if (!ENG) return;
      var e = ENG; ENG = null;
      try {
        e.master.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.12);
        e.sk.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.1);
        if (e.dq) { e.dq.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.08); e.gr.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.08); }
        if (e.clip) { try { e.clip.gain.gain.setTargetAtTime(0.0001, e.ctx.currentTime, 0.12); } catch (x) {} }
        setTimeout(function () {
          for (var i = 0; i < e.osc.length; i++) { try { e.osc[i].stop(); } catch (x) {} }
          try { if (e.clip) e.clip.src.stop(); } catch (x) {}
        }, 350);
      } catch (x) {}
    }
    return { on: !!API, sfx: sfx, music: music, stopMusic: stopMusic,
      engineStart: engineStart, engineUpdate: engineUpdate, engineStop: engineStop,
      driftUpdate: driftUpdate, driftPing: driftPing };
  })();

  // Eigenes Kart: Zustandswechsel → Effekt, Tempo/Schräglauf → Motor & Drift.
  // Läuft auf Host UND Gast gleich (aus der Snapshot-Sicht viewKarts).
  var sndPrev = null, sndAngle = 0, sndAngT = 0, sndDriftLvl = 0;
  function localSound(me, t) {
    if (!SND.on) return;
    if (!me || state.phase !== 'playing') { sndPrev = null; sndAngT = 0; SND.engineStop(); return; }
    SND.engineStart();
    var pt = performance.now();
    var sp01 = Math.max(0, Math.min(1, Math.abs(me.speed || 0) / MAX));
    var boosting = t < (me.boostUntil || 0);
    var da = 0;
    if (sndAngT) {
      var dd = me.angle - sndAngle;
      while (dd > Math.PI) dd -= 2 * Math.PI;
      while (dd < -Math.PI) dd += 2 * Math.PI;
      da = Math.abs(dd) / Math.max(0.001, (pt - sndAngT) / 1000);   // rad/s der Blickrichtung
    }
    sndAngle = me.angle; sndAngT = pt;
    var skid = Math.max(0, da * sp01 - 0.9) * 0.7;        // erst bei scharfer Kurve mit Tempo
    if (t < (me.spinUntil || 0)) skid = Math.max(skid, 0.8);
    // Handbremsen-Drift: eigenes Quietschen statt des allgemeinen Kurven-Rutschens
    var dOn = !!me.drift && t >= (me.jumpUntil || 0), dLvl = dOn ? driftLevel(me.driftT || 0) : 0;
    var sf = me._surf || SURFACE, loose = sf === 'dirt' || sf === 'sand' || sf === 'snow';
    if (dOn) skid *= 0.3;
    SND.engineUpdate(sp01, boosting, skid, !!(localInput && localInput.throttle) && t >= (state.race && state.race.startAt || 0));
    SND.driftUpdate(dOn, dLvl, loose, sp01);
    if (dOn && dLvl > sndDriftLvl && dLvl > 0) SND.driftPing(dLvl);
    sndDriftLvl = dOn ? dLvl : 0;

    var curBoost = boosting, curShield = t < (me.shieldUntil || 0);
    var curSpin = t < (me.spinUntil || 0), curSlow = t < (me.slowUntil || 0);
    var p = sndPrev;
    if (p && p.id === me.id) {
      if (me.item && !p.item) SND.sfx('item');
      if (!me.item && p.item === 'lightning') SND.sfx('blitz');   // Blitz abgefeuert
      else if (!me.item && p.item === 'oil') SND.sfx('oel');      // Ölfleck gelegt
      else if (!me.item && p.item === 'rocket') SND.sfx('rakete');
      else if (!me.item && p.item === 'shock') SND.sfx('knall');
      else if (!me.item && p.item === 'paint') SND.sfx('farbe');
      else if (!me.item && p.item === 'nails') SND.sfx('naegel');
      if (t < (me.jumpUntil || 0) && !p.jump) SND.sfx('feder');
      if (t < (me.magnetUntil || 0) && !p.magnet) SND.sfx('magnet');
      if (t < (me.inkUntil || 0) && !p.ink) SND.sfx('farbe');
      if (me.item === 'boost3' && p.item === 'boost3' && (me.itemN || 0) < (p.n || 0)) SND.sfx('turbo');
      if (curBoost && !p.boost) SND.sfx('turbo');
      if (curShield && !p.shield) SND.sfx('schild');
      if (curSpin && !p.spin) SND.sfx('oel');
      if (curSlow && !p.slow) SND.sfx('blitz');
      if (isFlat(me, t) && !p.flat) SND.sfx('knall');   // plattgefahren
      if ((p.speed || 0) - (me.speed || 0) > 150) SND.sfx('rempeln', 180);
      if (!CITY && Math.abs(me.speed || 0) > 150 && distToTrack(me.x, me.y, me.h || 0) > ROAD / 2 + 40) SND.sfx('kratzen', 260);
    }
    sndPrev = { id: me.id, item: me.item, boost: curBoost, shield: curShield, spin: curSpin, slow: curSlow, speed: me.speed || 0,
      jump: t < (me.jumpUntil || 0), magnet: t < (me.magnetUntil || 0), ink: t < (me.inkUntil || 0), n: me.itemN || 0, flat: isFlat(me, t) };
  }

  // Musik nach Phase: Menü/Lobby ruhig, Rennen treibend, Ziel = Fanfare.
  // Erst nach einer Nutzeraktion starten (Browser-Autoplay + Vorgabe der Seite).
  var sndInteracted = false, sndFinished = false;
  (function () {
    var mark = function () { sndInteracted = true; };
    ['pointerdown', 'keydown', 'touchend'].forEach(function (ev) {
      window.addEventListener(ev, mark, { passive: true });
    });
  })();
  function updateMusic() {
    if (!SND.on) return;
    var ph = state.phase;
    if (ph === 'finished') {
      if (!sndFinished) { sndFinished = true; SND.stopMusic(0.6); SND.sfx('ziel'); }
      return;
    }
    sndFinished = false;
    if (ph === 'playing') { SND.music('rennen'); }
    else if (sndInteracted && (ph === 'lobby' || ph === 'menu')) { SND.music('menu'); }
  }

  // ----------------------------------------------------------- Session/Relay
  var saveSession = function () { window.BFNetz.merke(GAME, { raum: state.room, rolle: role, id: clientId }); window.BFNetz.setzeAdresse(state.room); };
  var clearSession = function () { window.BFNetz.vergiss(GAME); };
  var getSession = function () { return _wieder ? { room: _wieder.raum, role: _wieder.rolle } : null; };

  function wsUrl() {
    if (location.protocol === 'file:') return 'ws://localhost:8787/ws';
    return (location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws';
  }
  function send(msg) {
    if (!ws || ws.readyState !== 1) return;
    var meta = role === 'host' ? { hostName: nameVal() } : {};
    var payload = { game: GAME, room: state.room, clientId: clientId, name: nameVal() };
    for (var k in meta) payload[k] = meta[k];
    for (var j in msg) payload[j] = msg[j];
    ws.send(JSON.stringify(payload));
  }
  var persist = function () { send({ type: 'snapshot', snapshot: state }); };

  function connect(room) {
    state.room = window.BFNetz.norm(room);
    saveSession();
    if (ws) { try { ws.close(); } catch (e) {} }
    ws = window.BFNetz.socket({ spiel: GAME, raum: state.room, url: wsUrl() });   // verbindet sich selbst neu
    ws.onopen = function () {
      if (role === 'host' && !hasCreatedRoom) { hasCreatedRoom = true; send({ type: 'create', snapshot: state }); }
      else { send({ type: 'join' }); repeatJoin(); }
      startPing();
    };
    ws.onmessage = function (e) { var m; try { m = JSON.parse(e.data); } catch (_) { return; } handle(m); };
  }
  function repeatJoin() {
    clearInterval(joinTimer);
    send({ type: 'joinRequest' });
    joinTimer = setInterval(function () {
      if ((state.players || []).some(function (p) { return p.id === clientId; })) clearInterval(joinTimer);
      else send({ type: 'joinRequest' });
    }, 1100);
  }
  function startPing() {
    clearInterval(pingTimer);
    pingTimer = setInterval(function () { if (role !== 'host') send({ type: 'ping' }); }, 2000);
  }

  function handle(m) {
    if (m.game && m.game !== GAME) return;

    if (m.type === 'sessionState' && m.snapshot) {
      clearTimeout(reconnectTimer); reconnectTimer = null;
      adoptSnapshot(m.snapshot);
      if (role === 'host') persist();
      return;
    }
    if (m.type === 'snapshot' && m.clientId !== clientId) { adoptSnapshot(m.snapshot); return; }

    // Ab hier nur der Host:
    if (role !== 'host') return;
    lastSeen[m.clientId] = now();
    if (m.type === 'joinRequest') { addPlayer(m.clientId, m.name); return; }
    if (m.type === 'leave') { removePlayer(m.clientId); return; }
    if (m.type === 'loaded') { var lr = state.race; if (lr && lr.loading && m.race === lr.id) { lr.ready = lr.ready || {}; lr.ready[m.clientId] = 1; } return; }
    if (m.type === 'rename') { renamePlayer(m.clientId, m.name); return; }
    if (m.type === 'ready') { setReady(m.clientId, m.ready); return; }
    if (m.type === 'pickChar') { setChar(m.clientId, m.char || m.skin); return; }
    if (m.type === 'pickKart') { setKartChoice(m.clientId, m.kart); return; }
    if (m.type === 'ping') return;
    if (m.type === 'input' && m.input) { inputs[m.clientId] = { steer: clamp(+m.input.steer || 0, -1, 1), throttle: m.input.throttle ? 1 : 0, brake: m.input.brake ? 1 : 0, drift: m.input.drift ? 1 : 0 }; return; }
    if (m.type === 'useItem') { var k = kartById(m.clientId); if (k) useItem(k); return; }
  }

  // Gast: neuen Snapshot übernehmen (mit Interpolationspuffer). Host: ignoriert
  // (er ist selbst die Quelle), außer beim Wiederherstellen über sessionState.
  function adoptSnapshot(snap) {
    if (role === 'host') { state = mergeState(snap); render(); return; }
    state = mergeState(snap);
    snapA = snapB;
    snapB = { t: performance.now(), race: snap.race };
    if (!snapA) snapA = snapB;
    var r = snap.race;
    if (r && r.simT) {
      // Uhrversatz Host→Gast: das am wenigsten verspätete Paket zählt, langsam nachgeben.
      var off = r.simT - Date.now();
      hostOff = (hostOff == null || off > hostOff) ? off : hostOff - 0.5;
      if (snapBuf.length && r.simT <= snapBuf[snapBuf.length - 1].race.simT) snapBuf = [];
      snapBuf.push({ race: r });
      if (snapBuf.length > 12) snapBuf.shift();
    } else snapBuf = [];
    syncScreens();
  }
  function mergeState(snap) {
    var s = initialState();
    for (var k in snap) s[k] = snap[k];
    return s;
  }

  // ------------------------------------------------------------- Host: Lobby
  // Startplätze: standardmäßig alle mit Bots belegt. Kommt ein Mensch dazu, macht ein Bot
  // Platz; geht ein Mensch in der Lobby, rückt wieder ein Bot nach.
  var SLOTS = 6;
  function setBots(n) {
    n = clamp(n, 0, SLOTS - 1);
    var names = (state.botNames || []).slice(0, n);
    while (names.length < n) names.push(BOT_NAMES[names.length % BOT_NAMES.length]);
    state.bots = n; state.botNames = names;
    if (menu && role === 'host') menu.setze({ botNamen: names.slice() });
  }
  function fitBots(delta) {
    var free = Math.max(0, SLOTS - (state.players || []).length);
    setBots(Math.min(free, (state.bots || 0) + (delta || 0)));
  }
  function addPlayer(id, name) {
    if ((state.players || []).some(function (p) { return p.id === id; })) return;
    state.players.push({ id: id, name: (name || tr('stk.defaultName', {}, 'Fahrer')).slice(0, 24) });
    lastSeen[id] = now();
    fitBots(0);
    persist(); render();
  }
  function removePlayer(id) {
    if (id === clientId || state.phase !== 'lobby') return;
    var n = (state.players || []).length;
    state.players = (state.players || []).filter(function (p) { return p.id !== id; });
    if (state.players.length === n) return;
    fitBots(1);
    persist(); render();
  }

  function startHost() {
    role = 'host'; hasCreatedRoom = false; clearSession();
    state = initialState();
    state.room = makeRoom();
    state.phase = 'lobby';
    state.botNames = menu.wahl().botNamen; setBots(SLOTS - 1);   // alle freien Plätze mit Bots
    if (KURZ.kurz) state.gpMode = 'kurz';
    addPlayer(clientId, nameVal());
    connect(state.room);
    render();
  }
  function joinRoom(code) {
    role = 'guest'; clearSession();
    var room = window.BFNetz.norm(code || params.get('room') || '');
    if (!room) return toast(tr('stk.needRoom', {}, 'Raumcode fehlt'));
    state.phase = 'lobby';
    connect(room);
    render();
  }

  // ------------------------------------------------------------- Host: Rennen
  function newKart(id, name, bot, idx, chosen, kartChoice) {
    var d0 = norm(WP[1][0] - WP[0][0], WP[1][1] - WP[0][1]);
    var perp = [-d0[1], d0[0]];
    var back = [-d0[0], -d0[1]];
    var per = clamp(Math.round(XT.opts.proReihe) || 2, 1, 4), gap = clamp(XT.opts.startAbstand || 78, 40, 200);
    var row = Math.floor(idx / per), col = idx % per;
    var lateral = per > 1 ? (col - (per - 1) / 2) * Math.min(84, ((SP_HW[0] || ROAD / 2) * 2 - 50) / (per - 1)) : 0;
    var b = 70 + row * gap;
    // Gewählter Charakter (Lobby) hat Vorrang, sonst der zum Startplatz passende.
    var ch = (chosen && charByModel(chosen)) || CHARS[idx % CHARS.length] || CHARS[0];
    var kt = (kartChoice && kartByModel(kartChoice)) ? kartChoice : ((ch || 0).kart || KARTS[0].model);
    return {
      id: id, name: name, bot: !!bot,
      color: (ch || 0).color || COLORS[idx % COLORS.length],
      skin: kt,                       // Fahrzeug-Modell (Kart oder Motorrad)
      st: combinedStats((kartByModel(kt) || 0).st, ch && ch.model),   // Fahrzeugwerte (Physik) inkl. Fahrer-Einfluss
      bike: (kartByModel(kt) || 0).bike ? 1 : 0,
      truck: (kartByModel(kt) || 0).truck ? 1 : 0,
      flatUntil: 0,
      drift: 0, driftT: 0,
      driver: (ch || 0).model || null, // Charakter-Modell (sitzt im Kart)
      x: WP[0][0] + perp[0] * lateral + back[0] * b,
      y: WP[0][1] + perp[1] * lateral + back[1] * b,
      angle: Math.atan2(d0[1], d0[0]), vang: Math.atan2(d0[1], d0[0]),
      speed: 0, next: 1, gatesHit: 0, lap: 1, h: SP_Y[0] || 0,
      item: null, finished: false, place: 0, finishMs: 0,
      boostUntil: 0, shieldUntil: 0, slowUntil: 0, spinUntil: 0,
      magnetUntil: 0, inkUntil: 0, jumpUntil: 0, itemN: 0,
      botTimer: 800 + Math.random() * 1200
    };
  }

  // Gäste müssen in der Lobby „Bereit“ drücken (assets/menu), der Host zählt als bereit.
  function setReady(id, r) {
    var p = (state.players || []).filter(function (x) { return x.id === id; })[0];
    if (!p || state.phase !== 'lobby' || !!p.ready === !!r) return;
    p.ready = !!r; persist(); render();
  }
  function allReady() { return (state.players || []).every(function (p, i) { return i === 0 || p.ready; }); }

  // Charakterwahl (host-autoritativ). Ein Charakter kann nur einmal vergeben werden.
  // Wer noch kein Kart selbst gewählt hat, bekommt das Kart des Charakters dazu.
  function setChar(id, model) {
    if (state.phase !== 'lobby' || !charByModel(model)) return;
    var p = (state.players || []).filter(function (x) { return x.id === id; })[0];
    if (!p || p.char === model) return;
    if ((state.players || []).some(function (x) { return x.id !== id && x.char === model; })) return; // schon vergeben
    p.char = model;
    if (!p.kartPicked) p.kart = charByModel(model).kart;
    persist(); render();
  }
  // Kartwahl (host-autoritativ). Karts dürfen mehrere Spieler fahren.
  function setKartChoice(id, model) {
    if (state.phase !== 'lobby' || !kartByModel(model)) return;
    var p = (state.players || []).filter(function (x) { return x.id === id; })[0];
    if (!p || (p.kart === model && p.kartPicked)) return;
    p.kart = model; p.kartPicked = true; persist(); render();
  }
  // Lokale Wahl: Host setzt direkt, Gast schickt sie an den Host.
  function chooseChar(model) {
    if (state.phase !== 'lobby') return;
    if (role === 'host') setChar(clientId, model);
    else send({ type: 'pickChar', char: model });
  }
  function chooseKart(model) {
    if (state.phase !== 'lobby') return;
    if (role === 'host') setKartChoice(clientId, model);
    else send({ type: 'pickKart', kart: model });
  }
  function startGame() {
    if (role !== 'host') return;
    if (state.phase === 'lobby' && !allReady()) return toast(tr('menu.notAllReady', {}, 'Noch nicht alle sind bereit.'));
    if (state.gpMode === 'stadt') return startCity();
    var want = $('trackSelect') ? $('trackSelect').value : '';
    if (state.phase === 'lobby' && !startGame.loading) initGp(want);
    if (state.gp) want = state.gp.order[state.gp.round - 1] || '';
    else if (state.gpMode === 'kurz') want = kurzTrack();
    var chosen = chosenTrack(want);
    if (want && !chosen && !/^b:/.test(want) && !startGame.loading) {   // noch nicht geladen: erst holen, dann starten
      startGame.loading = true;
      return loadTrack(want, function (t) { if (!t) { toast(tr('stk.trackFailed', {}, 'Strecke lässt sich nicht laden – Standardstrecke.')); $('trackSelect').value = ''; } startGame(); startGame.loading = false; });
    }
    setTrack(chosen);
    var idx = 0, karts = [], taken = explicitChars(), used = {};
    (state.players || []).forEach(function (p) {
      var pc = p.char || freeChar(idx, taken);
      var k = newKart(p.id, p.name, false, idx++, pc, p.kart);
      if (k.driver) taken[k.driver] = 1; if (k.skin) used[k.skin] = 1; karts.push(k);
    });
    for (var b = 0; b < (state.bots || 0) && idx < 8; b++) {
      var bc = freeChar(idx, taken);
      var bk = newKart('bot' + b, (state.botNames && state.botNames[b]) || BOT_NAMES[b % BOT_NAMES.length], true, idx, bc, freeKart(bc, used, ['kart', 'bike', 'truck'][b % 3]));
      idx++; if (bk.driver) taken[bk.driver] = 1; if (bk.skin) used[bk.skin] = 1; karts.push(bk);
    }
    (state.players || []).forEach(function (p) { p.ready = false; });
    inputs = {};
    state.phase = 'playing';
    state.race = {
      track: chosen ? { id: chosen.id, title: chosen.title, points: chosen.points, surface: chosen.surface || 'asphalt', file: chosen.file || '',
        world: chosen.world && chosen.world !== WORLD_DEF ? [chosen.world.w, chosen.world.h] : null } : null,
      id: Date.now(), loading: true, loadSince: now(), ready: {},
      startAt: now() + 60000, laps: state.gpMode === 'kurz' ? KURZ_LAPS : XT.opts.runden >= 1 ? clamp(Math.round(XT.opts.runden), 1, 20) : LAPS, karts: karts,
      boxes: BOX.map(function () { return { active: true, respawnAt: 0 }; }),
      hazards: [], shots: [], fx: [], results: null
    };
    persist(); render();
    startSim();
  }
  function restartRace() {
    if (role !== 'host') return;
    if (state.gp) {
      if (gpDone()) { var first = state.gp.order[0]; state.gpMode = state.gp.mode; initGp(first); }   // neuer Grand Prix, gleiche Art
      else if (state.gp.scored === state.gp.round) state.gp.round++;
    }
    startGame();
  }
  function backToLobby() {
    if (role !== 'host') return;
    stopSim();
    state.phase = 'lobby'; state.race = null; state.gp = null;
    persist(); render();
  }

  function startSim() { stopSim(); hostPrev = {}; netTick = 0; simTimer = setInterval(simTick, SIM_MS); }
  function stopSim() { if (simTimer) { clearInterval(simTimer); simTimer = null; } }

  function kartById(id) { return state.race && state.race.karts.find(function (k) { return k.id === id; }); }

  function simTick() {
    syncTrack();
    if (role !== 'host' || !state.race || state.phase !== 'playing') return;
    var r = state.race, dt = SIM_MS / 1000, t = now();
    if (r.loading) {   // erst wenn alle (anwesenden) Menschen ihre Modelle haben, max. 15 s
      var waitFor = r.karts.filter(function (k) { return !k.bot && (k.id === clientId || t - (lastSeen[k.id] || 0) < 6000); });
      if (waitFor.every(function (k) { return r.ready && r.ready[k.id]; }) || t - r.loadSince > 15000) { r.loading = false; r.startAt = t + COUNTDOWN; }
    }
    var running = t >= r.startAt;
    hostPrev = {};
    r.karts.forEach(function (k) { hostPrev[k.id] = { x: k.x, y: k.y, angle: k.angle }; });
    hostTickAt = performance.now();

    // Boxen respawnen
    r.boxes.forEach(function (bx) { if (!bx.active && bx.respawnAt && t >= bx.respawnAt) { bx.active = true; bx.respawnAt = 0; } });
    // Hazards ablaufen lassen
    r.hazards = r.hazards.filter(function (h) { return t < h.until; });
    r.fx = (r.fx || []).filter(function (f) { return t - f.born < 700; });
    if (running) moveShots(r, dt, t);
    if (CITY) cityTick(r, t);

    r.karts.forEach(function (k) {
      if (k.finished) { k.speed *= 0.9; move(k, dt, t); return; }
      // Eingabe bestimmen
      var inp;
      if (k.id === clientId) inp = localInput;
      else if (k.bot) inp = botInput(k, r, t);
      else inp = inputs[k.id] || { steer: 0, throttle: 0, brake: 0 };

      // AFK-Menschen von der KI übernehmen lassen (kein Host-Wechsel im Relay).
      if (!k.bot && k.id !== clientId && (now() - (lastSeen[k.id] || 0)) > 6000) inp = botInput(k, r, t);

      if (!running) { k.speed = 0; return; }
      drive(k, inp, dt, t);
      move(k, dt, t);
      if (CITY) cityKart(k, r, t); else checkGates(k, r, t);
      checkBoxes(k, r, t);
      checkHazards(k, r, t);
    });

    if (running) resolveKartCollisions(r, t);
    if (running && !CITY) rankAndFinish(r, t);
    r.simT = t;
    if (state.phase !== 'playing' || ++netTick % NET_EVERY === 0) persist();
  }

  // Paarweise Kart-Kart-Kollisionen (nur Host). Jedes Fahrzeug ist eine Kapsel
  // (Strecke entlang der Nase + Radius = halbe Breite) — Nähe allein bremst also
  // NICHT, erst echte Berührung. Bei Berührung: Überlappung trennen und Impuls
  // entlang der Stoßnormalen austauschen (nach Gewicht). Was nicht in die eigene
  // Fahrtrichtung fällt, wird zum Seitenstoß (k.px/k.py, klingt in integrate ab)
  // → man kann Gegner rammen und von der Linie schieben. Schild = unverschiebbar.
  function kartCapsule(k) {
    var bike = k.bike, rad = k.truck ? TRUCK_HW : bike ? KART_HW_BIKE : KART_HW, hl = Math.max(0, (k.truck ? TRUCK_HL : KART_HL) - rad);
    var c = Math.cos(k.angle), s = Math.sin(k.angle);
    return { ax: k.x - c * hl, ay: k.y - s * hl, bx: k.x + c * hl, by: k.y + s * hl, r: rad };
  }
  function segClosest(p, q) {   // nächste Punkte zweier Strecken (p.a-p.b, q.a-q.b)
    var d1x = p.bx - p.ax, d1y = p.by - p.ay, d2x = q.bx - q.ax, d2y = q.by - q.ay;
    var rx = p.ax - q.ax, ry = p.ay - q.ay;
    var a = d1x * d1x + d1y * d1y, e = d2x * d2x + d2y * d2y, f = d2x * rx + d2y * ry;
    var sP, tQ;
    if (a < 1e-6 && e < 1e-6) { sP = tQ = 0; }
    else if (a < 1e-6) { sP = 0; tQ = clamp(f / e, 0, 1); }
    else {
      var c = d1x * rx + d1y * ry;
      if (e < 1e-6) { tQ = 0; sP = clamp(-c / a, 0, 1); }
      else {
        var bb = d1x * d2x + d1y * d2y, den = a * e - bb * bb;
        sP = den > 1e-6 ? clamp((bb * f - c * e) / den, 0, 1) : 0;
        tQ = (bb * sP + f) / e;
        if (tQ < 0) { tQ = 0; sP = clamp(-c / a, 0, 1); }
        else if (tQ > 1) { tQ = 1; sP = clamp((bb - c) / a, 0, 1); }
      }
    }
    return { px: p.ax + d1x * sP, py: p.ay + d1y * sP, qx: q.ax + d2x * tQ, qy: q.ay + d2y * tQ };
  }
  function kartVel(k) {   // tatsächliche Bewegung: Fahrtrichtung × Tempo + Seitenstoß
    var va = k.vang == null ? k.angle : k.vang;
    return { x: Math.cos(va) * k.speed + (k.px || 0), y: Math.sin(va) * k.speed + (k.py || 0) };
  }
  function applyKick(k, dvx, dvy) {   // Geschwindigkeitsänderung → Tempo (längs) + Seitenstoß (quer)
    var va = k.vang == null ? k.angle : k.vang, c = Math.cos(va), s = Math.sin(va);
    var along = dvx * c + dvy * s;
    k.speed += along;
    k.px = (k.px || 0) + (dvx - along * c);
    k.py = (k.py || 0) + (dvy - along * s);
  }
  // Truck (tr) fährt ein Kart/Motorrad (v) platt: nur mit Schwung, Schild und Sprung schützen,
  // nach dem Wiederaufpumpen kurz immun (kein Dauer-Plattwalzen).
  function squash(tr, v, t, closing) {
    if (!tr.truck || v.truck || t < (v.jumpUntil || 0) || t < (v.shieldUntil || 0)) return false;
    if (t < (v.flatUntil || 0) + FLAT_IMMUNE) return false;
    if (tr.speed < MAX * 0.22 || closing < 50) return false;
    v.flatUntil = t + FLAT_MS;
    v.speed *= 0.3; v.px = v.py = 0; v.drift = 0; v.driftT = 0;
    tr.speed *= 0.93;
    return true;
  }
  function resolveKartCollisions(r, t) {
    var ks = r.karts, n = ks.length;
    for (var i = 0; i < n; i++) {
      for (var j = i + 1; j < n; j++) {
        var a = ks[i], b = ks[j];
        if (Math.abs((a.h || 0) - (b.h || 0)) > LEVEL) continue;   // einer fährt oben drüber
        if (t < (a.jumpUntil || 0) || t < (b.jumpUntil || 0)) continue;   // Sprungfeder: drüber weg
        if (Math.abs(b.x - a.x) > TRUCK_HL * 2 + 4 || Math.abs(b.y - a.y) > TRUCK_HL * 2 + 4) continue;
        // Monstertruck rollt über ein plattgefahrenes Fahrzeug einfach drüber
        if ((a.truck && !b.truck && isFlat(b, t)) || (b.truck && !a.truck && isFlat(a, t))) continue;
        var ca = kartCapsule(a), cb = kartCapsule(b), cp = segClosest(ca, cb);
        var dx = cp.qx - cp.px, dy = cp.qy - cp.py, d = Math.hypot(dx, dy), minD = ca.r + cb.r;
        if (d >= minD) continue;                                   // nur echte Berührung zählt
        if (d < 1e-3) { dx = b.x - a.x; dy = b.y - a.y; d = Math.hypot(dx, dy) || 1; if (d < 1e-3) { dx = 1; dy = 0; } }
        var nx = dx / d, ny = dy / d, overlap = minD - Math.min(d, minD);
        var aShield = t < a.shieldUntil, bShield = t < b.shieldUntil;
        var ia = aShield ? 0 : 1 / vehStats(a).mass, ib = bShield ? 0 : 1 / vehStats(b).mass;
        if (ia === 0 && ib === 0) { ia = ib = 1; }         // beide Schild → normal
        var sum = ia + ib;
        a.x -= nx * overlap * (ia / sum); a.y -= ny * overlap * (ia / sum);
        b.x += nx * overlap * (ib / sum); b.y += ny * overlap * (ib / sum);

        var va = kartVel(a), vb = kartVel(b);
        var closing = (va.x - vb.x) * nx + (va.y - vb.y) * ny;   // >0 = fahren aufeinander zu
        if (closing <= 0) continue;
        // Monstertruck gegen andere Klasse: platt fahren statt abprallen
        if (squash(a, b, t, closing) || squash(b, a, t, closing)) continue;
        // Impuls mit etwas Rückprall; dazu Reibung beim Aneinanderreiben.
        var jImp = (1 + RAM_BOUNCE) * closing / sum;
        applyKick(a, -nx * jImp * ia, -ny * jImp * ia);
        applyKick(b, nx * jImp * ib, ny * jImp * ib);
        // Rammen mit Schild: Gegner ohne Schild wird zusätzlich ausgebremst.
        if (aShield && !bShield) { b.speed = Math.min(b.speed, MAX * 0.55); b.slowUntil = Math.max(b.slowUntil, t + 350); }
        else if (bShield && !aShield) { a.speed = Math.min(a.speed, MAX * 0.55); a.slowUntil = Math.max(a.slowUntil, t + 350); }
        // Harter Rempler bringt den Getroffenen kurz ins Schlingern (Nase dreht leicht weg).
        if (closing > 160) {
          var cross = function (k, sg) { var c = Math.cos(k.angle), s = Math.sin(k.angle); return (c * ny - s * nx) * sg; };
          if (ib) b.angle += clamp(cross(b, 1), -1, 1) * Math.min(0.25, closing / 2400) * (ib / sum);
          if (ia) a.angle -= clamp(cross(a, 1), -1, 1) * Math.min(0.25, closing / 2400) * (ia / sum);
        }
      }
    }
    // Wände respektieren, falls die Trennung ein Kart aus der Welt schob.
    ks.forEach(function (k) {
      k.x = clamp(k.x, 30, WORLD.w - 30);
      k.y = clamp(k.y, 30, WORLD.h - 30);
      checkTrack(k);   // nicht durch eine Bande geschubst werden
    });
  }

  function drive(k, inp, dt, t) {
    var boosting = t < k.boostUntil;
    var slowed = t < k.slowUntil;
    var spinning = t < k.spinUntil;
    var sf = surfOf(k), vs = vehStats(k);
    var sp = SPEED * tempoMul();   // Strecken-Tempo × Lobby-Renntempo
    // Gelände-Wert des Fahrzeugs mildert (oder verstärkt) die Nachteile von Belag und Wiese.
    var offF = 1 - vs.off * 0.3;
    var sTop = Math.min(1.02, 1 - (1 - sf.top) * offF), sAcc = Math.min(1.05, 1 - (1 - sf.acc) * offF);
    var offTop = MAX_OFF * (1 + vs.off * 0.18) * Math.min(1, 1 - (1 - sf.offTop) * offF);
    var top = (boosting ? MAX_BOOST * (1 + (vs.top - 1) * 0.5) : (k._off ? offTop : MAX * sTop * vs.top)) * sp;
    if (slowed) top *= ITEM_CFG.lightning.slow;
    var flat = isFlat(k, t);
    if (flat) top *= 0.5;                  // plattgefahren: kriecht nur
    var pull = t < (k.magnetUntil || 0) ? magnetTarget(k, t) : null;
    if (pull) top *= ITEM_CFG.magnet.top;   // Magnet: Windschatten-Sog zum Vordermann
    var revTop = MAX_REV * (k._off ? 0.5 : 1) * sf.offTop * sp;   // rückwärts langsamer, Gelände bremst
    var bl = k.bot ? botLv() : null;
    if (bl) { top *= bl.top * (bl.catchUp && humanAhead(k) ? 1 + bl.catchUp : 1); }
    if (CITY && k.coins) top *= 1 + Math.min(10, k.coins) * COIN_BONUS;   // Münzen: etwas mehr Höchsttempo (max. 10)

    if (spinning) { k.speed *= 0.94; k.drift = 0; k.driftT = 0; return; }   // Ölfleck: Kontrollverlust (Drehung nur optisch, s. render3D)
    updateDrift(k, inp, dt, t, sp);

    if (boosting) k.speed += ACCEL * sp * ITEM_CFG.boost.push * dt;
    else if (pull) k.speed += ACCEL * sp * 0.9 * dt;
    else if (inp.throttle) {
      // Anfahren braucht Zeit: Schub lässt zum Höchsttempo hin nach (~2,3 s bis 90 %
      // bei 100 %), und je höher das Renntempo, desto länger dauert es (∝ Tempo^0,6).
      var rate = ACCEL_RATE * sAcc * vs.acc / Math.pow(sp, 0.6) * (flat ? 0.6 : 1) * (bl ? bl.acc : 1);
      k.speed += top * rate * clamp(1 - k.speed / top, 0.12, 1.3) * dt;
    }
    if (inp.brake) k.speed -= BRAKE * dt;   // bremst; bei Stillstand weiter gehalten → Rückwärtsgang
    if (inp.drift && !k.drift && k.speed > 0) k.speed = Math.max(0, k.speed - BRAKE * 0.25 * dt);   // Handbremse ohne Lenken
    if (k.drift) k.speed *= 1 - 0.12 * vs.cls.dDrag * dt;   // Driften kostet etwas Tempo (Kart kaum, Truck viel)

    // Rollreibung (wirkt immer gegen die Bewegungsrichtung)
    var drag = (k._off ? OFF_DRAG : DRAG);
    if (!inp.throttle && !boosting) {
      var sgn = k.speed >= 0 ? 1 : -1;
      k.speed -= drag * k.speed * dt * 0.6 + drag * 6 * dt * sgn;
    }
    k.speed = clamp(k.speed, -revTop, top);

    var grip = clamp(Math.abs(k.speed) / MAX, 0, 1.2);   // Lenken auch rückwärts
    var steer = inp.steer || 0;
    if (vs.cls.lag) {   // Truck: Lenkung folgt der Eingabe nur träge (schwammig)
      k.steerS = (k.steerS || 0) + (steer - (k.steerS || 0)) * Math.min(1, dt * vs.cls.lag);
      steer = k.steerS;
    }
    if (k.drift) steer = k.drift * (0.55 + 0.45 * clamp(steer * k.drift, -1, 1));   // eng (mitlenken) … weit (gegenlenken)
    k.angle += steer * TURN * vs.turn * dt * (0.35 + 0.65 * grip);
  }
  // Handbremse + Lenken = Drift. Je länger der Drift, desto länger der Boost beim Loslassen
  // (ab 0,6 s; Funken blau → orange → lila zeigen die Stufe). Abbruch durch Ölfleck,
  // Treffer oder zu wenig Tempo verfällt ohne Boost.
  var DRIFT_MIN_MS = 600;
  function driftBoostMs(ms) { return ms < DRIFT_MIN_MS ? 0 : Math.round(Math.min(1800, 350 + (ms - DRIFT_MIN_MS) * 0.55)); }
  function driftLevel(ms) { return ms >= 2200 ? 3 : ms >= 1300 ? 2 : ms >= DRIFT_MIN_MS ? 1 : 0; }
  function updateDrift(k, inp, dt, t, sp) {
    var fast = k.speed > MAX * sp * 0.3 && t >= (k.jumpUntil || 0) && !isFlat(k, t);
    var cl = VCLASS[vclassOf(k)];
    if (k.drift) {
      if (inp.drift && fast) { k.driftT += dt * 1000 * cl.dCharge; return; }   // Karts laden schneller auf
      var ms = !inp.drift && fast ? Math.round(driftBoostMs(k.driftT) * cl.dBoost) : 0;
      if (ms) { k.boostUntil = Math.max(k.boostUntil, t + ms); k.driftLvl = driftLevel(k.driftT); }
      k.drift = 0; k.driftT = 0;
      return;
    }
    if (inp.drift && fast && Math.abs(inp.steer || 0) > 0.25) { k.drift = inp.steer > 0 ? 1 : -1; k.driftT = 0; }
  }
  // Bewegung in Teilschritten: bei hohem Tempo (Renntempo 200 %, Turbo) springt ein
  // Kart pro Takt sonst über 50 Einheiten weit – durch Banden/Objekte hindurch oder
  // auf ein benachbartes Streckenstück. Je Teilschritt höchstens MOVE_STEP weit.
  var MOVE_STEP = 12;
  function move(k, dt, t) {
    var n = Math.max(1, Math.min(12, Math.ceil((Math.abs(k.speed) + Math.abs(k.px || 0) + Math.abs(k.py || 0)) * dt / MOVE_STEP)));
    for (var i = 0; i < n; i++) {
      integrate(k, dt / n);
      checkObjects(k, t);
      checkTrack(k, t);
    }
  }
  function integrate(k, dt) {
    // Die Fahrtrichtung folgt der Nase je nach Belag schnell (Asphalt) oder träge (Eis → Rutschen).
    if (k.vang == null) k.vang = k.angle;
    var vsg = vehStats(k).grip * (1 + vehStats(k).off * 0.06 * (surfOf(k).grip < 8 ? 1 : 0));
    k.vang = angLerp(k.vang, k.angle, 1 - Math.exp(-surfOf(k).grip * vsg * (k.drift ? vehStats(k).cls.dGrip : 1) * dt));
    var slip = Math.abs(angLerp(0, k.angle - k.vang, 1));
    if (slip > 0.35 && !k.drift) k.speed *= 1 - Math.min(0.5, (slip - 0.35) * 0.9) * dt;   // quer rutschen kostet Tempo
    k.x += Math.cos(k.vang) * k.speed * dt;
    k.y += Math.sin(k.vang) * k.speed * dt;
    if (k.px || k.py) {   // Seitenstoß vom Rammen, klingt schnell ab
      k.x += k.px * dt; k.y += k.py * dt;
      var pd = Math.exp(-5 * dt); k.px *= pd; k.py *= pd;
      if (Math.abs(k.px) + Math.abs(k.py) < 2) { k.px = 0; k.py = 0; }
    }
    if (k.x < 30) { k.x = 30; k.speed *= 0.5; }
    if (k.x > WORLD.w - 30) { k.x = WORLD.w - 30; k.speed *= 0.5; }
    if (k.y < 30) { k.y = 30; k.speed *= 0.5; }
    if (k.y > WORLD.h - 30) { k.y = WORLD.h - 30; k.speed *= 0.5; }
  }
  function checkTrack(k) {
    if (CITY) return checkCity(k);
    var n = nearTrack(k.x, k.y, k.h || 0), hw = SP_HW[n.i] || ROAD / 2;
    // Banden (Reifenstapel, Mauern, Schneewälle, Leitplanken, Strohballen, Brückengeländer):
    // zurückschieben und bremsen. Was als Bande zu sehen ist, ist auch fest.
    // ZUERST die Bande, DANN die Höhe: sonst „fällt“ ein über die Kante geschubstes Kart
    // (Rempler, Donnerschlag) von der Überführung auf den Boden und steckt darunter fest.
    var wallAt = barrierAt(n.i, hw);
    if (wallAt && n.d > wallAt) {
      var nx = (k.x - n.x) / n.d, ny = (k.y - n.cy) / n.d;
      k.x = n.x + nx * wallAt; k.y = n.cy + ny * wallAt; n.d = wallAt;
      var into = Math.cos(k.vang) * nx + Math.sin(k.vang) * ny;   // >0 = fährt in die Bande
      if (into > 0) {
        k.speed *= 1 - 0.55 * into;
        // Fahrtrichtung an der Bande entlang umlenken
        var vx = Math.cos(k.vang) - into * nx, vy = Math.sin(k.vang) - into * ny;
        if (Math.hypot(vx, vy) > 0.05) k.vang = Math.atan2(vy, vx);
      }
    }
    k.h = n.d <= hw + CURB + 12 ? Math.round(n.y * 10) / 10 : 0;     // abseits der Fahrbahn: Boden
    // Wer oben (am Boden) neben der Fahrbahn fährt, fällt nicht in eine Unterführung
    if (n.d > hw + CURB && k.h > -LEVEL) {
      var low = nearTrack(k.x, k.y, null, function (i) { return SP_Y[i] < -LEVEL; });
      var edge = (SP_HW[low.i] || ROAD / 2) + CURB + 14;
      if (low.d < edge) {
        var lx = (k.x - low.x) / low.d, ly = (k.y - low.cy) / low.d;
        k.x = low.x + lx * edge; k.y = low.cy + ly * edge;
        k.speed *= 0.6;
      }
    }
    var lim = hw + CURB * 0.6;                                // Curbs sind noch befahrbar
    k._off = n.d > lim;
    k._surf = SP_SURF[n.i] || SURFACE;
  }
  // Abstand von der Mittellinie, ab dem das Kart (Mitte) an der Bande hängt –
  // passend zur Rand-Deko aus buildBarriers. 0 = keine Bande (Banden aus).
  // Innenkante der sichtbaren Bande (Abstand über Fahrbahn+Curb hinaus, passend zu
  // buildBarriers/buildBridges/buildLevels) und halbe Kartbreite: so weit darf die
  // Kart-Mitte nach außen – das Kart berührt die Bande, fährt aber nie hinein.
  var KART_R = 18;
  var BARRIER_EDGE = { dirt: 22, snow: 22, cobble: 21, sand: 26, asphalt: 22 };
  function barrierAt(i, hw) {
    if (SP_BAU[i] || SP_OVER[i] || SP_Y[i]) return hw + CURB + 2 - KART_R;    // Geländer, Brüstung, Tunnel
    var s = SP_SURF[i] || SURFACE;
    if (SP_WALL[i]) return hw + CURB + (SP_DECO[i] ? BARRIER_EDGE[s] || 22 : 24) - KART_R;
    if (!SP_DECO[i]) return 0;                                                 // Banden aus: freie Fahrt
    return hw + CURB + (s === 'asphalt' ? 44 : BARRIER_EDGE[s] || 22) - KART_R; // Leitplanke weiter draußen
  }
  function pastStartLine(k) {
    var a = SP[0], b = SP[1], z = SP[SP.length - 1];
    return (k.x - a[0]) * (b[0] - z[0]) + (k.y - a[1]) * (b[1] - z[1]) >= 0;
  }
  function checkGates(k, r, t) {
    var g = WP[k.next];
    if (Math.abs((SP_Y[k.next * SUB] || 0) - (k.h || 0)) > LEVEL) return;
    if (dist2(k.x, k.y, g[0], g[1]) <= GATE_R * GATE_R) {
      // Start/Ziel zählt erst, wenn die Linie wirklich überfahren ist (nicht schon davor).
      if (k.next === 0 && !pastStartLine(k)) return;
      k.gatesHit++;
      k.next = (k.next + 1) % G;
      k.lap = Math.min(r.laps || LAPS, Math.floor(k.gatesHit / G) + 1);
      if (k.gatesHit >= G * (r.laps || LAPS) && !k.finished) {
        k.finished = true; k.finishMs = t;
      }
    }
  }
  function checkBoxes(k, r, t) {
    if (k.item) return;
    r.boxes.forEach(function (bx, i) {
      if (!bx.active) return;
      if (dist2(k.x, k.y, BOX[i][0], BOX[i][1]) <= 55 * 55 && Math.abs((BOX[i][2] || 0) - (k.h || 0)) <= LEVEL) {
        bx.active = false; bx.respawnAt = t + BOX_RESPAWN;
        var nk = r.karts.length;
        k.item = randomItem(CITY ? Math.random() : nk > 1 ? ((k.place || nk) - 1) / (nk - 1) : 0.5);
        if (CITY && k.task && taskDef(k.task.id).type === 'boxen') k.task.n++;
        k.itemN = k.item === 'boost3' ? ITEM_CFG.boost3.uses : 0;
        k.itemAt = t;                               // für die KI: seit wann im Besitz
        k.botTimer = (300 + Math.random() * 600) * (k.bot ? botLv().item : 1);     // kurze Reaktionszeit vor dem Einsatz
      }
    });
  }
  function checkHazards(k, r, t) {
    if (t < k.shieldUntil || t < (k.jumpUntil || 0)) return;
    r.hazards.forEach(function (h) {
      if (h.ownerId === k.id && t - h.born < 700) return;
      if (Math.abs((h.h || 0) - (k.h || 0)) > LEVEL) return;
      if (h.kind === 'nails') {
        var nr = ITEM_CFG.nails.radius;
        if (dist2(k.x, k.y, h.x, h.y) <= nr * nr && t > (k.slowUntil || 0)) {
          k.slowUntil = t + ITEM_CFG.nails.slow; k.speed *= 0.6; h.until = Math.min(h.until, t + 200);   // Nägel bleiben im Reifen
        }
        return;
      }
      if (dist2(k.x, k.y, h.x, h.y) <= ITEM_CFG.oil.radius * ITEM_CFG.oil.radius && t > k.spinUntil) {
        k.spinUntil = t + ITEM_CFG.oil.spin; k.speed *= ITEM_CFG.oil.keep;
      }
    });
  }
  // Gesetzte Objekte: Turbo-Felder schieben an, Ölflecken drehen, alles Feste lässt abprallen.
  function checkObjects(k, t) {
    for (var i = 0; i < XT.items.length; i++) {
      var o = XT.items[i];
      if (o.t === 'box' || o.t === 'flag') continue;
      if (Math.abs((o.h || 0) - (k.h || 0)) > LEVEL) continue;
      var dx = k.x - o.x, dy = k.y - o.y, d = Math.hypot(dx, dy);
      if (o.t === 'boost') {
        if (d < o.r) { k.boostUntil = Math.max(k.boostUntil, t + 700); }
        continue;
      }
      if (o.t === 'oil') {
        if (d < o.r + 12 && t > k.spinUntil && t >= k.shieldUntil && !(t - (k._oilAt || 0) < 1500)) {
          k.spinUntil = t + ITEM_CFG.oil.spin; k.speed *= ITEM_CFG.oil.keep; k._oilAt = t;
        }
        continue;
      }
      var min = o.r + 16;
      if (d >= min) continue;
      var nx = d ? dx / d : 1, ny = d ? dy / d : 0;
      k.x = o.x + nx * min; k.y = o.y + ny * min;
      var into = -(Math.cos(k.vang) * nx + Math.sin(k.vang) * ny);   // >0 = fährt hinein
      if (into > 0) {
        k.speed *= 1 - 0.6 * into;
        var vx = Math.cos(k.vang) + into * nx, vy = Math.sin(k.vang) + into * ny;
        if (Math.hypot(vx, vy) > 0.05) k.vang = Math.atan2(vy, vx);
      }
    }
  }
  function useItem(k) {
    if (!k || !k.item) return;
    var t = now(), it = k.item, r = state.race; k.item = null;
    if (it === 'boost3') {   // Dreifach-Turbo: bleibt in der Hand, bis alle Stöße verbraucht sind
      k.boostUntil = Math.max(k.boostUntil, t) + ITEM_CFG.boost3.dur;
      k.itemN = (k.itemN || ITEM_CFG.boost3.uses) - 1;
      if (k.itemN > 0) { k.item = 'boost3'; k.itemAt = t; } else k.itemN = 0;
      return;
    }
    if (it === 'rocket') {
      var tg = kartAhead(k, r);
      r.shots = r.shots || [];
      r.shots.push({ id: 's' + t + Math.random(), x: k.x + Math.cos(k.angle) * 40, y: k.y + Math.sin(k.angle) * 40,
        h: k.h || 0, a: k.angle, target: tg ? tg.id : null, ownerId: k.id, born: t, until: t + ITEM_CFG.rocket.life });
      return;
    }
    if (it === 'magnet') { k.magnetUntil = t + ITEM_CFG.magnet.dur; return; }
    if (it === 'spring') {
      k.jumpUntil = t + ITEM_CFG.spring.dur; k.jumpDur = 0; k.jumpH = 0; k.spinUntil = 0;
      k.speed = Math.max(k.speed, 0) * ITEM_CFG.spring.push + 40;
      return;
    }
    if (it === 'paint') {   // alle, die vor einem liegen, bekommen Farbe auf die Sicht
      var mine = progressOf(k);
      r.karts.forEach(function (o) {
        if (o.id === k.id || o.finished || t < o.shieldUntil) return;
        if (CITY ? Math.hypot(o.x - k.x, o.y - k.y) > 1600 : progressOf(o) <= mine) return;
        o.inkUntil = t + ITEM_CFG.paint.dur;
      });
      return;
    }
    if (it === 'shock') {
      var cs = ITEM_CFG.shock;
      r.fx = r.fx || []; r.fx.push({ t: 'shock', x: k.x, y: k.y, h: k.h || 0, born: t });
      r.karts.forEach(function (o) {
        if (o.id === k.id || o.finished || t < o.shieldUntil || t < (o.jumpUntil || 0)) return;
        if (Math.abs((o.h || 0) - (k.h || 0)) > LEVEL) return;
        var dx = o.x - k.x, dy = o.y - k.y, d = Math.hypot(dx, dy);
        if (d > cs.radius) return;
        o.spinUntil = t + cs.spin; o.speed *= cs.keep;
        var push = (cs.radius - d) * 0.35 + 10;   // vom Zentrum weg, Bande hat das letzte Wort
        o.x += (d ? dx / d : 1) * push; o.y += (d ? dy / d : 0) * push; checkTrack(o);
      });
      return;
    }
    if (it === 'nails') {
      var nx = k.x - Math.cos(k.angle) * 46, ny = k.y - Math.sin(k.angle) * 46;
      r.hazards.push({ id: 'h' + t + Math.random(), kind: 'nails', x: nx, y: ny, h: k.h || 0, ownerId: k.id, born: t, until: t + ITEM_CFG.nails.life });
      return;
    }
    if (it === 'boost') { k.boostUntil = t + ITEM_CFG.boost.dur; }
    else if (it === 'shield') { k.shieldUntil = t + ITEM_CFG.shield.dur; }
    else if (it === 'oil') {
      var bx = k.x - Math.cos(k.angle) * 46, by = k.y - Math.sin(k.angle) * 46;
      state.race.hazards.push({ id: 'h' + t + Math.random(), x: bx, y: by, h: k.h || 0, ownerId: k.id, born: t, until: t + ITEM_CFG.oil.life });
    } else if (it === 'lightning') {
      state.race.karts.forEach(function (o) {
        if (o.id === k.id || o.finished || t < o.shieldUntil) return;
        o.slowUntil = t + ITEM_CFG.lightning.dur; // Blitz bremst alle anderen
      });
    }
  }

  // Nächstes Kart vor k (nach Rennfortschritt), das noch fährt.
  function kartAhead(k, r) {
    if (CITY) {   // Stadt: nächstes Fahrzeug grob in Blickrichtung (sonst das nächste überhaupt)
      var bestC = null, bs = 1e18, ca = Math.cos(k.angle), sa = Math.sin(k.angle);
      r.karts.forEach(function (o) {
        if (o.id === k.id) return;
        var dx = o.x - k.x, dy = o.y - k.y, d = Math.hypot(dx, dy); if (d > 2600) return;
        var score = d * ((dx * ca + dy * sa) / (d || 1) > 0.5 ? 1 : 3);
        if (score < bs) { bs = score; bestC = o; }
      });
      return bestC;
    }
    var mine = progressOf(k), best = null, bp = 1e9;
    r.karts.forEach(function (o) {
      if (o.id === k.id || o.finished) return;
      var p = progressOf(o);
      if (p > mine && p < bp) { bp = p; best = o; }
    });
    return best;
  }
  // Magnet zieht nur, wenn der Vordermann nah genug und ungefähr voraus ist.
  function magnetTarget(k, t) {
    var o = state.race && kartAhead(k, state.race); if (!o) return null;
    var dx = o.x - k.x, dy = o.y - k.y, d = Math.hypot(dx, dy);
    if (d > ITEM_CFG.magnet.range || d < 30) return null;
    if ((dx * Math.cos(k.angle) + dy * Math.sin(k.angle)) / d < 0.3) return null;
    return o;
  }
  // Zielraketen: fliegen schnell, lenken begrenzt zum Ziel nach, treffen alles auf ihrer Ebene.
  function moveShots(r, dt, t) {
    var C = ITEM_CFG.rocket;
    r.shots = (r.shots || []).filter(function (s) {
      if (t >= s.until) return false;
      var tg = s.target ? kartById(s.target) : null;
      if (tg && tg.finished) tg = null;
      if (tg) {
        var want = Math.atan2(tg.y - s.y, tg.x - s.x);
        var da = angLerp(0, want - s.a, 1);
        s.a += clamp(da, -C.turn * dt, C.turn * dt);
        s.h += ((tg.h || 0) - s.h) * Math.min(1, dt * 6);
      } else {
        var n = nearTrack(s.x, s.y, s.h); if (n.d < 1e8) s.h += (n.y - s.h) * Math.min(1, dt * 6);
      }
      var steps = 3;
      for (var i = 0; i < steps; i++) {
        s.x += Math.cos(s.a) * C.speed * dt / steps; s.y += Math.sin(s.a) * C.speed * dt / steps;
        for (var j = 0; j < r.karts.length; j++) {
          var o = r.karts[j];
          if (o.finished || (o.id === s.ownerId && t - s.born < 600)) continue;
          if (Math.abs((o.h || 0) - s.h) > LEVEL || t < (o.jumpUntil || 0)) continue;
          if (dist2(o.x, o.y, s.x, s.y) > C.hitR * C.hitR) continue;
          r.fx = r.fx || []; r.fx.push({ t: 'boom', x: s.x, y: s.y, h: s.h, born: t });
          if (t < o.shieldUntil) { o.shieldUntil = t; return false; }   // Schild fängt die Rakete ab (und ist weg)
          o.spinUntil = t + C.spin; o.speed *= C.keep;
          return false;
        }
      }
      return s.x > -200 && s.y > -200 && s.x < WORLD.w + 200 && s.y < WORLD.h + 200;
    });
  }

  // Liegt ein (noch fahrender) Mensch vor diesem Bot? Für das Aufholen der schweren Bots.
  function humanAhead(k) {
    var r = state.race; if (!r || CITY) return false;
    var me = progressOf(k);
    return r.karts.some(function (o) { return !o.bot && !o.finished && progressOf(o) > me + 0.5; });
  }
  function botInput(k, r, t) {
    if (CITY) return cityBot(k, r, t);
    var bl = k.bot ? botLv() : BOT_LV[1];
    var g = WP[k.next];
    // etwas vorausschauen zum nächsten Tor
    var g2 = WP[(k.next + 1) % G];
    var tx = g[0] * 0.7 + g2[0] * 0.3, ty = g[1] * 0.7 + g2[1] * 0.3;
    var ca = Math.cos(k.angle), sa = Math.sin(k.angle);
    XT.items.forEach(function (o) {               // festen Objekten vor der Nase ausweichen
      if (!OBJ[o.t].solid) return;
      var ox = o.x - k.x, oy = o.y - k.y, ahead = ox * ca + oy * sa, side = -ox * sa + oy * ca;
      if (ahead < 0 || ahead > 260 || Math.abs(side) > o.r + 45) return;
      var push = (o.r + 60) * (side > 0 ? -1 : 1);
      tx += -sa * push; ty += ca * push;
    });
    // Freie Hände → nächste Item-Box leicht ansteuern (wirkt natürlicher als
    // stur am Tor vorbeizufahren). Nur Boxen voraus und nahe der Ideallinie.
    if (!k.item && r.boxes && bl.boxes) {
      var best = -1, bestAhead = 1e9;
      for (var bi = 0; bi < r.boxes.length; bi++) {
        if (!r.boxes[bi].active) continue;
        var bx = BOX[bi][0] - k.x, by = BOX[bi][1] - k.y;
        var bAhead = bx * ca + by * sa, bSide = -bx * sa + by * ca;
        if (bAhead <= 0 || bAhead > 460 || Math.abs(bSide) > 170) continue;
        if (bAhead < bestAhead) { bestAhead = bAhead; best = bi; }
      }
      if (best >= 0) { tx = tx * 0.55 + BOX[best][0] * 0.45; ty = ty * 0.55 + BOX[best][1] * 0.45; }
    }
    var want = Math.atan2(ty - k.y, tx - k.x);
    var diff = angLerp(0, want - k.angle, 1);
    var ph = String(k.id).charCodeAt(String(k.id).length - 1) || 0;
    var wob = bl.wob ? Math.sin(t / 430 + ph * 1.7) * Math.sin(t / 1170 + ph) * bl.wob : 0;   // leicht: fährt unruhig
    var steer = clamp(diff * 1.8 + wob, -1, 1);
    var slippy = surfOf(k).grip < 6 ? 0.75 : 1;
    var sharp = Math.abs(diff) > 1.1 * slippy * bl.brk && k.speed > MAX * 0.6 * slippy * bl.brk;
    // Driften in längeren Kurven (hält, solange die Kurve in Driftrichtung weitergeht)
    var drift = k.drift ? (diff * k.drift > 0.12 && k.driftT < 2600 ? 1 : 0)
      : (Math.abs(diff) > 0.45 && k.speed > MAX * 0.55 && slippy === 1 ? 1 : 0);
    if (!bl.drift) drift = 0;
    if (drift) sharp = false;
    // Item je nach Lage einsetzen (nicht blind nach Timer)
    k.botTimer -= SIM_MS;
    botItem(k, r, t, diff);
    return { steer: steer, throttle: sharp ? 0 : 1, brake: sharp ? 1 : 0, drift: drift };
  }

  // KI: Items situationsabhängig verwenden statt nach Zufallstakt — Turbo auf
  // gerader Strecke, Öl wenn jemand hinten klebt, Schild im Gedränge, Blitz wenn
  // man nicht führt. Ein gehaltenes Item wird nach einer Weile trotzdem gezündet.
  function botItem(k, r, t, turn) {
    if (!k.item || k.botTimer > 0) return;
    var it = k.item;
    if (t - (k.itemAt || t) > 5500) { useItem(k); k.botTimer = 1000 + Math.random() * 1500; return; }
    var ca = Math.cos(k.angle), sa = Math.sin(k.angle);
    var behind = false, crowd = false, leading = true, myProg = progressOf(k);
    r.karts.forEach(function (o) {
      if (o.id === k.id || o.finished) return;
      if (progressOf(o) > myProg) leading = false;
      var ox = o.x - k.x, oy = o.y - k.y, ahead = ox * ca + oy * sa, d = Math.hypot(ox, oy);
      if (d < 270) { crowd = true; if (ahead < -10) behind = true; }
    });
    var use = false;
    if (it === 'boost') use = Math.abs(turn) < 0.35 && k.speed > MAX * 0.45;
    else if (it === 'oil') use = behind;
    else if (it === 'shield') use = crowd;
    else if (it === 'lightning') use = !leading && Math.random() < 0.4;
    else if (it === 'rocket') use = !leading && Math.random() < 0.6;
    else if (it === 'boost3') use = Math.abs(turn) < 0.45 && k.speed > MAX * 0.35;
    else if (it === 'magnet') use = !!magnetTarget(k, t);
    else if (it === 'paint') use = !leading;
    else if (it === 'spring') use = r.hazards.some(function (h) {
      var hx = h.x - k.x, hy = h.y - k.y, ah = hx * ca + hy * sa;
      return ah > 20 && ah < 140 && Math.abs(-hx * sa + hy * ca) < 50;
    }) || (crowd && Math.random() < 0.15);
    else if (it === 'shock') use = r.karts.some(function (o) { return o.id !== k.id && !o.finished && Math.hypot(o.x - k.x, o.y - k.y) < ITEM_CFG.shock.radius * 0.8; });
    else if (it === 'nails') use = behind;
    var il = k.bot ? botLv().item : 1;
    if (use && il > 1 && Math.random() < 1 - 1 / il) { k.botTimer = 700 * il; return; }   // leicht: zögert, verpasst Gelegenheiten
    if (use) { useItem(k); k.botTimer = (1100 + Math.random() * 1700) * il; }
  }

  function progressOf(k) {
    var g = WP[k.next];
    var d = Math.sqrt(dist2(k.x, k.y, g[0], g[1]));
    return k.gatesHit - d / 100000;
  }
  function rankAndFinish(r, t) {
    var order = r.karts.slice().sort(function (a, b) {
      if (a.finished && b.finished) return a.finishMs - b.finishMs;
      if (a.finished) return -1; if (b.finished) return 1;
      return progressOf(b) - progressOf(a);
    });
    order.forEach(function (k, i) { k.place = i + 1; });

    var humansLeft = r.karts.some(function (k) { return !k.bot && !k.finished; });
    var anyFinished = r.karts.some(function (k) { return k.finished; });
    if (!r._winMs && anyFinished) r._winMs = t; // erster im Ziel
    var timeUp = r._winMs && (t - r._winMs > 12000);
    if ((!humansLeft || timeUp) && !r.results) {
      r.karts.forEach(function (k) { if (!k.finished) { k.finished = true; k.finishMs = t + k.place; } });
      r.results = r.karts.slice().sort(function (a, b) { return a.finishMs - b.finishMs; })
        .map(function (k, i) { return { id: k.id, name: k.name, bot: k.bot, place: i + 1 }; });
      scoreGp(r);
      kurzEnde(r);
      state.phase = 'finished';
      stopSim();
      persist();
      render();
    }
  }

  // Abstand Punkt→Strecke (nächstes Segment der geschlossenen Mittellinie)
  function distToTrack(px, py, h) { return nearTrack(px, py, h).d; }
  // Nächster Punkt auf der Mittellinie (x, cy) samt Abstand d und Fahrbahnhöhe y (ACHTUNG: y ist die HÖHE).
  // Mit h zählen nur Stücke auf dieser Ebene – wo sich die Strecke kreuzt, hält
  // sich ein Kart so an seine eigene Fahrbahn. ok(i) schränkt weiter ein.
  function nearTrack(px, py, h, ok) {
    var best = { d: Infinity, x: px, cy: py, y: 0, i: 0 }, n = SP.length, Y = SP_Y || [];
    for (var i = 0; i < n; i++) {
      var i2 = (i + 1) % n, ya = Y[i] || 0, yb = Y[i2] || 0;
      if (h != null && Math.abs(ya - h) > LEVEL && Math.abs(yb - h) > LEVEL) continue;
      if (ok && !ok(i)) continue;
      var a = SP[i], b = SP[i2];
      var dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      var t = clamp(((px - a[0]) * dx + (py - a[1]) * dy) / l2, 0, 1);
      var cx = a[0] + t * dx, cy = a[1] + t * dy, d = Math.hypot(px - cx, py - cy);
      if (d < best.d) { best.d = d; best.x = cx; best.cy = cy; best.y = ya + (yb - ya) * t; best.i = t > 0.5 ? i2 : i; }
    }
    if (best.d === Infinity) return h != null && !ok ? nearTrack(px, py) : { d: 1e9, x: px, cy: py, y: 0, i: 0 };
    if (!best.d) best.d = 1e-6;
    return best;
  }
  // Wie hoch darf es über (x, y) für jemanden auf Höhe h gehen? (Unterseite einer
  // Fahrbahn darüber, sonst Infinity) – für die Kamera unter Überführungen.
  function ceilingAt(x, y, h) {
    var top = Infinity;
    for (var i = 0, n = SP.length; i < n; i++) {
      var yy = SP_Y[i] || 0;
      if (yy < h + LEVEL || yy - DECK >= top) continue;
      if (Math.hypot(SP[i][0] - x, SP[i][1] - y) < SP_HW[i] + CURB + 40) top = yy - DECK;
    }
    return top;
  }
  function segDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    var t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
    var cx = ax + t * dx, cy = ay + t * dy;
    return Math.hypot(px - cx, py - cy);
  }

  // =================================================== Stadtmodus (Rabatz-City)
  // Freie Fahrt ohne Runden durch eine große Stadt (stadt.js baut sie, bei allen gleich).
  // state.race.mode = 'stadt'. Host rechnet Münzen, Schanzen und Aufgaben; je Kart reisen
  // coins, done (erledigte Aufgaben), task {id, n, until} und taskMsg im Snapshot mit.
  // Wer später in den Raum kommt, steigt sofort mit einem eigenen Kart ein.
  var CITY = null, cityView = null;
  var COIN_RESPAWN = 14000, COIN_BONUS = 0.008, RAMP_JUMP = 1050, RAMP_H = 90;
  var TASK_ICON = { fahrt: '🏁', muenzen: '🪙', tore: '🚩', drift: '💨', sprung: '🦘', boxen: '🎁' };
  var TASK_NAME = { park: 'Ab in den Park', zug: 'Hafenexpress', anpfiff: 'Nach dem Anpfiff', post: 'Post fürs Rathaus',
    taler: 'Kleingeld', regen: 'Münzregen', sprint: 'Stadtsprint', hafenrunde: 'Hafenrunde', drift: 'Driftkönig',
    schanze: 'Schanzenhüpfer', boxen: 'Wundertüten' };
  var LM_NAME = { turm: 'Fernsehturm', riesenrad: 'Riesenrad', stadion: 'Stadion', bahnhof: 'Bahnhof', hafen: 'Hafen', rathaus: 'Rathaus' };
  function taskDef(id) { var l = CITY ? CITY.tasks : []; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function taskName(id) { return tr('stk.city.t.' + id, {}, TASK_NAME[id] || id); }
  function taskGoal(d, n) {
    var i = Math.floor(n || 0);
    if (d.type === 'fahrt') return tr('stk.city.goal.fahrt', { to: tr('stk.city.lm.' + d.to, {}, LM_NAME[d.to]) }, 'Fahr zum Ziel: ' + LM_NAME[d.to]);
    if (d.type === 'tore') return tr('stk.city.goal.tore', { i: i, n: d.cps.length }, 'Fahr durch alle Tore (' + i + '/' + d.cps.length + ')');
    var dflt = { muenzen: 'Sammle {n} Münzen ({i}/{n})', drift: 'Drifte {n} Sekunden ({i}/{n})', sprung: 'Spring über {n} Schanzen ({i}/{n})', boxen: 'Hol dir {n} Item-Boxen ({i}/{n})' }[d.type];
    return tr('stk.city.goal.' + d.type, { i: i, n: d.n }, dflt.replace(/\{n\}/g, d.n).replace('{i}', i));
  }
  function enterCity() {
    if (!window.PKRStadt) return;
    CITY = PKRStadt.daten();
    WORLD = { w: CITY.W, h: CITY.H };
    WP = CITY.loop; G = WP.length;
    SURFACE = 'asphalt'; S = SURF.asphalt; SPEED = 1;
    TRACK_TITLE = tr('stk.city.title', {}, 'Rabatz-City');
    SP = smoothTrack(); XT = noExtras();
    buildSections();
    BOX = CITY.boxes.map(function (b) { return [b[0], b[1], 0]; });
    trackKey = 'stadt';
    if (THREEready && scene) {
      if (trackGroup) scene.remove(trackGroup);
      boxMeshes.forEach(function (m) { scene.remove(m); });
      buildTrack(); buildBoxes();
    }
  }
  function leaveCity() { CITY = null; cityView = null; trackKey = '#'; }
  function placeCity(k, idx) {
    var p = CITY.spawn(idx);
    k.x = p.x; k.y = p.y; k.angle = k.vang = p.a; k.h = 0;
    k.coins = 0; k.done = []; k.task = null; k.taskMsg = null;
  }
  function startCity() {
    enterCity();
    if (!CITY) return;
    var idx = 0, karts = [], taken = explicitChars(), used = {};
    (state.players || []).forEach(function (p) {
      var k = newKart(p.id, p.name, false, idx, p.char || freeChar(idx, taken), p.kart);
      placeCity(k, idx++); if (k.driver) taken[k.driver] = 1; if (k.skin) used[k.skin] = 1; karts.push(k);
    });
    for (var b = 0; b < (state.bots || 0) && idx < 8; b++) {
      var bc = freeChar(idx, taken);
      var bk = newKart('bot' + b, (state.botNames && state.botNames[b]) || BOT_NAMES[b % BOT_NAMES.length], true, idx, bc, freeKart(bc, used, ['kart', 'bike', 'truck'][b % 3]));
      placeCity(bk, idx++); if (bk.driver) taken[bk.driver] = 1; if (bk.skin) used[bk.skin] = 1; karts.push(bk);
    }
    (state.players || []).forEach(function (p) { p.ready = false; });
    inputs = {};
    state.gp = null;
    state.phase = 'playing';
    state.race = {
      mode: 'stadt', track: null, id: Date.now(), loading: true, loadSince: now(), ready: {},
      startAt: now() + 60000, laps: 0, karts: karts,
      boxes: BOX.map(function () { return { active: true, respawnAt: 0 }; }),
      coinGone: {}, hazards: [], shots: [], fx: [], results: null
    };
    persist(); render();
    startSim();
  }
  // Host, einmal je Schritt: Münzen kommen wieder, Nachzügler bekommen ein Kart.
  function cityTick(r, t) {
    var g = r.coinGone || (r.coinGone = {});
    for (var i in g) if (t >= g[i]) delete g[i];
    (state.players || []).forEach(function (p) {
      if (r.karts.some(function (k) { return k.id === p.id; })) return;
      var taken = {}; r.karts.forEach(function (k) { if (k.driver) taken[k.driver] = 1; });
      var n = r.karts.length, k = newKart(p.id, p.name, false, n, p.char && !taken[p.char] ? p.char : freeChar(n, taken), p.kart);
      placeCity(k, n % 8);
      r.karts.push(k);
    });
  }
  function checkCity(k) {
    PKRStadt.stoss(CITY, k, KART_R);
    k.h = 0; k._off = false;
    var g = PKRStadt.boden(CITY, k.x, k.y);
    k._surf = g === 'road' ? 'asphalt' : g === 'park' ? 'dirt' : 'cobble';
  }
  // Host, je Kart: Münzen, Schanzen, Aufgaben
  function cityKart(k, r, t) {
    var C = CITY, g = r.coinGone;
    for (var i = 0; i < C.coins.length; i++) {
      if (g[i]) continue;
      var c = C.coins[i];
      if (Math.abs(c[0] - k.x) < 34 && Math.abs(c[1] - k.y) < 34) {
        g[i] = t + COIN_RESPAWN; k.coins = (k.coins || 0) + 1;
        if (k.task && taskDef(k.task.id).type === 'muenzen') k.task.n++;
      }
    }
    for (var j = 0; j < C.ramps.length; j++) {
      var rp = C.ramps[j], dx = k.x - rp.x, dy = k.y - rp.y, ca = Math.cos(rp.a), sa = Math.sin(rp.a);
      if (Math.abs(dx * ca + dy * sa) > rp.len / 2 || Math.abs(-dx * sa + dy * ca) > rp.w / 2) continue;
      if (k.speed > MAX * 0.35 && Math.cos(k.vang - rp.a) > 0.5 && t > (k.jumpUntil || 0)) {
        k.jumpUntil = t + RAMP_JUMP; k.jumpDur = RAMP_JUMP; k.jumpH = RAMP_H;
        k.boostUntil = Math.max(k.boostUntil, t + 500);
        if (k.task && taskDef(k.task.id).type === 'sprung') k.task.n++;
      }
    }
    if (!k.bot) cityTask(k, t);
  }
  function cityTask(k, t) {
    var ts = k.task;
    if (ts) {
      var d = taskDef(ts.id), ok = false;
      if (!d) { k.task = null; return; }
      if (d.type === 'drift' && k.drift) ts.n = Math.round((ts.n + SIM_MS / 1000) * 1000) / 1000;
      if (d.type === 'fahrt') ok = Math.hypot(k.x - d.dx, k.y - d.dy) < (d.to === 'turm' ? 220 : 160);
      else if (d.type === 'tore') {
        var cp = d.cps[ts.n];
        if (cp && Math.hypot(k.x - cp[0], k.y - cp[1]) < 160) ts.n++;
        ok = ts.n >= d.cps.length;
      } else ok = ts.n >= d.n;
      if (ok) {
        var first = (k.done || []).indexOf(d.id) < 0;
        if (first) k.done = (k.done || []).concat([d.id]);
        k.coins = (k.coins || 0) + 5;
        k.task = null; k.taskMsg = { ok: 1, id: d.id, star: first ? 1 : 0, at: t };
        k.boostUntil = Math.max(k.boostUntil, t + 900);
      } else if (t > ts.until) {
        k.task = null; k.taskMsg = { ok: 0, id: d.id, at: t };
      }
      return;
    }
    // In einen Startring hineinfahren (nicht darin stehen bleiben) startet die Aufgabe.
    var inside = '';
    for (var i = 0; i < CITY.tasks.length; i++) {
      var q = CITY.tasks[i];
      if (Math.abs(q.x - k.x) < 80 && Math.abs(q.y - k.y) < 80 && Math.hypot(q.x - k.x, q.y - k.y) < 78) { inside = q.id; break; }
    }
    if (inside && inside !== k._ring && (!k.taskMsg || t - k.taskMsg.at > 1200)) {
      var dd = taskDef(inside);
      k.task = { id: inside, n: 0, until: t + dd.time * 1000 };
      k.taskMsg = { start: 1, id: inside, at: t };
    }
    k._ring = inside;
  }
  // Bots fahren von Kreuzung zu Kreuzung (zufällige Abzweige, nie gleich zurück), rechts der Mitte.
  function cityBot(k, r, t) {
    var C = CITY, bl = k.bot ? botLv() : BOT_LV[1];
    if (!k.nav) {
      var best = null, bd = Infinity;
      C.nodes.forEach(function (n) { var d = dist2(k.x, k.y, C.rx(n[0]), C.rx(n[1])); if (d < bd) { bd = d; best = n; } });
      k.nav = { to: best, from: null };
    }
    var nv = k.nav, tx = C.rx(nv.to[0]), ty = C.rx(nv.to[1]);
    if (dist2(k.x, k.y, tx, ty) < 140 * 140) {
      var nb = C.adj[C.nodeKey(nv.to[0], nv.to[1])] || [];
      var opts = nb.filter(function (n) { return !nv.from || n[0] !== nv.from[0] || n[1] !== nv.from[1]; });
      if (!opts.length) opts = nb;
      nv.from = nv.to; nv.to = opts[Math.floor(Math.random() * opts.length)] || nv.to;
      tx = C.rx(nv.to[0]); ty = C.rx(nv.to[1]);
    }
    if (nv.from) { var d0 = norm(tx - C.rx(nv.from[0]), ty - C.rx(nv.from[1])); tx -= d0[1] * 55; ty += d0[0] * 55; }
    var want = Math.atan2(ty - k.y, tx - k.x), diff = angLerp(0, want - k.angle, 1);
    var steer = clamp(diff * 2 + (bl.wob ? Math.sin(t / 500 + (k.x % 7)) * bl.wob : 0), -1, 1);
    var sharp = Math.abs(diff) > 0.65 && k.speed > MAX * 0.42 * bl.brk;
    // festgefahren (an einer Wand) → kurz zurücksetzen
    if (t > r.startAt + 1500) {
      if (Math.abs(k.speed) > 30 || !k.navMoveT) k.navMoveT = t;
      if (t - k.navMoveT > 1600) { k.navBackUntil = t + 900; k.navMoveT = t + 900; }
    }
    if (t < (k.navBackUntil || 0)) return { steer: -steer, throttle: 0, brake: 1, drift: 0 };
    k.botTimer -= SIM_MS;
    botItem(k, r, t, diff);
    return { steer: steer, throttle: sharp ? 0 : 1, brake: sharp ? 1 : 0, drift: 0 };
  }
  // ---- Darstellung
  function taskIcon(q) {
    var cv = document.createElement('canvas'); cv.width = cv.height = 128;
    var cx = cv.getContext('2d');
    cx.fillStyle = 'rgba(20,24,32,.78)'; cx.beginPath(); cx.arc(64, 64, 58, 0, 7); cx.fill();
    cx.lineWidth = 6; cx.strokeStyle = '#ffd23f'; cx.stroke();
    cx.font = '68px system-ui,"Apple Color Emoji","Segoe UI Emoji",sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText(TASK_ICON[q.type] || '★', 64, 70);
    var tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    spr.scale.set(64, 64, 1);
    return spr;
  }
  function buildCity() {
    trackGroup = new THREE.Group(); scene.add(trackGroup);
    if (groundMesh) {
      groundMesh.geometry.dispose(); groundMesh.geometry = groundGeo(); groundMesh.position.set(0, -0.4, 0);
      groundMesh.material.color.setHex(0x5aa83e);
    }
    scene.background = new THREE.Color(0x9cc9ea);
    scene.fog = new THREE.Fog(0x9cc9ea, 2600, 7500);
    if (camera.far < 9000) { camera.far = 9000; camera.updateProjectionMatrix(); }
    cityView = PKRStadt.bauen(THREE, CITY, trackGroup, { aniso: renderer.capabilities.getMaxAnisotropy(), icon: taskIcon });
  }
  function gateOf(d, i) {
    var cp = d.cps[i]; if (!cp) return null;
    var prev = i ? d.cps[i - 1] : [d.x, d.y], a = Math.atan2(cp[1] - prev[1], cp[0] - prev[0]);
    return [cp[0], cp[1], Math.PI / 2 - a];
  }
  var cityCoinsSeen = null, cityMsgSeen = 0;
  function cityFrame(me, t, pt) {
    var info = { coinGone: state.race && state.race.coinGone, done: me && me.done };
    var d = me && me.task ? taskDef(me.task.id) : null;
    if (d) {
      info.active = d.id;
      if (d.type === 'fahrt') info.beam = [d.dx, d.dy];
      if (d.type === 'tore') { info.gate = gateOf(d, me.task.n); info.gate2 = gateOf(d, me.task.n + 1); }
    }
    cityView.frame(pt, info);
    if (!me) return;
    // Töne: Münze, Aufgabe gestartet/geschafft/verpasst
    if (cityCoinsSeen != null && (me.coins || 0) > cityCoinsSeen) SND.sfx('muenze', 40);
    cityCoinsSeen = me.coins || 0;
    var m = me.taskMsg;
    if (m && m.at !== cityMsgSeen) {
      if (cityMsgSeen) SND.sfx(m.start ? 'count' : m.ok ? 'aufgabe' : 'knall');
      cityMsgSeen = m.at;
    }
  }
  function updateCityHud(me, t) {
    var co = $('coinOut'), so = $('starOut');
    if (co) co.textContent = String(me.coins || 0);
    if (so) so.textContent = (me.done || []).length + '/' + CITY.tasks.length;
    var box = $('taskBox'); if (!box) return;
    var html = '', cls = 'task-box';
    var d = me.task ? taskDef(me.task.id) : null, m = me.taskMsg;
    if (d) {
      var left = Math.max(0, Math.ceil((me.task.until - t) / 1000));
      html = '<b>' + esc(TASK_ICON[d.type] + ' ' + taskName(d.id)) + '</b><span>' + esc(taskGoal(d, me.task.n)) + '</span><span class="task-time' + (left <= 5 ? ' warn' : '') + '">⏱ ' + left + ' s</span>';
      cls += ' active';
    } else if (m && !m.start && t - m.at < 3500) {
      html = m.ok ? '<b>' + esc(tr('stk.city.done', {}, 'Geschafft!')) + (m.star ? ' ★' : '') + '</b><span>' + esc(taskName(m.id)) + ' · +5 🪙</span>'
        : '<b>' + esc(tr('stk.city.fail', {}, 'Zeit abgelaufen!')) + '</b><span>' + esc(taskName(m.id)) + '</span>';
      cls += m.ok ? ' ok' : ' fail';
    } else {
      var near = null, nd = 900;
      CITY.tasks.forEach(function (q) { var dd = Math.hypot(q.x - me.x, q.y - me.y); if (dd < nd) { nd = dd; near = q; } });
      if (near) {
        html = '<span>' + esc(tr('stk.city.near', {}, 'Fahr in den gelben Ring:')) + '</span><b>' + esc(TASK_ICON[near.type] + ' ' + taskName(near.id)) +
          ((me.done || []).indexOf(near.id) >= 0 ? ' ✓' : '') + '</b>';
        cls += ' hint';
      }
    }
    box.className = cls + (html ? '' : ' hidden');
    if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; }
  }
  function drawCityMini(c, karts) {
    var me = meOf(karts) || karts[0]; if (!me) return;
    var d = me.task ? taskDef(me.task.id) : null, pt = performance.now();
    var target = !d ? null : d.type === 'fahrt' ? [d.dx, d.dy] : d.type === 'tore' && d.cps[me.task.n] ? d.cps[me.task.n] : null;
    PKRStadt.karte(c, CITY, miniW, miniH, me.x, me.y, 1700, function (X, Y) {
      c.font = '13px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      if (!d) CITY.tasks.forEach(function (q) {
        c.fillStyle = (me.done || []).indexOf(q.id) >= 0 ? '#5ee08a' : '#ffd23f';
        c.beginPath(); c.arc(X(q.x), Y(q.y), 5, 0, 7); c.fill();
      });
      if (state.race && state.race.boxes) {
        c.fillStyle = '#ffd166';
        BOX.forEach(function (b, i) { var bx = state.race.boxes[i]; if (bx && bx.active) c.fillRect(X(b[0]) - 2, Y(b[1]) - 2, 4, 4); });
      }
      karts.forEach(function (k) {
        if (k.id === me.id) return;
        c.fillStyle = k.color || '#fff'; c.beginPath(); c.arc(X(k.x), Y(k.y), 3.5, 0, 7); c.fill();
      });
      if (target) {   // Ziel: Punkt, außerhalb des Ausschnitts als Pfeil am Rand
        var tx = X(target[0]), ty = Y(target[1]), m = 9;
        var inView = tx > m && tx < miniW - m && ty > m && ty < miniH - m;
        c.fillStyle = '#ff3b3b';
        if (inView) { c.beginPath(); c.arc(tx, ty, 5 + Math.sin(pt / 150) * 1.5, 0, 7); c.fill(); }
        else {
          var a = Math.atan2(ty - miniH / 2, tx - miniW / 2), f = Math.min((miniW / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (miniH / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
          var ex = miniW / 2 + Math.cos(a) * f, ey = miniH / 2 + Math.sin(a) * f;
          c.save(); c.translate(ex, ey); c.rotate(a);
          c.beginPath(); c.moveTo(8, 0); c.lineTo(-6, -6); c.lineTo(-6, 6); c.closePath(); c.fill(); c.restore();
        }
      }
      // eigenes Kart als Pfeil in Fahrtrichtung
      c.save(); c.translate(X(me.x), Y(me.y)); c.rotate(me.angle);
      c.fillStyle = me.color || '#fff'; c.strokeStyle = '#fff'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(8, 0); c.lineTo(-5, -5); c.lineTo(-2, 0); c.lineTo(-5, 5); c.closePath(); c.fill(); c.stroke();
      c.restore();
    });
  }

  // ----------------------------------------------------------------- Eingaben
  function pushInput() {
    if (role === 'host') return; // Host liest localInput direkt in der Sim
    send({ type: 'input', input: localInput });
  }
  function setSteer(v) { if (localInput.steer !== v) { localInput.steer = v; pushInput(); } }
  function setThrottle(v) { v = v ? 1 : 0; if (localInput.throttle !== v) { localInput.throttle = v; pushInput(); } }
  function setBrake(v) { v = v ? 1 : 0; if (localInput.brake !== v) { localInput.brake = v; pushInput(); } }
  function setDrift(v) { v = v ? 1 : 0; if (localInput.drift !== v) { localInput.drift = v; pushInput(); } }
  function doUseItem() {
    var k = kartById(clientId);
    if (role === 'host') { if (k) useItem(k); }
    else send({ type: 'useItem' });
  }

  function recomputeKeyboardSteer() {
    var s = (keyState.left ? -1 : 0) + (keyState.right ? 1 : 0);
    setSteer(s);
  }
  function onKey(e, down) {
    var handled = true;
    switch (e.key) {
      case 'ArrowLeft': case 'a': case 'A': keyState.left = down; recomputeKeyboardSteer(); break;
      case 'ArrowRight': case 'd': case 'D': keyState.right = down; recomputeKeyboardSteer(); break;
      case 'ArrowUp': case 'w': case 'W': setThrottle(down); break;
      case 'ArrowDown': case 's': case 'S': setBrake(down); break;
      case ' ': case 'Spacebar': if (down && !e.repeat) doUseItem(); break;
      case 'Shift': case 'h': case 'H': setDrift(down); break;   // Handbremse → Driften
      default: handled = false;
    }
    if (handled && state.phase === 'playing') e.preventDefault();
  }

  function bindPad(el, on, off) {
    if (!el) return;
    var start = function (e) { e.preventDefault(); on(); };
    var end = function (e) { e.preventDefault(); off(); };
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointerleave', end);
    el.addEventListener('pointercancel', end);
  }

  // Schwebender Daumen-Joystick (Muster wie im Party-Spiel gruftgesindel): die
  // Zone deckt das ganze Feld ab; wo der Daumen aufsetzt, erscheint der Stick.
  // Seitlich = analoges Lenken, hoch = Gas, runter = Bremse. Speist dieselben
  // Eingaben wie Tastatur (setSteer/setThrottle/setBrake) → Host/Gast unverändert.
  function wireJoystick() {
    var zone = $('joyzone'), base = $('joyBase'), knob = $('joyKnob');
    if (!zone || !base || !knob) return;
    var R = 46;            // maximaler Knauf-Ausschlag (px)
    var DEAD = 0.18;       // Totzone (Anteil von R), verhindert Zittern
    var GO = 0.30;         // Schwelle für Gas/Bremse
    var active = false, pid = null, cx = 0, cy = 0;

    function reset() {
      knob.style.transform = 'translate(0px,0px)';
      base.classList.remove('active');
      setSteer(0); setThrottle(0); setBrake(0);
    }
    function apply(clientX, clientY) {
      var dx = clientX - cx, dy = clientY - cy;
      var len = Math.hypot(dx, dy);
      if (len > R) { dx = dx / len * R; dy = dy / len * R; }
      knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
      var nx = dx / R, ny = dy / R;                 // -1..1
      // Lenken (analog, auf 0.1 gerundet → weniger Netz-Nachrichten)
      var steer = Math.abs(nx) < DEAD ? 0 : Math.round(nx * 10) / 10;
      setSteer(clamp(steer, -1, 1));
      // Gas (hoch = negatives dy) / Bremse (runter)
      setThrottle(ny < -GO ? 1 : 0);
      setBrake(ny > GO ? 1 : 0);
    }
    zone.addEventListener('pointerdown', function (e) {
      if (active) return;
      e.preventDefault();
      active = true; pid = e.pointerId;
      cx = e.clientX; cy = e.clientY;
      // Stick am Berührungspunkt einblenden (Koordinaten relativ zur .stage-wrap).
      var r = zone.getBoundingClientRect();
      base.style.left = (cx - r.left) + 'px';
      base.style.top = (cy - r.top) + 'px';
      knob.style.transform = 'translate(0px,0px)';
      base.classList.add('active');
      try { zone.setPointerCapture(pid); } catch (_) {}
    });
    zone.addEventListener('pointermove', function (e) {
      if (!active || e.pointerId !== pid) return;
      e.preventDefault(); apply(e.clientX, e.clientY);
    });
    var up = function (e) {
      if (!active || (pid !== null && e.pointerId !== pid)) return;
      active = false; pid = null; reset();
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);
  }

  // ============================================================================
  //  3D-RENDERING (Three.js)
  // ============================================================================
  var canvas = null, renderer = null, scene = null, camera = null;
  // Three.js ist OBEN in dieser Datei eingebettet (als window.THREE_LIB). Grund:
  // Der Vorschau-/Deploy-Server liefert nur bekannte Dateinamen aus (neue Dateien
  // → 403), und externe CDNs werden blockiert. game.js ist die einzige sicher
  // ausgelieferte JS-Datei — also reist Three.js darin mit.
  var THREE = (typeof window !== 'undefined' && window.THREE_LIB) ? window.THREE_LIB : null;
  var THREEready = false, THREEfailed = false;
  var trackGroup = null, boxMeshes = [], kartMeshes = {}, hazMeshes = {}, groundMesh = null;
  // Prüfhilfe für Tests: ?pkrdebug legt die Kart-Darstellungen offen (Posen, Fahrer).
  if (/[?&]pkrdebug/.test(location.search)) window.__pkr = { meshes: function () { return kartMeshes; }, state: function () { return state; } };
  var gltfLoader = null, animClock = null, threeWaitStart = 0;
  var camPos = null, camLook = null, camReady = false, camLastT = 0, camOrbit = 0, camOrbitT = 0;
  var lastW = 0, lastH = 0;
  var UP = 0;

  // Three.js wird erst hier (beim ersten Rennframe) dynamisch geladen. So hängt
  // das Menü NICHT vom 3D-Download ab — ein statischer import würde bei einem
  // fehlgeschlagenen Laden das ganze Skript (inkl. boot/wire) abbrechen.
  function ensureThree() {
    if (THREEready || THREEfailed) return;
    canvas = $('gameCanvas'); if (!canvas) return;
    if (!THREE) THREE = (typeof window !== 'undefined' && window.THREE_LIB) ? window.THREE_LIB : null;
    if (!THREE) {
      // three.js (ES-Modul aus index.html) lädt evtl. noch — solange „Lädt …“ zeigen.
      if (!threeWaitStart) threeWaitStart = Date.now();
      if (Date.now() - threeWaitStart > 25000) { THREEfailed = true; no3d(); }
      return;
    }
    try { setupScene(); THREEready = true; }
    catch (e) { THREEfailed = true; no3d(); if (window.console) console.error('[pkr] setupScene', e); }
  }
  function no3d() {
    var cm = $('centerMsg');
    if (cm) { cm.textContent = tr('stk.no3d', {}, '3D konnte nicht geladen werden.'); cm.className = 'center-msg small-msg'; cm.classList.remove('hidden'); }
  }
  function setupScene() {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.localClippingEnabled = true;   // Fahrer-Clipping am Kart-Blech (fahrer.js)
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ec3e6);
    scene.fog = new THREE.Fog(0x8ec3e6, 1300, 2800);
    camera = new THREE.PerspectiveCamera(60, 1, 1, 7000);

    scene.add(new THREE.HemisphereLight(0xdfefff, 0x33502f, 0.95));
    var sun = new THREE.DirectionalLight(0xffffff, 1.05);
    sun.position.set(700, 1300, 500); scene.add(sun);

    groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(16000, 16000),
      new THREE.MeshLambertMaterial({ color: 0x5aa83e })
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(WORLD.w / 2, -0.4, WORLD.h / 2);
    scene.add(groundMesh);

    buildTrack();
    buildBoxes();
    camPos = new THREE.Vector3();
    camLook = new THREE.Vector3();
    camReady = false;
    gltfLoader = (typeof window !== 'undefined' && window.BF_GLTFLoader) ? new window.BF_GLTFLoader() : null;
    try { if (THREE.Cache) THREE.Cache.enabled = true; } catch (e) {}   // GP: Modelle nicht je Rennen neu laden
    animClock = new THREE.Clock();
  }

  // Versatz quer zur geglätteten Mittellinie (Normale aus den Nachbarpunkten)
  function spOffset(i, off) {
    var n = SP.length, p = SP[i], prev = SP[(i - 1 + n) % n], next = SP[(i + 1) % n];
    var d = norm(next[0] - prev[0], next[1] - prev[1]);
    return [p[0] + (-d[1]) * off, p[1] + d[0] * off];
  }
  // Band zwischen zwei Versätzen; u quer (0 bei off1 → 1 bei off2), v entlang der
  // Strecke in ganzen Kacheln von tileLen, damit die Textur am Start nahtlos schließt.
  // off1/off2 dürfen Funktionen des Stützpunkts sein (Breite je Abschnitt); mask(k)
  // lässt nur die Stücke k → k+1 stehen, für die sie wahr ist. Zahlen für y1/y2
  // gelten über der Fahrbahn (SP_Y), Funktionen des Stützpunkts als feste Höhe.
  function ribbonGeo(off1, off2, y1, y2, tileLen, mask) {
    var f1 = typeof off1 === 'function' ? off1 : function () { return off1; };
    var f2 = typeof off2 === 'function' ? off2 : function () { return off2; };
    var h = function (y) { return typeof y === 'function' ? y : function (i) { return y + (SP_Y[i] || 0); }; };
    var h1 = h(y1), h2 = h(y2);
    var n = SP.length, pos = [], uv = [], idx = [], len = 0, acc = [0];
    for (var i = 1; i <= n; i++) {
      len += Math.hypot(SP[i % n][0] - SP[i - 1][0], SP[i % n][1] - SP[i - 1][1]);
      acc.push(len);
    }
    var reps = Math.max(1, Math.round(len / tileLen));
    for (var j = 0; j <= n; j++) {
      var A = spOffset(j % n, f1(j % n)), B = spOffset(j % n, f2(j % n)), v = acc[j] / len * reps;
      pos.push(A[0], h1(j % n), A[1], B[0], h2(j % n), B[1]);
      uv.push(0, v, 1, v);
    }
    for (var k = 0; k < n; k++) {
      if (mask && !mask(k)) continue;
      var q = k * 2;
      idx.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  function canvasTex(w, h, draw) {
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }
  // Zufall mit festem Startwert: Deko sieht bei allen Mitspielern gleich aus.
  function seeded(seed) {
    var a = 0; for (var i = 0; i < seed.length; i++) a = (a * 31 + seed.charCodeAt(i)) | 0;
    return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function noise(c, w, h, amt, spark) {
    var img = c.getImageData(0, 0, w, h), d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var r = (Math.random() - 0.5) * amt + (Math.random() < 0.04 ? spark : 0);
      d[i] += r; d[i + 1] += r; d[i + 2] += r;
    }
    c.putImageData(img, 0, 0);
  }
  function blobs(c, w, h, n, col, rx, ry) {
    for (var f = 0; f < n; f++) {
      c.fillStyle = col(); c.beginPath();
      c.ellipse(Math.random() * w, Math.random() * h, rx[0] + Math.random() * rx[1], ry[0] + Math.random() * ry[1], Math.random() * 3, 0, Math.PI * 2);
      c.fill();
    }
  }
  // Fahrbahn je Belag (eine Kachel; u quer, v längs)
  var TEX = {
    // Asphalt: dunkelgrau mit Körnung, Reifenspuren, weiße Rand- und gestrichelte Mittellinie
    asphalt: function (c, w, h) {
      c.fillStyle = '#56595f'; c.fillRect(0, 0, w, h);
      noise(c, w, h, 26, 22);
      for (var s = 0; s < 14; s++) {
        c.fillStyle = 'rgba(20,22,26,' + (0.08 + Math.random() * 0.12) + ')';
        c.fillRect(w * (0.18 + Math.random() * 0.64), 0, 3 + Math.random() * 9, h);
      }
      blobs(c, w, h, 18, function () { return 'rgba(25,27,31,' + (0.05 + Math.random() * 0.1) + ')'; }, [6, 18], [10, 40]);
      c.fillStyle = '#eef0f2';
      c.fillRect(w * 0.025, 0, w * 0.035, h);
      c.fillRect(w * 0.94, 0, w * 0.035, h);
      for (var m = 0; m < 2; m++) c.fillRect(w * 0.5 - 3, m * h / 2 + h * 0.06, 6, h * 0.24);
    },
    // Kies & Erde wie im Vorlagebild: rötlich-braune Erde, helle Kiesel, geschwungene Reifenspuren
    dirt: function (c, w, h) {
      var g = c.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, '#9c7a5a'); g.addColorStop(0.3, '#b9764f'); g.addColorStop(0.55, '#c98f5d'); g.addColorStop(0.8, '#a8694a'); g.addColorStop(1, '#957a60');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      noise(c, w, h, 30, 18);
      blobs(c, w, h, 26, function () { return Math.random() < 0.5 ? 'rgba(120,70,45,.18)' : 'rgba(215,170,110,.16)'; }, [10, 30], [14, 50]);
      c.lineWidth = 3;
      for (var s = 0; s < 22; s++) {
        var x0 = w * (0.1 + Math.random() * 0.8), bend = (Math.random() - 0.5) * w * 0.3;
        c.strokeStyle = 'rgba(70,40,25,' + (0.12 + Math.random() * 0.16) + ')';
        c.setLineDash([5, 4]);
        c.beginPath(); c.moveTo(x0, 0); c.quadraticCurveTo(x0 + bend, h / 2, x0, h); c.stroke();
      }
      c.setLineDash([]);
      for (var k = 0; k < 700; k++) {
        var edge = Math.random() < 0.55, x = edge ? (Math.random() < 0.5 ? Math.random() * w * 0.2 : w - Math.random() * w * 0.2) : Math.random() * w;
        var v = 150 + Math.random() * 90 | 0;
        c.fillStyle = 'rgb(' + v + ',' + (v - 4) + ',' + (v - 10) + ')';
        c.beginPath(); c.ellipse(x, Math.random() * h, 1.2 + Math.random() * 2.2, 1 + Math.random() * 1.8, Math.random() * 3, 0, Math.PI * 2); c.fill();
      }
    },
    // Sand: hell, Wellenrippen quer, weiche Spurrinnen
    sand: function (c, w, h) {
      c.fillStyle = '#e4c58a'; c.fillRect(0, 0, w, h);
      noise(c, w, h, 22, 12);
      c.lineWidth = 2;
      for (var y = 0; y < h; y += 14) {
        c.strokeStyle = 'rgba(160,120,60,' + (0.12 + Math.random() * 0.1) + ')';
        c.beginPath();
        for (var x = 0; x <= w; x += 8) { var yy = y + Math.sin(x / 22 + y) * 3; if (!x) c.moveTo(x, yy); else c.lineTo(x, yy); }
        c.stroke();
      }
      for (var s = 0; s < 6; s++) {
        c.fillStyle = 'rgba(150,105,55,' + (0.1 + Math.random() * 0.1) + ')';
        c.fillRect(w * (0.2 + Math.random() * 0.6), 0, 10 + Math.random() * 14, h);
      }
    },
    // Schnee & Eis: festgefahrener Schnee, blanke Eisflächen, Spurrillen
    snow: function (c, w, h) {
      c.fillStyle = '#e8eff6'; c.fillRect(0, 0, w, h);
      noise(c, w, h, 14, 10);
      blobs(c, w, h, 14, function () { return 'rgba(150,200,235,' + (0.25 + Math.random() * 0.25) + ')'; }, [14, 40], [30, 90]);
      blobs(c, w, h, 30, function () { return 'rgba(255,255,255,.5)'; }, [2, 6], [4, 14]);
      for (var s = 0; s < 10; s++) {
        c.fillStyle = 'rgba(120,145,170,' + (0.1 + Math.random() * 0.12) + ')';
        c.fillRect(w * (0.15 + Math.random() * 0.7), 0, 4 + Math.random() * 7, h);
      }
    },
    // Kopfsteinpflaster: versetzte Reihen gerundeter Steine, dunkle Fugen
    cobble: function (c, w, h) {
      c.fillStyle = '#3e3b37'; c.fillRect(0, 0, w, h);
      var sz = 16;
      for (var r = 0; r < h / sz; r++) {
        for (var q = -1; q < w / sz + 1; q++) {
          var x = q * sz + (r & 1) * sz / 2, v = 105 + Math.random() * 55 | 0;
          c.fillStyle = 'rgb(' + v + ',' + (v - 3) + ',' + (v - 8) + ')';
          c.beginPath();
          if (c.roundRect) c.roundRect(x + 1.5, r * sz + 1.5, sz - 3, sz - 3, 4); else c.rect(x + 1.5, r * sz + 1.5, sz - 3, sz - 3);
          c.fill();
          c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x + 3, r * sz + 3, sz - 8, 2);
        }
      }
      noise(c, w, h, 14, 0);
    }
  };
  // Randstreifen je Belag
  var EDGE_TEX = {
    asphalt: function (c, w, h) {
      c.fillStyle = '#e8332b'; c.fillRect(0, 0, w, h / 2);
      c.fillStyle = '#f5f5f2'; c.fillRect(0, h / 2, w, h / 2);
      c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(w - 6, 0, 6, h);
    },
    dirt: function (c, w, h) {      // grober Kies
      c.fillStyle = '#8f8a82'; c.fillRect(0, 0, w, h);
      for (var k = 0; k < 260; k++) {
        var v = 110 + Math.random() * 120 | 0; c.fillStyle = 'rgb(' + v + ',' + v + ',' + (v - 6) + ')';
        c.beginPath(); c.ellipse(Math.random() * w, Math.random() * h, 1.5 + Math.random() * 3, 1.2 + Math.random() * 2.5, Math.random() * 3, 0, Math.PI * 2); c.fill();
      }
    },
    sand: function (c, w, h) {      // Sandwall mit Holzpflöcken
      var g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#d9b676'); g.addColorStop(1, '#c7a061');
      c.fillStyle = g; c.fillRect(0, 0, w, h); noise(c, w, h, 18, 0);
    },
    snow: function (c, w, h) {      // Schneewall
      var g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#dfe8f1'); g.addColorStop(1, '#ffffff');
      c.fillStyle = g; c.fillRect(0, 0, w, h); noise(c, w, h, 10, 8);
    },
    cobble: function (c, w, h) {    // Bordstein
      c.fillStyle = '#b9b6ae'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#7d7a73'; for (var y = 0; y < h; y += 32) c.fillRect(0, y, w, 2);
      noise(c, w, h, 16, 0);
    }
  };
  var texCache = {};
  function surfTex(kind, s) {
    var key = kind + s;
    if (!texCache[key]) texCache[key] = kind === 'road' ? canvasTex(256, 512, TEX[s]) : canvasTex(64, 128, EDGE_TEX[s]);
    return texCache[key];
  }
  // Gleichmäßig verteilte Punkte neben der Strecke (Abstand off quer zur Mittellinie).
  // Punkte, die auf einem anderen Streckenteil landen würden (enge Kehren), fallen weg.
  function alongTrack(off0, step, fn, mask) {
    var n = SP.length, next = 0, acc = 0;
    for (var i = 0; i < n; i++) {
      var a = SP[i], b = SP[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      var ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      var off = typeof off0 === 'function' ? off0(i) : off0, use = !mask || mask(i);
      for (; next < acc + len; next += step) {
        if (!use) continue;
        var f = (next - acc) / len, px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f;
        for (var side = 1; side >= -1; side -= 2) {
          var x = px - Math.sin(ang) * off * side, y = py + Math.cos(ang) * off * side;
          if (distToTrack(x, y) > off - 6) fn(x, y, ang, side, i);
        }
      }
      acc += len;
    }
  }
  function instanced(geo, mat, list) {
    if (!list.length) return null;
    var m = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D();
    list.forEach(function (p, i) {
      o.position.set(p[0], p[1], p[2]); o.rotation.set(p[4] || 0, p[3] || 0, p[5] || 0);
      var sc = p[6] || 1; o.scale.set(sc, sc, sc); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
    });
    trackGroup.add(m);
    return m;
  }
  function buildTrack() {
    if (CITY) return buildCity();
    trackGroup = new THREE.Group(); scene.add(trackGroup);
    if (groundMesh) {
      groundMesh.geometry.dispose();
      groundMesh.geometry = groundGeo();
      groundMesh.position.set(0, -0.4, 0);
    }
    var sky = XT.colors.sky != null ? XT.colors.sky : S.sky;
    scene.background = new THREE.Color(sky);
    scene.fog = new THREE.Fog(sky, 1300, 2800);
    if (groundMesh) groundMesh.material.color.setHex(XT.colors.ground != null ? XT.colors.ground : S.ground);
    var M = function (o) { return new THREE.MeshLambertMaterial(o); };
    var hw = function (d) { return function (i) { return SP_HW[i] + d; }; }, neg = function (fn) { return function (i) { return -fn(i); }; };
    surfacesUsed().forEach(function (s) {
      var on = function (k) { return SP_SURF[k] === s; };
      // Fahrbahn
      trackGroup.add(new THREE.Mesh(ribbonGeo(hw(0), neg(hw(0)), 0.6, 0.6, ROAD * 2, on),
        M({ map: surfTex('road', s), side: THREE.DoubleSide })));
      // Randstreifen (Asphalt: rot-weiße Curbs; sonst Kies, Sand-/Schneewall, Bordstein)
      var lift = { asphalt: 3.2, dirt: 1.2, sand: 9, snow: 16, cobble: 6 }[s];
      var edgeMat = M({ map: surfTex('edge', s), side: THREE.DoubleSide });
      trackGroup.add(new THREE.Mesh(ribbonGeo(hw(-1), hw(CURB), 0.7, lift, 64, on), edgeMat));
      trackGroup.add(new THREE.Mesh(ribbonGeo(neg(hw(-1)), neg(hw(CURB)), 0.7, lift, 64, on), edgeMat));
    });
    buildBarriers();
    buildStructures();
    if (XT.opts.autoDeko !== 0) buildScenery();
    buildObjects();
    buildStartLine();
    if (XT.opts.torbogen !== 0) buildArch();
  }
  function surfacesUsed() { return SURF_IDS.filter(function (s) { return SP_SURF.indexOf(s) >= 0; }); }
  // Banden und Zäune je Belag – nur in Abschnitten, in denen die Banden nicht abgeschaltet sind
  function buildBarriers() {
    surfacesUsed().forEach(function (s) {
      var on = function (i) { return SP_SURF[i] === s && SP_DECO[i] && !SP_BAU[i]; };
      var W = function (extra) { return function (i) { return SP_HW[i] + CURB + 16 + extra; }; };
      var list = [];
      if (s === 'dirt') {
        // Reifenstapel (2 hoch) wie im Bild, dahinter ein Holzzaun
        alongTrack(W(20), 22, function (x, y) { list.push([x, 5, y, 0, Math.PI / 2], [x, 15, y, 0, Math.PI / 2]); }, on);
        instanced(new THREE.TorusGeometry(9, 4.5, 6, 12), M2(0x1c1c1e), list);
        var posts = [];
        alongTrack(W(52), 90, function (x, y) { posts.push([x, 20, y]); }, on);
        instanced(new THREE.BoxGeometry(6, 40, 6), M2(0x7a4e2a), posts);
        fenceRails(W(52), [16, 32], 0x9a6a3c, false, on);
      } else if (s === 'snow') {
        // Tannen säumen den Schneewall, rot-weiße Stangen als Orientierung
        alongTrack(W(8), 140, function (x, y) { list.push([x, 18, y]); }, on);
        instanced(new THREE.CylinderGeometry(2.5, 2.5, 36, 6), M2(0xd92b2b), list);
      } else if (s === 'cobble') {
        // Niedrige Steinmauer
        fenceRails(W(12), [0, 22], 0x8a8379, true, on);
        alongTrack(W(12), 60, function (x, y) { list.push([x, 14, y]); }, on);
        instanced(new THREE.BoxGeometry(14, 28, 14), M2(0x6f6a62), list);
      } else if (s === 'sand') {
        // Strohballen locker am Rand
        alongTrack(W(20), 80, function (x, y, a) { list.push([x, 9, y, -a, 0, Math.PI / 2]); }, on);
        instanced(new THREE.CylinderGeometry(10, 10, 26, 10), M2(0xd8b04a), list);
      } else {
        // Asphalt: blaue Leitplanke (weiter draußen, außer die Banden halten hier wirklich)
        var off = function (i) { return SP_HW[i] + CURB + 16 + (SP_WALL[i] ? 8 : 30); };
        fenceRails(off, [8, 18], 0x2f6fd0, false, on);
        alongTrack(off, 60, function (x, y) { list.push([x, 9, y]); }, on);
        instanced(new THREE.BoxGeometry(4, 18, 4), M2(0xb8c0c8), list);
      }
    });
  }
  function M2(hex) { return new THREE.MeshLambertMaterial({ color: hex }); }

  // ---- Brücken & Tunnel (Aufbau je Abschnitt, bau = 1 Brücke · 2 Tunnel) ----
  // Rein optisch: die Physik bleibt flach (Karts auf y≈0). Auf Brücke/Tunnel sind
  // die Banden zwangsweise an (buildSections), damit niemand ins Wasser bzw. in die
  // Tunnelwand fährt. Normale Rand-Deko ist dort unterdrückt (buildBarriers).
  var waterTex = null;
  function hasBau(v) { for (var i = 0; SP_BAU && i < SP_BAU.length; i++) if (SP_BAU[i] === v) return true; return false; }
  function buildStructures() {
    if (hasBau(1)) buildBridges();
    if (hasBau(2)) buildTunnels();
    buildLevels();
  }
  // ---- Über- und Unterführungen (bau 3 hoch, 4 tief; Höhen aus buildHeights) ----
  // Hochliegende Fahrbahn (und jede, unter der eine tiefere durchführt) bekommt
  // eine Betonplatte mit Brüstung und Pfeilern; eine tiefe liegt in einem Graben
  // mit Stützmauern, der Boden darüber ist ausgeschnitten (groundHoles).
  function buildLevels() {
    var hwf = function (d) { return function (i) { return SP_HW[i] + d; }; }, neg = function (f) { return function (i) { return -f(i); }; };
    var up = function (k) { return SP_Y[k] > 2 || SP_Y[(k + 1) % SP.length] > 2 || SP_OVER[k]; };
    var down = function (k) { return SP_Y[k] < -2 || SP_Y[(k + 1) % SP.length] < -2; };
    var concrete = new THREE.MeshLambertMaterial({ color: 0xb9b4aa, side: THREE.DoubleSide });
    var dark = new THREE.MeshLambertMaterial({ color: 0x8d877c, side: THREE.DoubleSide });
    var edge = hwf(CURB + 6);
    if (SP_OVER.some(Boolean) || SP_Y.some(function (y) { return y > 2; })) {
      trackGroup.add(new THREE.Mesh(ribbonGeo(edge, neg(edge), -DECK, -DECK, 200, up), dark));        // Unterseite
      trackGroup.add(new THREE.Mesh(ribbonGeo(hwf(-1), edge, 0.5, 0.5, 200, up), concrete));          // Rand bis zur Brüstung
      trackGroup.add(new THREE.Mesh(ribbonGeo(neg(hwf(-1)), neg(edge), 0.5, 0.5, 200, up), concrete));
      fenceRails(edge, [-DECK, 16], 0xb9b4aa, true, up);                                               // Seiten + Brüstung
      fenceRails(hwf(CURB + 2), [14, 18], 0x6b6f76, true, up);                                        // Handlauf
      // Pfeiler unter hochliegenden Stücken – nicht mitten auf einer anderen Fahrbahn
      var piers = [];
      alongTrack(hwf(CURB - 4), 150, function (x, y, a, side, i) {
        var top = (SP_Y[i] || 0) - DECK;
        if (top < 25) return;
        var below = nearTrack(x, y, null, function (j) { return SP_Y[j] < top - LEVEL; });
        if (below.d < (SP_HW[below.i] || ROAD / 2) + CURB + 16) return;
        var foot = below.d < (SP_HW[below.i] || ROAD / 2) + CURB + 60 ? below.y : 0;
        if (levelAt(x, y) < -2) foot = levelAt(x, y);
        piers.push([x, (top + foot) / 2, y, 0, 0, 0, 1, top - foot]);
      }, function (i) { return SP_Y[i] > 25; });
      piers.forEach(function (p) {
        var m = new THREE.Mesh(new THREE.BoxGeometry(16, p[7], 16), concrete);
        m.position.set(p[0], p[1], p[2]); trackGroup.add(m);
      });
    }
    if (SP_Y.some(function (y) { return y < -2; })) {
      var wall = function (side) { return ribbonGeo(side, side, function (i) { return SP_Y[i] || 0; }, function () { return 0.4; }, 200, down); };
      trackGroup.add(new THREE.Mesh(wall(edge), concrete));                                              // Stützmauern
      trackGroup.add(new THREE.Mesh(wall(neg(edge)), concrete));
      trackGroup.add(new THREE.Mesh(ribbonGeo(hwf(-1), edge, 0.4, 0.4, 200, down), dark));             // Grabensohle
      trackGroup.add(new THREE.Mesh(ribbonGeo(neg(hwf(-1)), neg(edge), 0.4, 0.4, 200, down), dark));
      // Mauerkrone am Boden
      trackGroup.add(new THREE.Mesh(ribbonGeo(edge, hwf(CURB + 16), function () { return 0.5; }, function () { return 0.5; }, 200, down), concrete));
      trackGroup.add(new THREE.Mesh(ribbonGeo(neg(edge), neg(hwf(CURB + 16)), function () { return 0.5; }, function () { return 0.5; }, 200, down), concrete));
    }
  }
  // Boden mit Löchern, wo die Strecke in einem Graben liegt
  function groundGeo() {
    var shape = new THREE.Shape(), B = 8000, cx = WORLD.w / 2, cy = WORLD.h / 2;
    // Shape liegt in (x, -z): nach rotation.x = -90° landet es auf (x, 0, z)
    shape.moveTo(cx - B, -(cy - B)); shape.lineTo(cx - B, -(cy + B)); shape.lineTo(cx + B, -(cy + B)); shape.lineTo(cx + B, -(cy - B)); shape.closePath();
    var n = SP.length, deep = function (i) { return SP_Y[i] < -1; };
    if (deep(0) && SP_Y.every(function (y) { return y < -1; })) return new THREE.ShapeGeometry(shape);
    var start = 0; while (deep(start)) start++;
    for (var k = 0; k < n; k++) {
      var i = (start + k) % n;
      if (!deep(i)) continue;
      var run = [];
      while (deep((start + k) % n) && k < n) { run.push((start + k) % n); k++; }
      run.unshift((run[0] - 1 + n) % n); run.push((run[run.length - 1] + 1) % n);
      var hole = new THREE.Path(), pts = [];
      run.forEach(function (j) { var q = spOffset(j, SP_HW[j] + CURB + 6); pts.push([q[0], -q[1]]); });
      run.slice().reverse().forEach(function (j) { var q = spOffset(j, -(SP_HW[j] + CURB + 6)); pts.push([q[0], -q[1]]); });
      pts.forEach(function (q, m) { if (m) hole.lineTo(q[0], q[1]); else hole.moveTo(q[0], q[1]); });
      hole.closePath();
      shape.holes.push(hole);
    }
    return new THREE.ShapeGeometry(shape);
  }
  // Brücke: blaues Wasser rundum, Stahl-Fachwerk (Geländer, Pfosten, oberer Gurt,
  // Überkopf-Querstreben) entlang der Brückenabschnitte.
  function buildBridges() {
    var mask = function (k) { return SP_BAU[k] === 1; };
    var hwf = function (d) { return function (i) { return SP_HW[i] + d; }; }, neg = function (f) { return function (i) { return -f(i); }; };
    if (!waterTex) waterTex = canvasTex(128, 128, function (c, w, h) {
      c.fillStyle = '#2f74b8'; c.fillRect(0, 0, w, h);
      for (var i = 0; i < 40; i++) {
        c.strokeStyle = 'rgba(255,255,255,' + (0.05 + Math.random() * 0.12) + ')'; c.lineWidth = 1 + Math.random() * 2;
        var y = Math.random() * h; c.beginPath();
        for (var x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin(x / 10 + i) * 3); c.stroke();
      }
    });
    var waterOff = hwf(CURB + 80);
    trackGroup.add(new THREE.Mesh(ribbonGeo(waterOff, neg(waterOff), 0.2, 0.2, 260, mask),
      new THREE.MeshLambertMaterial({ map: waterTex, side: THREE.DoubleSide })));
    var steel = 0x97a2b0, steelDark = 0x5c6675;
    fenceRails(hwf(CURB + 2), [3, 15], steel, false, mask);        // Geländer an der Brückenkante
    fenceRails(hwf(CURB + 16), [58, 70], steelDark, true, mask);   // oberer Trägergurt
    var posts = [];
    alongTrack(hwf(CURB + 16), 60, function (x, y) { posts.push([x, 35, y]); }, mask);
    instanced(new THREE.BoxGeometry(6, 70, 6), M2(steel), posts);
    // Überkopf-Querstreben (verbinden beide Seiten – typische Fachwerkbrücke)
    var n = SP.length, acc = 0, next = 0;
    for (var i = 0; i < n; i++) {
      var a = SP[i], b = SP[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      var d = norm(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(d[1], d[0]);
      for (; next < acc + len; next += 120) {
        if (!mask(i)) continue;
        var f = (next - acc) / len, px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f;
        var L = (SP_HW[i] + CURB + 16) * 2 + 8;
        var beam = new THREE.Mesh(new THREE.BoxGeometry(6, 6, L), M2(steelDark));
        beam.position.set(px, 66, py); beam.rotation.y = -ang; trackGroup.add(beam);
      }
      acc += len;
    }
  }
  // Tunnel: über die Strecke gezogener Halbbogen (innen begehbar, DoubleSide),
  // leicht selbstleuchtend, damit es drinnen nicht stockdunkel ist.
  function buildTunnels() {
    var SEG = 16, n = SP.length, pos = [], uv = [], idx = [], stride = SEG + 1;
    for (var i = 0; i <= n; i++) {
      var ii = i % n, p = SP[ii];
      var d = norm(SP[(ii + 1) % n][0] - SP[(ii - 1 + n) % n][0], SP[(ii + 1) % n][1] - SP[(ii - 1 + n) % n][1]);
      var px = -d[1], py = d[0], hw = SP_HW[ii] + CURB + 12, H = hw;
      for (var a = 0; a <= SEG; a++) {
        var th = Math.PI * a / SEG, lat = Math.cos(th) * hw, yy = Math.sin(th) * H;
        pos.push(p[0] + px * lat, yy + (SP_Y[ii] || 0), p[1] + py * lat); uv.push(a / SEG, i / SUB);
      }
    }
    for (var k = 0; k < n; k++) {
      if (SP_BAU[k] !== 2) continue;
      var b0 = k * stride, b1 = (k + 1) * stride;
      for (var s = 0; s < SEG; s++) {
        var A = b0 + s, B = b0 + s + 1, C = b1 + s, D = b1 + s + 1;
        idx.push(A, C, D, A, D, B);
      }
    }
    if (!idx.length) return;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    trackGroup.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x565b63, emissive: 0x1b1d22, side: THREE.DoubleSide })));
  }
  // Senkrechte Bänder entlang der Strecke (Zaunlatten, Mauern) auf beiden Seiten
  function fenceRails(off, ys, hex, solid, mask) {
    var mat = new THREE.MeshLambertMaterial({ color: hex, side: THREE.DoubleSide });
    var bands = solid ? [[ys[0], ys[1]]] : ys.map(function (y) { return [y, y + 5]; });
    var o2 = function (i) { return -off(i); };
    bands.forEach(function (b) {
      [off, o2].forEach(function (o) { trackGroup.add(new THREE.Mesh(ribbonGeo(o, o, b[0], b[1], 200, mask), mat)); });
    });
  }
  // Landschaft: Bäume, Kakteen, Tannen oder Häuser außerhalb der Strecke
  function buildScenery() {
    var rnd = seeded(trackKey || 'gp'), L = {}, count = 0;
    SURF_IDS.forEach(function (id) { L[id] = { a: [], b: [], c: [] }; });
    for (var i = 0; i < 260 && count < 150; i++) {
      var x = -500 + rnd() * (WORLD.w + 1000), y = -500 + rnd() * (WORLD.h + 1000);
      var n = nearTrack(x, y);
      if (n.d < (SP_HW[n.i] || ROAD / 2) + 110) continue;
      if (XT.items.some(function (o) { return Math.hypot(o.x - x, o.y - y) < o.r + 50; })) continue;
      var s = SP_SURF[n.i] || SURFACE, l = L[s], sc = 0.7 + rnd() * 0.8, rot = rnd() * 6.3;
      count++;
      if (s === 'snow') { l.a.push([x, 40 * sc, y, rot, 0, 0, sc]); l.b.push([x, 10 * sc, y, rot, 0, 0, sc]); }
      else if (s === 'sand') { if (rnd() < 0.6) l.a.push([x, 30 * sc, y, rot, 0, 0, sc]); else l.c.push([x, 6 * sc, y, rot, 0, 0, sc * 1.4]); }
      else if (s === 'cobble') { if (rnd() < 0.55) l.a.push([x, 40 * sc, y, rot, 0, 0, sc]); else l.c.push([x, 36 * sc, y, rot, 0, 0, sc]); }
      else { l.a.push([x, 46 * sc, y, rot, 0, 0, sc]); l.b.push([x, 15 * sc, y, rot, 0, 0, sc]); }
    }
    SURF_IDS.forEach(function (s) {
      var a = L[s].a, b = L[s].b, c = L[s].c;
      if (s === 'snow') {
        instanced(new THREE.ConeGeometry(22, 60, 7), M2(0x2f5e44), a);
        instanced(new THREE.CylinderGeometry(4, 5, 20, 6), M2(0x5a3d26), b);
      } else if (s === 'sand') {
        instanced(new THREE.CylinderGeometry(6, 7, 60, 8), M2(0x4f8a3a), a);       // Kaktus
        instanced(new THREE.DodecahedronGeometry(14, 0), M2(0xb08a5a), c);         // Felsen
      } else if (s === 'cobble') {
        instanced(new THREE.BoxGeometry(60, 80, 50), M2(0xe6d5b8), a);            // Häuser
        instanced(new THREE.ConeGeometry(48, 30, 4), M2(0xa8442e), a.map(function (p) { return [p[0], p[1] * 2 + 15 * p[6], p[2], p[3] + Math.PI / 4, 0, 0, p[6]]; }));
        instanced(new THREE.SphereGeometry(26, 8, 6), M2(0x4c8a36), c);           // Büsche
      } else {
        instanced(new THREE.SphereGeometry(30, 8, 6), M2(s === 'dirt' ? 0x3f8a2e : 0x4a9a36), a);
        instanced(new THREE.CylinderGeometry(4, 6, 30, 6), M2(0x6b4a2c), b);
      }
    });
  }
  // Gesetzte Objekte aus dem Strecken-Editor (Item-Boxen baut buildBoxes)
  var boostTex = null;
  function buildObjects() {
    XT.items.forEach(function (o) {
      var r = o.r, g = new THREE.Group(), add = function (geo, hex, y, rx) {
        var m = new THREE.Mesh(geo, M2(hex)); m.position.y = y; if (rx) m.rotation.x = rx; g.add(m); return m;
      };
      if (o.t === 'box') return;
      if (o.t === 'boost') {
        if (!boostTex) boostTex = canvasTex(64, 64, function (c, w, h) {
          c.fillStyle = '#ff8a00'; c.fillRect(0, 0, w, h);
          c.fillStyle = '#ffe14d';
          for (var k = 0; k < 2; k++) { c.beginPath(); c.moveTo(14 + k * 22, 10); c.lineTo(34 + k * 22, 32); c.lineTo(14 + k * 22, 54); c.lineTo(4 + k * 22, 54); c.lineTo(24 + k * 22, 32); c.lineTo(4 + k * 22, 10); c.fill(); }
        });
        var pad = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 1.4), new THREE.MeshBasicMaterial({ map: boostTex }));
        pad.rotation.x = -Math.PI / 2; pad.position.y = 1; g.add(pad);
      } else if (o.t === 'oil') {
        var m = new THREE.Mesh(new THREE.CircleGeometry(r, 18), new THREE.MeshBasicMaterial({ color: 0x140f08, transparent: true, opacity: 0.85 }));
        m.rotation.x = -Math.PI / 2; m.position.y = 0.9; g.add(m);
      } else if (o.t === 'cone') { add(new THREE.ConeGeometry(r, r * 2.4, 10), 0xff6a13, r * 1.2); add(new THREE.CylinderGeometry(r * 0.62, r * 0.75, r * 0.4, 10), 0xffffff, r * 1.05); }
      else if (o.t === 'rock') { add(new THREE.DodecahedronGeometry(r, 0), 0x8a8580, r * 0.6); }
      else if (o.t === 'tires') { for (var k = 0; k < 3; k++) add(new THREE.TorusGeometry(r * 0.7, r * 0.33, 6, 12), 0x1c1c1e, r * 0.33 + k * r * 0.62, Math.PI / 2); }
      else if (o.t === 'hay') { add(new THREE.CylinderGeometry(r, r, r * 1.3, 12), 0xd8b04a, r, 0).rotation.z = Math.PI / 2; }
      else if (o.t === 'house') { add(new THREE.BoxGeometry(r * 1.8, r * 1.4, r * 1.4), 0xe6d5b8, r * 0.7); add(new THREE.ConeGeometry(r * 1.35, r * 0.8, 4), 0xa8442e, r * 1.8).rotation.y = Math.PI / 4; }
      else if (o.t === 'tree') { add(new THREE.CylinderGeometry(r * 0.15, r * 0.2, r * 1.2, 6), 0x6b4a2c, r * 0.6); add(new THREE.SphereGeometry(r, 8, 6), 0x4a9a36, r * 1.7); }
      else if (o.t === 'pine') { add(new THREE.CylinderGeometry(r * 0.15, r * 0.2, r * 0.8, 6), 0x5a3d26, r * 0.4); add(new THREE.ConeGeometry(r, r * 2.6, 7), 0x2f5e44, r * 2.1); }
      else if (o.t === 'cactus') { add(new THREE.CylinderGeometry(r * 0.8, r, r * 4.5, 8), 0x4f8a3a, r * 2.25); add(new THREE.CylinderGeometry(r * 0.5, r * 0.5, r * 1.6, 8), 0x4f8a3a, r * 2.6).position.x = r * 1.4; }
      else if (o.t === 'flag') {
        add(new THREE.CylinderGeometry(1.5, 1.5, 70, 6), 0xdddddd, 35);
        var fl = new THREE.Mesh(new THREE.PlaneGeometry(34, 22), new THREE.MeshLambertMaterial({ color: 0xe8332b, side: THREE.DoubleSide }));
        fl.position.set(17, 58, 0); g.add(fl);
      }
      g.position.set(o.x, o.h || 0, o.y); g.rotation.y = -o.rot;
      trackGroup.add(g);
    });
  }
  // Start-Torbogen mit Streckennamen
  function buildArch() {
    var p = SP[0], q = SP[1], ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    var nx = -Math.sin(ang), ny = Math.cos(ang), off = (SP_HW[0] || ROAD / 2) + CURB + 8, hgt = 90;
    var postMat = M2(0x3a3f47);
    [1, -1].forEach(function (s) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(8, hgt, 8), postMat);
      m.position.set(p[0] + nx * off * s, hgt / 2 + (SP_Y[0] || 0), p[1] + ny * off * s); trackGroup.add(m);
    });
    var cv = document.createElement('canvas'); cv.width = 512; cv.height = 64;
    var cx = cv.getContext('2d');
    cx.fillStyle = '#20252c'; cx.fillRect(0, 0, 512, 64);
    for (var i = 0; i < 16; i++) { cx.fillStyle = (i & 1) ? '#fff' : '#111'; cx.fillRect(i * 32, 0, 32, 6); cx.fillRect(i * 32 + 16, 58, 32, 6); }
    cx.font = 'bold 34px system-ui,sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillStyle = '#ffd166'; cx.fillText(TRACK_TITLE.toUpperCase(), 256, 33);
    var tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    var ban = new THREE.Mesh(new THREE.BoxGeometry(off * 2 + 8, 26, 3), new THREE.MeshBasicMaterial({ map: tex }));
    ban.position.set(p[0], hgt - 10 + (SP_Y[0] || 0), p[1]); ban.rotation.y = -ang - Math.PI / 2;
    trackGroup.add(ban);
  }
  function buildStartLine() {
    var a = SP[0], b = SP[1], z = SP[SP.length - 1];
    var d = norm(b[0] - z[0], b[1] - z[1]);
    var perp = [-d[1], d[0]];
    var ang = Math.atan2(d[1], d[0]);
    var cell = 24, rows = Math.round((SP_HW[0] || ROAD / 2) / cell);
    var geo = new THREE.BoxGeometry(cell, 1, cell);
    for (var r = -rows; r < rows; r++) {
      for (var c = 0; c < 2; c++) {
        var cx = a[0] + perp[0] * (r * cell + cell / 2) + d[0] * (c * cell - cell / 2);
        var cy = a[1] + perp[1] * (r * cell + cell / 2) + d[1] * (c * cell - cell / 2);
        var color = ((r + c) & 1) ? 0xf2f4f8 : 0x141a24;
        var tile = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: color }));
        tile.rotation.y = -ang;
        tile.position.set(cx, 0.8 + (SP_Y[0] || 0), cy);
        trackGroup.add(tile);
      }
    }
  }
  function buildBoxes() {
    boxMeshes = BOX.map(function (p) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30),
        new THREE.MeshLambertMaterial({ color: 0xffd166, emissive: 0x4a3600 }));
      m.position.set(p[0], 26 + (p[2] || 0), p[1]);
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry),
        new THREE.LineBasicMaterial({ color: 0x7a5a12 })));
      scene.add(m);
      return m;
    });
  }

  function makeKart() {
    // Leere Kart-Gruppe: das Studio-Modell (loadKartModel) wird eingehängt,
    // bis dahin bleibt die Gruppe unsichtbar (kein Platzhalter-Kart).
    var g = new THREE.Group(); g.visible = false;
    // Flamme (Boost) + Schild bleiben an der Kart-Gruppe, auch nach Modell-Tausch.
    var flame = new THREE.Mesh(new THREE.ConeGeometry(7, 26, 8), new THREE.MeshBasicMaterial({ color: 0xffb23c }));
    flame.rotation.z = -Math.PI / 2; flame.position.set(-42, 10, 0); flame.visible = false; g.add(flame);
    var shield = new THREE.Mesh(new THREE.SphereGeometry(34, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x5ac8ff, transparent: true, opacity: 0.22 }));
    shield.visible = false; g.add(shield);
    // Drift-Funken an den Hinterrädern (Farbe = Boost-Stufe)
    var sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    var sparks = [-1, 1].map(function (side) {
      var m = new THREE.Mesh(new THREE.OctahedronGeometry(4.5, 0), sparkMat);
      m.position.set(-27, 3, side * 13); m.visible = false; g.add(m); return m;
    });
    // Schräglage (Motorräder legen sich in die Kurve) → eigene Gruppe um die Längsachse
    var lean = new THREE.Group(); g.add(lean);
    return { group: g, flame: flame, shield: shield, sparks: sparks, sparkMat: sparkMat, lean: lean };
  }

  // Lädt Kart + Fahrer aus der Studio-Sammlung und setzt den Fahrer ins Kart
  // (fahrer.js). Jeder Fahrer hat eigene Modelle (max. 8) → kein Klonen nötig.
  var KART_LEN = 50;            // Ziel-Länge eines Karts in Weltkoordinaten
  var TRUCK_LEN = 68;           // Monstertrucks sind deutlich größer (passt zu TRUCK_HL)
  var MODEL_YAW = Math.PI / 2;  // Modell-Front (+Z) → Spiel-Nase (lokales +X)
  function loadKartModel(e, name, driver) {
    if (!gltfLoader || !name) { e.loaded = true; return; }
    if (e.modelReq) return;
    e.modelReq = true;
    var kartG = null, charG = null, waiting = driver ? 2 : 1;
    function done() {
      if (--waiting > 0 || e.dead) return;
      e.loaded = true;
      if (!kartG) { e.modelReq = false; e.group.visible = true; return; }   // Fehlschlag: nur Name sichtbar
      try { assembleKart(e, kartG, charG); }
      catch (err) { e.group.visible = true; if (window.console) console.warn('[pkr] Kart-Modell', name, driver, err); }
    }
    gltfLoader.load('../../modelle/' + name + '.glb', function (g) { kartG = g; done(); }, undefined, function () { done(); });
    if (driver) gltfLoader.load('../../modelle/' + driver + '.glb', function (g) { charG = g; done(); }, undefined, function () { done(); });
  }
  function assembleKart(e, kartG, charG) {
    var root = kartG.scene;
    var own = {}; root.traverse(function (o) { if (o.name) own[o.name] = 1; });
    var box = new THREE.Box3().setFromObject(root), size = new THREE.Vector3();
    box.getSize(size);
    var s = (e.truck ? TRUCK_LEN : KART_LEN) / Math.max(0.001, size.z);   // z = Länge (Front zeigt +Z)
    root.scale.setScalar(s);
    box.setFromObject(root);                        // neu messen (skaliert, noch ohne Fahrer)
    var ctr = new THREE.Vector3(); box.getCenter(ctr);
    root.position.set(-ctr.x, -box.min.y, -ctr.z);  // mittig, Unterkante auf y=0
    // Metallische PBR-Materialien ohne Umgebungs-Map abdunkeln → begrenzen,
    // damit die Karts unter den Szenen-Lichtern sichtbar bleiben.
    root.traverse(function (o) {
      if (o.isMesh && o.material) {
        var ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(function (m) { if (m && 'metalness' in m) m.metalness = Math.min(m.metalness, 0.25); });
        o.castShadow = o.receiveShadow = false;
      }
    });
    var wrap = new THREE.Group(); wrap.rotation.y = MODEL_YAW; wrap.add(root);
    (e.lean || e.group).add(wrap); e.model = wrap;
    root.updateMatrixWorld(true);
    // Fahrer einsetzen (Sitzhaltung, Hände am Lenkrad, Clipping am Blech)
    if (charG && window.PKRFahrer) {
      try { e.fahrer = PKRFahrer.einsetzen(THREE, root, charG.scene); }
      catch (err) { e.fahrer = null; if (window.console) console.warn('[pkr] Fahrer', err); }
      if (e.fahrer) { e.sitF = null; setupPoses(e, charG); }
    }
    e.group.visible = true;
    // Studio-Animationen des Karts: „Fahren“ dauerhaft (Räder), „Jubeln“ am Ziel.
    // Die Clips enthalten noch Spuren für den früheren eingebauten Fahrer (Kopf,
    // Brust, Oberarm …) — die würden jetzt den eingesetzten Charakter verbiegen,
    // darum bleiben nur Spuren für Teile des Karts selbst.
    if (kartG.animations && kartG.animations.length) {
      e.mixer = new THREE.AnimationMixer(root);
      e.clips = {};
      kartG.animations.forEach(function (c) {
        var cl = c.clone();
        cl.tracks = cl.tracks.filter(function (tr) { return own[tr.name.split('.')[0]]; });
        e.clips[c.name] = cl;
      });
      var drive = e.clips['Fahren'];
      if (drive) { e.drive = e.mixer.clipAction(drive); e.drive.play(); }
    }
  }
  function makeLabel(text, me) {
    var c = document.createElement('canvas'); c.width = 256; c.height = 64;
    var cx = c.getContext('2d');
    cx.font = 'bold 34px system-ui,sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.lineWidth = 6; cx.strokeStyle = 'rgba(0,0,0,.75)'; cx.strokeText(text, 128, 34);
    cx.fillStyle = me ? '#ffffff' : '#e6edf3'; cx.fillText(text, 128, 34);
    var tex = new THREE.CanvasTexture(c);
    var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    spr.scale.set(96, 24, 1); spr.position.set(0, 54, 0);
    return spr;
  }
  // Rennstart wartet, bis bei allen die Modelle da sind (sonst tauchen die Karts erst nach
  // dem Countdown auf). Jeder meldet einmal je Rennen „geladen“; der Host startet dann den Countdown.
  var loadedSent = null;
  function reportLoaded(karts) {
    var r = state.race;
    if (!r || !r.loading || loadedSent === r.id) return;
    var ok = karts.every(function (k) { var e = kartMeshes[k.id]; return e && e.loaded; });
    if (!ok) return;
    loadedSent = r.id;
    if (role === 'host') { r.ready = r.ready || {}; r.ready[clientId] = 1; }
    else send({ type: 'loaded', race: r.id });
  }
  function syncKartMeshes(karts) {
    var seen = {};
    karts.forEach(function (k) {
      seen[k.id] = 1;
      var want = (k.skin || '') + '|' + (k.driver || '');
      if (kartMeshes[k.id] && kartMeshes[k.id].want !== want) {   // andere Wahl (neues Rennen) → neu laden
        kartMeshes[k.id].dead = true; scene.remove(kartMeshes[k.id].group); delete kartMeshes[k.id];
      }
      if (!kartMeshes[k.id]) {
        var e = makeKart();
        e.want = want;
        if (k.truck) {   // größer: Schild, Flamme, Funken mitwachsen
          e.truck = true;
          e.shield.scale.setScalar(1.4); e.flame.position.x = -56;
          e.sparks.forEach(function (m) { m.position.x = -36; });
        }
        // Namen über den Karts bewusst ausgeblendet (Nutzerwunsch 2026-11-29); makeLabel bleibt für später.
        scene.add(e.group);
        kartMeshes[k.id] = e;
        loadKartModel(e, k.skin, k.driver);   // Kart + Fahrer nachladen (bis dahin unsichtbar)
      }
    });
    for (var id in kartMeshes) { if (!seen[id]) { kartMeshes[id].dead = true; scene.remove(kartMeshes[id].group); delete kartMeshes[id]; } }
  }
  function makeNails() {
    var g = new THREE.Group();
    var board = new THREE.Mesh(new THREE.BoxGeometry(58, 3, 26), new THREE.MeshLambertMaterial({ color: 0x8a5a2b }));
    board.position.y = 1.5; g.add(board);
    var spikeGeo = new THREE.ConeGeometry(2.2, 9, 5), spikeMat = new THREE.MeshLambertMaterial({ color: 0xc9d1d9 });
    for (var i = 0; i < 6; i++) for (var j = 0; j < 3; j++) {
      var sp = new THREE.Mesh(spikeGeo, spikeMat); sp.position.set(-22 + i * 9, 7, -8 + j * 8); g.add(sp);
    }
    return g;
  }
  function syncHazards() {
    var seen = {}, list = (state.race && state.race.hazards) || [];
    list.forEach(function (h) {
      seen[h.id] = 1;
      if (!hazMeshes[h.id]) {
        var m;
        if (h.kind === 'nails') m = makeNails();
        else {
          m = new THREE.Mesh(new THREE.CircleGeometry(30 * ITEM_CFG.oil.radius / 46, 18),
            new THREE.MeshBasicMaterial({ color: 0x140f08, transparent: true, opacity: 0.85 }));
          m.rotation.x = -Math.PI / 2;
        }
        scene.add(m); hazMeshes[h.id] = m;
      }
      hazMeshes[h.id].position.set(h.x, 0.9 + (h.h || 0), h.y);
    });
    for (var id in hazMeshes) { if (!seen[id]) { scene.remove(hazMeshes[id]); delete hazMeshes[id]; } }
    syncShots();
  }
  // Raketen + kurze Effekte (Donnerschlag-Ring, Explosion) — kommen im Snapshot mit.
  var shotMeshes = {}, fxMeshes = {};
  function syncShots() {
    var r = state.race, seen = {}, pt = performance.now();
    ((r && r.shots) || []).forEach(function (s) {
      seen[s.id] = 1;
      var m = shotMeshes[s.id];
      if (!m) {
        m = new THREE.Group();
        var body = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 26, 8), new THREE.MeshLambertMaterial({ color: 0xe53935 }));
        body.rotation.z = Math.PI / 2; m.add(body);
        var tip = new THREE.Mesh(new THREE.ConeGeometry(5, 12, 8), new THREE.MeshLambertMaterial({ color: 0xf5f5f5 }));
        tip.rotation.z = -Math.PI / 2; tip.position.x = 19; m.add(tip);
        var fl = new THREE.Mesh(new THREE.ConeGeometry(4.5, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffb23c }));
        fl.rotation.z = -Math.PI / 2; fl.position.x = -20; m.add(fl); m.userData.fl = fl;
        scene.add(m); shotMeshes[s.id] = m; m.position.set(s.x, 18 + (s.h || 0), s.y);
      }
      // weich nachziehen (Snapshot ~15 Hz, Rakete ist schnell)
      m.position.lerp(new THREE.Vector3(s.x, 18 + (s.h || 0), s.y), 0.5);
      m.rotation.y = -s.a;
      m.userData.fl.scale.set(1, 0.6 + Math.random() * 0.8, 1);
    });
    for (var id in shotMeshes) { if (!seen[id]) { scene.remove(shotMeshes[id]); delete shotMeshes[id]; } }
    var fseen = {};
    ((r && r.fx) || []).forEach(function (f, i) {
      var key = f.t + f.born + '_' + Math.round(f.x) + '_' + Math.round(f.y);
      fseen[key] = 1;
      var m = fxMeshes[key];
      if (!m) {
        m = f.t === 'shock'
          ? new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, side: THREE.DoubleSide }))
          : new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true }));
        if (f.t === 'shock') m.rotation.x = -Math.PI / 2;
        m.userData.t0 = pt; scene.add(m); fxMeshes[key] = m;
      }
      var a = Math.min(1, (pt - m.userData.t0) / 500);
      if (f.t === 'shock') { var rr = 20 + a * ITEM_CFG.shock.radius; m.scale.set(rr, rr, 1); m.position.set(f.x, 6 + (f.h || 0), f.y); }
      else { var br = 10 + a * 45; m.scale.set(br, br, br); m.position.set(f.x, 18 + (f.h || 0), f.y); }
      m.material.opacity = 0.85 * (1 - a);
    });
    for (var fid in fxMeshes) { if (!fseen[fid]) { scene.remove(fxMeshes[fid]); delete fxMeshes[fid]; } }
  }

  // Interpolierte Kart-Sicht (Gast) bzw. Live-Zustand (Host)
  function lerpKart(a, b, f) {
    var o = {}; for (var key in b) o[key] = b[key];
    o.x = a.x + (b.x - a.x) * f; o.y = a.y + (b.y - a.y) * f;
    o.angle = angLerp(a.angle, b.angle, f);
    o.h = (a.h || 0) + ((b.h || 0) - (a.h || 0)) * f;
    return o;
  }
  function viewKarts() {
    if (role === 'host') {
      var ks = state.race ? state.race.karts : [];
      if (state.phase !== 'playing') return ks;
      var hf = clamp((performance.now() - hostTickAt) / SIM_MS, 0, 1);
      return ks.map(function (k) { var a = hostPrev[k.id]; return a ? lerpKart(a, k, hf) : k; });
    }
    if (snapBuf.length >= 2 && hostOff != null) {
      // Etwas hinter der Host-Zeit abspielen, damit immer zwei Snapshots den Zeitpunkt einrahmen.
      var rt = Date.now() + hostOff - SIM_MS * NET_EVERY * 1.6;
      var i = snapBuf.length - 1;
      while (i > 0 && snapBuf[i - 1].race.simT > rt) i--;
      if (i === 0) i = 1;
      var A = snapBuf[i - 1].race, B = snapBuf[i].race;
      var g = clamp((rt - A.simT) / ((B.simT - A.simT) || 1), 0, 1.25);
      var byId = {}; (A.karts || []).forEach(function (k) { byId[k.id] = k; });
      return (B.karts || []).map(function (b) { var a = byId[b.id]; return a ? lerpKart(a, b, g) : b; });
    }
    if (!snapA || !snapB || snapA === snapB || !snapA.race || !snapB.race) {
      return state.race ? state.race.karts : [];
    }
    var span = snapB.t - snapA.t || 1;
    var f = clamp((performance.now() - snapB.t) / span + 1, 0, 1.4);
    var mapA = {}; (snapA.race.karts || []).forEach(function (k) { mapA[k.id] = k; });
    return (snapB.race.karts || []).map(function (b) {
      var a = mapA[b.id]; if (!a) return b;
      return {
        id: b.id, name: b.name, color: b.color, skin: b.skin, driver: b.driver, bot: b.bot, item: b.item,
        x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f,
        h: (a.h || 0) + ((b.h || 0) - (a.h || 0)) * f,
        angle: angLerp(a.angle, b.angle, f),
        speed: b.speed, lap: b.lap, next: b.next, gatesHit: b.gatesHit,
        finished: b.finished, place: b.place,
        boostUntil: b.boostUntil, shieldUntil: b.shieldUntil, slowUntil: b.slowUntil, spinUntil: b.spinUntil,
        magnetUntil: b.magnetUntil, inkUntil: b.inkUntil, jumpUntil: b.jumpUntil, itemN: b.itemN,
        st: b.st, bike: b.bike, truck: b.truck, flatUntil: b.flatUntil, drift: b.drift, driftT: b.driftT,
        coins: b.coins, done: b.done, task: b.task, taskMsg: b.taskMsg, jumpDur: b.jumpDur, jumpH: b.jumpH, _off: b._off
      };
    });
  }

  function fit3D() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (w === lastW && h === lastH) return;
    lastW = w; lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = (w && h) ? (w / h) : 1;
    camera.updateProjectionMatrix();
  }
  function meOf(karts) { for (var i = 0; i < karts.length; i++) if (karts[i].id === clientId) return karts[i]; return null; }

  function updateCamera(karts) {
    var f = meOf(karts) || karts[0]; if (!f) return;
    var dx = Math.cos(f.angle), dy = Math.sin(f.angle);
    var back = f.truck ? 175 : 155, height = f.truck ? 112 : 98, ahead = 130, fh = f.h || 0;
    // Im Ziel schwenkt die Kamera um das eigene Kart herum nach vorn, damit man die Pose sieht.
    var pt0 = performance.now(), odt = camOrbitT ? Math.min(0.1, (pt0 - camOrbitT) / 1000) : 0;
    camOrbitT = pt0;
    camOrbit = f.finished ? Math.min(1, camOrbit + odt / 1.6) : 0;
    var oe = camOrbit * camOrbit * (3 - 2 * camOrbit);
    if (oe > 0) {
      var oa = f.angle + Math.PI + oe * Math.PI * 0.85;   // nicht ganz frontal, leicht schräg
      back *= 1 - 0.45 * oe; height *= 1 - 0.5 * oe;
      dx = -Math.cos(oa); dy = -Math.sin(oa);
      ahead *= 1 - oe;
    }
    if (CITY) {   // Stadt: steht ein Gebäude zwischen Kart und Kamera, rückt sie heran (und etwas höher)
      for (var cs = 1; cs <= 12; cs++) {
        var cd = back * cs / 12;
        if (PKRStadt.blockiert(CITY, f.x - dx * cd, f.y - dy * cd, 14)) { var nb = Math.max(36, back * (cs - 1) / 12); height += (back - nb) * 0.35; back = nb; break; }
      }
    }
    var cx = f.x - dx * back, cz = f.y - dy * back;
    // Unter einer Überführung bleibt die Kamera unter der Platte
    var ceil = Math.min(ceilingAt(cx, cz, fh), ceilingAt(f.x, f.y, fh)) - 14;
    var target = new THREE.Vector3(cx, Math.max(fh + 30, Math.min(fh + height, ceil)), cz);
    var look = new THREE.Vector3(f.x + dx * ahead, fh + 14 + 12 * oe, f.y + dy * ahead);
    // Glättung unabhängig von der Bildrate (Werte waren auf 60 fps abgestimmt).
    var pt = performance.now(), fdt = camLastT ? Math.min(0.1, (pt - camLastT) / 1000) : 1 / 60;
    camLastT = pt;
    if (!camReady) { camPos.copy(target); camLook.copy(look); camReady = true; }
    else { camPos.lerp(target, 1 - Math.pow(0.88, fdt * 60)); camLook.lerp(look, 1 - Math.pow(0.82, fdt * 60)); }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  // Posen der Charaktere im Ziel (Studio-Bewegungen „Sieg“, „Jubeln“, „Verlieren“, „Schämen“).
  // Der Fahrer sitzt dabei weiter: Spuren für Becken/Beine und Verschiebungen fliegen raus,
  // es bewegen sich nur Oberkörper, Kopf und Arme.
  var POSE_NAMES = ['Sieg', 'Jubeln', 'Verlieren', 'Schämen'];
  var POSE_SKIP = /^(Huefte|Oberschenkel|Unterschenkel|Fuss|Koerper)/;
  function setupPoses(e, charG) {
    e.poseClips = null; e.poseMixer = null; e.poseAct = null; e.poseName = '';
    if (!charG || !charG.animations || !charG.animations.length) return;
    var clips = {}, any = false;
    charG.animations.forEach(function (c) {
      if (POSE_NAMES.indexOf(c.name) < 0) return;
      var cl = c.clone();
      cl.tracks = cl.tracks.filter(function (tr) {
        var dot = tr.name.lastIndexOf('.'), node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
        return prop === 'quaternion' && !POSE_SKIP.test(node);
      });
      if (cl.tracks.length) { clips[c.name] = cl; any = true; }
    });
    if (!any) return;
    e.poseClips = clips;
    e.poseMixer = new THREE.AnimationMixer(e.fahrer.root);
  }
  // Welche Pose zu welchem Platz: 1. Sieg (danach Jubeln), 2.–3. Jubeln, Letzter Schämen, sonst Verlieren.
  function poseFor(place, n) {
    if (place === 1) return 'Sieg';
    if (place <= 3 && place < n) return 'Jubeln';
    if (place >= n && n >= 3) return 'Schämen';
    return 'Verlieren';
  }
  function playPose(e, name, fade) {
    var c = e.poseClips && e.poseClips[name]; if (!c) return false;
    var a = e.poseMixer.clipAction(c);
    a.reset();
    if (name === 'Jubeln') a.setLoop(THREE.LoopRepeat, Infinity);
    else { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    a.fadeIn(fade).play();
    if (e.poseAct && e.poseAct !== a) e.poseAct.fadeOut(fade);
    e.poseAct = a; e.poseName = name;
    return true;
  }
  function stopPose(e) {
    if (!e.poseMixer || !e.poseName) return;
    e.poseMixer.stopAllAction();
    e.poseAct = null; e.poseName = ''; e.poseWant = '';
  }

  // Fahrer: steigt im Countdown ins Kart (Hüpfer), jubelt im Ziel mit beiden Armen.
  // Die Clipping-Ebenen folgen dem Kart (update nach dem Setzen der Kart-Lage).
  function updateDriver(e, k, t, pt, n, dt) {
    var f = 1;   // Fahrer sitzen schon an der Startlinie im Kart (kein Einsteigen mehr, Nutzerwunsch 2026-11-29)
    if (k.finished) {
      if (!e.cheerAt) e.cheerAt = pt;
      var want = e.poseClips ? poseFor(k.place || n, n) : '';
      if (want && e.poseWant !== want) {        // Platz steht (erst jetzt bekannt bzw. noch korrigiert)
        e.poseWant = want;
        if (!playPose(e, want, e.poseName ? 0.35 : 0.25)) e.poseWant = '';
      }
      if (e.poseName === 'Sieg' && e.poseAct && !e.poseAct.isRunning() && e.poseClips['Jubeln']) playPose(e, 'Jubeln', 0.5);
      if (e.poseName) e.poseMixer.update(dt);
      else e.fahrer.cheer(Math.min(1, (pt - e.cheerAt) / 450), pt / 1000);   // Figur ohne Posen: Arme hoch
    } else {
      if (e.cheerAt) { e.cheerAt = 0; e.sitF = null; stopPose(e); }
      if (f < 1 || e.sitF !== 1) { e.fahrer.pose(Math.max(0, f)); e.sitF = f >= 1 ? 1 : f; }
    }
    e.fahrer.update();
  }
  function render3D() {
    syncTrack();
    var t = now(), pt = performance.now();
    var dt = animClock ? animClock.getDelta() : 0.016;
    var karts = viewKarts();
    syncKartMeshes(karts);
    reportLoaded(karts);

    karts.forEach(function (k) {
      var e = kartMeshes[k.id]; if (!e) return;
      var bob = (t < k.spinUntil) ? Math.sin(pt / 40) * 4 : 0;
      var kh = k.h || 0;
      if (t < (k.jumpUntil || 0)) {   // Sprungfeder: Bogen nach oben
        var jf = 1 - (k.jumpUntil - t) / (k.jumpDur || ITEM_CFG.spring.dur);
        bob += Math.sin(Math.max(0, Math.min(1, jf)) * Math.PI) * (k.jumpH || ITEM_CFG.spring.height);
      }
      e.group.position.set(k.x, kh + bob, k.y);
      // Plattgefahren: flach gedrückt, am Ende mit Federn wieder aufgepumpt
      var flatLeft = (k.flatUntil || 0) - t, fT = flatLeft > 250 ? 0.22 : 1;
      if (e.flatY == null) { e.flatY = 1; e.flatV = 0; }
      if (fT < 1) { e.flatY += (fT - e.flatY) * 0.5; e.flatV = 0; }                     // zack, platt
      else if (e.flatY !== 1 || e.flatV) {                                                // federnd aufpumpen
        e.flatV = (e.flatV + (1 - e.flatY) * 0.25) * 0.72; e.flatY = clamp(e.flatY + e.flatV, 0.18, 1.35);
        if (Math.abs(e.flatY - 1) < 0.004 && Math.abs(e.flatV) < 0.004) { e.flatY = 1; e.flatV = 0; }
      }
      var fxz = 1 + Math.max(0, 1 - e.flatY) * 0.35;
      e.group.scale.set(fxz, e.flatY, fxz);
      // Drift: Heck schwenkt sichtbar nach außen
      e.driftYaw = (e.driftYaw || 0) + ((k.drift ? k.drift * 0.32 : 0) - (e.driftYaw || 0)) * 0.2;
      e.group.rotation.y = -k.angle - e.driftYaw + (t < k.spinUntil ? pt / 90 : 0);
      // Schräglage aus der Drehrate: Motorräder legen sich hinein, Karts neigen sich leicht nach außen
      var yr = e.lastAng == null ? 0 : angLerp(0, k.angle - e.lastAng, 1) / Math.max(0.008, dt);
      e.lastAng = k.angle;
      var vRel = Math.min(1, Math.abs(k.speed || 0) / 320);
      var rollT = k.bike ? clamp(yr * 0.28 * vRel + (k.drift || 0) * 0.25, -0.6, 0.6)
        : k.truck ? clamp(-yr * 0.09 * vRel, -0.16, 0.16)   // Truck schaukelt schwammig nach außen
        : clamp(-yr * 0.035 * vRel, -0.08, 0.08);
      if (e.lean) e.lean.rotation.x = e.lean.rotation.x + (rollT - e.lean.rotation.x) * (k.truck ? 0.07 : 0.15);
      var dl = k.drift ? driftLevel(k.driftT || 0) : -1;
      e.sparks.forEach(function (m, si) {
        m.visible = dl >= 0 && (dl > 0 || Math.random() < 0.5);
        if (!m.visible) return;
        var sz = (dl > 0 ? 0.7 + dl * 0.35 : 0.5) * (0.6 + Math.random() * 0.8);
        m.scale.set(sz, sz, sz); m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        m.position.z = (si ? 1 : -1) * (k.bike ? 3 : k.truck ? 20 : 13);
      });
      if (dl >= 0) e.sparkMat.color.setHex([0xdddddd, 0x4fc3ff, 0xff9f1a, 0xc05bff][dl]);
      // Nase auf Rampen hoch bzw. runter (Steigung der eigenen Fahrbahn voraus)
      var pitch = 0;
      if (kh || e.pitch) {
        var ah = nearTrack(k.x + Math.cos(k.angle) * 24, k.y + Math.sin(k.angle) * 24, kh);
        pitch = ah.d < 1e8 ? Math.atan2(ah.y - kh, 24) : 0;
      }
      e.pitch = (e.pitch || 0) + (pitch - (e.pitch || 0)) * 0.25;
      e.group.rotation.z = e.pitch;
      e.flame.visible = t < k.boostUntil;
      if (e.flame.visible) e.flame.scale.set(1, 0.6 + Math.random() * 0.8, 1);
      e.shield.visible = t < k.shieldUntil;
      var mag = t < (k.magnetUntil || 0);
      if (mag && !e.magnet) {
        e.magnet = new THREE.Mesh(new THREE.TorusGeometry(30, 2.2, 6, 28), new THREE.MeshBasicMaterial({ color: 0xff3b6b, transparent: true, opacity: 0.7 }));
        e.magnet.rotation.x = Math.PI / 2; e.magnet.position.y = 6; e.group.add(e.magnet);
      }
      if (e.magnet) { e.magnet.visible = mag; if (mag) { var ms = 1 + 0.15 * Math.sin(pt / 70); e.magnet.scale.set(ms, ms, ms); } }
      // Studio-Animation des Kart-Modells (falls geladen): Fahr-Tempo nach Speed,
      // am Ziel einmal „Jubeln“.
      if (e.mixer) {
        if (!k.finished && e.cheering) {   // neues Rennen mit demselben Kart
          e.cheering = false;
          e.mixer.stopAllAction();
          if (e.drive) e.drive.reset().play();
        }
        if (k.finished && e.clips && e.clips['Jubeln'] && !e.cheering) {
          e.cheering = true;
          if (e.drive) e.drive.fadeOut(0.3);
          e.mixer.clipAction(e.clips['Jubeln']).reset().fadeIn(0.3).play();
        } else if (e.drive && !e.cheering) {
          var v = Math.abs(k.speed || 0);
          if (v > 4) {   // Kart rollt → Räder drehen (Richtung nach Vorzeichen, rückwärts negativ)
            var spd = 0.6 + Math.min(2.4, v / 230);
            e.drive.timeScale = (k.speed < 0 ? -spd : spd);
          } else {
            e.drive.timeScale = 0;   // Stillstand → Räder stehen still
          }
        }
        e.mixer.update(dt);
      }
      if (e.fahrer) {
        updateDriver(e, k, t, pt, karts.length, dt);
        // Fahrer lehnt sich in die Lenkrichtung (eigenes Kart: direkt nach Eingabe, sonst nach
        // Drehrate). Im Kart deutlich, auf dem Motorrad nur wenig (das legt sich schon selbst).
        if (e.sitF === 1 && !k.finished && e.fahrer.lehnen) {
          var sIn = k.id === clientId && !k.finished ? (localInput.steer || 0) : clamp(yr / 2.4, -1, 1);
          if (k.drift) sIn = clamp(sIn + k.drift * 0.5, -1, 1);
          var lT = sIn * (k.bike ? 0.1 : 0.3) * (0.35 + 0.65 * vRel);
          e.dLean = (e.dLean || 0) + (lT - (e.dLean || 0)) * Math.min(1, dt * 9);
          e.fahrer.lehnen(e.dLean);
        }
      }
    });

    if (state.race) {
      boxMeshes.forEach(function (m, i) {
        var bx = state.race.boxes && state.race.boxes[i];
        m.visible = !!(bx && bx.active);
        if (m.visible) { m.rotation.y = pt / 600; m.position.y = 26 + (BOX[i] && BOX[i][2] || 0) + Math.sin(pt / 300 + i) * 4; }
      });
    }
    syncHazards();
    if (CITY && cityView) cityFrame(meOf(karts), t, pt);
    updateCamera(karts);
    fit3D();
    renderer.render(scene, camera);

    var me = meOf(karts);
    drawInk(me, t);
    localSound(me, t);
    updateHud(me, karts, t);
    updateCenterMsg(t, me);
    drawMinimap(karts);
  }

  // Farbbombe: Kleckse auf der eigenen Sicht, die zum Ende hin verblassen.
  var inkSeed = 0;
  function drawInk(me, t) {
    var el = $('inkLayer'); if (!el) return;
    var left = me ? (me.inkUntil || 0) - t : 0;
    if (left <= 0) { if (inkSeed) { el.innerHTML = ''; el.classList.add('hidden'); inkSeed = 0; } return; }
    if (inkSeed !== me.inkUntil) {
      inkSeed = me.inkUntil; el.innerHTML = '';
      var cols = ['#ff4f9a', '#7c4dff', '#00c2a8', '#ffb300'];
      for (var i = 0; i < 7; i++) {
        var d = document.createElement('span'); d.className = 'ink-blob';
        var sz = 18 + Math.random() * 26;
        d.style.cssText = 'left:' + (8 + Math.random() * 74) + '%;top:' + (8 + Math.random() * 60) + '%;width:' + sz + 'vmin;height:' + sz * (0.75 + Math.random() * 0.4) + 'vmin;background:' + cols[i % cols.length] + ';transform:rotate(' + Math.round(Math.random() * 360) + 'deg)';
        el.appendChild(d);
      }
      el.classList.remove('hidden');
    }
    el.style.opacity = String(Math.min(1, left / 900));
  }

  // ------------------------------------------------------------- Minimap (2D)
  var miniCtx = null, miniW = 264, miniH = 176; // interne Auflösung (3:2)
  function drawMinimap(karts) {
    var cv = $('minimap'); if (!cv) return;
    if (!miniCtx) {
      cv.width = miniW; cv.height = miniH;
      miniCtx = cv.getContext('2d');
    }
    var c = miniCtx; if (!c) return;
    if (CITY) return drawCityMini(c, karts);
    var pad = 14;
    var sx = (miniW - pad * 2) / WORLD.w, sy = (miniH - pad * 2) / WORLD.h;
    var s = Math.min(sx, sy);
    var ox = pad + (miniW - pad * 2 - WORLD.w * s) / 2;
    var oy = pad + (miniH - pad * 2 - WORLD.h * s) / 2;
    var MX = function (x) { return ox + x * s; }, MY = function (y) { return oy + y * s; };

    c.clearRect(0, 0, miniW, miniH);

    // Strecke (geschlossene Mittellinie) als dicke Linie
    c.lineJoin = 'round'; c.lineCap = 'round';
    // tiefere Stücke zuerst, damit Überführungen oben liegen (mit dunklem Rand)
    var order = SP.map(function (_, i) { return i; }).sort(function (a, b) { return (SP_Y[a] || 0) - (SP_Y[b] || 0); });
    order.forEach(function (i) {
      var p = SP[i], p2 = SP[(i + 1) % SP.length], hi = (SP_Y[i] || 0) > 2;
      if (hi) {
        c.globalAlpha = 0.6; c.strokeStyle = '#000'; c.lineWidth = (SP_HW[i] || ROAD / 2) * 2 * s + 4;
        c.beginPath(); c.moveTo(MX(p[0]), MY(p[1])); c.lineTo(MX(p2[0]), MY(p2[1])); c.stroke();
      }
      c.globalAlpha = (SP_Y[i] || 0) < -2 ? 0.35 : hi ? 0.85 : 0.5;
      c.strokeStyle = (SURF[SP_SURF[i]] || S).mini; c.lineWidth = (SP_HW[i] || ROAD / 2) * 2 * s;
      c.beginPath(); c.moveTo(MX(p[0]), MY(p[1])); c.lineTo(MX(p2[0]), MY(p2[1])); c.stroke();
    });
    c.beginPath();
    for (var j = 0; j <= SP.length; j++) { var q = SP[j % SP.length]; if (j === 0) c.moveTo(MX(q[0]), MY(q[1])); else c.lineTo(MX(q[0]), MY(q[1])); }
    c.globalAlpha = 1; c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1.5; c.stroke();

    // Start-/Ziellinie
    c.fillStyle = '#fff';
    c.fillRect(MX(WP[0][0]) - 3, MY(WP[0][1]) - 3, 6, 6);

    // Item-Boxen (nur aktive)
    if (state.race && state.race.boxes) {
      c.fillStyle = '#ffd166';
      BOX.forEach(function (b, i) {
        var bx = state.race.boxes[i]; if (bx && bx.active) c.fillRect(MX(b[0]) - 2, MY(b[1]) - 2, 4, 4);
      });
    }

    // Karts als Punkte
    (karts || []).forEach(function (k) {
      var mine = k.id === clientId;
      c.beginPath();
      c.arc(MX(k.x), MY(k.y), mine ? 4 : 3, 0, Math.PI * 2);
      c.fillStyle = k.color || '#fff'; c.fill();
      if (mine) { c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke(); }
    });
  }

  var loggedLoopErr = false;
  function loop() {
    try {
      updateMusic();
      if (state.phase === 'playing' || state.phase === 'finished') {
        ensureThree();
        if (THREEready) render3D();
        else if (!THREEfailed) showLoading();
        else reportLoaded([]);   // ohne 3D: nicht auf Modelle warten
      }
    } catch (e) {
      // Ein Fehler in einem einzelnen Frame darf die Render-Schleife NICHT töten
      // (sonst friert das Bild ein und wirkt wie ein 3D-Ausfall). Einmal loggen.
      if (!loggedLoopErr) { loggedLoopErr = true; try { console.error('render loop error:', e); } catch (_) {} }
    }
    requestAnimationFrame(loop);
  }
  function showLoading() {
    var cm = $('centerMsg');
    if (cm) { cm.textContent = tr('stk.loading3d', {}, 'Lade 3D …'); cm.className = 'center-msg small-msg'; cm.classList.remove('hidden'); }
  }

  function updateHud(me, karts, t) {
    var total = karts.length || 1;
    ['lapPill', 'posPill'].forEach(function (id) { var el = $(id); if (el) el.classList.toggle('hidden', !!CITY); });
    ['coinPill', 'starPill'].forEach(function (id) { var el = $(id); if (el) el.classList.toggle('hidden', !CITY); });
    var tb = $('taskBox'); if (tb && !CITY) tb.classList.add('hidden');
    if (CITY && me) updateCityHud(me, t);
    if (me) {
      var laps = (state.race && state.race.laps) || LAPS;
      $('lapOut').textContent = Math.min(laps, me.lap) + '/' + laps;
      var gpp = $('gpPill'); if (gpp) { gpp.classList.toggle('hidden', !state.gp); if (state.gp) $('gpOut').textContent = state.gp.round + '/' + state.gp.n; }
      $('posOut').textContent = (me.place || 1) + '/' + total;
      var slot = $('itemSlot'), icon = $('itemIcon');
      if (me.item) {
        icon.textContent = (ITEM_ICON[me.item] || '★') + (me.item === 'boost3' && me.itemN > 1 ? '×' + me.itemN : '');
        slot.classList.add('has'); slot.title = tr('stk.item.' + me.item, {}, me.item);
      }
      else { icon.textContent = '—'; slot.classList.remove('has'); slot.title = ''; }
    }
  }
  function updateCenterMsg(t, me) {
    var el = $('centerMsg'); if (!el) return;
    if (state.phase === 'finished') { el.classList.add('hidden'); return; }
    if (!state.race) { el.classList.add('hidden'); return; }
    var left = state.race.startAt - t;
    if (state.race.loading) {
      el.textContent = tr('game.loading', {}, 'Lädt …'); el.className = 'center-msg small-msg'; el.dataset.n = '';
    } else if (left > 0) {
      var n = Math.ceil(left / 1000);
      el.textContent = n > 3 ? '' : (n === 0 ? '' : String(n));
      el.className = 'center-msg big';
      if (n <= 3 && n >= 1 && el.dataset.n !== String(n)) { el.dataset.n = String(n); SND.sfx('count'); }
    } else if (left > -900) {
      el.textContent = tr('stk.go', {}, 'LOS!'); el.className = 'center-msg big go';
      if (el.dataset.n !== 'go') { el.dataset.n = 'go'; SND.sfx('los'); }
    } else if (me && me.finished) {
      el.textContent = tr('stk.finished', {}, 'Im Ziel!'); el.className = 'center-msg';
    } else if (!me) {
      el.textContent = tr('stk.spectating', {}, 'Zuschauer'); el.className = 'center-msg small-msg';
    } else { el.classList.add('hidden'); el.dataset.n = ''; }
  }

  // ------------------------------------------------------------- Bildschirme
  function syncScreens() {
    var playing = state.phase === 'playing' || state.phase === 'finished';
    $('menuScreen').classList.toggle('hidden', playing);
    $('gameScreen').classList.toggle('hidden', !playing);
    $('finishOverlay').classList.toggle('hidden', state.phase !== 'finished');
    if (menu) renderMenu();
    if (state.phase === 'finished') renderResults();
  }
  function render() { syncScreens(); }

  // ------------------------------------------- Menü: gemeinsame Bibliothek
  // Name, Bots, Raumcode/Einladung macht BFMenu (assets/menu/); die
  // Streckenwahl (#trackField) hängt als eigener Baustein in der Lobby.
  var menu = null, menuShown = null;
  function createMenu() {
    menu = window.BFMenu.create($('menu'), {
      rahmen: 'karte', akzent: '#ff6a3d', logo: './button.svg',
      titel: { key: 'stk.title', fallback: 'Rally Rabatz' }, untertitel: { key: 'stk.subtitle', fallback: 'Echtzeit-Arcade-Kartrennen.' },
      bots: { min: 0, max: 5, wert: 5 },
      felder: [
        { id: 'charakter', typ: 'eigen', label: { key: 'stk.charLabel', fallback: 'Dein Fahrer' }, element: $('charField') },
        { id: 'strecke', typ: 'eigen', label: { key: 'stk.trackLabel', fallback: 'Strecke' }, element: $('trackField') },
        { id: 'gp', typ: 'eigen', label: { key: 'stk.gpLabel', fallback: 'Grand Prix' }, element: $('gpField') }
      ],
      on: {
        erstellen: function () { startHost(); },
        beitreten: function (w) { joinRoom(w.code); },
        start: function () { startGame(); },
        aendern: function (w) {
          if (state.phase !== 'lobby') return;
          var me = (state.players || []).filter(function (p) { return p.id === clientId; })[0];
          if (me && w.name && w.name !== me.name) { if (role === 'host') renamePlayer(clientId, w.name); else send({ type: 'rename' }); }
          if (me && role !== 'host' && !!w.bereit !== !!me.ready) send({ type: 'ready', ready: !!w.bereit });
          if (role === 'host' && (w.bots !== state.bots || JSON.stringify(w.botNamen || []) !== JSON.stringify(state.botNames || []))) {
            var nb = Math.min(w.bots, Math.max(0, SLOTS - (state.players || []).length));
            state.botNames = (w.botNamen || []).slice(0, nb); state.bots = nb;
            if (nb !== w.bots) menu.setze({ botNamen: state.botNames.slice() });
            persist(); render();
          }
        },
        verlassen: function () { leaveToMenu(); }
      }
    });
  }
  function renderMenu() {
    var phase = state.phase === 'lobby' ? 'lobby' : state.phase === 'menu' ? 'start' : null;
    if (phase !== menuShown) { menuShown = phase; if (phase !== 'start' || menu.ansicht() !== 'beitreten') menu.zeige(phase); }
    if (phase !== 'lobby') { renderCharCards(); renderTempo(); renderBotLevel(); renderGp(); return; }
    var players = state.players || [];
    menu.lobby({
      raum: state.room, link: location.origin + location.pathname + '?room=' + encodeURIComponent(state.room),
      istHost: role === 'host', bots: state.bots || 0, botNamen: state.botNames,
      botVorschlag: function (i) { return BOT_NAMES[i % BOT_NAMES.length]; },
      hinweis: role === 'host' ? tr('stk.lobbyHostHint', {}, 'Teile den Link. Starte, wenn alle da sind.') : tr('stk.lobbyGuestHint', {}, 'Warte auf den Start durch den Gastgeber…'),
      spieler: players.map(function (p, i) { return { id: p.id, name: p.name, ich: p.id === clientId, host: i === 0, bereit: !!p.ready }; })
    });
    renderCharCards();   // nach menu.lobby(): Kacheln in die neu gehängte Lobby zeichnen
    renderTempo();       // Tempo-Stepper (nur Host bedienbar)
    renderBotLevel();    // Bot-Stärke (nur Host bedienbar)
    renderGp();
  }
  // Name im gemeinsamen Menü geändert: der Host trägt ihn in den Spielstand ein.
  function renamePlayer(id, name) {
    var p = (state.players || []).filter(function (x) { return x.id === id; })[0];
    var n = String(name || '').trim().slice(0, 24);
    if (!p || !n || p.name === n) return;
    p.name = n; persist(); render();
  }
  function renderResults() {
    var ol = $('resultsList'); if (!ol || !state.race || !state.race.results) return;
    var g = state.gp, done = gpDone();
    ol.innerHTML = state.race.results.map(function (rr) {
      var medal = rr.place === 1 ? '🥇' : rr.place === 2 ? '🥈' : rr.place === 3 ? '🥉' : (rr.place + '.');
      return '<li' + (rr.id === clientId ? ' class="me"' : '') + '><span class="medal">' + medal + '</span> ' + esc(rr.name) + (rr.bot ? ' 🤖' : '') +
        (g && rr.pts != null ? '<span class="gp-pts">+' + rr.pts + '</span>' : '') + '</li>';
    }).join('');
    var h = $('resultsTitle');
    if (h) h.textContent = !g ? tr('stk.results', {}, 'Zielankunft') : done ? cupName(g.mode) + ' · ' + tr('stk.gpFinal', {}, 'Endstand')
      : cupName(g.mode) + ' · ' + tr('stk.gpRound', { i: g.round, n: g.n }, 'Rennen ' + g.round + '/' + g.n);
    var sb = $('gpStandings');
    if (sb) {
      sb.classList.toggle('hidden', !g);
      if (g) {
        var st = gpStandings();
        sb.innerHTML = (done && st[0] ? '<p class="gp-champ">🏆 ' + esc(tr('stk.gpChampion', { name: st[0].name }, st[0].name + ' gewinnt den Grand Prix!')) + '</p>' : '') +
          '<h3>' + esc(tr('stk.gpStandings', {}, 'Gesamtwertung')) + '</h3><ol class="results gp-table">' + st.map(function (e, i) {
            return '<li' + (e.id === clientId ? ' class="me"' : '') + '><span class="medal">' + (i + 1) + '.</span> ' + esc(e.name) + (e.bot ? ' 🤖' : '') +
              '<span class="gp-pts">' + e.pts + ' ' + esc(tr('stk.pts', {}, 'Pkt.')) + '</span></li>';
          }).join('') + '</ol>';
      }
    }
    var ab = $('againBtn');
    if (ab) ab.textContent = !g ? tr('stk.again', {}, 'Nochmal') : done ? tr('stk.gpNew', {}, 'Neuer Grand Prix') : tr('stk.gpNext', {}, 'Nächstes Rennen');
    var fh = $('finishHint');
    if (fh) fh.textContent = role === 'host' ? '' : tr('stk.finishGuestHint', {}, 'Der Gastgeber startet das nächste Rennen.');
    $('againBtn').style.display = role === 'host' && !KURZ.eingebettet ? '' : 'none';
    $('backLobbyBtn').style.display = role === 'host' && !KURZ.eingebettet ? '' : 'none';
  }

  // ----------------------------------------------------------- Zurück-Button
  function leaveToMenu() {
    if (role === 'guest' && ws && state.phase === 'lobby') { try { send({ type: 'leave' }); } catch (e) {} }
    stopSim();
    state = initialState();
    if (ws) { try { ws.close(); } catch (e) {} ws = null; }
    hasCreatedRoom = false; role = 'guest';
    clearInterval(joinTimer); clearInterval(pingTimer);
    clearTimeout(reconnectTimer); reconnectTimer = null;
    snapA = snapB = null; snapBuf = []; hostOff = null;
    clearSession();
    try { history.replaceState({}, '', location.pathname); } catch (e) {}
    render();
  }
  window.__brettBack = { atTop: function () { return state.phase === 'menu' && (!menu || menu.ansicht() === 'start'); },
    up: function () {
      if (state.phase === 'menu' && menu) { menu.zeige('start'); return; }
      // Mitten im Rennen: Spielmenü der Bibliothek (Weiter / Zur Lobby (Host) / Verlassen mit Rückfrage)
      if ((state.phase === 'playing' || state.phase === 'finished') && window.BFMenu && BFMenu.imSpiel) {
        BFMenu.imSpiel({ zurLobby: backToLobby, lobbySichtbar: function () { return role === 'host'; }, verlassen: leaveToMenu });
        return;
      }
      leaveToMenu();
    } };

  // --------------------------------------------------------------- Ereignisse
  function wire() {
    $('againBtn').addEventListener('click', restartRace);
    $('backLobbyBtn').addEventListener('click', backToLobby);

    // Steuerung
    window.addEventListener('keydown', function (e) { onKey(e, true); });
    window.addEventListener('keyup', function (e) { onKey(e, false); });
    wireJoystick();
    var itemBtn = $('btnItem'); if (itemBtn) itemBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); doUseItem(); });
    // Handbremse (Touch): gedrückt halten = driften, loslassen = Boost
    var driftBtn = $('btnDrift');
    if (driftBtn) {
      driftBtn.setAttribute('aria-label', tr('stk.handbrake', {}, 'Handbremse'));
      var dOn = function (e) { e.preventDefault(); e.stopPropagation(); try { driftBtn.setPointerCapture(e.pointerId); } catch (_) {} driftBtn.classList.add('on'); setDrift(1); };
      var dOff = function (e) { e.preventDefault(); e.stopPropagation(); driftBtn.classList.remove('on'); setDrift(0); };
      driftBtn.addEventListener('pointerdown', dOn);
      driftBtn.addEventListener('pointerup', dOff);
      driftBtn.addEventListener('pointercancel', dOff);
      driftBtn.addEventListener('lostpointercapture', dOff);
    }

    if ($('trackSelect')) $('trackSelect').addEventListener('change', function () { markTrackCards(); loadTrack($('trackSelect').value, function () {}); });
    if ($('gpDown')) $('gpDown').addEventListener('click', function () { setGpRaces((+state.gpRaces || 1) - 1); });
    if ($('gpUp')) $('gpUp').addEventListener('click', function () { setGpRaces((+state.gpRaces || 1) + 1); });
    if ($('tempoDown')) $('tempoDown').addEventListener('click', function () { setTempo((+state.tempo || 100) - TEMPO_STEP); });
    if ($('tempoUp')) $('tempoUp').addEventListener('click', function () { setTempo((+state.tempo || 100) + TEMPO_STEP); });
    renderTrackSelect();
    loadTrackList();
  }

  function boot() {
    createMenu();   // Hauptmenü bzw. mit ?room= gleich „Beitreten“
    wire();
    if (KURZ.eingebettet) {   // Minispiel im Gastgeber-iframe: kein Menü, kein Netz, sofort fahren
      clearSession(); render(); loop();
      KURZ.start(kurzStart);
      return;
    }
    var sess = getSession();
    if (sess && sess.room) {
      role = sess.role || 'guest'; hasCreatedRoom = true; state.phase = 'lobby';
      reconnectTimer = setTimeout(function () { reconnectTimer = null; leaveToMenu(); }, 15000);
      connect(sess.room);
    }
    render();
    loop();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
