/* brettspiele.fun — gemeinsamer 3D-Tisch (Vorlage für die Ingame-Grafik).

   EINE Stelle für das, was an allen Kartentischen gleich aussehen soll:
   Raum (Hintergrund, Nebel, Licht), Tisch (Holz, Filz, Fuß, Boden), Sitzplatz
   (Meeple auf Stuhl, Ersatzfigur, Leuchtring, Platz-Spot) und Namensschild.
   Ändert man hier etwas — oder ein Meeple/Stuhl in der Modell-Sammlung
   (/modelle/, Studio) —, ändert es sich in allen Spielen, die die Vorlage
   benutzen: Hellhound, Durak, LevelUp, Texas Hold'em, Lacuna.

   Spielspezifisches (Karten, Chips, Hunde, Handfächer, Kamera) bleibt im Spiel.
   Tischgröße ebenfalls: jedes Spiel legt seine Karten auf seine Maße.

   Benutzung (three.js r164, siehe LIESMICH.md):
     <script src="../../assets/tisch3d/tisch3d.js?v=…"></script>
     const T = BFTisch3D.create(THREE, { GLTFLoader });   // optional: vorlage, anpassen
     T.ambiente(scene, renderer, { tischY });
     tableGroup.add(T.tisch({ rx, rz, topY }));
     const platz = T.platz(0xff7a3c);  T.figurSetzen(platz, "pirat", "fass");
     const schild = T.namensschild("Anna", "3 Karten", "#ff7a3c");

   Klassisches Skript ohne import: läuft neben ES-Modul-Spielen (THREE aus
   assets/vendor/three) wie neben klassischen (THREE global über three-global.js). */
(function () {
  "use strict";
  var SKRIPT = document.currentScript;
  var SRC = (SKRIPT && SKRIPT.src) || location.href;
  // Modelle kommen aus der gemeinsamen Sammlung; gleicher relativer Pfad in Testing und live.
  var MODELLE = new URL("../../modelle/", SRC).href;

  // ===== Figurengruppen =====
  // Welche Gruppen ein Spiel anbietet, steht am Skript-Tag:
  //   <script src="…/tisch3d.js" data-figuren="meeple charaktere"></script>
  // Ohne Angabe: nur "meeple" (wie bisher). Festgelegt beim Anlegen des Spiels
  // (tools/new_game.sh --figuren, Code-Editor „Neu anlegen“).
  //  meeple     = sitzende Meeples auf Stühlen (Stuhlwahl in der Lobby)
  //  charaktere = Charaktere aus der Studio-Gruppe „Charaktere“ (Roster-Helden + Gruftgesindel),
  //               sitzen wie die Meeples auf dem gewählten Stuhl und bewegen sich (Idle).
  //               Geladen werden leichte Fassungen aus assets/tisch3d/figuren/ (~1/6 der Dreiecke;
  //               die Studio-Modelle mit ~140k Dreiecken je Figur ließen am Handy die 3D-Fläche
  //               weiß werden). Neu erzeugen: .uploads/obj-convert/tischfiguren.mjs.
  // id → Dateiname in /modelle/ (sitzend = <name>.glb, stehend = <name>-stand.glb).
  var MEEPLES = {
    zauberer: "meeple-01-zauberer", roboter: "meeple-02-roboter", pirat: "meeple-03-pirat",
    astronaut: "meeple-04-astronaut", koch: "meeple-05-koch", ninja: "meeple-06-ninja",
    wikinger: "meeple-07-wikinger", ritter: "meeple-08-ritter", cowgirl: "meeple-09-cowgirl",
    alien: "meeple-10-alien", detektiv: "meeple-11-detektiv", taucher: "meeple-12-taucher",
    koenigin: "meeple-13-koenigin", rockstar: "meeple-14-rockstar", feuerwehr: "meeple-15-feuerwehr",
    yeti: "meeple-16-yeti", pharao: "meeple-17-pharao", pilot: "meeple-18-pilot",
    vampir: "meeple-19-vampir", superheldin: "meeple-20-superheldin"
  };
  // Stehende Charaktere: id → <name>.glb (eine Datei für Tisch und Auswahl, Clip „Idle“).
  var CHARAKTERE = {
    leon: "leon-abenteurer", seraphine: "seraphine-elfe", brom: "brom-zwerg", lyra: "lyra-magierin",
    rook: "rook-wolf", zed: "zed-roboter", krag: "krag-kroko", bao: "bao-panda", nova: "nova-heldin",
    falko: "falko-adler", lina: "lina-mechi", finn: "finn-fuchs", bruno: "bruno-baer", vega: "vega-pilotin",
    grimm: "grimm-eber",
    emo: "emo", geist: "geist", goettin: "goettin", gott: "gott", klapper: "klapper-knochenbein",
    kuerbo: "kuerbo-flackerkopf", moderich: "moderich-gruftschatten", morla: "morla-kroetenkraut",
    mortimer: "mortimer-sensenschwung", mumira: "mumira-wickelwind", vlado: "vlado-nachtzahn",
    wispa: "wispa-nebelschleier", zombo: "zombo-schlurfbein"
  };
  var GRUPPEN = { meeple: Object.keys(MEEPLES), charaktere: Object.keys(CHARAKTERE) };
  var FIGUREN = {};
  Object.keys(MEEPLES).forEach(function (k) { FIGUREN[k] = MEEPLES[k]; });
  Object.keys(CHARAKTERE).forEach(function (k) { FIGUREN[k] = CHARAKTERE[k]; });
  function istCharakter(id) { return Object.prototype.hasOwnProperty.call(CHARAKTERE, id); }
  var GEWAEHLT = String((SKRIPT && SKRIPT.getAttribute("data-figuren")) || "meeple")
    .toLowerCase().split(/[\s,]+/).filter(function (g, i, a) { return GRUPPEN[g] && a.indexOf(g) === i; });
  if (!GEWAEHLT.length) GEWAEHLT = ["meeple"];
  var AKTIV = [];
  GEWAEHLT.forEach(function (g) { AKTIV = AKTIV.concat(GRUPPEN[g]); });
  // Alle Stühle haben die Sitzfläche bei y=0.46, alle sitzenden Meeples sitzen
  // dort — jede Kombination passt ohne Feinjustierung.
  var STUEHLE = {
    holzstuhl: "seat-01-holzstuhl", thron: "seat-02-thron", technik: "seat-03-technik",
    fass: "seat-04-fass", hocker: "seat-05-hocker", baumstumpf: "seat-06-baumstumpf"
  };
  var STANDARD_STUHL = "holzstuhl";
  // Passender Stuhl je Figur (aus Durak/LevelUp: „Stuhl folgt der Figur“, Bots).
  var STUHL_ZU_FIGUR = {
    zauberer: "baumstumpf", roboter: "technik", pirat: "fass", astronaut: "technik", koch: "holzstuhl",
    ninja: "baumstumpf", wikinger: "fass", ritter: "holzstuhl", cowgirl: "hocker", alien: "technik",
    detektiv: "holzstuhl", taucher: "fass", koenigin: "thron", rockstar: "thron", feuerwehr: "holzstuhl",
    yeti: "baumstumpf", pharao: "thron", pilot: "technik", vampir: "thron", superheldin: "technik",
    leon: "holzstuhl", seraphine: "baumstumpf", brom: "fass", lyra: "thron", rook: "baumstumpf", zed: "technik",
    krag: "fass", bao: "hocker", nova: "technik", falko: "baumstumpf", lina: "technik", finn: "hocker",
    bruno: "baumstumpf", vega: "technik", grimm: "fass", emo: "hocker", geist: "thron", goettin: "thron",
    gott: "thron", klapper: "fass", kuerbo: "baumstumpf", moderich: "holzstuhl", morla: "baumstumpf",
    mortimer: "thron", mumira: "thron", vlado: "thron", wispa: "hocker", zombo: "fass"
  };
  // Für Auswahl-Knöpfe in HTML (Namen übersetzt jedes Spiel selbst).
  var EMOJI = {
    zauberer: "🧙", roboter: "🤖", pirat: "🏴‍☠️", astronaut: "🧑‍🚀", koch: "👨‍🍳", ninja: "🥷",
    wikinger: "🛡️", ritter: "⚔️", cowgirl: "🤠", alien: "👽", detektiv: "🕵️", taucher: "🤿",
    koenigin: "👸", rockstar: "🎸", feuerwehr: "🧑‍🚒", yeti: "🦣", pharao: "🏺", pilot: "🧑‍✈️",
    vampir: "🧛", superheldin: "🦸‍♀️",
    leon: "🧭", seraphine: "🧝‍♀️", brom: "⛏️", lyra: "🔮", rook: "🐺", zed: "🦾", krag: "🐊", bao: "🐼",
    nova: "⭐", falko: "🦅", lina: "🔧", finn: "🦊", bruno: "🐻", vega: "👩‍✈️", grimm: "🐗",
    emo: "🖤", geist: "👻", goettin: "🌸", gott: "⚡", klapper: "💀", kuerbo: "🎃", moderich: "🏮",
    morla: "🧙‍♀️", mortimer: "⚰️", mumira: "🧻", vlado: "🦇", wispa: "🌫️", zombo: "🧟",
    holzstuhl: "🪑", thron: "👑", technik: "🛰️", fass: "🛢️", hocker: "🪵", baumstumpf: "🌳"
  };

  // ===== Vorlagen =====
  // „standard" = der Tisch aus Hellhound. Werte für physikalisches Licht (r155+).
  // Ein Spiel kann über create(THREE, { anpassen: {...} }) einzelne Werte
  // überschreiben (z. B. filz.farben) — der Rest folgt weiter der Vorlage.
  var VORLAGEN = {
    standard: {
      name: "Hellhound-Tisch",
      raum: { hintergrund: 0x0e0605, nebel: [5.5, 12], boden: 0x1a0c0a },
      licht: {
        himmel: { oben: 0xffe2d0, unten: 0x2a0c08, staerke: 0.9 },
        spot: { farbe: 0xffe6cc, staerke: 32, weite: 10, winkel: 44, weich: 0.6, abfall: 1.4, hoehe: 3.8, z: 0.3 },
        fuell: { farbe: 0xff8a5a, staerke: 0.55, pos: [-3, 2.5, 2] },
        platz: { staerke: 4, weite: 3.6, winkel: 32, weich: 0.7, abfall: 1.6 }
      },
      holz: { farbe: 0x2a1712, rau: 0.5, metall: 0.15 },
      filz: {
        farben: ["#5a1a14", "#3a0f0c", "#220807"],   // Mitte → Rand
        funken: "#ff9a3c",                           // feine Körnung
        zeichen: "stern",                             // "stern" | "kreis" | "" (keins)
        zeichenFarbe: "#ff9a3c"
      },
      schild: { grund: "rgba(20,8,6,.84)", schrift: "#fff3e6", unter: "rgba(255,240,225,.9)" },
      ersatz: { haut: 0xf0c9a0, hocker: 0x4a2a1a },
      platzfarben: ["#ff7a3c", "#b48cff", "#3cc6c0", "#ffd166", "#ff5a7a", "#7ad36b"]
    }
  };

  function istObjekt(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function mische(basis, extra) {
    var out = {};
    Object.keys(basis).forEach(function (k) { out[k] = istObjekt(basis[k]) ? mische(basis[k], {}) : basis[k]; });
    if (istObjekt(extra)) Object.keys(extra).forEach(function (k) {
      out[k] = istObjekt(extra[k]) && istObjekt(out[k]) ? mische(out[k], extra[k]) : extra[k];
    });
    return out;
  }
  var FIGUREN_DIR = new URL("figuren/", SRC).href;   // leichte Charaktere (siehe oben)
  function modellUrl(name) {
    return name.indexOf("fig:") === 0 ? FIGUREN_DIR + name.slice(4) + ".glb" : MODELLE + name + ".glb";
  }

  function create(THREE, opt) {
    opt = opt || {};
    var Loader = opt.GLTFLoader || THREE.GLTFLoader;
    var V = mische(VORLAGEN[opt.vorlage] || VORLAGEN.standard, opt.anpassen);
    var PI = Math.PI;
    var rad = THREE.MathUtils.degToRad;

    // ----- Hilfen -----
    function roundRect(c, x, y, w, h, r) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }
    function textur(draw, w, h) {
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      draw(cv.getContext("2d"), w, h);
      var tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    }
    function schatten(o) { o.traverse(function (m) { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

    // ----- Modelle (je Datei einmal geladen, danach geklont) -----
    var cache = {};
    function lade(name) {
      if (!cache[name]) cache[name] = new Promise(function (resolve, reject) {
        if (typeof Loader !== "function") { reject(new Error("kein GLTFLoader")); return; }
        new Loader().load(modellUrl(name), function (gltf) {
          var s = schatten(gltf.scene);
          clipsVon[name] = gltf.animations || [];
          resolve(s);
        }, undefined, reject);
      });
      return cache[name];
    }
    var clipsVon = {};   // Dateiname → Animationen (Charaktere: Idle, Gehen, Rennen, Hüpfen)
    function klon(name) { return lade(name).then(function (m) { return m.clone(true); }); }

    // ----- Bewegung der Charaktere (Idle in Dauerschleife) -----
    // Eine gemeinsame Schleife für alle Figuren dieses Tisches. Eine Figur läuft mit,
    // solange sie in einer Szene hängt; nimmt das Spiel sie heraus, fällt sie weg.
    var laufend = [], uhr = null;
    function inSzene(o) { while (o.parent) o = o.parent; return !!o.isScene; }
    function bewege(obj, dateiname) {
      var clips = clipsVon[dateiname] || [];
      var clip = THREE.AnimationClip.findByName(clips, "Idle") || clips[0];
      if (!clip) return;
      var mixer = new THREE.AnimationMixer(obj);
      mixer.clipAction(clip).play();
      mixer.setTime(Math.random() * clip.duration);   // nicht alle im Gleichschritt
      laufend.push({ mixer: mixer, obj: obj, gesehen: false });
      if (!uhr) { uhr = new THREE.Clock(); requestAnimationFrame(schritt); }
    }
    function schritt() {
      var dt = Math.min(uhr.getDelta(), 0.1);
      laufend = laufend.filter(function (e) {
        if (inSzene(e.obj)) { e.gesehen = true; e.mixer.update(dt); return true; }
        if (e.gesehen) { e.mixer.stopAllAction(); return false; }   // herausgenommen
        return true;                                                 // noch nicht eingehängt
      });
      if (laufend.length) requestAnimationFrame(schritt); else uhr = null;
    }
    // Modell mittig, Füße auf y=0, auf Höhe h gebracht. Box in Ruhelage (ohne Bewegung).
    function aufHoehe(raw, h) {
      var box = new THREE.Box3().setFromObject(raw);
      var roh = Math.max(0.01, box.max.y - box.min.y);
      raw.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
      var wrap = new THREE.Group();
      wrap.add(raw);
      wrap.scale.setScalar(h / roh);
      return wrap;
    }

    // Stehende Figur für Auswahl/Vorschau: Rohdaten sind uneinheitlich skaliert
    // und verschoben → mittig, Füße auf y=0, auf feste Höhe gebracht.
    // Charaktere bewegen sich (Idle), außer mit o.still (z. B. Vorschaubilder).
    var STEH_HOEHE = 0.85;
    function stehend(id, o) {
      var name = FIGUREN[id];
      if (!name) return Promise.reject(new Error("unbekannte Figur " + id));
      var datei = istCharakter(id) ? "fig:" + name : name + "-stand";
      return lade(datei).then(function (raw) {
        var inner = raw.clone(true);
        var wrap = aufHoehe(inner, STEH_HOEHE);
        if (istCharakter(id) && !(o && o.still)) bewege(inner, datei);
        return wrap;
      });
    }

    // ----- Raum + Licht -----
    function ambiente(scene, renderer, o) {
      o = o || {};
      var tischY = o.tischY != null ? o.tischY : 0.72;
      var L = V.licht;
      if (renderer) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      scene.background = new THREE.Color(V.raum.hintergrund);
      scene.fog = new THREE.Fog(V.raum.hintergrund, V.raum.nebel[0], V.raum.nebel[1]);
      var himmel = new THREE.HemisphereLight(L.himmel.oben, L.himmel.unten, L.himmel.staerke);
      var spot = new THREE.SpotLight(L.spot.farbe, L.spot.staerke, L.spot.weite, rad(L.spot.winkel), L.spot.weich, L.spot.abfall);
      spot.position.set(0, L.spot.hoehe, L.spot.z);
      spot.target.position.set(0, tischY, 0);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 1.2;
      spot.shadow.camera.far = 7.5;
      spot.shadow.bias = -0.0015;
      var fuell = new THREE.DirectionalLight(L.fuell.farbe, L.fuell.staerke);
      fuell.position.set(L.fuell.pos[0], L.fuell.pos[1], L.fuell.pos[2]);
      scene.add(himmel, spot, spot.target, fuell);
      return { himmel: himmel, spot: spot, fuell: fuell };
    }
    // Licht für kleine Vorschau-Bühnen (Figurenauswahl) ohne Tisch.
    // Vorschaubilder der stehenden Figuren für die Figurenwahl im Menü (menu.bilder):
    // eigener kleiner Renderer, jede Figur einmal, dann freigeben → Promise<{id: dataURL}>.
    // (Vorher in Durak, LevelUp und Hold'em je als loadCharacterThumbnails kopiert.)
    // o: { groesse: 192, ohne: [figurIds] }
    function figurenBilder(o) {
      o = o || {};
      var size = o.groesse || 192;
      var off = document.createElement("canvas"); off.width = size; off.height = size;
      var r = new THREE.WebGLRenderer({ canvas: off, antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setSize(size, size, false);
      var sc = new THREE.Scene();
      vorschauLicht(sc);
      var cam = new THREE.PerspectiveCamera(32, 1, 0.05, 10);
      cam.position.set(0, 0.62, 1.45);
      cam.lookAt(0, 0.42, 0);
      var out = {}, kette = Promise.resolve();
      AKTIV.filter(function (id) { return (o.ohne || []).indexOf(id) < 0; }).forEach(function (id) {
        kette = kette.then(function () { return stehend(id, { still: true }); }).then(function (fig) {
          sc.add(fig); r.render(sc, cam); sc.remove(fig);
          out[id] = off.toDataURL("image/png");
        }).catch(function () {});
      });
      return kette.then(function () { r.dispose(); return out; });
    }

    function vorschauLicht(scene) {
      scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
      var key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(1.2, 2, 1.6);
      var rim = new THREE.DirectionalLight(0xffc8a0, 1.2); rim.position.set(-1.5, 0.6, -1);
      scene.add(key, rim);
    }

    // ----- Tisch -----
    function filzTextur() {
      var F = V.filz;
      return textur(function (c, w, h) {
        var grd = c.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
        grd.addColorStop(0, F.farben[0]); grd.addColorStop(0.7, F.farben[1]); grd.addColorStop(1, F.farben[2]);
        c.fillStyle = grd; c.fillRect(0, 0, w, h);
        if (F.funken) {
          c.globalAlpha = 0.06;
          for (var i = 0; i < 4000; i++) { c.fillStyle = Math.random() < 0.5 ? "#000" : F.funken; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
        }
        if (F.zeichen) {
          c.globalAlpha = 0.16;
          c.strokeStyle = F.zeichenFarbe; c.lineWidth = 3;
          c.beginPath(); c.arc(w / 2, h / 2, w * 0.2, 0, PI * 2); c.stroke();
          if (F.zeichen === "stern") {
            for (var k = 0; k < 5; k++) {
              var a1 = -PI / 2 + k * PI * 4 / 5, a2 = -PI / 2 + (k + 1) * PI * 4 / 5;
              c.beginPath(); c.moveTo(w / 2 + Math.cos(a1) * w * 0.2, h / 2 + Math.sin(a1) * h * 0.2);
              c.lineTo(w / 2 + Math.cos(a2) * w * 0.2, h / 2 + Math.sin(a2) * h * 0.2); c.stroke();
            }
          }
        }
        c.globalAlpha = 1;
      }, 512, 512);
    }
    // Ovaler Tisch: Platte (Holzkante, Filz oben), Wulst am Rand, Säulenfuß, Boden.
    // Oberkante des Filzes = topY + 0.03.
    function tisch(o) {
      o = o || {};
      var rx = o.rx || 1.95, rz = o.rz || 1.3, topY = o.topY != null ? o.topY : 0.72;
      var g = new THREE.Group();
      var filz = new THREE.MeshStandardMaterial({ map: filzTextur(), roughness: 0.92 });
      var holz = new THREE.MeshStandardMaterial({ color: V.holz.farbe, roughness: V.holz.rau, metalness: V.holz.metall });
      var top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.06, 64), [holz, filz, holz]);
      top.scale.set(rx, 1, rz);
      top.position.y = topY;
      top.receiveShadow = true;
      top.castShadow = true;   // sonst fallen Schatten auf dem Tisch durch die Platte auf den Boden
      var rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 12, 80), holz);
      rim.rotation.x = PI / 2; rim.scale.set(rx, rz, 1); rim.position.y = topY + 0.03;
      rim.castShadow = true; rim.receiveShadow = true;
      var legH = topY - 0.03;
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, legH, 24), holz);
      leg.position.y = legH / 2;
      leg.castShadow = true;
      var boden = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: V.raum.boden, roughness: 0.95 }));
      boden.rotation.x = -PI / 2; boden.receiveShadow = true;
      g.add(boden, top, rim, leg);
      g.userData.filz = filz;
      return g;
    }

    // ----- Sitzplatz -----
    // Gruppe am Boden (y=0), per lookAt zur Tischmitte gedreht (+Z = zum Tisch).
    // Ersatzfigur (Hocker + Meeple aus Grundkörpern) bleibt sichtbar, bis
    // Meeple und Stuhl geladen sind — und für Plätze ohne Figur.
    var ERSATZ_Y = 0.46;
    function platz(hex) {
      var farbe = new THREE.Color(hex);
      var g = new THREE.Group();
      var bodyMat = new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.75, metalness: 0.05 });
      var skinMat = new THREE.MeshStandardMaterial({ color: V.ersatz.haut, roughness: 0.8 });
      var meepleGroup = new THREE.Group();
      g.add(meepleGroup);
      var hocker = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, ERSATZ_Y, 18),
        new THREE.MeshStandardMaterial({ color: V.ersatz.hocker, roughness: 0.7 }));
      hocker.position.y = ERSATZ_Y / 2;
      meepleGroup.add(hocker);
      var profil = [[0, 0], [0.24, 0.02], [0.27, 0.18], [0.2, 0.4], [0.14, 0.53], [0, 0.57]].map(function (p) { return new THREE.Vector2(p[0], p[1]); });
      var body = new THREE.Mesh(new THREE.LatheGeometry(profil, 20), bodyMat);
      body.position.y = ERSATZ_Y; meepleGroup.add(body);
      var head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 16), skinMat);
      head.position.y = ERSATZ_Y + 0.7; meepleGroup.add(head);
      var characterMount = new THREE.Group();
      g.add(characterMount);
      var glow = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 40),
        new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0, side: THREE.DoubleSide }));
      glow.rotation.x = -PI / 2; glow.position.y = 0.015;
      g.add(glow);
      var P = V.licht.platz;
      var spot = new THREE.SpotLight(farbe.clone().lerp(new THREE.Color(0xfff2d8), 0.65), P.staerke, P.weite, rad(P.winkel), P.weich, P.abfall);
      spot.position.set(0, 2.1, -0.35);
      spot.target.position.set(0, 0.95, 0.15);
      g.add(spot, spot.target);
      schatten(g);
      return { group: g, meepleGroup: meepleGroup, characterMount: characterMount, glow: glow, spot: spot,
        hex: farbe.getHex(), figur: undefined, stuhl: undefined };
    }
    // Charaktere sitzen: Oberschenkel nach vorn, Unterschenkel wieder nach unten (die Studio-
    // Figuren haben Knoten Oberschenkel_L/R + Unterschenkel_L/R bzw. legUpL/R + legLoL/R).
    // Hüfte auf die Sitzfläche (y=0.46, wie bei allen Stühlen), etwas nach hinten.
    var CHAR_HOEHE = 1.2, SITZ_Y = 0.46;
    var SCHENKEL = /^(Oberschenkel_[LR]|legUp[LR])(_\d+)?$/, UNTERSCHENKEL = /^(Unterschenkel_[LR]|legLo[LR])(_\d+)?$/,
        HUEFTE = /^(Huefte|hips)(_\d+)?$/;
    var KNIE_Z = 0.2;   // Vorderkante der Sitzfläche (alle Stühle ~0.4 tief, Mitte bei z=0)
    function hinsetzen(inner) {
      var huefte = null, knie = [];
      inner.traverse(function (o) {
        if (SCHENKEL.test(o.name)) o.rotation.x -= PI / 2;
        else if (UNTERSCHENKEL.test(o.name)) { o.rotation.x += PI / 2; knie.push(o); }
        else if (!huefte && HUEFTE.test(o.name)) huefte = o;
      });
      return { huefte: huefte, knie: knie };
    }
    function sitzendeFigur(inner) {
      // Größe aus der stehenden Ruhelage, dann hinsetzen und Hüfte auf den Sitz bringen.
      var box = new THREE.Box3().setFromObject(inner);
      var s = CHAR_HOEHE / Math.max(0.01, box.max.y - box.min.y);
      inner.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
      var wrap = new THREE.Group();
      wrap.add(inner);
      wrap.scale.setScalar(s);
      var teile = hinsetzen(inner);
      wrap.updateMatrixWorld(true);
      var v = new THREE.Vector3();
      var hy = teile.huefte ? teile.huefte.getWorldPosition(v).y : 0.5 * CHAR_HOEHE;
      // Hüfte knapp über dem Sitz (Oberschenkel liegen auf), Knie an der Vorderkante.
      wrap.position.y = SITZ_Y - hy + 0.05 * CHAR_HOEHE;
      // Schatten nur von größeren Teilen: Augen, Knöpfe, Haarsträhnen … sparen den zweiten
      // Zeichendurchgang (Schattenkarte) — am Handy zählt jeder Aufruf.
      var ws = new THREE.Vector3();
      inner.traverse(function (o) {
        if (!o.isMesh) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        o.getWorldScale(ws);
        if (o.geometry.boundingSphere.radius * Math.max(ws.x, ws.y, ws.z) < 0.06 * CHAR_HOEHE) o.castShadow = false;
      });
      if (teile.knie.length) {
        var kz = 0;
        teile.knie.forEach(function (k) { kz += k.getWorldPosition(v).z; });
        wrap.position.z = KNIE_Z - kz / teile.knie.length;
      }
      return wrap;
    }
    // Setzt Figur + Stuhl; unbekannte Figur → Ersatzfigur, unbekannter Stuhl → Holzstuhl.
    // Ruft man es bei jedem sync() auf, passiert nur bei Änderung etwas.
    function figurSetzen(p, figurId, stuhlId) {
      var stuhl = STUEHLE[stuhlId] ? stuhlId : STANDARD_STUHL;
      if (p.figur === figurId && p.stuhl === stuhl) return;
      p.figur = figurId; p.stuhl = stuhl;
      function leeren() { while (p.characterMount.children.length) p.characterMount.remove(p.characterMount.children[0]); }
      if (!figurId || !FIGUREN[figurId]) { leeren(); p.meepleGroup.visible = true; return; }
      if (istCharakter(figurId)) {
        var datei = "fig:" + FIGUREN[figurId];
        Promise.all([klon(datei), klon(STUEHLE[stuhl])]).then(function (r) {
          if (p.figur !== figurId || p.stuhl !== stuhl) return;   // inzwischen gewechselt
          leeren();
          p.characterMount.add(r[1], sitzendeFigur(r[0]));
          p.meepleGroup.visible = false;
          bewege(r[0], datei);
        }).catch(function () { /* Ersatzfigur bleibt */ });
        return;
      }
      Promise.all([klon(FIGUREN[figurId]), klon(STUEHLE[stuhl])]).then(function (r) {
        if (p.figur !== figurId || p.stuhl !== stuhl) return;   // inzwischen gewechselt
        leeren();
        p.characterMount.add(r[1], r[0]);
        p.meepleGroup.visible = false;
      }).catch(function () { /* Ersatzfigur bleibt */ });
    }
    // Gleichmäßiger Ring um den Tisch; Index 0 = vorn bei der Kamera.
    function sitzWinkel(i, n) { return PI / 2 + (i / n) * PI * 2; }

    // ----- Namensschild -----
    function namensschild(name, sub, hex) {
      var S = V.schild;
      name = name || ""; sub = sub || "";
      var tex = textur(function (c, w, h) {
        c.font = "bold 54px system-ui,sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        var nameW = c.measureText(name).width;
        c.font = "700 40px system-ui,sans-serif";
        var subW = sub ? c.measureText(sub).width : 0;
        if (!name && !sub) return;
        var tw = Math.min(w - 8, Math.max(nameW, subW) + 58);
        var th = sub ? h * 0.74 : h * 0.48;
        var by = sub ? h * 0.13 : h * 0.26;
        roundRect(c, (w - tw) / 2, by, tw, th, 22);
        c.fillStyle = S.grund; c.fill();
        c.strokeStyle = hex || "#ffffff"; c.lineWidth = 5; c.stroke();
        c.fillStyle = S.schrift;
        c.font = "bold 54px system-ui,sans-serif";
        c.fillText(name, w / 2, sub ? h * 0.36 : h / 2, w - 40);
        if (sub) {
          c.font = "700 40px system-ui,sans-serif";
          c.fillStyle = S.unter;
          c.fillText(sub, w / 2, h * 0.67, w - 40);
        }
      }, 560, 190);
      var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      spr.scale.set(0.95, 0.32, 1);
      spr.renderOrder = 10;
      return spr;
    }

    return {
      vorlage: V,
      figuren: AKTIV.slice(), stuehle: Object.keys(STUEHLE), standardStuhl: STANDARD_STUHL, emoji: EMOJI,
      gruppen: GEWAEHLT.slice(), istCharakter: istCharakter,
      platzfarben: V.platzfarben.slice(),
      ambiente: ambiente, vorschauLicht: vorschauLicht, figurenBilder: figurenBilder, tisch: tisch,
      platz: platz, figurSetzen: figurSetzen, sitzWinkel: sitzWinkel, stehend: stehend,
      namensschild: namensschild, textur: textur, roundRect: roundRect
    };
  }

  window.BFTisch3D = {
    version: "2026-11-28",
    vorlagen: VORLAGEN,
    figuren: AKTIV.slice(),                       // die Figuren der gewählten Gruppen
    stuehle: Object.keys(STUEHLE),
    gruppen: GEWAEHLT.slice(),                    // z. B. ["meeple", "charaktere"]
    alleGruppen: GRUPPEN,                         // alle verfügbaren Gruppen → ids
    istCharakter: istCharakter,
    emoji: EMOJI,
    stuhlZuFigur: STUHL_ZU_FIGUR,
    modellUrl: modellUrl,
    create: create
  };
})();

/* ===== Wächter für three-global.js (LevelUp, Hold'em, Lacuna, _template-3d) =====
   Die Spiel-Skripte (data-danach) lädt das Modul three-global.js erst nach three.js.
   Am iPhone (Brave) lief das Modul nach dem Neuladen manchmal gar nicht an — dann
   startete das Spiel nie (leeres Menü). Hat das Modul nach 6 s nicht begonnen, wird es
   mit neuer Adresse noch einmal eingehängt; nach 12 s lädt dieser klassische Teil die
   Skripte selbst (ohne THREE → Renderer-Ersatz ohne 3D).
   BFDanach lädt in jedem Fall genau einmal. */
(function () {
  "use strict";
  if (window.BFDanach) return;
  var geladen = false;
  window.BFDanach = function (wer) {
    if (geladen) return;
    geladen = true;
    var tag = document.querySelector("script[data-danach]");
    var liste = (tag && tag.getAttribute("data-danach") || "").split(/\s+/).filter(Boolean);
    if (wer !== "three-global") console.warn("[tisch3d] three-global.js lief nicht an — Spiel startet ohne 3D (" + wer + ")");
    (function weiter(i) {
      if (i >= liste.length) { anzeigeWeg(); fertigMelden(); return; }
      var s = document.createElement("script");
      // relativ zur Seite, wie die Einträge in data-danach gemeint sind
      s.src = liste[i];
      s.onload = s.onerror = function () { weiter(i + 1); };
      document.body.appendChild(s);
    })(0);
  };
  // Spiele mit eigenem Hauptskript (Goldmeile) starten erst, wenn die Nachlade-Skripte da sind —
  // sonst hängt das Layout davon ab, ob three.js vor oder nach „load“ fertig war.
  // BFDanach.fertig(fn): fn genau einmal, sofort falls schon fertig. Ereignis „bf-danach-fertig“.
  var wartende = [];
  function fertigMelden() {
    window.__bfDanachFertig = true;
    var l = wartende; wartende = [];
    l.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
    window.dispatchEvent(new Event("bf-danach-fertig"));
  }
  window.BFDanach.fertig = function (fn) {
    if (window.__bfDanachFertig) { try { fn(); } catch (e) { console.error(e); } }
    else wartende.push(fn);
  };
  // Ladeanzeige: erst nach 0,8 s (kein Aufblitzen bei schnellem Netz), weg sobald die
  // Spiel-Skripte geladen sind. Auf /testing/ lädt three.js (~780 KB) bei jedem Neuladen neu.
  var anzeige = null, anzeigeTimer = 0, fertig = false;
  function anzeigeWeg() { fertig = true; clearTimeout(anzeigeTimer); if (anzeige) { anzeige.remove(); anzeige = null; } }
  function anzeigeAn() {
    anzeigeTimer = setTimeout(function () {
      if (fertig || anzeige) return;
      anzeige = document.createElement("div");
      anzeige.className = "bf-laedt";
      anzeige.setAttribute("role", "status");
      var t = window.BFI18N && window.BFI18N.t ? window.BFI18N.t("game.loading", {}, "Lädt …") : "Lädt …";
      anzeige.textContent = t || "Lädt …";
      document.body.appendChild(anzeige);
    }, 800);
  }
  function waechter() {
    var tag = document.querySelector("script[data-danach]");
    if (!tag) return;
    anzeigeAn();
    // 1. nach 6 s: Modul mit neuer Adresse noch einmal einhängen (umgeht einen hängenden Ladeversuch)
    setTimeout(function () {
      if (window.__bfThreeGestartet) return;
      console.warn("[tisch3d] three-global.js lief nicht an — zweiter Versuch");
      var neu = document.createElement("script");
      neu.type = "module";
      neu.src = tag.src + (tag.src.indexOf("?") < 0 ? "?" : "&") + "neu=" + Date.now();
      document.body.appendChild(neu);
    }, 6000);
    // 2. nach 12 s: Spiel ohne 3D starten
    setTimeout(function () {
      if (!window.__bfThreeGestartet) window.BFDanach("waechter");
    }, 12000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", waechter);
  else waechter();
})();
