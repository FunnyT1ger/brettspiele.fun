/* brettspiele.fun — gemeinsame Menüs (Vorlage für Hauptmenü, Beitreten, Lobby, Ergebnis).

   EINE Stelle für die Menüs, die fast jedes Mehrspieler-Spiel braucht. Ändert
   man hier etwas, ändert es sich in allen Spielen, die die Bibliothek benutzen.

   Die Bibliothek ist reine Oberfläche: Netzwerk macht das Spiel (eigener Code
   oder assets/gamekit.js). Sie meldet über on.* was passiert ist, das Spiel
   meldet über menu.lobby()/menu.ende() zurück, was es anzuzeigen gibt.

   Drei Rahmen (die „Menü-Vorlagen“), gleicher Inhalt:
     "karte"  — ein Panel in der Seite              (Minimal-Vorlage, Durak, Hellhound)
     "dialog" — Lobby als Dialog über dem Spielfeld (Vorlage 1, Let's Draw)
     "szene"  — Vollbild-Menüs mit großen Knöpfen   (Vorlage 2, Warbound Atlas)

   Ebenfalls hier (auch ohne create() benutzbar, damit kein Spiel eigene
   Overlays nachbaut):
     BFMenu.frage(text, { titel, ja, nein, gefahr }) → Promise<boolean>   (Bestätigen)
     BFMenu.spielmenue({ titel, knoepfe })   — Menü während der Partie (Weiter, Anleitung,
                                               Speichern, Zur Lobby, Verlassen …)
     BFMenu.imSpiel({ regeln, zurLobby, lobbySichtbar, verlassen, frage }) — für den Zurück-Knopf
                                               mitten in der Partie: Spielmenü + Rückfrage beim Verlassen
     BFMenu.dialog({ titel, inhalt, knoepfe, zu }) — allgemeines Fenster (Einstellungen, Laden …)
     BFMenu.regeln(inhalt)                   — Anleitung/Regeln

   Es gibt bewusst KEIN „Neues Spiel“: jede Partie beginnt mit „Spiel erstellen“
   → Lobby. Hotseat (mehrere Menschen an einem Gerät) = opt.lokal, Mitspieler
   werden in der Lobby hinzugefügt.

   Benutzung (Anleitung: assets/menu/LIESMICH.md):
     <link rel="stylesheet" href="../../assets/menu/menu.css?v=…">
     <script src="../../assets/menu/i18n.js?v=…"></script>   (nach assets/i18n/*.js, vor assets/i18n.js)
     <script src="../../assets/menu/menu.js?v=…"></script>
     const menu = BFMenu.create(document.getElementById("menu"), {
       rahmen: "karte", titel: "Mein Spiel", untertitel: "…", logo: "./button.svg",
       figur: true, stuhl: true, bots: { min: 0, max: 5, wert: 2 },
       felder: [{ id: "modus", typ: "auswahl", label: "Variante", optionen: [{ wert: "a", text: "A" }] }],
       knoepfe: [{ icon: "📖", text: "Anleitung", onClick: () => menu.regeln(html) }],
       on: { erstellen(w) {}, beitreten(w) {}, start(w) {}, aendern(w) {}, verlassen() {}, nochmal() {}, zurLobby() {} }
     });
   w = menu.wahl() = { name, figur, stuhl, bots, oeffentlich, felder: {id: wert}, code }.

   Weitere Optionen:
     oeffentlich: true      — Schalter „Öffentlich“ (Gastgeber) + Liste offener Räume unter
                              „Beitreten“ (fragt /api/rooms?game=<spiel> ab, braucht opt.spiel)
     spiel: "slug"          — für die Raumliste
     felder: [{ id, typ: "eigen", label, element }] — eigener Baustein des Spiels (DOM-Knoten
                              mit eigenen Ereignissen; wird in die Lobby gehängt, nicht kopiert)
     menu.bilder({ id: url }) — Vorschaubilder für die Figurenwahl (statt Emoji)
     spielerliste: false    — eigene Spielerliste des Spiels statt der eingebauten (z. B. nach Teams)
     knoepfe: [{ icon, text, sub, onClick(w), sichtbar: () => bool, primaer }] — eigene Hauptmenü-Knöpfe
     lokal: { max: 3, alle: false } — Hotseat: „Mitspieler an diesem Gerät“ in der Lobby
                              (Gastgeber; alle: true = auch Gäste). wahl().lokal = [Name, …]
     thema: "dunkel" | "hell" — Menü fest dunkel/hell (Spiele mit eigener, fester Farbwelt)
     ohneFiguren: ["id", …] — diese Figuren in der Figurenwahl nicht anbieten (Augury: "zauberer")

   Name: angemeldet → Spielername aus dem Konto (auch wenn die Anmeldung erst
   nach dem Laden ankommt), sonst der zuletzt eingetragene Name, sonst opt.name().
   Ändert man ihn im Menü, gilt die eigene Eingabe.

   Texte: Strings, oder { key, fallback } für Übersetzungen des Spiels.
   Die Menü-eigenen Texte (menu.*) liegen in assets/menu/i18n.js (8 Sprachen).
   Regel „Site-Knöpfe frei“ (assets/SPIELFLAECHE.md) ist eingebaut. */
(function (g) {
  "use strict";

  var SPEICHER = { name: "bfmenu.name", figur: "bfmenu.figur", stuhl: "bfmenu.stuhl", lokal: "bfmenu.lokal" };
  function lies(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function merke(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function t(key, fallback, vars) {
    var I = g.BFI18N;
    var r = I && I.t ? I.t(key, vars || {}, fallback) : (fallback || key);
    return vars ? String(r).replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }) : r;
  }
  function txt(v) {   // String oder {key, fallback}
    if (v == null) return "";
    if (typeof v === "object") return t(v.key, v.fallback, v.vars);
    return String(v);
  }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  // Spielername aus dem Konto (assets/auth.js), wenn man angemeldet ist.
  function kontoName() {
    try {
      var st = g.BrettAuth && g.BrettAuth.getState && g.BrettAuth.getState();
      if (st && st.authenticated && st.user) return String(st.user.displayName || st.user.username || "").trim().slice(0, 24);
    } catch (e) {}
    return "";
  }
  function raumAusAdresse() {
    var p = new URLSearchParams(location.search);
    return String(p.get("room") || p.get("join") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  }
  // Raumcode lesbar anzeigen („K7M 2Q9“) — kommt aus assets/netz.js, falls geladen.
  function zeigeCode(c) { return g.BFNetz ? g.BFNetz.zeige(c) : String(c || ""); }
  // Figuren/Stühle: aus dem gemeinsamen 3D-Tisch, wenn geladen — sonst dieselbe Liste.
  var EMOJI = {
    zauberer: "🧙", roboter: "🤖", pirat: "🏴‍☠️", astronaut: "🧑‍🚀", koch: "👨‍🍳", ninja: "🥷",
    wikinger: "🛡️", ritter: "⚔️", cowgirl: "🤠", alien: "👽", detektiv: "🕵️", taucher: "🤿",
    koenigin: "👸", rockstar: "🎸", feuerwehr: "🧑‍🚒", yeti: "🦣", pharao: "🏺", pilot: "🧑‍✈️",
    vampir: "🧛", superheldin: "🦸‍♀️",
    holzstuhl: "🪑", thron: "👑", technik: "🛰️", fass: "🛢️", hocker: "🪵", baumstumpf: "🌳"
  };
  // Neue Figuren (z. B. Gruppe „charaktere“) bringt die Tisch-Bibliothek samt Emoji mit.
  function emojiErgaenzen() {
    var T = g.BFTisch3D;
    if (T && T.emoji) Object.keys(T.emoji).forEach(function (k) { if (!EMOJI[k]) EMOJI[k] = T.emoji[k]; });
  }
  function liste(art) {
    emojiErgaenzen();
    var T = g.BFTisch3D;
    if (T && T[art]) return T[art].slice();
    return Object.keys(EMOJI).filter(function (k) {
      return art === "stuehle" ? ["holzstuhl", "thron", "technik", "fass", "hocker", "baumstumpf"].indexOf(k) >= 0
        : ["holzstuhl", "thron", "technik", "fass", "hocker", "baumstumpf"].indexOf(k) < 0;
    });
  }

  // Zufällige Bot-Namen (beim Hinzufügen vorbelegt, im Namensfeld änderbar). Sprachneutral.
  var BOT_NAMEN = ["Robo Rita", "Pixel Paul", "Turbo Tina", "Byte Bob", "Nano Nora", "Chip Charly", "Volt Vera", "Gizmo Gus",
    "Bolt Benny", "Widget Wanda", "Laser Lou", "Sprocket Sue", "Dynamo Dan", "Quark Quinn", "Servo Sam", "Cosmo Cleo",
    "Turbo Theo", "Glitch Greta", "Zippy Zoe", "Mecha Max", "Funky Fritz", "Radar Rosa", "Kilo Kim", "Neon Ned"];
  function zufallsBot(vergeben) {
    var frei = BOT_NAMEN.filter(function (n) { return (vergeben || []).indexOf(n) < 0; });
    var aus = frei.length ? frei : BOT_NAMEN;
    return aus[Math.floor(Math.random() * aus.length)];
  }
  function lokalGemerkt() {
    try { var a = JSON.parse(lies(SPEICHER.lokal) || "[]"); return Array.isArray(a) ? a.slice(0, 8).map(String) : []; } catch (e) { return []; }
  }

  function create(root, opt) {
    opt = opt || {};
    var on = opt.on || {};
    var rahmen = ["karte", "dialog", "szene"].indexOf(opt.rahmen) >= 0 ? opt.rahmen : "karte";
    // opt.ohneFiguren: Figuren, die dieses Spiel nicht anbietet (z. B. aus Namensgründen).
    var OHNE = opt.ohneFiguren || [];
    var FIG = opt.figur ? liste("figuren").filter(function (id) { return OHNE.indexOf(id) < 0; }) : [], STU = opt.stuhl ? liste("stuehle") : [];
    var zustand = {
      name: kontoName() || lies(SPEICHER.name), nameEigen: false, figur: lies(SPEICHER.figur), stuhl: lies(SPEICHER.stuhl) || "holzstuhl",
      bots: opt.bots ? opt.bots.wert || 0 : 0, botNamen: [], felder: {}, code: raumAusAdresse(), bereit: false, bereitZeit: 0,
      oeffentlich: lies("bfmenu.oeffentlich") === "1", bilder: {}, raeume: null,
      lobby: null, ende: null, ansicht: null,
      lokal: opt.lokal ? lokalGemerkt() : []
    };
    if (FIG.length && FIG.indexOf(zustand.figur) < 0) {
      var nurHierAus = OHNE.indexOf(zustand.figur) >= 0;   // gemerkte Wahl für andere Spiele nicht überschreiben
      zustand.figur = FIG[Math.floor(Math.random() * FIG.length)];
      if (!nurHierAus) merke(SPEICHER.figur, zustand.figur);
    }
    (opt.felder || []).forEach(function (f) { if (f.typ === "eigen") return; zustand.felder[f.id] = f.wert != null ? f.wert : (f.optionen && f.optionen[0] ? f.optionen[0].wert : f.typ === "schalter" ? false : 0); });
    if (!zustand.name && typeof opt.name === "function") zustand.name = String(opt.name() || "");
    botsAnpassen();
    // Bots = Zeilen der Spielerliste (je ein Namensfeld); zustand.bots bleibt die Anzahl.
    function botsAnpassen() {
      while (zustand.botNamen.length < zustand.bots) zustand.botNamen.push(zufallsBot(zustand.botNamen));
      zustand.botNamen.length = Math.max(0, zustand.bots);
    }
    var mitBereit = opt.bereit !== false;   // Gäste drücken „Bereit“, erst dann kann der Gastgeber starten

    root.classList.add("bfm", "bfm-" + rahmen);
    if (opt.thema === "dunkel" || opt.thema === "hell") root.classList.add("bfm-" + opt.thema);   // Spiel mit fester Farbwelt
    if (opt.akzent) root.style.setProperty("--bfm-akzent", opt.akzent);
    var box = el("div", "bfm-box");
    root.appendChild(box);
    // Ablage für eigene Bausteine des Spiels (felder typ "eigen"): außerhalb der Lobby
    // bleiben sie hier im Dokument, damit getElementById/$() sie weiter findet.
    var ablage = el("div", "bfm-ablage");
    ablage.hidden = true;
    root.appendChild(ablage);
    var toastEl = el("div", "bfm-toast");
    root.appendChild(toastEl);

    function wahl() {
      return { name: (zustand.name || "").trim().slice(0, 24) || t("menu.defaultName", "Spieler"), figur: zustand.figur || null,
        stuhl: zustand.stuhl || null, bots: zustand.bots, oeffentlich: !!(opt.oeffentlich && zustand.oeffentlich),
        botNamen: zustand.botNamen.map(function (n) { return String(n || "").trim().slice(0, 24); }),   // "" = Name des Spiels
        bereit: !!zustand.bereit,
        lokal: lokalNamen(),
        felder: Object.assign({}, zustand.felder), code: zustand.code };
    }
    function lokalMax() { return opt.lokal ? Math.max(1, opt.lokal.max || 3) : 0; }
    function lokalNamen() {
      if (!opt.lokal) return [];
      return zustand.lokal.slice(0, lokalMax()).map(function (n, i) {
        return String(n || "").trim().slice(0, 24) || t("menu.localName", "Spieler {n}", { n: i + 2 });
      });
    }
    function lokalMerken() { merke(SPEICHER.lokal, JSON.stringify(zustand.lokal)); }
    function melde(art) { if (typeof on[art] === "function") on[art](wahl()); }
    function toast(m) {
      toastEl.textContent = m; toastEl.classList.add("zeigen");
      clearTimeout(toast.t); toast.t = setTimeout(function () { toastEl.classList.remove("zeigen"); }, 1800);
    }

    // ----- Bausteine -----
    function kopf() {
      if (!opt.titel && !opt.logo) return "";   // Spiel hat seinen Titel schon in der eigenen Kopfzeile
      return '<div class="bfm-kopf">' + (opt.logo ? '<img class="bfm-logo" src="' + esc(opt.logo) + '" alt="" aria-hidden="true">' : "") +
        '<div><h1 class="bfm-titel">' + esc(txt(opt.titel)) + "</h1>" +
        (opt.untertitel ? '<p class="bfm-unter">' + esc(txt(opt.untertitel)) + "</p>" : "") + "</div></div>";
    }
    function knopf(id, icon, text, sub, cls) {
      return '<button type="button" class="bfm-knopf ' + (cls || "") + '" data-bfm="' + esc(id) + '">' +
        (icon ? '<span class="bfm-icon" aria-hidden="true">' + esc(icon) + "</span>" : "") +
        '<span class="bfm-knopftext"><span>' + esc(text) + "</span>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span></button>";
    }
    function nameFeld() {
      return '<label class="bfm-label" for="bfmName">' + esc(t("menu.name", "Dein Name")) + '</label>' +
        '<input id="bfmName" class="bfm-input" maxlength="24" autocomplete="nickname" data-bfm-feld="name" placeholder="' +
        esc(t("menu.namePh", "Name")) + '" value="' + esc(zustand.name) + '">';
    }
    // Figur/Stuhl: eingeklappt (nur die aktuelle Wahl), ein Tipp klappt die Auswahl auf —
    // spart in der Lobby Höhe, damit man nicht scrollen muss.
    function pickInhalt(art, id) {
      var bilder = art === "figur" ? zustand.bilder : {};
      return bilder && bilder[id] ? '<img src="' + esc(bilder[id]) + '" alt="">' : esc(EMOJI[id] || "?");
    }
    function picker(art, ids, aktuell, label, vergeben) {
      if (!ids.length) return "";
      var bilder = art === "figur" ? zustand.bilder : {};
      return '<details class="bfm-wahl" data-bfm-wahl="' + art + '"' + (zustand.pickOffen === art ? " open" : "") + '><summary class="bfm-wahl-kopf">' +
        '<span class="bfm-label">' + esc(label) + '</span><span class="bfm-wahl-jetzt" aria-hidden="true">' + (aktuell ? pickInhalt(art, aktuell) : "–") + "</span>" +
        '<span class="bfm-wahl-pfeil" aria-hidden="true">▾</span></summary>' +
        '<div class="bfm-pick' + (bilder && Object.keys(bilder).length ? " bfm-pick-bild" : "") + '" role="radiogroup" aria-label="' + esc(label) + '" data-bfm-pick="' + art + '">' +
        ids.map(function (id) {
          var weg = vergeben && vergeben.indexOf(id) >= 0;
          return '<button type="button" role="radio" aria-checked="' + (id === aktuell) + '"' + (weg ? ' class="vergeben"' : "") + ' data-id="' + esc(id) + '" title="' + esc(id + (weg ? " · " + t("menu.taken", "vergeben") : "")) + '" aria-label="' + esc(id) + '">' + pickInhalt(art, id) + "</button>";
        }).join("") + "</div></details>";
    }
    function feldHtml(f, darf) {
      // f.wenn(felder) (optional): Feld nur zeigen, wenn die Bedingung erfüllt ist (z. B. je Spielmodus)
      if (typeof f.wenn === "function" && !f.wenn(zustand.felder)) return "";
      if (f.typ === "eigen") return '<div class="bfm-feld">' + (f.label ? '<span class="bfm-label">' + esc(txt(f.label)) + "</span>" : "") + '<div data-bfm-eigen="' + esc(f.id) + '"></div></div>';
      var w = zustand.felder[f.id], dis = darf ? "" : " disabled";
      var kopfzeile = '<label class="bfm-label" for="bfmF_' + esc(f.id) + '">' + esc(txt(f.label)) + "</label>";
      if (f.typ === "auswahl") return '<div class="bfm-feld">' + kopfzeile + '<select class="bfm-input" id="bfmF_' + esc(f.id) + '" data-bfm-einst="' + esc(f.id) + '"' + dis + ">" +
        (f.optionen || []).map(function (o) {
          // o.aus(felder) (optional): liefert einen Grund → Option ausgegraut, Grund steht dahinter
          var grund = typeof o.aus === "function" ? o.aus(zustand.felder) : "";
          return '<option value="' + esc(o.wert) + '"' + (String(o.wert) === String(w) ? " selected" : "") + (grund ? " disabled" : "") + ">" + esc(txt(o.text)) + (grund ? " — " + esc(txt(grund)) : "") + "</option>";
        }).join("") + "</select></div>";
      if (f.typ === "schalter") {
        // f.info (optional): kurze Erklärung, steht im Label unter dem Namen
        if (f.info) kopfzeile = '<label class="bfm-label" for="bfmF_' + esc(f.id) + '"><span class="bfm-name">' + esc(txt(f.label)) + '</span><span class="bfm-info">' + esc(txt(f.info)) + "</span></label>";
        return '<div class="bfm-feld bfm-schalter' + (f.info ? " bfm-mit-info" : "") + '"><input type="checkbox" id="bfmF_' + esc(f.id) + '" data-bfm-einst="' + esc(f.id) + '"' + (w ? " checked" : "") + dis + ">" + kopfzeile + "</div>";
      }
      return '<div class="bfm-feld">' + kopfzeile + '<input class="bfm-input" type="number" id="bfmF_' + esc(f.id) + '" data-bfm-einst="' + esc(f.id) + '" value="' + esc(w) + '"' +
        (f.min != null ? ' min="' + f.min + '"' : "") + (f.max != null ? ' max="' + f.max + '"' : "") + dis + "></div>";
    }

    // ----- Ansichten -----
    function zeigeStart() {
      var h = kopf() + '<div class="bfm-karte">' + nameFeld() +
        '<div class="bfm-knoepfe">' + knopf("erstellen", "✨", t("menu.create", "Spiel erstellen"), t("menu.createSub", ""), "primaer") +
        knopf("zuBeitreten", "🌐", t("menu.join", "Beitreten"), "") +
        (opt.knoepfe || []).map(function (k, i) {
          if (typeof k.sichtbar === "function" && !k.sichtbar()) return "";
          return knopf("extra" + i, k.icon, txt(k.text), txt(k.sub), k.primaer ? "primaer" : "");
        }).join("") + "</div></div>";
      box.innerHTML = h;
    }
    function zeigeBeitreten() {
      box.innerHTML = kopf() + '<div class="bfm-karte"><h2 class="bfm-h2">' + esc(t("menu.joinTitle", "Raum beitreten")) + "</h2>" + nameFeld() +
        '<label class="bfm-label" for="bfmCode">' + esc(t("menu.code", "Raumcode")) + '</label>' +
        '<input id="bfmCode" class="bfm-input bfm-code" maxlength="12" autocapitalize="characters" spellcheck="false" autocomplete="off" enterkeyhint="go" data-bfm-feld="code" placeholder="' + esc(t("menu.codePh", "z. B. K7M2Q9")) + '" value="' + esc(zustand.code) + '">' +
        '<div class="bfm-knoepfe">' + knopf("beitreten", "🌐", t("menu.join", "Beitreten"), "", "primaer") + "</div>" +
        (opt.oeffentlich ? '<div class="bfm-label">' + esc(t("menu.publicRooms", "Offene Räume")) + '</div><div class="bfm-raeume" data-bfm-raeume>' + raeumeHtml() + "</div>" : "") +
        '<div class="bfm-knoepfe">' + knopf("start", "", t("menu.back", "◀ Zurück"), "", "zurueck") + "</div></div>";
      if (opt.oeffentlich) raeumeAbfragen();
    }
    function raeumeHtml() {
      var R = zustand.raeume;
      if (!R) return '<p class="bfm-hinweis">…</p>';
      if (!R.length) return '<p class="bfm-hinweis">' + esc(t("menu.noPublicRooms", "Gerade keine offenen Räume.")) + "</p>";
      return R.map(function (r) {
        return '<button type="button" class="bfm-raum" data-bfm-raum="' + esc(r.room) + '"><strong>' + esc(zeigeCode(r.room)) + "</strong><span>" + esc(r.hostName || "") +
          "</span><span>👥 " + esc(r.playerCount == null ? "" : r.playerCount) + "</span></button>";
      }).join("");
    }
    var raeumeTimer = null;
    function raeumeAbfragen() {
      clearTimeout(raeumeTimer);
      if (zustand.ansicht !== "beitreten" || !opt.spiel) return;
      fetch("/api/rooms?game=" + encodeURIComponent(opt.spiel), { credentials: "include" })
        .then(function (r) { return r.ok ? r.json() : { items: [] }; })
        .then(function (d) { zustand.raeume = Array.isArray(d.items) ? d.items : []; }, function () { zustand.raeume = zustand.raeume || []; })
        .then(function () {
          var box = root.querySelector("[data-bfm-raeume]");
          if (box) box.innerHTML = raeumeHtml();
          raeumeTimer = setTimeout(raeumeAbfragen, 4000);
        });
    }
    // Eine Spielerliste für alles: echte Mitspieler, Menschen an diesem Gerät (🙂) und Bots (🤖).
    // Eigene Zeile, Mitspieler am Gerät und Bots sind Namensfelder; × entfernt Gerät/Bot.
    function tagHtml(p, host) {
      return (p.host ? '<span class="bfm-tag" title="' + esc(t("menu.host", "Gastgeber")) + '">👑<span class="bfm-tag-text"> ' + esc(t("menu.host", "Gastgeber")) + "</span></span>" : "") +
        (p.ich ? '<span class="bfm-tag bfm-tag-du">' + esc(t("menu.you", "du")) + "</span>" : "") +
        (mitBereit && !p.host && !p.bot && !p.lokal && p.bereit != null
          ? (p.bereit ? '<span class="bfm-tag bfm-bereit" title="' + esc(t("menu.ready", "bereit")) + '">✓<span class="bfm-tag-text"> ' + esc(t("menu.ready", "bereit")) + "</span></span>"
            : '<span class="bfm-tag bfm-nicht-bereit" title="' + esc(t("menu.notReady", "nicht bereit")) + '">⏳<span class="bfm-tag-text"> ' + esc(t("menu.notReady", "nicht bereit")) + "</span></span>") : "");
    }
    function zeileHtml(icon, inhalt, tags, weg, cls) {
      return '<li class="' + (cls || "") + '"><span class="bfm-sp-fig" aria-hidden="true">' + esc(icon) + "</span>" + inhalt + tags + (weg || "") + "</li>";
    }
    function feldZeile(attr, wert, ph, label) {
      return '<input class="bfm-input bfm-sp-input" maxlength="24" ' + attr + ' aria-label="' + esc(label) + '" placeholder="' + esc(ph) + '" value="' + esc(wert) + '">';
    }
    function wegKnopf(id, i, aus) {
      return '<button type="button" class="bfm-klein bfm-sp-weg" data-bfm="' + id + '" data-i="' + i + '" aria-label="' + esc(t("menu.localRemove", "Entfernen")) + '" title="' + esc(t("menu.localRemove", "Entfernen")) + '"' + (aus ? " disabled" : "") + ">×</button>";
    }
    function spielerHtml(L, host, mitIch) {
      var alle = L.spieler || [];
      var menschen = alle.filter(function (p) { return !p.bot && !p.lokal; });
      var gLokal = alle.filter(function (p) { return p.lokal; }), gBots = alle.filter(function (p) { return p.bot; });
      var h = mitIch === false ? "" : menschen.map(function (p) {
        var fig = p.symbol || EMOJI[p.figur] || "🙂";   // symbol: eigenes Emoji des Spiels (z. B. Avatar)
        var inhalt = p.ich ? feldZeile('id="bfmName" autocomplete="nickname" data-bfm-feld="name"', zustand.name, t("menu.namePh", "Name"), t("menu.name", "Dein Name")) +
            (p.zusatz ? '<small class="bfm-sp-zusatz">' + esc(txt(p.zusatz)) + "</small>" : "")
          : '<span class="bfm-sp-name">' + esc(p.name) + (p.zusatz ? ' <small class="bfm-sp-zusatz">' + esc(txt(p.zusatz)) + "</small>" : "") + "</span>";
        return zeileHtml(fig, inhalt, tagHtml(p, host), "", p.ich ? "ich" : "");
      }).join("");
      var lokalTag = '<span class="bfm-tag" title="' + esc(t("menu.local", "am Gerät")) + '">📱<span class="bfm-tag-text"> ' + esc(t("menu.local", "am Gerät")) + "</span></span>";
      if (opt.lokal && (host || opt.lokal.alle)) {
        h += zustand.lokal.slice(0, lokalMax()).map(function (n, i) {
          var ph = (gLokal[i] && gLokal[i].name) || t("menu.localName", "Spieler {n}", { n: i + 2 });
          return zeileHtml("🙂", feldZeile('data-bfm-lokal="' + i + '"', n, ph, ph), lokalTag, wegKnopf("lokalWeg", i), "bfm-lokal-zeile");
        }).join("");
      } else {
        h += gLokal.map(function (p) { return zeileHtml("🙂", '<span class="bfm-sp-name">' + esc(p.name) + "</span>", lokalTag, ""); }).join("");
      }
      var botTag = '<span class="bfm-tag bfm-tag-bot">' + esc(t("menu.bot", "Bot")) + "</span>";
      var B = opt.bots;
      // bots.kompakt: viele Bots (z. B. 19) nicht als lange Liste, sondern Zähler + aufklappbare Namen in Spalten
      var kompakt = "";
      if (B && B.kompakt) {
        var anzahl = host ? zustand.bots : (gBots.length || L.bots || 0);
        var namen = [];
        for (var bi = 0; bi < anzahl; bi++) {
          var bph = (gBots[bi] && gBots[bi].name) || (L.botNamen && L.botNamen[bi]) || botVorschlag(L, bi);
          namen.push(host
            ? '<span class="bfm-bk-name">' + feldZeile('data-bfm-botname="' + bi + '"', zustand.botNamen[bi] || "", bph, bph) + "</span>"
            : '<span class="bfm-bk-name"><span class="bfm-sp-name">' + esc(bph) + "</span></span>");
        }
        kompakt = '<div class="bfm-bots-kompakt"><div class="bfm-bk-kopf"><span class="bfm-sp-fig" aria-hidden="true">🤖</span>' +
          '<span class="bfm-sp-name">' + esc(t("menu.bots", "Bots")) + "</span>" +
          (host ? '<button type="button" class="bfm-klein bfm-bk-pm" data-bfm="botsMinus" aria-label="−"' + (zustand.bots <= (B.min || 0) ? " disabled" : "") + ">−</button>" : "") +
          '<b class="bfm-bk-zahl">' + anzahl + "</b>" +
          (host ? '<button type="button" class="bfm-klein bfm-bk-pm" data-bfm="botsPlus" aria-label="+"' + (zustand.bots >= (B.max == null ? 9 : B.max) ? " disabled" : "") + ">+</button>" : "") +
          "</div>" + (anzahl ? '<details class="bfm-bk-namen"' + (zustand.botsOffen ? " open" : "") + "><summary>" + esc(t("menu.botNames", "Namen der Bots")) + " ▾</summary>" +
          '<div class="bfm-bk-gitter">' + namen.join("") + "</div></details>" : "") + "</div>";
      } else if (B && host) {
        h += zustand.botNamen.map(function (n, i) {
          var ph = (gBots[i] && gBots[i].name) || botVorschlag(L, i);
          return zeileHtml("🤖", feldZeile('data-bfm-botname="' + i + '"', n, ph, ph), botTag, wegKnopf("botWeg", i, zustand.bots <= (B.min || 0)), "bfm-bot-zeile");
        }).join("");
      } else if (gBots.length) {
        h += gBots.map(function (p) { return zeileHtml(p.symbol || "🤖", '<span class="bfm-sp-name">' + esc(p.name) + "</span>", botTag, ""); }).join("");
      } else if (B && L.bots != null) {
        for (var i = 0; i < L.bots; i++) h += zeileHtml("🤖", '<span class="bfm-sp-name">' + esc((L.botNamen && L.botNamen[i]) || botVorschlag(L, i)) + "</span>", botTag, "");
      }
      var dazu = "";
      if (opt.lokal && (host || opt.lokal.alle) && zustand.lokal.length < lokalMax())
        dazu += '<button type="button" class="bfm-klein bfm-dazu-knopf" data-bfm="lokalPlus"><span aria-hidden="true">🙂</span> ' + esc(t("menu.addHuman", "Mensch hinzufügen")) + "</button>";
      if (B && host && !B.kompakt && zustand.bots < (B.max == null ? 9 : B.max))
        dazu += '<button type="button" class="bfm-klein bfm-dazu-knopf" data-bfm="botsPlus"><span aria-hidden="true">🤖</span> ' + esc(t("menu.addBot", "Bot hinzufügen")) + "</button>";
      return '<ul class="bfm-spieler">' + h + "</ul>" + kompakt + (dazu ? '<div class="bfm-dazu">' + dazu + "</div>" : "") +
        (opt.lokal && (host || opt.lokal.alle) ? '<p class="bfm-hinweis bfm-links">' + esc(t("menu.localHint", "Menschen spielen reihum am selben Gerät mit.")) + "</p>" : "");
    }
    // Name, den das Spiel einem Bot ohne eigenen Namen gibt (L.botVorschlag: [..] oder function(i)).
    function botVorschlag(L, i) {
      var v = L.botVorschlag;
      var n = typeof v === "function" ? v(i) : Array.isArray(v) ? v[i] : "";
      return n || t("menu.botName", "Bot {n}", { n: i + 1 });
    }
    // Gäste, die noch nicht „Bereit“ gedrückt haben (Gastgeber, Bots, Gerät zählen als bereit).
    function nichtBereit(L) {
      if (!mitBereit) return [];
      return (L.spieler || []).filter(function (p) { return !p.host && !p.bot && !p.lokal && !p.ich && p.bereit === false; });
    }
    function zeigeLobby() {
      var L = zustand.lobby || {}, host = !!L.istHost;
      var einst = (opt.oeffentlich ? '<div class="bfm-feld bfm-schalter"><input type="checkbox" id="bfmOeff" data-bfm-oeff' + (zustand.oeffentlich ? " checked" : "") + (host ? "" : " disabled") +
          '><label class="bfm-label" for="bfmOeff">' + esc(t("menu.public", "Öffentlich (in der Raumliste sichtbar)")) + "</label></div>" : "") +
        (opt.felder || []).map(function (f) { return feldHtml(f, host); }).join("");
      var eigeneListe = opt.spielerliste === false;   // Spiel zeigt seine Spieler selbst: hier nur Gerät/Bots
      var listeHtml = spielerHtml(L, host, !eigeneListe);
      listeHtml = eigeneListe && !/<li|bfm-dazu/.test(listeHtml) ? "" : '<div class="bfm-label">' + esc(t("menu.players", "Am Tisch")) + "</div>" + listeHtml;
      var fehlt = host ? nichtBereit(L) : [];
      var startKnopf = host
        ? '<button type="button" class="bfm-knopf primaer" data-bfm="los"' + (fehlt.length ? " disabled" : "") + '><span class="bfm-icon" aria-hidden="true">▶</span><span class="bfm-knopftext"><span>' +
            esc(t("menu.start", "Spiel starten")) + "</span>" + (fehlt.length ? "<small>" + esc(t("menu.waitReady", "Warte auf: {namen}", { namen: fehlt.map(function (p) { return p.name; }).join(", ") })) + "</small>" : "") + "</span></button>"
        : mitBereit
          ? knopf("bereit", zustand.bereit ? "✓" : "✋", zustand.bereit ? t("menu.readyOn", "Bereit") : t("menu.readyBtn", "Bereit?"),
              zustand.bereit ? t("menu.readyUndo", "Nochmal tippen, um es zurückzunehmen") : t("menu.readyHint", "Tippen, wenn du startklar bist"), zustand.bereit ? "bfm-ist-bereit" : "primaer") +
            (zustand.bereit ? '<p class="bfm-hinweis">' + esc(t("menu.waitHost", "Warte, bis der Gastgeber startet …")) + "</p>" : "")
          : '<p class="bfm-hinweis">' + esc(t("menu.waitHost", "Warte, bis der Gastgeber startet …")) + "</p>";
      // Breit: links Tisch (Raum, Spieler, Figur/Stuhl), rechts Einstellungen, unten die Knöpfe —
      // so passt auch eine Lobby mit vielen Einstellungen ohne Scrollen (menu.css „Lobby“).
      var wahlen = picker("figur", FIG, zustand.figur, t("menu.figure", "Deine Figur"),
          (L.spieler || []).filter(function (p) { return !p.ich && p.figur; }).map(function (p) { return p.figur; })) +
        picker("stuhl", STU, zustand.stuhl, t("menu.chair", "Dein Stuhl"));
      box.innerHTML = kopf() + '<div class="bfm-karte bfm-lobby' + (einst ? " bfm-lobby-zwei" : "") + '">' +
        '<div class="bfm-l-tisch">' +
        '<div class="bfm-lobbykopf"><span class="bfm-pill">' + esc(t("menu.room", "Raum")) + " <strong>" + esc(L.raum ? zeigeCode(L.raum) : "—") + "</strong></span>" +
        (L.link ? '<button type="button" class="bfm-klein bfm-link" data-bfm="link">' + esc(t("menu.invite", "🔗 Einladungslink kopieren")) + "</button>" : "") + "</div>" +
        (eigeneListe ? nameFeld() : "") +
        listeHtml +
        (wahlen ? '<div class="bfm-wahlen">' + wahlen + "</div>" : "") + "</div>" +
        (einst ? '<div class="bfm-l-einst"><div class="bfm-label">' + esc(t("menu.settings", "Einstellungen")) + '</div><div class="bfm-einst">' + einst + "</div></div>" : "") +
        '<div class="bfm-l-fuss">' +
        (L.hinweis ? '<p class="bfm-hinweis">' + esc(txt(L.hinweis)) + "</p>" : "") +
        '<div class="bfm-knoepfe">' + startKnopf +
        knopf("verlassen", "", t("menu.leave", "Raum verlassen"), "", "zurueck") + "</div></div></div>";
      eigeneEinhaengen();
    }
    function eigeneAblegen() {
      (opt.felder || []).forEach(function (f) { if (f.typ === "eigen" && f.element && f.element.parentNode !== ablage) ablage.appendChild(f.element); });
    }
    function eigeneEinhaengen() {
      (opt.felder || []).forEach(function (f) {
        if (f.typ !== "eigen" || !f.element) return;
        var platz = root.querySelector('[data-bfm-eigen="' + f.id + '"]');
        if (platz) platz.appendChild(f.element);
      });
    }
    function zeigeEnde() {
      var E = zustand.ende || {};
      box.innerHTML = '<div class="bfm-karte bfm-ende"><h2 class="bfm-h2">' + esc(txt(E.titel) || t("menu.result", "Ergebnis")) + "</h2>" +
        (E.text ? '<p class="bfm-unter">' + esc(txt(E.text)) + "</p>" : "") +
        '<ol class="bfm-rang">' + (E.zeilen || []).map(function (z) {
          return '<li class="' + (z.sieger ? "sieger" : "") + '"><span>' + (z.sieger ? "🏆 " : "") + esc(z.name) + "</span><strong>" + esc(z.wert == null ? "" : z.wert) + "</strong></li>";
        }).join("") + "</ol>" +
        '<div class="bfm-knoepfe">' + (E.istHost ? knopf("nochmal", "↻", t("menu.again", "Nochmal"), "", "primaer") : '<p class="bfm-hinweis">' + esc(t("menu.waitHost", "Warte, bis der Gastgeber startet …")) + "</p>") +
        (E.knoepfe || []).map(function (k, i) { return knopf("endeExtra" + i, k.icon, txt(k.text), txt(k.sub), k.primaer ? "primaer" : ""); }).join("") +
        (E.lobby === false ? "" : knopf("zurLobby", "", t("menu.toLobby", "Zur Lobby"), "", "zurueck")) +
        (E.verlassen ? knopf("verlassen", "", t("menu.toMenu", "Zum Hauptmenü"), "", "zurueck") : "") + "</div></div>";
    }
    // Neu zeichnen erst, wenn niemand gerade in der Lobby tippt/auswählt —
    // sonst springt der Cursor bzw. eine offene Auswahlliste zu.
    var lobbyWartet = false;
    function lobbyNeu() {
      var a = document.activeElement;
      if (a && root.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.type !== "checkbox") { lobbyWartet = true; return; }
      lobbyWartet = false;
      zeigeLobby();
    }
    root.addEventListener("focusout", function () {
      setTimeout(function () { if (lobbyWartet && zustand.ansicht === "lobby") lobbyNeu(); }, 0);
    });
    var ANSICHT = { start: zeigeStart, beitreten: zeigeBeitreten, lobby: zeigeLobby, ende: zeigeEnde };
    function zeige(a) {
      clearTimeout(raeumeTimer);
      if (a === "lobby" && zustand.ansicht !== "lobby") { zustand.bereit = false; zustand.bereitZeit = 0; }   // jede neue Lobby: erst wieder „Bereit“
      zustand.ansicht = ANSICHT[a] ? a : null;
      if (zustand.ansicht !== "lobby") eigeneAblegen();
      root.hidden = !zustand.ansicht;
      root.setAttribute("data-ansicht", zustand.ansicht || "");
      if (zustand.ansicht) ANSICHT[zustand.ansicht]();
      if (g.BFI18N && g.BFI18N.applyDomTranslations) try { g.BFI18N.applyDomTranslations(root); } catch (e) {}
    }

    // ----- Ereignisse -----
    // Figur/Stuhl-Auswahl: offen bleibt sie auch beim Neuzeichnen der Lobby, immer nur eine zugleich.
    root.addEventListener("toggle", function (e) {
      if (e.target && e.target.matches && e.target.matches("details.bfm-bk-namen")) { zustand.botsOffen = e.target.open; return; }
      var d = e.target;
      if (!d.matches || !d.matches("details.bfm-wahl")) return;
      var art = d.getAttribute("data-bfm-wahl");
      if (d.open) {
        zustand.pickOffen = art;
        root.querySelectorAll("details.bfm-wahl[open]").forEach(function (x) { if (x !== d) x.open = false; });
      } else if (zustand.pickOffen === art) zustand.pickOffen = null;
    }, true);
    root.addEventListener("click", function (e) {
      var pick = e.target.closest("[data-bfm-pick] button[data-id]");
      if (pick) {
        var art = pick.parentNode.getAttribute("data-bfm-pick");
        zustand[art] = pick.getAttribute("data-id");
        merke(SPEICHER[art], zustand[art]);
        pick.parentNode.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-checked", String(b === pick)); });
        var wahlEl = pick.closest("details.bfm-wahl");
        if (wahlEl) { wahlEl.querySelector(".bfm-wahl-jetzt").innerHTML = pickInhalt(art, zustand[art]); zustand.pickOffen = null; wahlEl.open = false; }
        melde("aendern");
        return;
      }
      var raum = e.target.closest("[data-bfm-raum]");
      if (raum) { zustand.code = raum.getAttribute("data-bfm-raum"); melde("beitreten"); return; }
      var b = e.target.closest("[data-bfm]");
      if (!b || b.disabled) return;
      var id = b.getAttribute("data-bfm");
      if (id === "erstellen") { melde("erstellen"); }
      else if (id === "zuBeitreten") zeige("beitreten");
      else if (id === "start") zeige("start");
      else if (id === "beitreten") {
        if (!zustand.code) { toast(t("menu.needCode", "Bitte einen Raumcode eingeben")); return; }
        melde("beitreten");
      }
      else if (id === "los") melde("start");
      else if (id === "verlassen") { if (on.verlassen) on.verlassen(); zeige("start"); }
      else if (id === "nochmal") melde("nochmal");
      else if (id === "zurLobby") melde("zurLobby");
      else if (id === "botsMinus" || id === "botsPlus" || id === "botWeg") {
        var B = opt.bots, vorher = zustand.bots;
        zustand.bots = Math.max(B.min || 0, Math.min(B.max == null ? 9 : B.max, zustand.bots + (id === "botsPlus" ? 1 : -1)));
        if (id === "botWeg" && zustand.bots < vorher) zustand.botNamen.splice(+b.getAttribute("data-i"), 1);
        botsAnpassen(); zeigeLobby(); melde("aendern");
        if (id === "botsPlus" && !opt.bots.kompakt) { var nb = root.querySelectorAll("[data-bfm-botname]"); if (nb.length) nb[nb.length - 1].focus(); }
      }
      else if (id === "bereit") {
        zustand.bereit = !zustand.bereit; zustand.bereitZeit = Date.now();
        zeigeLobby(); melde("aendern");
        if (typeof on.bereit === "function") on.bereit(zustand.bereit, wahl());
      }
      else if (id === "link") {
        var link = zustand.lobby && zustand.lobby.link;
        (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
          function () { toast(t("menu.copied", "Link kopiert")); },
          function () { g.prompt && g.prompt(t("menu.invite", "Einladungslink"), link); });
      }
      else if (/^endeExtra\d+$/.test(id)) { var ek = ((zustand.ende || {}).knoepfe || [])[+id.slice(9)]; if (ek && ek.onClick) ek.onClick(wahl()); }
      else if (id === "lokalPlus") {
        if (zustand.lokal.length < lokalMax()) zustand.lokal.push("");
        lokalMerken(); zeigeLobby(); melde("aendern");
        var neu = root.querySelectorAll("[data-bfm-lokal]"); if (neu.length) neu[neu.length - 1].focus();
      }
      else if (id === "lokalWeg") { zustand.lokal.splice(+b.getAttribute("data-i"), 1); lokalMerken(); zeigeLobby(); melde("aendern"); }
      else if (/^extra\d+$/.test(id)) { var k = (opt.knoepfe || [])[+id.slice(5)]; if (k && k.onClick) k.onClick(wahl()); }
    });
    root.addEventListener("input", function (e) {
      var f = e.target.getAttribute("data-bfm-feld");
      if (f === "name") { zustand.name = e.target.value; zustand.nameEigen = true; merke(SPEICHER.name, zustand.name.trim()); }
      if (e.target.hasAttribute("data-bfm-lokal")) { zustand.lokal[+e.target.getAttribute("data-bfm-lokal")] = e.target.value; lokalMerken(); }
      if (e.target.hasAttribute("data-bfm-botname")) zustand.botNamen[+e.target.getAttribute("data-bfm-botname")] = e.target.value;
      if (f === "code") {
        // Raumcodes: Großbuchstaben + Ziffern (6 Zeichen; ältere Codes aus Links gehen weiter).
        zustand.code = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
        if (e.target.value !== zustand.code) e.target.value = zustand.code;
      }
    });
    root.addEventListener("change", function (e) {
      var id = e.target.getAttribute("data-bfm-einst");
      if (e.target.hasAttribute("data-bfm-oeff")) {
        zustand.oeffentlich = e.target.checked; merke("bfmenu.oeffentlich", zustand.oeffentlich ? "1" : "0"); melde("aendern"); return;
      }
      if (id) {
        var f = (opt.felder || []).filter(function (x) { return x.id === id; })[0];
        zustand.felder[id] = f && f.typ === "schalter" ? e.target.checked : f && f.typ === "zahl" ? Number(e.target.value) : e.target.value;
        melde("aendern");
        // Abhängige Felder (wenn/aus) sofort neu zeigen
        if (zustand.ansicht === "lobby" && (opt.felder || []).some(function (x) { return typeof x.wenn === "function" || (x.optionen || []).some(function (o) { return typeof o.aus === "function"; }); })) { lobbyWartet = false; zeigeLobby(); }
      }
      if (e.target.getAttribute("data-bfm-feld") === "name" || e.target.hasAttribute("data-bfm-lokal") || e.target.hasAttribute("data-bfm-botname")) melde("aendern");
    });
    root.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.getAttribute("data-bfm-feld") === "code") { e.preventDefault(); root.querySelector('[data-bfm="beitreten"]').click(); }
      else if (e.key === "Enter" && e.target.classList.contains("bfm-sp-input")) { e.preventDefault(); e.target.blur(); }
    });
    g.addEventListener("brettspiele-language-change", function () { if (zustand.ansicht) zeige(zustand.ansicht); });
    // Anmeldung kommt oft erst nach dem Laden an: Kontoname übernehmen, solange
    // man den Namen auf dieser Seite nicht selbst geändert hat.
    g.addEventListener("brettspiele-auth-change", function () {
      var k = kontoName();
      if (!k || zustand.nameEigen || k === zustand.name) return;
      zustand.name = k;
      var feld = root.querySelector("#bfmName");
      if (feld && document.activeElement !== feld) feld.value = k;
      melde("aendern");
    });

    function regeln(inhalt) { return regelnDialog(inhalt, opt); }

    var api = {
      zeige: zeige,
      wahl: wahl,
      toast: toast,
      regeln: regeln,
      frage: function (text, o) { return frage(text, Object.assign({ thema: opt.thema, akzent: opt.akzent }, o || {})); },
      spielmenue: function (o) { return spielmenue(Object.assign({ thema: opt.thema, akzent: opt.akzent }, o || {})); },
      dialog: function (o) { return dialog(Object.assign({ thema: opt.thema, akzent: opt.akzent }, o || {})); },
      // Lobby-Daten vom Spiel: { raum, link, spieler:[{id,name,host,ich,bot,figur}], istHost, hinweis, bots, felder }
      lobby: function (L) {
        // Gleiche Daten wie zuletzt → nicht neu zeichnen (sonst wird z. B. „Bereit“ unter dem Finger ausgetauscht
        // und der Klick geht verloren — manche Spiele melden die Lobby bei jedem Frame/Mausereignis).
        var sig = ""; try { sig = JSON.stringify(L || {}); } catch (e) { sig = String(Math.random()); }
        if (sig === zustand.lobbySig && zustand.ansicht === "lobby" && !lobbyWartet) return;
        zustand.lobbySig = sig;
        zustand.lobby = L || {};
        // Solange man keinen eigenen Namen eingetragen hat, gilt der Name, den das Spiel kennt.
        var ich = (L && L.spieler || []).filter(function (p) { return p.ich; })[0];
        if (ich && ich.name && !kontoName() && !lies(SPEICHER.name) && document.activeElement !== root.querySelector("#bfmName")) zustand.name = ich.name;
        if (L && !L.istHost) {   // Gäste sehen die Einstellungen des Gastgebers
          if (L.bots != null) { zustand.bots = L.bots; botsAnpassen(); }
          // Der Gastgeber kennt meinen „Bereit“-Stand nicht (Neuverbindung, verlorene Nachricht): nochmal melden.
          if (mitBereit && ich && typeof ich.bereit === "boolean" && ich.bereit !== zustand.bereit && Date.now() - zustand.bereitZeit > 2500) {
            zustand.bereitZeit = Date.now(); setTimeout(function () { melde("aendern"); }, 0);
          }
          if (L.felder) Object.assign(zustand.felder, L.felder);
          if (L.oeffentlich != null) zustand.oeffentlich = !!L.oeffentlich;
        }
        if (zustand.ansicht === "lobby") lobbyNeu();
      },
      // Ergebnis: { titel, zeilen:[{name, wert, sieger}], istHost }
      ende: function (E) { zustand.ende = E || {}; zeige("ende"); },
      // Vorschaubilder der Figuren (z. B. 3D-gerendert): { id: dataURL }
      bilder: function (map) { zustand.bilder = map || {}; if (zustand.ansicht === "lobby") zeigeLobby(); },
      // Werte von außen setzen (z. B. aus einer gespeicherten Sitzung)
      setze: function (w) {
        w = w || {};
        ["name", "figur", "stuhl", "code"].forEach(function (k) { if (w[k] != null) zustand[k] = w[k]; });
        if (w.bots != null) { zustand.bots = w.bots; botsAnpassen(); }
        if (Array.isArray(w.botNamen)) { zustand.botNamen = w.botNamen.map(String); zustand.bots = zustand.botNamen.length; }
        if (w.oeffentlich != null) zustand.oeffentlich = !!w.oeffentlich;
        if (w.felder) Object.assign(zustand.felder, w.felder);
        if (Array.isArray(w.lokal)) { zustand.lokal = w.lokal.map(String); lokalMerken(); }
        if (zustand.ansicht) zeige(zustand.ansicht);
      },
      ansicht: function () { return zustand.ansicht; },
      element: root
    };
    zeige(opt.ansicht || (zustand.code ? "beitreten" : "start"));
    return api;
  }

  // ===== Fenster über dem Spiel (auch ohne create() benutzbar) =====
  // Ein Baukasten für alle Overlays, damit kein Spiel eigene Bestätigen-,
  // Pause-, Einstellungs- oder Lade-Fenster nachbaut. Esc / Klick daneben
  // schließen (außer zu: false), Fokus landet auf dem ersten Knopf.
  var offen = [];
  function dialog(o) {
    o = o || {};
    var d = el("div", "bfm bfm-fenster" + (o.thema === "dunkel" || o.thema === "hell" ? " bfm-" + o.thema : "") + (o.klasse ? " " + o.klasse : ""));
    if (o.akzent) d.style.setProperty("--bfm-akzent", o.akzent);
    d.setAttribute("role", o.rolle || "dialog"); d.setAttribute("aria-modal", "true");
    var k = el("div", "bfm-karte" + (o.breit ? " bfm-breit" : ""));
    var zu = o.zu !== false;
    if (zu) k.appendChild(el("button", "bfm-zu", "×")).setAttribute("aria-label", t("menu.close", "Schließen"));
    if (o.titel) { var h = el("h2", "bfm-h2"); h.textContent = txt(o.titel); k.appendChild(h); d.setAttribute("aria-label", h.textContent); }
    if (o.text) { var p = el("p", "bfm-fenstertext"); p.textContent = txt(o.text); k.appendChild(p); }
    if (o.inhalt) {
      var c = el("div", "bfm-regeltext");
      if (typeof o.inhalt === "string") c.innerHTML = o.inhalt; else c.appendChild(o.inhalt);
      k.appendChild(c);
    }
    var leiste = null;
    if (o.knoepfe && o.knoepfe.length) {
      leiste = el("div", "bfm-knoepfe" + (o.nebeneinander ? " bfm-reihe" : ""));
      o.knoepfe.forEach(function (kn) {
        if (!kn || (typeof kn.sichtbar === "function" && !kn.sichtbar())) return;
        var b = el("button", "bfm-knopf " + (kn.primaer ? "primaer" : kn.gefahr ? "gefahr" : kn.leise ? "zurueck" : ""));
        b.type = "button";
        b.innerHTML = (kn.icon ? '<span class="bfm-icon" aria-hidden="true">' + esc(kn.icon) + "</span>" : "") +
          '<span class="bfm-knopftext"><span>' + esc(txt(kn.text)) + "</span>" + (kn.sub ? "<small>" + esc(txt(kn.sub)) + "</small>" : "") + "</span>";
        if (kn.id) b.setAttribute("data-bfm-knopf", kn.id);
        b.addEventListener("click", function () {
          if (kn.offenLassen !== true) schliesse(kn.wert);
          if (kn.onClick) kn.onClick();
        });
        leiste.appendChild(b);
      });
      k.appendChild(leiste);
    }
    d.appendChild(k);
    var vorher = document.activeElement, fertig = false;
    function schliesse(wert) {
      if (fertig) return; fertig = true;
      d.remove(); offen.splice(offen.indexOf(api), 1);
      try { if (vorher && vorher.focus) vorher.focus(); } catch (e) {}
      if (o.onZu) o.onZu(wert);
    }
    d.addEventListener("click", function (e) { if ((zu && e.target === d) || e.target.closest(".bfm-zu")) schliesse(); });
    d.addEventListener("keydown", function (e) { if (e.key === "Escape" && zu) { e.stopPropagation(); schliesse(); } });
    document.body.appendChild(d);
    var api = { element: d, schliesse: schliesse, offen: function () { return !fertig; } };
    offen.push(api);
    var erster = leiste && (leiste.querySelector(".primaer") || leiste.querySelector("button"));
    setTimeout(function () { try { (erster || k.querySelector("button, input, select")).focus(); } catch (e) {} }, 0);
    if (g.BFI18N && g.BFI18N.applyDomTranslations) try { g.BFI18N.applyDomTranslations(d); } catch (e) {}
    return api;
  }
  // Ein DOM-Knoten aus der Seite (Einstellungen, Ladeliste …) wird nur ausgeliehen:
  // Platz merken, beim Schließen zurückstellen.
  function dialogMitKnoten(o) {
    var n = o && o.inhalt, merk = null;
    if (n && n.nodeType && n.parentNode) { merk = document.createComment("bfm-platz"); n.parentNode.insertBefore(merk, n); }
    var oz = o.onZu;
    var api = dialog(Object.assign({}, o, { onZu: function (w) {
      if (merk && merk.parentNode) { merk.parentNode.replaceChild(n, merk); }
      if (oz) oz(w);
    } }));
    return api;
  }
  function frage(text, o) {
    o = o || {};
    return new Promise(function (fertig) {
      dialogMitKnoten({
        titel: o.titel, text: text, thema: o.thema, akzent: o.akzent, rolle: "alertdialog", nebeneinander: true,
        onZu: function (w) { fertig(w === true); },
        knoepfe: [
          { text: o.nein || t("menu.cancel", "Abbrechen"), leise: true, wert: false },
          { text: o.ja || t("menu.confirm", "Bestätigen"), primaer: !o.gefahr, gefahr: !!o.gefahr, wert: true }
        ]
      });
    });
  }
  // Standard-Knöpfe des Spielmenüs: { std: "weiter"|"regeln"|"speichern"|"einstellungen"|"lobby"|"verlassen", onClick }
  var STD = {
    weiter: ["▶", "menu.resume", "Weiterspielen"],
    regeln: ["📖", "menu.howto", "Anleitung"],
    speichern: ["💾", "menu.save", "Spiel speichern"],
    laden: ["📜", "menu.load", "Spiel laden"],
    einstellungen: ["⚙️", "menu.settings", "Einstellungen"],
    lobby: ["↩", "menu.toLobby", "Zur Lobby"],
    verlassen: ["🚪", "menu.leaveGame", "Spiel verlassen"]
  };
  function stdKnopf(k) {
    var s = k && k.std && STD[k.std];
    if (!s) return k;
    return Object.assign({ icon: s[0], text: { key: s[1], fallback: s[2] }, primaer: k.std === "weiter", leise: k.std === "verlassen" }, k);
  }
  function spielmenue(o) {
    o = o || {};
    var kn = (o.knoepfe || [{ std: "weiter" }]).map(stdKnopf);
    return dialogMitKnoten(Object.assign({}, o, { titel: o.titel || { key: "menu.gameMenu", fallback: "Spielmenü" }, knoepfe: kn }));
  }
  // Zurück-Knopf mitten in der Partie: Spielmenü mit Weiterspielen, Anleitung, Zur Lobby
  // und „Spiel verlassen“ (mit Rückfrage). Ist schon ein Fenster offen, schließt der
  // nächste Druck es wieder. o = { regeln(), zurLobby(), lobbySichtbar(), verlassen(), frage, extra }
  function imSpiel(o) {
    o = o || {};
    if (offen.length) { offen.slice().forEach(function (a) { a.schliesse(); }); return null; }
    var k = [{ std: "weiter" }];
    if (o.regeln) k.push({ std: "regeln", onClick: o.regeln });
    k = k.concat(o.extra || []);
    if (o.zurLobby) k.push({ std: "lobby", sichtbar: o.lobbySichtbar, onClick: o.zurLobby });
    k.push({ std: "verlassen", onClick: function () {
      frage(o.frage || t("menu.leaveAsk", "Spiel wirklich verlassen? Die Partie läuft ohne dich weiter."), { gefahr: true })
        .then(function (ok) { if (ok && o.verlassen) o.verlassen(); });
    } });
    return spielmenue({ knoepfe: k });
  }
  function regelnDialog(inhalt, o) {
    o = o || {};
    return dialogMitKnoten({ inhalt: inhalt, titel: o.regelTitel, thema: o.thema, akzent: o.akzent, breit: true, klasse: "bfm-regeln" });
  }

  g.BFMenu = {
    version: "2026-10-17", create: create, emoji: EMOJI,
    frage: frage, spielmenue: spielmenue, imSpiel: imSpiel, regeln: regelnDialog,
    dialog: dialogMitKnoten,
    offen: function () { return offen.length > 0; },
    schliesseAlle: function () { offen.slice().forEach(function (a) { a.schliesse(); }); }
  };
})(window);
