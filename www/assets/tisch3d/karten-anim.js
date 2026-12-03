/* brettspiele.fun — gemeinsame Kartenanimationen für die 3D-Kartentische.

   Fasst zusammen, was bisher jedes Spiel selbst gebaut hat:
     Durak     animateIn/tickAnims   → Flug im Bogen, Drehung per Slerp
     Hold'em   spawnDealt/tick…      → Austeilen: klein + schräg rein, „Pop"
     LevelUp   tickFlights           → Flug mit Drehung um die Hochachse
   Dazu Umdrehen, Einsammeln, Mischen und eine Fächer-Anordnung.

   Benutzung (three.js r164, siehe LIESMICH.md):
     <script src="../../assets/tisch3d/karten-anim.js?v=…"></script>
     const A = BFKartenAnim.create(THREE);            // optional: { dauer, bogen, ease }
     // in der Frame-Schleife, dt in Sekunden (ohne dt misst A selbst):
     A.tick(dt);
     A.flug(karte, { pos: [0, 0.75, 0], rot: [-Math.PI / 2, 0, 0] });
     A.austeilen(karte, ziel, { von: stapel.position, verzoegerung: i * 0.08 });
     A.umdrehen(karte, { mitte: () => setzeVorderseite(karte) });
     await A.einsammeln(karten, { pos: stapelPos });

   Alles arbeitet im LOKALEN Raum des Objekts (position/quaternion/scale
   relativ zum Elternteil) — wie spawnDealt in Hold'em. Damit läuft es
   unverändert in der Kamera-Hand (HUD), im gedrehten Sitzplatz und auf dem
   Tisch. Positionen dürfen Vector3, {x,y,z} oder [x,y,z] sein, Drehungen
   Euler, Quaternion, {x,y,z} oder [x,y,z] (Bogenmaß).

   Jeder Aufruf gibt ein Promise zurück: true = fertig, false = abgebrochen
   (durch A.stopp() oder weil eine neue Animation dasselbe Objekt übernimmt —
   die neue startet dann dort, wo die alte gerade war).

   „Bewegung reduzieren" im System → alle Animationen springen sofort ans Ziel.

   Klassisches Skript ohne import: läuft neben ES-Modul-Spielen wie neben
   klassischen (THREE global über three-global.js), genau wie tisch3d.js. */
(function () {
  "use strict";

  var EASE = {
    linear: function (t) { return t; },
    outCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
    inOutCubic: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    outBack: function (t) { var c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    outQuad: function (t) { return 1 - (1 - t) * (1 - t); },
    // weiches Einrasten wie „x += (ziel - x) * k" je Frame (Hold'em-Pop)
    outExpo: function (t) { return (1 - Math.pow(2, -10 * t)) / (1 - Math.pow(2, -10)); }
  };

  function create(THREE, opt) {
    opt = opt || {};
    var STANDARD = {
      dauer: opt.dauer != null ? opt.dauer : 0.45,   // Sekunden je Flug
      bogen: opt.bogen != null ? opt.bogen : 0.18,   // Höhe des Flugbogens (lokale Einheiten)
      ease: opt.ease || "outCubic",
      oben: opt.oben || [0, 1, 0]                    // Hochachse im Elternraum
    };
    var OBEN = vec(STANDARD.oben).normalize();
    var laufend = [];          // aktive Animationen
    var proObjekt = new Map(); // obj → Animation (höchstens eine je Objekt)
    var zuletzt = 0;
    var reduziert = false;
    try {
      var mq = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
      if (mq) {
        reduziert = mq.matches;
        if (mq.addEventListener) mq.addEventListener("change", function (e) { reduziert = e.matches; });
      }
    } catch (e) { /* kein window (z. B. Test) */ }

    // ---- Werte-Helfer ---------------------------------------------------
    function vec(v) {
      if (!v) return new THREE.Vector3();
      if (v.isVector3) return v.clone();
      if (Array.isArray(v)) return new THREE.Vector3(v[0] || 0, v[1] || 0, v[2] || 0);
      return new THREE.Vector3(v.x || 0, v.y || 0, v.z || 0);
    }
    function quat(r) {
      if (r == null) return null;
      if (r.isQuaternion) return r.clone();
      if (r.isEuler) return new THREE.Quaternion().setFromEuler(r);
      if (Array.isArray(r)) return new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] || 0, r[1] || 0, r[2] || 0, r[3] || "XYZ"));
      return new THREE.Quaternion().setFromEuler(new THREE.Euler(r.x || 0, r.y || 0, r.z || 0, r.order || "XYZ"));
    }
    function skal(s) {
      if (s == null) return null;
      if (typeof s === "number") return new THREE.Vector3(s, s, s);
      return vec(s);
    }
    function achse(a) {
      if (a === "x") return new THREE.Vector3(1, 0, 0);
      if (a === "y") return new THREE.Vector3(0, 1, 0);
      if (a === "z" || a == null) return new THREE.Vector3(0, 0, 1);
      return vec(a).normalize();
    }
    // Pose = { pos, quat, scale } — alles lokal. Fehlende Teile = aktueller Wert.
    function pose(obj, p) {
      p = p || {};
      return {
        pos: p.pos != null ? vec(p.pos) : obj.position.clone(),
        quat: quat(p.quat != null ? p.quat : p.rot) || obj.quaternion.clone(),
        scale: skal(p.scale) || obj.scale.clone()
      };
    }
    function setzePose(obj, p) {
      obj.position.copy(p.pos);
      obj.quaternion.copy(p.quat);
      obj.scale.copy(p.scale);
    }

    // ---- Kern: eine zeitgesteuerte Animation je Objekt ------------------
    // schritt(e, t) bekommt den geglätteten Fortschritt e und den rohen t.
    function starte(obj, o, schritt, ende) {
      stopp(obj, false);
      var easeFn = typeof o.ease === "function" ? o.ease : (EASE[o.ease || STANDARD.ease] || EASE.outCubic);
      var a = {
        obj: obj,
        dauer: Math.max(0, o.dauer != null ? o.dauer : STANDARD.dauer),
        warte: Math.max(0, o.verzoegerung || 0),
        t: 0,
        ease: easeFn,
        schritt: schritt,
        ende: ende,
        danach: o.danach,
        beimStart: o.beimStart,
        entfernen: !!o.entfernen,
        fertig: null
      };
      var promise = new Promise(function (res) { a.fertig = res; });
      laufend.push(a);
      proObjekt.set(obj, a);
      return promise;
    }
    function beende(a, ok) {
      var i = laufend.indexOf(a);
      if (i >= 0) laufend.splice(i, 1);
      if (proObjekt.get(a.obj) === a) proObjekt.delete(a.obj);
      if (ok) {
        if (a.ende) a.ende();
        if (a.entfernen && a.obj.parent) a.obj.parent.remove(a.obj);
        if (a.danach) a.danach(a.obj);
      }
      a.fertig(ok);
    }

    function tick(dt) {
      var jetzt = (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
      if (dt == null) dt = zuletzt ? jetzt - zuletzt : 0;
      zuletzt = jetzt;
      dt = Math.min(Math.max(dt, 0), 0.1); // Tab war im Hintergrund → kein Riesensprung
      for (var k = laufend.length - 1; k >= 0; k--) {
        var a = laufend[k];
        if (!a) continue;
        if (!reduziert && a.warte > 0) { a.warte -= dt; if (a.warte > 0) continue; }
        if (a.vorStart) { a.vorStart(); a.vorStart = null; }
        if (a.beimStart) { var bs = a.beimStart; a.beimStart = null; bs(a.obj); }
        a.t = reduziert || a.dauer === 0 ? 1 : Math.min(1, a.t + dt / a.dauer);
        a.schritt(a.ease(a.t), a.t);
        if (a.t >= 1) beende(a, true);
      }
      return laufend.length;
    }

    // ---- Flug: von A nach B im Bogen ------------------------------------
    // ziel: { pos, rot|quat, scale }   o: { von, dauer, verzoegerung, bogen,
    //   drehungen (ganze Umdrehungen um die Hochachse), ease, danach, entfernen,
    //   sofortSetzen (Startpose schon während der Verzögerung zeigen; Std. wenn `von`),
    //   beimStart (Rückruf, wenn die Verzögerung um ist — z. B. obj.visible = true) }
    // drehungen darf negativ sein: dann dreht die Karte sich vom Start AUS
    // (von.rot = ziel.rot = Endwinkel, drehungen = −n ⇒ dreht von 0 auf den Endwinkel).
    function flug(obj, ziel, o) {
      o = o || {};
      var von = pose(obj, o.von);
      var nach = pose(obj, ziel);
      var bogen = o.bogen != null ? o.bogen : STANDARD.bogen;
      var dreh = o.drehungen || 0;
      var q = new THREE.Quaternion(), spin = new THREE.Quaternion();
      if (o.von && o.sofortSetzen !== false) setzePose(obj, von);
      var a;
      var p = starte(obj, o, function (e) {
        obj.position.lerpVectors(von.pos, nach.pos, e).addScaledVector(OBEN, Math.sin(e * Math.PI) * bogen);
        q.slerpQuaternions(von.quat, nach.quat, e);
        if (dreh) q.premultiply(spin.setFromAxisAngle(OBEN, (1 - e) * Math.PI * 2 * dreh));
        obj.quaternion.copy(q);
        obj.scale.lerpVectors(von.scale, nach.scale, e);
      });
      a = proObjekt.get(obj);
      if (a && !o.von) a.vorStart = function () { var v = pose(obj); von.pos = v.pos; von.quat = v.quat; von.scale = v.scale; };
      return p;
    }

    // ---- Austeilen: vom Stapel (oder „aus der Hand des Gebers") ----------
    // Wie Hold'em: startet winzig, schräg und versetzt, wächst beim Landen.
    // o: { von (Stapel-Pose oder Position), schraeg (max. Zufallswinkel, Std. 0.35),
    //      startGroesse (Std. 0.001), sonst wie flug }
    function austeilen(obj, ziel, o) {
      o = o || {};
      var nach = pose(obj, ziel);
      var von;
      if (o.von) {
        von = (o.von.pos || o.von.rot || o.von.quat) ? pose(obj, o.von) : { pos: vec(o.von), quat: nach.quat.clone() };
      } else {
        // kein Stapel angegeben: weiter außen, höher, dahinter (Hold'em-Look)
        von = { pos: new THREE.Vector3(nach.pos.x * 1.5, nach.pos.y + 0.55, nach.pos.z - 0.5), quat: nach.quat.clone() };
      }
      var schraeg = o.schraeg != null ? o.schraeg : 0.35;
      von.quat.premultiply(new THREE.Quaternion().setFromAxisAngle(OBEN, (Math.random() * 2 - 1) * schraeg));
      var g = o.startGroesse != null ? o.startGroesse : 0.001;
      von.scale = nach.scale.clone().multiplyScalar(g);
      return flug(obj, { pos: nach.pos, quat: nach.quat, scale: nach.scale }, Object.assign({}, o, { von: von }));
    }

    // Mehrere Karten nacheinander austeilen.
    // liste: [{ obj, ziel }]  o: { abstand (Sek. zwischen Karten, Std. 0.08), verzoegerung, … }
    function austeilenReihe(liste, o) {
      o = o || {};
      var abstand = o.abstand != null ? o.abstand : 0.08;
      var start = o.verzoegerung || 0;
      return Promise.all(liste.map(function (e, i) {
        return austeilen(e.obj, e.ziel, Object.assign({}, o, { verzoegerung: start + i * abstand }));
      }));
    }

    // ---- Umdrehen: halbe Drehung um eine lokale Achse, leicht angehoben -----
    // o: { achse ('x'|'y'|'z'|[x,y,z], Std. 'z'), winkel (Std. π), anheben (Std. 0.08),
    //      mitte (Rückruf bei halber Drehung — z. B. Vorderseite einsetzen,
    //      falls die Karte nur eine Seite hat), dauer (Std. 0.35), … }
    function umdrehen(obj, o) {
      o = o || {};
      var ax = achse(o.achse);
      var winkel = o.winkel != null ? o.winkel : Math.PI;
      var anheben = o.anheben != null ? o.anheben : 0.08;
      var q0 = obj.quaternion.clone(), p0 = obj.position.clone();
      var r = new THREE.Quaternion();
      var mitte = o.mitte, mitteGemacht = false;
      return starte(obj, Object.assign({ dauer: 0.35, ease: "inOutCubic" }, o), function (e) {
        obj.quaternion.copy(q0).multiply(r.setFromAxisAngle(ax, winkel * e));
        obj.position.copy(p0).addScaledVector(OBEN, Math.sin(e * Math.PI) * anheben);
        if (mitte && !mitteGemacht && e >= 0.5) { mitteGemacht = true; mitte(obj); }
      }, function () {
        if (mitte && !mitteGemacht) mitte(obj);
      });
    }

    // ---- Einsammeln: alles auf einen Stapel -----------------------------
    // ziel: { pos, rot|quat }  o: { hoehe (Abstand je Karte, Std. 0.004), abstand
    //   (Sek. zwischen Karten, Std. 0.04), entfernen, … }
    function einsammeln(objs, ziel, o) {
      o = o || {};
      var h = o.hoehe != null ? o.hoehe : 0.004;
      var abstand = o.abstand != null ? o.abstand : 0.04;
      var basis = vec(ziel && ziel.pos);
      var start = o.verzoegerung || 0;
      return Promise.all(objs.map(function (obj, i) {
        var z = { pos: basis.clone().addScaledVector(OBEN, i * h) };
        if (ziel && (ziel.rot != null || ziel.quat != null)) z.quat = quat(ziel.quat != null ? ziel.quat : ziel.rot);
        if (ziel && ziel.scale != null) z.scale = ziel.scale;
        return flug(obj, z, Object.assign({}, o, { verzoegerung: start + i * abstand }));
      }));
    }

    // ---- Mischen: Stapel teilen, auseinander, verzahnt zurück -------------
    // Die Karten liegen danach wieder auf ihren Ausgangspositionen (die
    // Reihenfolge im Spiel bestimmt die Logik, nicht die Animation).
    // o: { breite (Std. 0.22), runden (Std. 2), dauer (je Halbschritt, Std. 0.18), seite ([x,y,z], Std. [1,0,0]) }
    function mischen(objs, o) {
      o = o || {};
      if (!objs.length) return Promise.resolve(true);
      var breite = o.breite != null ? o.breite : 0.22;
      var runden = o.runden != null ? o.runden : 2;
      var d = o.dauer != null ? o.dauer : 0.18;
      var seite = vec(o.seite || [1, 0, 0]).normalize();
      var basis = objs.map(function (obj) { return pose(obj); });
      var lauf = Promise.resolve(true);
      for (var r = 0; r < runden; r++) {
        lauf = lauf.then(function () {
          return Promise.all(objs.map(function (obj, i) {
            var links = i % 2 === 0;
            var p = basis[i].pos.clone().addScaledVector(seite, (links ? -1 : 1) * breite)
              .addScaledVector(OBEN, (links ? i : objs.length - i) * 0.002);
            return flug(obj, { pos: p, quat: basis[i].quat }, { dauer: d, bogen: 0.03, ease: "outQuad", verzoegerung: (i % 4) * 0.012 });
          }));
        }).then(function () {
          return Promise.all(objs.map(function (obj, i) {
            return flug(obj, basis[i], { dauer: d, bogen: 0.05, ease: "inOutCubic", verzoegerung: Math.floor(i / 2) * 0.01 });
          }));
        });
      }
      return lauf.then(function (ok) { return ok.every ? ok.every(Boolean) : !!ok; });
    }

    // ---- Fächer: reine Anordnung, animiert nichts --------------------------
    // Liefert n Posen auf einem Bogen; mit flug()/austeilen() hinbewegen.
    // o: { ebene ('xy' = Hand vor der Kamera, 'xz' = flach auf dem Tisch; Std. 'xy'),
    //      radius (Std. 2.2), schritt (Winkel je Karte, Std. 0.11), maxWinkel
    //      (ganzer Fächer höchstens, Std. 1.1), stapeln (Versatz je Karte gegen
    //      Z-Fighting, Std. 0.002), mitte ([x,y,z], Std. 0) }
    // Rückgabe: [{ pos: Vector3, rot: Euler, winkel }]
    function faecher(n, o) {
      o = o || {};
      var ebene = o.ebene || "xy";
      var r = o.radius != null ? o.radius : 2.2;
      var schritt = o.schritt != null ? o.schritt : 0.11;
      var maxW = o.maxWinkel != null ? o.maxWinkel : 1.1;
      if (n > 1 && schritt * (n - 1) > maxW) schritt = maxW / (n - 1);
      var st = o.stapeln != null ? o.stapeln : 0.002;
      var m = vec(o.mitte);
      var aus = [];
      for (var i = 0; i < n; i++) {
        var w = (i - (n - 1) / 2) * schritt;
        var x = Math.sin(w) * r, fall = (1 - Math.cos(w)) * r;
        if (ebene === "xz") {
          aus.push({ pos: new THREE.Vector3(m.x + x, m.y + i * st, m.z + fall), rot: new THREE.Euler(-Math.PI / 2, 0, -w), winkel: w });
        } else {
          aus.push({ pos: new THREE.Vector3(m.x + x, m.y - fall, m.z + i * st), rot: new THREE.Euler(0, 0, -w), winkel: w });
        }
      }
      return aus;
    }

    // ---- Steuerung ------------------------------------------------------
    // stopp(obj, true) = sofort ans Ziel springen; stopp(obj) = stehen lassen.
    function stopp(obj, insZiel) {
      var a = proObjekt.get(obj);
      if (!a) return;
      if (insZiel) { a.schritt(1, 1); beende(a, true); } else beende(a, false);
    }
    function alleStopp(insZiel) {
      laufend.slice().forEach(function (a) { stopp(a.obj, insZiel); });
    }

    // ---- 3D → Bildschirm (Hellhound deckScreen) ------------------------
    // Bildschirmmitte eines Objekts in px (fürs Ziel/Start von htmlFlug).
    // o: { obenAuf (zusätzliche Höhe entlang der Hochachse, z. B. Stapelhöhe) }
    // null, wenn hinter der Kamera.
    var _v = new THREE.Vector3();
    function bildschirmPunkt(obj, camera, canvas, o) {
      if (!obj || !camera || !canvas) return null;
      obj.getWorldPosition(_v);
      if (o && o.obenAuf) _v.addScaledVector(OBEN, o.obenAuf);
      _v.project(camera);
      if (_v.z > 1) return null;
      var r = canvas.getBoundingClientRect();
      return { x: r.left + (_v.x + 1) / 2 * r.width, y: r.top + (1 - _v.y) / 2 * r.height };
    }

    return {
      tick: tick,
      bildschirmPunkt: bildschirmPunkt,
      htmlFlug: htmlFlug,
      flug: flug,
      austeilen: austeilen,
      austeilenReihe: austeilenReihe,
      umdrehen: umdrehen,
      einsammeln: einsammeln,
      mischen: mischen,
      faecher: faecher,
      stopp: stopp,
      alleStopp: alleStopp,
      aktiv: function (obj) { return obj ? proObjekt.has(obj) : laufend.length > 0; },
      get anzahl() { return laufend.length; },
      ease: EASE,
      standard: STANDARD
    };
  }

  // ---- HTML-Flug in die Hand (Hellhound flyIn) -------------------------
  // Eine Kopie von `el` fliegt von `von` ({x,y} in px, z. B. aus
  // bildschirmPunkt() oder getBoundingClientRect) auf den Platz von `el`;
  // `el` selbst ist so lange unsichtbar. Braucht kein three.js.
  // o: { verzoegerung (ms), dauer (ms, Std. 720), rot (Endwinkel, z. B. "6deg"),
  //      lift (Ende translateY, z. B. "-4px"), hoch (Bogenhöhe px, Std. 70),
  //      start (Rückruf beim Abflug, z. B. Geräusch), danach (Rückruf mit el),
  //      klasse (zusätzliche Klasse der fliegenden Kopie), ohneKlassen (Klassen,
  //      die die Kopie NICHT mitnehmen soll, z. B. ["sel"]) }
  // Rückgabe: Promise (true = gelandet). Funktioniert auch ohne Web Animations
  // API und bei „Bewegung reduzieren" (dann ohne Flug).
  function htmlFlug(el, von, o) {
    o = o || {};
    var verz = o.verzoegerung || 0;
    var reduziert = false;
    try { reduziert = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { /* egal */ }
    if (!el || !el.animate || !von || reduziert) {
      if (o.start) setTimeout(o.start, verz);
      if (o.danach) setTimeout(function () { o.danach(el); }, verz);
      return Promise.resolve(true);
    }
    var w = el.offsetWidth, h = el.offsetHeight, r = el.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var dx = von.x - cx, dy = von.y - cy;
    var rot = o.rot || el.style.getPropertyValue("--rot") || "0deg";
    var lift = o.lift || el.style.getPropertyValue("--lift") || "0px";
    var hoch = o.hoch != null ? o.hoch : 70;
    var fly = el.cloneNode(true);
    fly.removeAttribute("id");
    if (o.klasse) fly.classList.add(o.klasse);
    (o.ohneKlassen || []).forEach(function (k) { fly.classList.remove(k); });
    fly.style.cssText = "position:fixed;z-index:60;margin:0;pointer-events:none;transition:none;transform-origin:50% 50%;" +
      "--cw:" + w + "px;width:" + w + "px;height:" + h + "px;left:" + (cx - w / 2) + "px;top:" + (cy - h / 2) + "px";
    document.body.appendChild(fly);
    var vorher = el.style.visibility;
    el.style.visibility = "hidden";
    var anim = fly.animate([
      { transform: "translate(" + dx + "px," + dy + "px) scale(.28) rotate(-30deg)", opacity: .2 },
      { transform: "translate(" + dx * .45 + "px," + (dy * .45 - hoch) + "px) scale(1.12) rotate(-6deg)", opacity: 1, offset: .55 },
      { transform: "translateY(" + lift + ") rotate(" + rot + ")", opacity: 1 }
    ], { duration: o.dauer || 720, delay: verz, easing: "cubic-bezier(.25,.7,.3,1)", fill: "backwards" });
    if (o.start) setTimeout(o.start, verz);
    return new Promise(function (res) {
      anim.onfinish = anim.oncancel = function (ev) {
        fly.remove();
        el.style.visibility = vorher;
        if (o.danach) o.danach(el);
        res(!(ev && ev.type === "cancel"));
      };
    });
  }

  var api = { create: create, ease: EASE, htmlFlug: htmlFlug };
  if (typeof window !== "undefined") window.BFKartenAnim = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
