/* brettspiele.fun — BFNetz: die gemeinsame Mehrspieler-Grundlage für ALLE Spiele.

   Warum es das gibt: Jedes Spiel hatte seinen eigenen WebSocket-Code mit
   eigenen Raumcodes, eigenem (oder fehlendem) Wiederverbinden und eigenem
   Wiedereinstieg nach dem Neuladen. Das steckt jetzt hier, einmal, für alle.

   Was drin ist:
     · Raumcodes: 6 Zeichen aus Buchstaben und Ziffern (ohne I/O/0/1), Anzeige „K7M 2Q9“
     · Raum in der Adresszeile (?room=…), Einladungslink
     · Spieler-ID je Tab und Raum (Neuladen = gleicher Platz)
     · Leitung, die sich selbst neu verbindet: Backoff, sofort bei „online“ und
       wenn der Tab wieder sichtbar wird, Erkennen eingeschlafener Verbindungen
       (Handy-Standby), Warteschlange für Nachrichten während des Abrisses
     · Wiedereinstieg: nach Neuladen (gleicher Tab) und — angemeldet — nach
       einem Absturz (neuer Tab, gleiches Konto, 12 h)
     · Hinweis „Verbindung unterbrochen – verbinde neu …“ (8 Sprachen)
     · Schutz frischer Räume: alte, auf dem Server liegende Stände unter
       derselben Nummer werden beim Erstellen nicht übernommen

   Schichten:   netz.js (BFNetz)  ←  gamekit.js (GameKit: Host, Spieler, Stand)
                                  ←  menu/raum.js (BFRaum: + Menü + Lobby)
   Neue Spiele nehmen BFRaum (Regel 10, assets/SPIELFLAECHE.md). Bestehende
   Spiele mit eigenem Protokoll nehmen mindestens BFNetz:

     const code = BFNetz.neuerRaum();                       // statt eigener Codes
     const ws = BFNetz.socket({ spiel: "mein-spiel", raum: code });
     ws.onopen = () => ws.send(JSON.stringify({ type: "join", ... }));  // bei JEDEM (Wieder-)Verbinden
     ws.onmessage = (ev) => { const m = JSON.parse(ev.data); ... };
     // KEIN eigenes onclose-Wiederverbinden: das macht die Leitung.
     // onclose kommt nur nach ws.close() (Raum verlassen).
     // Host-Wahl nur mit lebender Leitung: if (!ws.hostWahlErlaubt()) return;

     BFNetz.merke("mein-spiel", { raum: code, rolle: "host", name });  // beim Beitreten/Erstellen
     const w = BFNetz.wiedereinstieg("mein-spiel");                     // beim Laden: {raum, rolle, …} oder null
     BFNetz.vergiss("mein-spiel");                                       // beim Verlassen

   Die Leitung verhält sich wie ein WebSocket (send, readyState, close,
   onopen/onmessage/onclose/onerror, addEventListener), damit die Umstellung
   bestehender Spiele klein bleibt. Zusätzlich: onstatus(info) mit
   {verbunden, wieder, versuch}. */
(function (g) {
  "use strict";

  var CRASH_TTL = 12 * 3600 * 1000;   // Absturz-Wiedereinstieg für Angemeldete
  var MAX_QUEUE = 100;                // so viele Nachrichten puffert ein Abriss
  var HIDDEN_RECHECK_MS = 15000;      // so lange unsichtbar → beim Zurückkommen frisch verbinden
  var HINWEIS_NACH_MS = 1200;         // kurze Wackler nicht anzeigen
  var FRISCH_MS = 4000;               // Fenster, in dem Altstände eines neuen Raums verworfen werden

  /* ── Texte ── */
  var TEXTE = {
    de: { off: "Verbindung unterbrochen – verbinde neu …", back: "Wieder verbunden", conn: "Verbinde …", codePh: "K7M2Q9" },
    en: { off: "Connection lost – reconnecting …", back: "Reconnected", conn: "Connecting …", codePh: "K7M2Q9" },
    fr: { off: "Connexion perdue – reconnexion …", back: "Reconnecté", conn: "Connexion …", codePh: "K7M2Q9" },
    es: { off: "Conexión perdida – reconectando …", back: "Reconectado", conn: "Conectando …", codePh: "K7M2Q9" },
    it: { off: "Connessione persa – riconnessione …", back: "Riconnesso", conn: "Connessione …", codePh: "K7M2Q9" },
    ru: { off: "Связь потеряна – переподключение …", back: "Снова на связи", conn: "Подключение …", codePh: "K7M2Q9" },
    zh: { off: "连接中断 – 正在重新连接…", back: "已重新连接", conn: "正在连接…", codePh: "K7M2Q9" },
    ja: { off: "接続が切れました – 再接続中…", back: "再接続しました", conn: "接続中…", codePh: "K7M2Q9" }
  };
  function text(k) {
    var lang = "de";
    try { lang = (g.BFI18N && g.BFI18N.getLanguage && g.BFI18N.getLanguage()) || document.documentElement.lang || "de"; } catch (e) {}
    lang = String(lang).slice(0, 2).toLowerCase();
    return (TEXTE[lang] || TEXTE.de)[k];
  }

  /* ── Raumcodes ── */
  function zufall(n) {
    try { var a = new Uint32Array(1); g.crypto.getRandomValues(a); return a[0] % n; }
    catch (e) { return Math.floor(Math.random() * n); }
  }
  // 6 Zeichen aus Buchstaben und Ziffern — ohne die verwechselbaren I, O, 0, 1.
  // 32^6 ≈ 1 Mrd. Codes: Zusammenstöße mit noch gespeicherten Ständen (24 h) sind praktisch ausgeschlossen.
  var ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function code() { var c = ""; for (var i = 0; i < 6; i++) c += ALPHABET[zufall(ALPHABET.length)]; return c; }
  // Eingaben und Links säubern (Großbuchstaben, nur A–Z/0–9). Ältere Codes
  // mit 4–6 Zeichen aus Einladungslinks funktionieren weiter.
  function norm(s) { return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12); }
  function istCode(s) { return /^[A-Z0-9]{6}$/.test(norm(s)); }
  // Anzeige: „K7M 2Q9“ liest und diktiert sich leichter als „K7M2Q9“ (schmales Leerzeichen U+202F).
  function zeige(s) { var c = norm(s); return c.length === 6 ? c.slice(0, 3) + " " + c.slice(3) : c; }

  // Eingabefeld für Raumcodes einrichten: Großbuchstaben, nur A–Z/0–9.
  function feld(input) {
    if (!input || input.__bfnetz) return input;
    input.__bfnetz = true;
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "characters");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("enterkeyhint", "go");
    input.setAttribute("maxlength", "12");
    if (!input.getAttribute("placeholder")) input.setAttribute("placeholder", text("codePh"));
    input.addEventListener("input", function () {
      var c = norm(input.value);
      if (input.value !== c) input.value = c;
    });
    return input;
  }

  /* ── Adresse ── */
  function raumAusAdresse() {
    try {
      var p = new URLSearchParams(location.search);
      var r = p.get("room") || p.get("join") || (location.hash.match(/[#&](?:room|join)=([A-Za-z0-9 -]+)/) || [])[1] || "";
      return norm(r);
    } catch (e) { return ""; }
  }
  function setzeAdresse(raum) {
    try {
      var u = new URL(location.href);
      u.searchParams.delete("join");
      if (raum) u.searchParams.set("room", norm(raum)); else u.searchParams.delete("room");
      if (u.href !== location.href) history.replaceState(history.state, "", u.href);
    } catch (e) {}
  }
  function einladung(raum) {
    return location.origin + location.pathname + "?room=" + encodeURIComponent(norm(raum));
  }

  /* ── Speicher ── */
  function ss(k, v) {
    try {
      if (v === undefined) return sessionStorage.getItem(k);
      if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v);
    } catch (e) {}
    return null;
  }
  function ls(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  }
  // Angemeldetes Konto (assets/auth.js). Spiele, die in einem iframe laufen
  // (z. B. gruftgesindel/play.html), laden auth.js nicht selbst — dann zählt
  // das Konto der einbettenden Seite (gleiche Herkunft).
  function konto() {
    var quellen = [g];
    try { if (g.parent && g.parent !== g && g.parent.location.origin === g.location.origin) quellen.push(g.parent); } catch (e) {}
    for (var i = 0; i < quellen.length; i++) {
      try {
        var A = quellen[i].BrettAuth, st = A && A.getState && A.getState();
        if (st && st.authenticated && st.user) return String(st.user.username || "");
      } catch (e) {}
    }
    return "";
  }
  function uid() {
    // Zeitstempel vorn: sortierbar (GameKit wählt den dienstältesten als Host).
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  // Spieler-ID je Tab und Raum. Liest den alten GameKit-Schlüssel mit, damit
  // laufende Partien die Umstellung ohne Platzverlust überstehen.
  function idKey(spiel, raum) { return "bfnetz." + spiel + "." + norm(raum) + ".id"; }
  function id(spiel, raum) {
    var k = idKey(spiel, raum);
    var v = ss(k) || ss("gamekit." + spiel + "." + norm(raum) + ".id");
    if (!v) v = uid();
    ss(k, v);
    return v;
  }
  function setzeId(spiel, raum, wert) { if (wert) ss(idKey(spiel, raum), String(wert)); }

  /* Wiedereinstieg. merke() wird beim Erstellen/Beitreten aufgerufen und darf
     beliebige Zusatzangaben tragen (rolle, name, sitz …). Gespeichert wird
     je Tab (sessionStorage) und — für Angemeldete — zusätzlich ans Konto
     gebunden in localStorage, damit auch ein neuer Tab nach einem Absturz
     wieder auf denselben Platz kommt. */
  function sitzKey(spiel) { return "bfnetz." + spiel + ".sitzung"; }
  function crashKey(spiel) { return "bfnetz." + spiel + ".wiedereinstieg"; }
  function merke(spiel, daten) {
    if (!daten || !daten.raum) return;
    var d = Object.assign({}, daten, { raum: norm(daten.raum), ts: Date.now() });
    if (!d.id) d.id = id(spiel, d.raum);
    ss(sitzKey(spiel), JSON.stringify(d));
    var u = konto();
    if (u) ls(crashKey(spiel), JSON.stringify({ user: u, daten: d, ts: Date.now() }));
  }
  function wiedereinstieg(spiel) {
    var url = raumAusAdresse(), d = null;
    try { d = JSON.parse(ss(sitzKey(spiel)) || "null"); } catch (e) {}
    if (d && d.raum && (!url || url === d.raum)) return d;
    try {
      var c = JSON.parse(ls(crashKey(spiel)) || "null"), u = konto();
      if (c && u && c.user === u && c.daten && c.daten.raum && Date.now() - (c.ts || 0) < CRASH_TTL &&
          (!url || url === c.daten.raum)) {
        setzeId(spiel, c.daten.raum, c.daten.id);
        ss(sitzKey(spiel), JSON.stringify(c.daten));
        return c.daten;
      }
    } catch (e) {}
    return null;
  }
  function vergiss(spiel) {
    var d = null;
    try { d = JSON.parse(ss(sitzKey(spiel)) || "null"); } catch (e) {}
    ss(sitzKey(spiel), null);
    ls(crashKey(spiel), null);
    if (d && d.raum) { ss(idKey(spiel, d.raum), null); ss("gamekit." + spiel + "." + d.raum + ".id", null); }
  }

  // Frisch erstellte Räume in dieser Seite (nur im Speicher, nicht persistent:
  // nach einem Neuladen soll der eigene, echte Stand ja wiederkommen).
  var frisch = {};
  function neuerRaum() {
    var c = code();
    frisch[c] = true;
    return c;
  }

  /* ── Verbindungshinweis ── */
  var hinweisEl = null, hinweisTimer = null, offeneLeitungen = {};
  function hinweisZeigen(art) {
    if (!document.body) return;
    if (!hinweisEl) {
      hinweisEl = document.createElement("div");
      hinweisEl.className = "bfnetz-hinweis";
      hinweisEl.setAttribute("role", "status");
      hinweisEl.setAttribute("aria-live", "polite");
      hinweisEl.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);" +
        "top:calc(var(--bf-chrome-oben, 70px) + 6px);z-index:79;max-width:calc(100vw - 32px);" +
        "padding:8px 14px;border-radius:999px;font:600 14px/1.3 system-ui,sans-serif;" +
        "box-shadow:0 4px 18px rgba(0,0,0,.35);pointer-events:none;transition:opacity .25s;opacity:0;text-align:center";
      document.body.appendChild(hinweisEl);
    }
    if (art === "weg") { hinweisEl.style.opacity = "0"; return; }
    var ok = art === "wieder";
    hinweisEl.textContent = (ok ? "✓ " : "⚠ ") + text(ok ? "back" : "off");
    hinweisEl.style.background = ok ? "#1f7a3a" : "#8a2a1c";
    hinweisEl.style.color = "#fff";
    hinweisEl.style.opacity = "1";
  }
  function hinweisStatus(lid, verbunden, mitHinweis) {
    if (!mitHinweis) return;
    var warOffen = Object.keys(offeneLeitungen).length > 0;
    if (verbunden) delete offeneLeitungen[lid]; else offeneLeitungen[lid] = true;
    var istOffen = Object.keys(offeneLeitungen).length > 0;
    clearTimeout(hinweisTimer);
    if (istOffen) hinweisTimer = setTimeout(function () { hinweisZeigen("ab"); }, HINWEIS_NACH_MS);
    else if (warOffen && hinweisEl && hinweisEl.style.opacity === "1") {
      hinweisZeigen("wieder");
      hinweisTimer = setTimeout(function () { hinweisZeigen("weg"); }, 1800);
    } else hinweisZeigen("weg");
  }

  /* ── Leitung ── */
  var naechsteLid = 1;
  function wsUrl(o) {
    if (o.url) return o.url;
    return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
  }

  function socket(o) {
    if (typeof o === "string") o = { url: o };
    o = o || {};
    var lid = naechsteLid++;
    var mitHinweis = o.hinweis !== false;
    var stille = o.stille || 0;          // ms ohne eingehende Nachricht → neu verbinden (0 = aus)
    var istFrisch = !!(o.raum && frisch[norm(o.raum)]);
    delete frisch[norm(o.raum || "")];

    var ws = null, beendet = false, versuch = 0, timer = null, warSchonOffen = false;
    var queue = [], lastRx = 0, versteckt = 0, offenSeit = 0;
    var listeners = { open: [], message: [], close: [], error: [], status: [] };

    var api = {
      CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3,
      url: wsUrl(o), spiel: o.spiel || "", raum: norm(o.raum || ""),
      onopen: null, onmessage: null, onclose: null, onerror: null, onstatus: null,
      get readyState() { return beendet ? 3 : (ws ? ws.readyState : 0); },
      get verbunden() { return !!(ws && ws.readyState === 1); },
      // Millisekunden seit der letzten eingehenden Nachricht. Das Relay schickt
      // jedem seine eigenen Nachrichten zurück — wer regelmäßig sendet und trotzdem
      // länger nichts hört, hat selbst keine Leitung. Vor einer Host-Wahl prüfen:
      // nicht der Host ist weg, sondern man selbst (siehe hostWahlErlaubt).
      get stilleMs() { return lastRx ? Date.now() - lastRx : Infinity; },
      // Darf dieser Client jetzt einen fehlenden Host ersetzen? Nur mit offener
      // Leitung, über die in den letzten maxStilleMs etwas ankam.
      hostWahlErlaubt: function (maxStilleMs) { return !beendet && !!(ws && ws.readyState === 1) && api.stilleMs <= (maxStilleMs || 6000); },
      get bufferedAmount() { return ws ? ws.bufferedAmount : 0; },
      addEventListener: function (typ, fn) { (listeners[typ] = listeners[typ] || []).push(fn); },
      removeEventListener: function (typ, fn) { var l = listeners[typ] || []; var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); },
      send: function (daten) {
        if (beendet) return false;
        var s = typeof daten === "string" ? daten : JSON.stringify(Object.assign({ game: api.spiel || undefined, room: api.raum || undefined }, daten));
        if (ws && ws.readyState === 1) { try { ws.send(s); return true; } catch (e) {} }
        if (o.warteschlange !== false) { queue.push(s); if (queue.length > MAX_QUEUE) queue.shift(); }
        return false;
      },
      // Sofort neu aufbauen (z. B. nach einem Raumwechsel ohne neue Leitung).
      neu: function () { if (!beendet) { versuch = 0; abreissen(); verbinden(); } },
      close: function (code, grund) {
        if (beendet) return;
        beendet = true;
        clearTimeout(timer);
        queue = [];
        hinweisStatus(lid, true, mitHinweis);
        if (ws) { var w = ws; ws = null; w.onclose = null; try { w.close(code || 1000, grund); } catch (e) {} }
        feuer("close", { code: code || 1000, reason: grund || "", wasClean: true, type: "close" });
      }
    };

    function feuer(typ, ev) {
      var h = api["on" + typ];
      if (typeof h === "function") { try { h.call(api, ev); } catch (e) { console.error(e); } }
      (listeners[typ] || []).slice().forEach(function (fn) { try { fn.call(api, ev); } catch (e) { console.error(e); } });
    }
    function status(verbunden) {
      hinweisStatus(lid, verbunden, mitHinweis);
      feuer("status", { verbunden: verbunden, wieder: verbunden && warSchonOffen, versuch: versuch, type: "status" });
    }
    function abreissen() {
      clearTimeout(timer);
      if (ws) { var w = ws; ws = null; w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(); } catch (e) {} }
    }
    function planen() {
      if (beendet) return;
      clearTimeout(timer);
      var basis = Math.min(8000, 400 * Math.pow(2, versuch++));
      timer = setTimeout(verbinden, Math.round(basis * (0.8 + Math.random() * 0.4)));
    }
    function verbinden() {
      if (beendet) return;
      abreissen();
      var w;
      try { w = new WebSocket(api.url); } catch (e) { planen(); return; }
      ws = w;
      w.onopen = function () {
        if (ws !== w) return;
        var wieder = warSchonOffen;
        versuch = 0; lastRx = Date.now(); offenSeit = Date.now();
        warSchonOffen = true;
        feuer("open", { type: "open", wieder: wieder });
        // Erst NACH onopen (dort schickt das Spiel join/hello) die gepufferten Züge.
        var q = queue; queue = [];
        q.forEach(function (s) { try { w.send(s); } catch (e) {} });
        status(true);
      };
      w.onmessage = function (ev) {
        if (ws !== w) return;
        lastRx = Date.now();
        if (istFrisch) {
          // Neuer Raum: Den Stand, den der Server unter dieser Nummer noch von
          // einer früheren Runde liegen hat, nicht übernehmen.
          if (Date.now() - offenSeit < FRISCH_MS && typeof ev.data === "string" && ev.data.indexOf('"sessionState"') > 0) {
            try { if (JSON.parse(ev.data).type === "sessionState") return; } catch (e) {}
          } else if (Date.now() - offenSeit >= FRISCH_MS) istFrisch = false;
        }
        feuer("message", ev);
      };
      w.onerror = function (ev) { if (ws === w) feuer("error", ev); };
      w.onclose = function () {
        if (ws !== w) return;
        ws = null;
        if (beendet) return;
        status(false);
        planen();
      };
    }

    function aufwachen(grund) {
      if (beendet) return;
      if (!ws || ws.readyState > 1) { versuch = 0; verbinden(); return; }
      // Nach langem Schlaf (Handy) ist die Verbindung oft nur scheinbar offen.
      if (grund === "sichtbar" && versteckt && Date.now() - versteckt > HIDDEN_RECHECK_MS) { versuch = 0; verbinden(); }
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") versteckt = Date.now();
      else { aufwachen("sichtbar"); versteckt = 0; }
    });
    g.addEventListener("online", function () { aufwachen("online"); });
    g.addEventListener("offline", function () { if (!beendet && ws) { abreissen(); status(false); planen(); } });
    g.addEventListener("pageshow", function (ev) { if (ev.persisted) aufwachen("bfcache"); });
    if (stille > 0) setInterval(function () {
      if (beendet || !ws || ws.readyState !== 1 || document.visibilityState === "hidden") return;
      if (Date.now() - lastRx > stille) { status(false); verbinden(); }
    }, Math.max(2000, Math.floor(stille / 3)));

    verbinden();
    return api;
  }

  g.BFNetz = {
    version: "2026-10-16",
    code: code, neuerRaum: neuerRaum, norm: norm, istCode: istCode, zeige: zeige, feld: feld,
    raumAusAdresse: raumAusAdresse, setzeAdresse: setzeAdresse, einladung: einladung,
    id: id, setzeId: setzeId, uid: uid, konto: konto,
    merke: merke, wiedereinstieg: wiedereinstieg, vergiss: vergiss,
    socket: socket, text: text
  };
})(window);
