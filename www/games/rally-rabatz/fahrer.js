/* Rally Rabatz — Fahrer ins Kart setzen.
 *
 * Die Karts aus der Studio-Sammlung haben keinen Fahrer, die Charaktere stehen.
 * PKRFahrer.einsetzen() hängt einen Charakter an den Knochen „Karosserie“ eines
 * Karts, bringt ihn in Sitzhaltung (Gelenke Huefte/Oberschenkel/… wie in allen
 * Studio-Figuren), legt die Hände per IK ans Lenkrad und schneidet mit lokalen
 * Clipping-Ebenen alles weg, was sonst durch Blech stechen würde:
 *   - Beine: alles vor der Rückseite des Armaturenbretts (liegt unter der Haube)
 *     und unter dem Boden.
 *   - Rest: alles hinter der Sitzlehne UND unterhalb ihrer Oberkante (Schwänze,
 *     Rucksäcke, Umhänge).
 * Die Ebenen sind im Karosserie-Raum definiert; fahrer.update() rechnet sie je
 * Frame in Weltkoordinaten um (Renderer braucht localClippingEnabled = true).
 *
 * Klassisches Skript (kein Modul) — THREE wird übergeben.
 */
(function () {
  'use strict';

  var JOINTS = ['Huefte', 'Bauch', 'Brust', 'Hals', 'Kopf',
    'Oberarm_L', 'Unterarm_L', 'Hand_L', 'Oberarm_R', 'Unterarm_R', 'Hand_R',
    'Oberschenkel_L', 'Unterschenkel_L', 'Fuss_L', 'Oberschenkel_R', 'Unterschenkel_R', 'Fuss_R'];
  var ANHANG = /Schwanz|Schweif|Feder|Zacke/i;   // Anhängsel hinten am Becken
  var IS_JOINT = {}; JOINTS.forEach(function (n) { IS_JOINT[n] = 1; });
  var LEG = /^(Oberschenkel|Unterschenkel|Fuss)_/;

  // Nächstes Gelenk über einem Objekt (Besitzer eines Meshes).
  function ownerJoint(o) {
    for (var p = o; p; p = p.parent) if (IS_JOINT[p.name]) return p.name;
    return '';
  }

  // Achsparallele Box aller (gefilterten) Meshes unter obj im Raum von frame.
  function boxIn(THREE, obj, frame, filter) {
    var inv = new THREE.Matrix4().copy(frame.matrixWorld).invert();
    var b = new THREE.Box3(), tmp = new THREE.Box3(), m = new THREE.Matrix4();
    obj.traverse(function (o) {
      if (!o.isMesh || !o.geometry || (filter && !filter(o))) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      m.multiplyMatrices(inv, o.matrixWorld);
      tmp.copy(o.geometry.boundingBox).applyMatrix4(m);
      b.union(tmp);
    });
    return b;
  }
  function partBox(THREE, root, frame, name) {
    var o = root.getObjectByName(name);
    if (!o) return null;
    var b = boxIn(THREE, o, frame);
    return b.isEmpty() ? null : b;
  }

  // Zwei-Gelenk-CCD: dreht upper/lower so, dass eff (Weltposition) target erreicht.
  function ccd(THREE, chain, eff, target, iters) {
    var ep = new THREE.Vector3(), jp = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    var axis = new THREE.Vector3(), qw = new THREE.Quaternion(), wq = new THREE.Quaternion(), pq = new THREE.Quaternion();
    for (var it = 0; it < iters; it++) {
      for (var j = chain.length - 1; j >= 0; j--) {
        var joint = chain[j];
        eff.getWorldPosition(ep); joint.getWorldPosition(jp);
        a.subVectors(ep, jp); b.subVectors(target, jp);
        if (a.lengthSq() < 1e-10 || b.lengthSq() < 1e-10) continue;
        a.normalize(); b.normalize();
        var ang = Math.acos(Math.max(-1, Math.min(1, a.dot(b))));
        if (ang < 1e-4) continue;
        axis.crossVectors(a, b);
        if (axis.lengthSq() < 1e-12) continue;
        axis.normalize();
        qw.setFromAxisAngle(axis, ang * 0.8);
        joint.getWorldQuaternion(wq);
        joint.parent.getWorldQuaternion(pq);
        joint.quaternion.copy(pq.invert().multiply(qw).multiply(wq));
        joint.updateMatrixWorld(true);
      }
    }
    eff.getWorldPosition(ep);
    return ep.distanceTo(target);
  }

  function rotX(THREE, obj, ang) {
    if (!obj) return;
    obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang));
  }
  function rotZ(THREE, obj, ang) {
    if (!obj) return;
    obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang));
  }

  /**
   * kartRoot: gltf.scene des Karts, charRoot: gltf.scene des Charakters.
   * Beide ohne eigene Skalierung laden; das Kart darf danach (samt Fahrer) skaliert werden.
   * Rückgabe: { root, update(), pose(f), joints } oder null (Kart ohne Karosserie/Sitz).
   */
  function einsetzen(THREE, kartRoot, charRoot, opt) {
    opt = opt || {};
    var K = kartRoot.getObjectByName('Karosserie') || kartRoot;
    // Truck: Fahrer hängt am federnden Aufbau (Kabine), damit er beim Schaukeln mitgeht
    if (istTruck(kartRoot) && kartRoot.getObjectByName('Aufbau')) K = kartRoot.getObjectByName('Aufbau');
    kartRoot.updateMatrixWorld(true);
    if (istMotorrad(kartRoot)) return aufsitzen(THREE, kartRoot, charRoot, K, opt);

    // --- Kart vermessen (im Karosserie-Raum)
    var seat = partBox(THREE, kartRoot, K, 'Sitz');
    var back = partBox(THREE, kartRoot, K, 'Lehne');
    var dash = partBox(THREE, kartRoot, K, 'Armaturenbrett');
    var floor = partBox(THREE, kartRoot, K, 'Bodenplatte');
    var rim = partBox(THREE, kartRoot, K, 'Lenkradkranz') || partBox(THREE, kartRoot, K, 'Lenkrad');
    var body = boxIn(THREE, kartRoot, K, function (o) { return !/Rad|Reifen|Profil|Felge|Nabe|Rakete|Duese|Spoiler|Fluegel/i.test(o.name); });
    // Monstertruck: geschlossene Kabine ohne Sitz/Lenkrad → Sitz, Lehne, Armaturenbrett und
    // ein unsichtbares Lenkrad aus der Kabine ableiten, Scheiben durchsichtig machen.
    var cab = !seat && istTruck(kartRoot) ? partBox(THREE, kartRoot, K, 'Scheiben') : null;
    var cabH = 0;
    if (cab) {
      var V0 = THREE.Vector3, cl = cab.max.z - cab.min.z, cw = cab.max.x - cab.min.x;
      var cfl = partBox(THREE, kartRoot, K, 'Kabine'), roof = partBox(THREE, kartRoot, K, 'Dach');
      var fy = cfl ? cfl.max.y : cab.min.y, ry = roof ? roof.min.y : cab.max.y;
      cabH = ry - fy;
      seat = new THREE.Box3(new V0(-cw * 0.24, fy, cab.min.z + cl * 0.06), new V0(cw * 0.24, fy + cabH * 0.08, cab.min.z + cl * 0.5));
      back = new THREE.Box3(new V0(-cw * 0.24, fy, cab.min.z), new V0(cw * 0.24, fy + cabH * 0.7, cab.min.z + cl * 0.06));
      var ws = partBox(THREE, kartRoot, K, 'Windschutzscheibe');
      dash = new THREE.Box3(new V0(-cw * 0.4, fy, (ws ? ws.min.z : cab.max.z) - 0.01), new V0(cw * 0.4, fy + cabH * 0.3, ws ? ws.max.z : cab.max.z));
      var rz = cab.max.z - cl * 0.22, rr = Math.min(cw * 0.12, cabH * 0.2), ryc = fy + cabH * 0.42;
      rim = new THREE.Box3(new V0(-rr, ryc - rr, rz - 0.01), new V0(rr, ryc + rr, rz + 0.01));
      floor = new THREE.Box3(new V0(-cw / 2, fy - 0.01, cab.min.z), new V0(cw / 2, fy, cab.max.z));
      ['Scheiben', 'Windschutzscheibe', 'Heckfenster'].forEach(function (n) {
        var g = kartRoot.getObjectByName(n);
        if (g) g.traverse(function (o) {
          if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
          o.material = o.material.clone();
          o.material.transparent = true; o.material.opacity = 0.32; o.material.depthWrite = false;
          o.renderOrder = 2;
        });
      });
    }
    if (!seat) {   // Notlösung: Mitte, auf halber Höhe
      seat = new THREE.Box3(new THREE.Vector3(-0.12, body.min.y, -0.4), new THREE.Vector3(0.12, (body.min.y + body.max.y) / 2, -0.15));
    }
    if (!back) back = new THREE.Box3(new THREE.Vector3(seat.min.x, seat.max.y, seat.min.z - 0.1), new THREE.Vector3(seat.max.x, seat.max.y + 0.3, seat.min.z));
    var floorTop = floor ? floor.max.y : body.min.y;
    var seatCx = (seat.min.x + seat.max.x) / 2;

    // --- Charakter einhängen, Ruhelage merken
    var joints = {};
    JOINTS.forEach(function (n) { joints[n] = charRoot.getObjectByName(n) || null; });
    if (!joints.Huefte) return null;
    var rest = {};
    JOINTS.forEach(function (n) { if (joints[n]) rest[n] = joints[n].quaternion.clone(); });
    charRoot.position.set(0, 0, 0);
    charRoot.quaternion.identity();
    K.add(charRoot);

    // Größe: Hüftbreite (Oberschenkel-Abstand) passend zur Sitzbreite, Sitzhöhe
    // (Hüfte → Scheitel) passend zur Kart-Länge. Nie größer als im Studio.
    charRoot.scale.setScalar(1);
    charRoot.updateMatrixWorld(true);
    var cb = boxIn(THREE, charRoot, K);
    var hipW = boxIn(THREE, charRoot, K, function (o) { return /^Oberschenkel_/.test(ownerJoint(o)); });
    var hipY = joints.Huefte.getWorldPosition(new THREE.Vector3()); K.worldToLocal(hipY);
    var sitH = cb.max.y - hipY.y;
    var kartLen = body.max.z - body.min.z;
    var shoulder = boxIn(THREE, charRoot, K, function (o) { var j = ownerJoint(o); return j === 'Brust' || j === 'Bauch' || /^Oberarm_/.test(j); });
    var sc = Math.min(1,
      ((seat.max.x - seat.min.x) * 1.9) / Math.max(0.01, hipW.max.x - hipW.min.x),
      (cab ? cabH * 1.02 : kartLen * 0.52) / Math.max(0.01, sitH),
      ((body.max.x - body.min.x) * 1.05) / Math.max(0.01, shoulder.max.x - shoulder.min.x));
    if (opt.scale) sc *= opt.scale;
    charRoot.scale.setScalar(sc);

    // --- Sitzhaltung
    function seatedPose() {
      JOINTS.forEach(function (n) { if (joints[n]) joints[n].quaternion.copy(rest[n]); });
      rotX(THREE, joints.Huefte, -0.10);                 // leicht zurückgelehnt
      rotX(THREE, joints.Bauch, 0.04);
      rotX(THREE, joints.Kopf, 0.08);                    // Blick nach vorn
      ['L', 'R'].forEach(function (s) {
        rotX(THREE, joints['Oberschenkel_' + s], -1.42); // Oberschenkel nach vorn
        rotX(THREE, joints['Unterschenkel_' + s], 0.30); // Beine fast gestreckt unters Armaturenbrett
        rotX(THREE, joints['Fuss_' + s], -0.25);
        rotX(THREE, joints['Oberarm_' + s], -0.95);      // Arme nach vorn (Start für IK)
        rotZ(THREE, joints['Oberarm_' + s], s === 'L' ? 0.25 : -0.25);
        rotX(THREE, joints['Unterarm_' + s], -0.55);
      });
    }
    seatedPose();
    charRoot.updateMatrixWorld(true);

    // --- Platz nehmen: Oberschenkel-Unterseite auf die Sitzfläche, Becken an die Lehne
    var thigh = boxIn(THREE, charRoot, K, function (o) { return /^Oberschenkel_/.test(ownerJoint(o)); });
    // Schwänze/Schwanzfedern zählen nicht: sie ragen weit nach hinten (werden hinter der Lehne
    // abgeschnitten) und würden den Fahrer sonst so weit nach vorn schieben, dass das Lenkrad im Bauch steckt.
    var pelvis = boxIn(THREE, charRoot, K, function (o) { var j = ownerJoint(o); return (j === 'Huefte' || j === 'Bauch') && !ANHANG.test(o.name); });
    if (pelvis.isEmpty()) pelvis = thigh;
    var sink = 0.015;
    var dy = seat.max.y - sink - thigh.min.y;
    var dz = (back.max.z + 0.01) - pelvis.min.z;
    charRoot.position.set(seatCx, dy / 1, dz);
    charRoot.updateMatrixWorld(true);

    // --- Hände ans Lenkrad (IK, je Seite). Reicht der Arm nicht, beugt sich der
    // Fahrer in Schritten nach vorn (Oberkörper), der Kopf bleibt geradeaus.
    var V = THREE.Vector3, ikErr = [];
    if (rim) {
      var wc = new V((rim.min.x + rim.max.x) / 2, (rim.min.y + rim.max.y) / 2, (rim.min.z + rim.max.z) / 2);
      var r = Math.max(0.03, (rim.max.x - rim.min.x) / 2);
      // Punkte des Lenkradkranzes (Karosserie-Raum); Truck-Ersatzlenkrad hat keine → feste Griffe
      var rimPts = [];
      var readRim = function () {
        rimPts = [];
        var ro = !cab && (kartRoot.getObjectByName('Lenkradkranz') || kartRoot.getObjectByName('Lenkrad'));
        if (!ro) return;
        kartRoot.updateMatrixWorld(true);
        var inv = new THREE.Matrix4().copy(K.matrixWorld).invert(), mm = new THREE.Matrix4();
        ro.traverse(function (o) {
          if (!o.isMesh) return;
          var pos = o.geometry.attributes.position;
          mm.multiplyMatrices(inv, o.matrixWorld);
          var stp = Math.max(1, Math.floor(pos.count / 200));
          for (var i = 0; i < pos.count; i += stp) rimPts.push(new V().fromBufferAttribute(pos, i).applyMatrix4(mm));
        });
      };
      readRim();
      var armStart = {};
      ['Oberarm_L', 'Unterarm_L', 'Hand_L', 'Oberarm_R', 'Unterarm_R', 'Hand_R'].forEach(function (n) { if (joints[n]) armStart[n] = joints[n].quaternion.clone(); });
      var solveArms = function () {
        for (var n in armStart) joints[n].quaternion.copy(armStart[n]);
        charRoot.updateMatrixWorld(true);
        ikErr = [];
        ['L', 'R'].forEach(function (s) {
          var up = joints['Oberarm_' + s], lo = joints['Unterarm_' + s], hd = joints['Hand_' + s];
          if (!up || !lo || !hd) return;
          // Charakter-Links (+x) greift die +x-Seite des Lenkrads
          var side = s === 'L' ? 1 : -1;
          var sh = up.getWorldPosition(new V()); K.worldToLocal(sh);
          // Griff = Stelle auf dem Kranz (eigene Seite, äußeres Drittel), die der Schulter am nächsten ist
          var grip = null, gd = 1e9;
          for (var gi = 0; gi < rimPts.length; gi++) {
            var q = rimPts[gi];
            if (side * (q.x - wc.x) < r * 0.6) continue;
            var dq = q.distanceToSquared(sh);
            if (dq < gd) { gd = dq; grip = q; }
          }
          grip = grip ? grip.clone() : new V(wc.x + side * r * 0.82, wc.y + r * 0.15, wc.z);
          // Handgelenk etwas vor dem Griffpunkt (Hand hängt davor)
          var hand = boxIn(THREE, hd, hd);
          var hlen = hand.isEmpty() ? 0.06 : Math.max(0.03, hand.getCenter(new V()).length() * sc);
          var dir = grip.clone().sub(sh); dir.normalize();
          var wrist = grip.clone().addScaledVector(dir, -hlen * 0.9);
          K.localToWorld(wrist);
          // Fehler im Karosserie-Raum (Weltabstand / Kart-Skalierung)
          var ws = K.getWorldScale(new V()).x || 1;
          ikErr.push(ccd(THREE, [up, lo], hd, wrist, 14) / ws);
        });
        return Math.max.apply(null, ikErr.concat([0]));
      };
      // Vorderste Stelle von Rumpf und Kopf im Bereich des Lenkrads (Ecken der Lenkrad-Box in
      // x/y, etwas Luft nach oben) — darf nicht vor die Lenkrad-Rückseite kommen.
      var tv = new V(), tm = new THREE.Matrix4(), kInv = new THREE.Matrix4();
      var torsoFront = function () {
        charRoot.updateMatrixWorld(true);
        kInv.copy(K.matrixWorld).invert();
        var f = -1e9;
        charRoot.traverse(function (o) {
          if (!o.isMesh || !/^(Brust|Bauch|Hals|Kopf)$/.test(ownerJoint(o))) return;
          var pos = o.geometry.attributes.position;
          tm.multiplyMatrices(kInv, o.matrixWorld);
          for (var i = 0; i < pos.count; i++) {
            tv.fromBufferAttribute(pos, i).applyMatrix4(tm);
            if (tv.z > f && tv.x > rim.min.x && tv.x < rim.max.x && tv.y > rim.min.y - 0.02 && tv.y < rim.max.y + 0.02) f = tv.z;
          }
        });
        return f;
      };
      var LUFT = 0;
      var lean = 0, err = solveArms();
      var leanTo = function (max) {
        var front0 = torsoFront();
        for (var step = 0; step < 12 && err > 0.025 && lean < max - 1e-6; step++) {
          var d = Math.min(0.05, max - lean);
          rotX(THREE, joints.Bauch, d);
          rotX(THREE, joints.Hals, -d * 0.7);
          var tf = torsoFront();
          if (tf > rim.min.z - LUFT && tf > front0 + 0.002) {   // Brust/Kopf käme (tiefer) ins Lenkrad → nicht weiter
            rotX(THREE, joints.Hals, d * 0.7);
            rotX(THREE, joints.Bauch, -d);
            break;
          }
          lean += d;
          err = solveArms();
        }
        err = solveArms();
      };
      // 1. etwas vorbeugen
      leanTo(0.3);
      // 2. Lenksäule samt Lenker/Lenkrad zum Fahrer rücken (offene Quads ohne Armaturenbrett bis 0,25,
      //    sonst nur wenig, damit das Lenkrad nicht sichtbar vom Armaturenbrett abreißt) — nur solange
      //    es hilft und der Kranz nicht in Rumpf/Kopf kommt.
      var colNode = !cab && (kartRoot.getObjectByName('Lenksaeule') || kartRoot.getObjectByName('Lenkrad')), pull = 0;
      if (colNode && colNode.parent) {
        var MAX_PULL = dash ? 0.08 : 0.25, tfP = torsoFront();
        var stepK = function (dz) {   // dz im Karosserie-Raum → Eltern-Raum der Säule
          var a = new V(0, 0, 0), b = new V(0, 0, dz);
          K.localToWorld(a); K.localToWorld(b); colNode.parent.worldToLocal(a); colNode.parent.worldToLocal(b);
          colNode.position.add(b.sub(a));
          kartRoot.updateMatrixWorld(true);
        };
        while (err > 0.025 && pull < MAX_PULL - 1e-6) {
          var pd = Math.min(0.02, MAX_PULL - pull), pErr = err, pRim = rim;
          stepK(-pd);
          var pr = partBox(THREE, kartRoot, K, 'Lenkradkranz') || partBox(THREE, kartRoot, K, 'Lenkrad');
          var pBad = !pr || (tfP > pr.min.z - LUFT);
          if (!pBad) {
            rim = pr; wc.set((rim.min.x + rim.max.x) / 2, (rim.min.y + rim.max.y) / 2, (rim.min.z + rim.max.z) / 2);
            r = Math.max(0.03, (rim.max.x - rim.min.x) / 2);
            readRim(); err = solveArms();
            pBad = err > pErr - 0.002;
          }
          if (pBad) {
            stepK(pd); rim = pRim;
            wc.set((rim.min.x + rim.max.x) / 2, (rim.min.y + rim.max.y) / 2, (rim.min.z + rim.max.z) / 2);
            r = Math.max(0.03, (rim.max.x - rim.min.x) / 2);
            readRim(); err = solveArms();
            break;
          }
          pull += pd;
        }
      }
      // 3. reicht es nicht: Sitz samt Lehne/Kopfstütze und Fahrer nach vorn rücken
      //    (höchstens 0,18 und nur, solange die Brust hinter dem Lenkrad bleibt)
      var seatParts = ['Sitz', 'Lehne', 'Kopfstuetze'].map(function (n) { return kartRoot.getObjectByName(n); })
        .filter(function (o) { return o && o.parent === K; });
      var shift = 0, MAX_SHIFT = 0.18;
      while (err > 0.025 && shift < MAX_SHIFT - 1e-6) {
        var st = Math.min(0.03, MAX_SHIFT - shift);
        if (torsoFront() + st > rim.min.z - LUFT) break;
        seatParts.forEach(function (o) { o.position.z += st; });
        charRoot.position.z += st;
        shift += st;
        err = solveArms();
      }
      if (shift) {
        kartRoot.updateMatrixWorld(true);
        back.min.z += shift; back.max.z += shift;
        seat.min.z += shift; seat.max.z += shift;
      }
      // 4. notfalls noch weiter vorbeugen
      leanTo(0.5);
      // 5. reicht es immer noch nicht: Lenkrad vergrößern (bis 1,8×, um seinen Ankerpunkt) —
      //    die Griffe rücken zu den Schultern und der Kranz zum Fahrer, aber nie in Brust/Kopf.
      var wheel = !cab && kartRoot.getObjectByName('Lenkrad'), grow = 1, MAX_GROW = 1.8;
      if (wheel && wheel.parent) {
        var tf0 = torsoFront(), wPar = wheel.parent;
        var rimC = function (b) { return new V((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2); };
        var rimNow = function () { kartRoot.updateMatrixWorld(true); return partBox(THREE, kartRoot, K, 'Lenkradkranz') || partBox(THREE, kartRoot, K, 'Lenkrad'); };
        while (err > 0.025 && grow < MAX_GROW - 1e-6) {
          var ng = Math.min(MAX_GROW, grow + 0.1);
          var oldPos = wheel.position.clone(), oldScale = wheel.scale.clone(), oldRim = rim, oldErr = err;
          var c0 = rimC(rim);
          wheel.scale.multiplyScalar(ng / grow);
          var nr = rimNow();
          if (nr) {   // um die Kranzmitte wachsen, nicht um den Ankerpunkt
            var a = c0.clone(), b = rimC(nr);
            K.localToWorld(a); K.localToWorld(b); wPar.worldToLocal(a); wPar.worldToLocal(b);
            wheel.position.add(a.sub(b));
            nr = rimNow();
          }
          var bad = !nr || (tf0 > nr.min.z - LUFT && nr.min.z < rim.min.z);   // Kranz käme in den Körper
          if (!bad) {
            rim = nr;
            wc.copy(rimC(rim));
            r = Math.max(0.03, (rim.max.x - rim.min.x) / 2);
            readRim();
            err = solveArms();
            bad = err > oldErr - 0.002;   // hilft nicht (mehr)
          }
          if (bad) {
            wheel.position.copy(oldPos); wheel.scale.copy(oldScale); kartRoot.updateMatrixWorld(true);
            rim = oldRim; wc.copy(rimC(rim)); r = Math.max(0.03, (rim.max.x - rim.min.x) / 2);
            readRim();
            err = solveArms();
            break;
          }
          grow = ng;
        }
      }
      ikErr = ikErr.map(function (e) { return +e.toFixed(3); });
      ikErr.push('lean ' + lean.toFixed(2), 'vor ' + shift.toFixed(2), 'rad ' + grow.toFixed(1), 'zurueck ' + pull.toFixed(2));
    }
    charRoot.updateMatrixWorld(true);

    // Gelenk-Endstellung merken (für Einsteige-Animation)
    var sitQ = {};
    JOINTS.forEach(function (n) { if (joints[n]) sitQ[n] = joints[n].quaternion.clone(); });
    var sitPos = charRoot.position.clone();

    // --- Clipping-Ebenen (Karosserie-Raum)
    var P = THREE.Plane;
    var frontZ = dash ? dash.min.z : (rim ? rim.max.z : seat.max.z + 0.25);
    var legLocal = [
      new P(new V(0, 0, -1), frontZ),        // behält z <= Armaturenbrett-Rückseite
      new P(new V(0, 1, 0), -floorTop)       // behält y >= Boden
    ];
    var backLocal = [
      new P(new V(0, 0, 1), -back.min.z),    // weg, wenn hinter der Lehne …
      new P(new V(0, 1, 0), -back.max.y)     // … UND unter ihrer Oberkante
    ];
    // Becken (inkl. Schwanz): nichts unter der Sitzfläche und nichts hinter der Lehne.
    var hipLocal = [
      new P(new V(0, 1, 0), -(seat.max.y - 0.01)),
      new P(new V(0, 0, 1), -back.min.z)
    ];
    var standPos = new V(body.max.x + 0.4 * sc + (hipW.max.x - hipW.min.x) * sc * 0.6, 0, sitPos.z);
    var groundY = cab ? boxIn(THREE, kartRoot, K).min.y : kartRoot.getObjectByName('Karosserie') ? -K.position.y : body.min.y;
    return rig(THREE, {
      charRoot: charRoot, K: K, joints: joints, rest: rest, sitQ: sitQ, sitPos: sitPos, standPos: standPos,
      groundY: groundY, sc: sc, ikErr: ikErr,
      regions: { b: [legLocal, false], h: [hipLocal, false], k: [backLocal, true] }
    });
  }

  // Monstertruck = geschlossene Kabine (Studio-Gerüst: Kabine, Scheiben, Dach, Aufbau).
  function istTruck(root) {
    return !!root.getObjectByName('Kabine') && !!root.getObjectByName('Scheiben') && !root.getObjectByName('Sitz');
  }
  // Motorrad = Lenker ohne Lenkrad (Studio-Gerüst: Lenkkopf › Lenker › Rad_V, Griff_L/R).
  function istMotorrad(root) {
    return !!root.getObjectByName('Lenker') && !root.getObjectByName('Lenkrad') && !root.getObjectByName('Lenkradkranz');
  }

  /**
   * Fahrer rittlings aufs Motorrad: Becken auf den hinteren Teil des Sattels,
   * Beine gespreizt um den Tank, Füße per IK auf die Fußrasten (Roller: aufs
   * Trittbrett), Oberkörper vorgebeugt, Hände per IK an die Lenkergriffe.
   * Clipping nur gegen den Boden (es gibt kein Blech, durch das man sticht).
   */
  function aufsitzen(THREE, bikeRoot, charRoot, K, opt) {
    var V = THREE.Vector3;
    var body = boxIn(THREE, bikeRoot, K, function (o) { return !/Rad|Reifen|Profil|Felge|Nabe|Beiwagen|Spiegel/i.test(o.name); });
    var seat = partBox(THREE, bikeRoot, K, 'Sitz') || partBox(THREE, bikeRoot, K, 'Sitzbank') ||
      new THREE.Box3(new V(-0.12, body.max.y * 0.6, body.min.z + 0.3), new V(0.12, body.max.y * 0.65, body.min.z + 0.8));
    var gA = partBox(THREE, bikeRoot, K, 'Griff_L'), gB = partBox(THREE, bikeRoot, K, 'Griff_R');
    var fA = partBox(THREE, bikeRoot, K, 'Fussraste_L'), fB = partBox(THREE, bikeRoot, K, 'Fussraste_R');
    var board = partBox(THREE, bikeRoot, K, 'Trittbrett');
    var groundY = bikeRoot.getObjectByName('Karosserie') ? -K.position.y : body.min.y;
    var seatCx = (seat.min.x + seat.max.x) / 2, seatLen = seat.max.z - seat.min.z;
    var ctr = function (b) { return b.getCenter(new V()); };
    // Griffe/Rasten nach Seite ordnen: Charakter-Links = +x
    var grips = gA && gB ? (ctr(gA).x >= ctr(gB).x ? [ctr(gA), ctr(gB)] : [ctr(gB), ctr(gA)]) : null;
    var feet;
    if (fA && fB) feet = ctr(fA).x >= ctr(fB).x ? [ctr(fA), ctr(fB)] : [ctr(fB), ctr(fA)];
    else if (board) { var bc = ctr(board), bw = (board.max.x - board.min.x) * 0.28; feet = [new V(bc.x + bw, board.max.y + 0.02, bc.z), new V(bc.x - bw, board.max.y + 0.02, bc.z)]; }
    else feet = [new V(seatCx + 0.16, groundY + 0.25, seat.max.z), new V(seatCx - 0.16, groundY + 0.25, seat.max.z)];

    var joints = {};
    JOINTS.forEach(function (n) { joints[n] = charRoot.getObjectByName(n) || null; });
    if (!joints.Huefte) return null;
    var rest = {};
    JOINTS.forEach(function (n) { if (joints[n]) rest[n] = joints[n].quaternion.clone(); });
    charRoot.position.set(0, 0, 0);
    charRoot.quaternion.identity();
    charRoot.scale.setScalar(1);
    K.add(charRoot);
    charRoot.updateMatrixWorld(true);

    // Größe: Sitzhöhe (Hüfte → Scheitel) passend zur Motorradlänge, nie größer als im Studio.
    var cb = boxIn(THREE, charRoot, K);
    var hip0 = joints.Huefte.getWorldPosition(new V()); K.worldToLocal(hip0);
    var hipW = boxIn(THREE, charRoot, K, function (o) { return /^Oberschenkel_/.test(ownerJoint(o)); });
    var sitH = cb.max.y - hip0.y, bikeLen = body.max.z - body.min.z;
    var sc = Math.min(1, (bikeLen * 0.50) / Math.max(0.01, sitH));
    if (opt.scale) sc *= opt.scale;
    charRoot.scale.setScalar(sc);

    // Grundhaltung: rittlings, vorgebeugt
    JOINTS.forEach(function (n) { if (joints[n]) joints[n].quaternion.copy(rest[n]); });
    rotX(THREE, joints.Bauch, 0.30);
    rotX(THREE, joints.Hals, -0.22);
    rotX(THREE, joints.Kopf, -0.06);
    ['L', 'R'].forEach(function (s) {
      var side = s === 'L' ? 1 : -1;
      rotX(THREE, joints['Oberschenkel_' + s], -1.05);
      rotZ(THREE, joints['Oberschenkel_' + s], side * 0.30);
      rotX(THREE, joints['Unterschenkel_' + s], 1.25);
      rotX(THREE, joints['Fuss_' + s], -0.2);
      rotX(THREE, joints['Oberarm_' + s], -0.9);
      rotZ(THREE, joints['Oberarm_' + s], side * 0.3);
      rotX(THREE, joints['Unterarm_' + s], -0.5);
    });
    charRoot.updateMatrixWorld(true);

    // Platz nehmen: Oberschenkel-Unterseite auf den Sattel, Becken auf dessen hinteren Teil
    // Höhe über die Hüftgelenke (Oberschenkel-Ursprung) + Oberschenkel-Dicke — Roben,
    // Schwänze oder Umhänge am Becken würden eine Mesh-Box nach unten verfälschen.
    var sock = new V(), nS = 0;
    ['Oberschenkel_L', 'Oberschenkel_R'].forEach(function (n) {
      if (!joints[n]) return; var w = joints[n].getWorldPosition(new V()); K.worldToLocal(w); sock.add(w); nS++;
    });
    var hip = joints.Huefte.getWorldPosition(new V()); K.worldToLocal(hip);
    if (nS) sock.multiplyScalar(1 / nS); else sock.copy(hip);
    var thickR = Math.max(0.02, (hipW.max.x - hipW.min.x) * sc * 0.2);
    var place = function (zFrac) {
      charRoot.position.set(charRoot.position.x + seatCx - hip.x,
        charRoot.position.y + seat.max.y + thickR - sock.y,
        charRoot.position.z + (seat.min.z + seatLen * zFrac) - hip.z);
      charRoot.updateMatrixWorld(true);
    };
    place(seatLen > 0.5 ? 0.30 : 0.42);

    // Füße auf die Rasten
    var ikErr = [];
    ['L', 'R'].forEach(function (s, i) {
      var up = joints['Oberschenkel_' + s], lo = joints['Unterschenkel_' + s], ft = joints['Fuss_' + s];
      if (!up || !lo || !ft) return;
      var tgt = feet[i].clone(); tgt.y += 0.03; K.localToWorld(tgt);
      ccd(THREE, [up, lo], ft, tgt, 12);
    });

    // Hände an die Griffe; reicht es nicht, weiter vorbeugen und auf dem Sattel nach vorn rutschen.
    var ws = K.getWorldScale(new V()).x || 1;
    var armStart = {};
    ['Oberarm_L', 'Unterarm_L', 'Hand_L', 'Oberarm_R', 'Unterarm_R', 'Hand_R'].forEach(function (n) { if (joints[n]) armStart[n] = joints[n].quaternion.clone(); });
    var solveArms = function () {
      for (var n in armStart) joints[n].quaternion.copy(armStart[n]);
      charRoot.updateMatrixWorld(true);
      ikErr = [];
      if (!grips) return 0;
      ['L', 'R'].forEach(function (s, i) {
        var up = joints['Oberarm_' + s], lo = joints['Unterarm_' + s], hd = joints['Hand_' + s];
        if (!up || !lo || !hd) return;
        var grip = grips[i].clone();
        var hand = boxIn(THREE, hd, hd);
        var hlen = hand.isEmpty() ? 0.05 : Math.max(0.02, hand.getCenter(new V()).length() * sc);
        var sh = up.getWorldPosition(new V()); K.worldToLocal(sh);
        var dir = grip.clone().sub(sh).normalize();
        var wrist = grip.clone().addScaledVector(dir, -hlen * 0.9);
        K.localToWorld(wrist);
        ikErr.push(ccd(THREE, [up, lo], hd, wrist, 14) / ws);
      });
      return Math.max.apply(null, ikErr.concat([0]));
    };
    var err = solveArms(), lean = 0, slide = 0, sitLimit = charRoot.position.z + Math.max(0.05, seat.max.z - (hip.z + (seat.min.z + seatLen * 0.3 - hip.z)) - 0.05);
    for (var step = 0; step < 7 && err > 0.025; step++) {
      rotX(THREE, joints.Bauch, 0.08); rotX(THREE, joints.Hals, -0.06); lean += 0.08;
      err = solveArms();
    }
    while (err > 0.025 && slide < 0.4 && grips && charRoot.position.z + 0.03 < sitLimit) {
      charRoot.position.z += 0.03; slide += 0.03;
      charRoot.updateMatrixWorld(true);
      err = solveArms();
    }
    ikErr = ikErr.map(function (e) { return +e.toFixed(3); });
    ikErr.push('lean ' + lean.toFixed(2), 'vor ' + slide.toFixed(2));
    charRoot.updateMatrixWorld(true);

    var sitQ = {};
    JOINTS.forEach(function (n) { if (joints[n]) sitQ[n] = joints[n].quaternion.clone(); });
    var sitPos = charRoot.position.clone();
    var standPos = new V(body.max.x + 0.35 * sc + (hipW.max.x - hipW.min.x) * sc * 0.6, groundY, sitPos.z);
    var P = THREE.Plane, floor = function () { return [new P(new V(0, 1, 0), -(groundY + 0.01))]; };
    return rig(THREE, {
      charRoot: charRoot, K: K, joints: joints, rest: rest, sitQ: sitQ, sitPos: sitPos, standPos: standPos,
      groundY: groundY, sc: sc, ikErr: ikErr, bike: true,
      regions: { b: [floor(), false], h: [floor(), false], k: [floor(), false] }
    });
  }

  // Gemeinsamer Teil für Kart und Motorrad: Materialien je Region (Beine/Becken/Rest)
  // mit Clipping-Ebenen, Einsteigen (pose), Jubeln (cheer), update() je Frame.
  function rig(THREE, o) {
    var V = THREE.Vector3, charRoot = o.charRoot, K = o.K, joints = o.joints, rest = o.rest, sitQ = o.sitQ;
    var sitPos = o.sitPos, standPos = o.standPos, groundY = o.groundY, sc = o.sc;
    var REG = {};
    for (var rn in o.regions) {
      var loc = o.regions[rn][0];
      REG[rn] = [loc, loc.map(function (p) { return p.clone(); }), o.regions[rn][1]];
    }
    var matCache = new Map();
    charRoot.traverse(function (ob) {
      if (!ob.isMesh || !ob.material) return;
      var oj = ownerJoint(ob);
      var reg = LEG.test(oj) ? 'b' : (oj === 'Huefte' ? 'h' : 'k');
      var conv = function (m) {
        var key = m.uuid + ':' + reg;
        var c = matCache.get(key);
        if (!c) {
          c = m.clone();
          c.userData.pkrReg = reg;
          c.clippingPlanes = REG[reg][1];
          c.clipIntersection = REG[reg][2];
          if ('metalness' in c) c.metalness = Math.min(c.metalness, 0.25);
          matCache.set(key, c);
        }
        return c;
      };
      ob.material = Array.isArray(ob.material) ? ob.material.map(conv) : conv(ob.material);
      ob.castShadow = ob.receiveShadow = false;
    });

    var clipOn = true;
    function update() {
      K.updateWorldMatrix(true, false);
      var mw = K.matrixWorld;
      for (var r in REG) for (var i = 0; i < REG[r][0].length; i++) REG[r][1][i].copy(REG[r][0][i]).applyMatrix4(mw);
    }
    // Einsteigen: f = 0 steht neben dem Fahrzeug, f = 1 sitzt. Hüpft in einem Bogen hinein.
    var tmpQ = new THREE.Quaternion();
    function pose(f) {
      f = Math.max(0, Math.min(1, f));
      var e = f * f * (3 - 2 * f);
      JOINTS.forEach(function (n) { if (joints[n]) joints[n].quaternion.copy(rest[n]).slerp(sitQ[n], e); });
      var x = standPos.x + (sitPos.x - standPos.x) * e;
      var z = standPos.z + (sitPos.z - standPos.z) * e;
      var y = groundY + (sitPos.y - groundY) * e + Math.sin(Math.PI * Math.min(1, f * 1.1)) * 0.55 * sc;
      charRoot.position.set(x, y, z);
      // Erst im Fahrzeug (letztes Drittel) wird abgeschnitten, vorher ist er ganz zu sehen.
      var on = f > 0.7;
      if (on !== clipOn) {
        clipOn = on;
        matCache.forEach(function (m) { m.clippingPlanes = on ? REG[m.userData.pkrReg][1] : []; m.needsUpdate = true; });
      }
    }
    // Jubeln: Arme hoch (f 0…1), sonst Hände am Lenkrad.
    var cheerQ = null;
    function cheer(f, t) {
      if (!cheerQ) {
        cheerQ = {};
        ['L', 'R'].forEach(function (s) {
          var up = joints['Oberarm_' + s], lo = joints['Unterarm_' + s];
          if (!up || !lo) return;
          var q = rest['Oberarm_' + s].clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), (s === 'L' ? 1 : -1) * 2.7));
          cheerQ['Oberarm_' + s] = q;
          cheerQ['Unterarm_' + s] = rest['Unterarm_' + s].clone();
        });
      }
      f = Math.max(0, Math.min(1, f));
      for (var n in cheerQ) {
        tmpQ.copy(sitQ[n]).slerp(cheerQ[n], f);
        if (n.indexOf('Oberarm') === 0 && t != null) tmpQ.multiply(new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), Math.sin(t * 9 + (n.slice(-1) === 'L' ? 0 : 1.6)) * 0.25 * f));
        joints[n].quaternion.copy(tmpQ);
      }
    }
    // In die Kurve lehnen (a in rad, + = nach rechts): Oberkörper und Kopf kippen um die
    // Blickachse. Setzt die Gelenke absolut aus der Sitzhaltung → jeden Frame aufrufbar.
    // Nur im Sitzen sinnvoll (nach pose(1)); die Hände folgen dem Oberkörper ein Stück.
    var leanQ = new THREE.Quaternion(), zAx = new V(0, 0, 1), leanNow = null;
    function lehnen(a) {
      a = Math.max(-0.35, Math.min(0.35, a || 0));
      if (leanNow !== null && Math.abs(a - leanNow) < 0.002) return;
      leanNow = a;
      [['Bauch', 0.6], ['Hals', 0.25], ['Kopf', 0.35]].forEach(function (jw) {
        var j = joints[jw[0]]; if (!j || !sitQ[jw[0]]) return;
        j.quaternion.copy(sitQ[jw[0]]).multiply(leanQ.setFromAxisAngle(zAx, a * jw[1]));
      });
    }
    function poseL(f) { leanNow = null; pose(f); }
    update();
    return { root: charRoot, kart: K, update: update, pose: poseL, cheer: cheer, lehnen: lehnen, joints: joints, scale: sc, ikErr: o.ikErr, bike: !!o.bike };
  }

  /**
   * Lobby-Vorschau: kleiner eigener Renderer auf canvas. zeige(charakter, kart)
   * lädt beide Modelle (zwischengespeichert, je Anzeige geklont), setzt den Fahrer
   * ein und lässt ihn ins Kart hüpfen; danach dreht sich das Gespann langsam.
   */
  function vorschau(THREE, Loader, canvas) {
    var R = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    R.localClippingEnabled = true;
    var scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 2.0));
    var sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(2, 4, 3); scene.add(sun);
    var shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 40),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.scale.set(1.25, 0.9, 1); scene.add(shadow);
    var cam = new THREE.PerspectiveCamera(28, 2, 0.05, 50);
    var loader = new Loader(), cache = {};
    function load(n) {
      if (!n) return Promise.resolve(null);
      if (!cache[n]) cache[n] = new Promise(function (ok) {
        loader.load('../../modelle/' + n + '.glb', ok, undefined, function () { ok(null); });
      });
      return cache[n];
    }
    var cur = null, token = 0, raf = 0, t0 = 0, key = '';
    function zeige(ch, kart) {
      if (ch + '|' + kart === key) { start(); return; }
      key = ch + '|' + kart;
      var my = ++token;
      Promise.all([load(kart), load(ch)]).then(function (res) {
        if (my !== token || !res[0]) return;
        var k = res[0].scene.clone(true);
        k.traverse(function (o) {
          if (o.isMesh && o.material && !Array.isArray(o.material) && 'metalness' in o.material) {
            o.material = o.material.clone(); o.material.metalness = Math.min(o.material.metalness, 0.25);
          }
        });
        var box = new THREE.Box3().setFromObject(k), size = new THREE.Vector3(), c = new THREE.Vector3();
        box.getSize(size); box.getCenter(c);
        var s = 2 / Math.max(0.001, size.z);
        k.scale.setScalar(s);
        k.position.set(-c.x * s, -box.min.y * s, -c.z * s);
        var wrap = new THREE.Group(); wrap.add(k);
        var f = null;
        if (res[1]) {
          try { f = einsetzen(THREE, k, res[1].scene.clone(true)); } catch (err) { f = null; }
        }
        if (cur) scene.remove(cur.wrap);
        scene.add(wrap);
        cur = { wrap: wrap, f: f };
        t0 = performance.now();
        if (f) f.pose(0);
        start();
      });
    }
    function start() { if (!raf) raf = requestAnimationFrame(frame); }
    function frame() {
      raf = 0;
      if (!canvas.isConnected) return;               // Lobby verlassen → anhalten
      raf = requestAnimationFrame(frame);
      if (!canvas.offsetParent) return;              // ausgeblendet → nichts zeichnen
      var w = canvas.clientWidth | 0, h = canvas.clientHeight | 0;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * R.getPixelRatio()) || canvas.height !== Math.round(h * R.getPixelRatio())) {
        R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
      }
      var d = Math.max(4.2, 2.4 / (0.4986 * cam.aspect));   // Gespann (~2,4 breit) passt in die Breite
      cam.position.set(0, d * 0.36, d); cam.lookAt(0, 0.42, 0);
      if (cur) {
        var e = (performance.now() - t0) / 1000;
        cur.wrap.rotation.y = 0.75 - Math.max(0, e - 1.6) * 0.45;
        if (cur.f) { cur.f.pose((e - 0.25) / 1.2); cur.f.update(); }
      }
      R.render(scene, cam);
    }
    return { zeige: zeige };
  }

  window.PKRFahrer = { einsetzen: einsetzen, vorschau: vorschau, ownerJoint: ownerJoint, istMotorrad: istMotorrad, istTruck: istTruck };
})();
