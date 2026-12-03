/* Mein Konto: Zustimmungen zu Rechtstexten, Verlauf, Daten-Export, Konto löschen.
   Die Seite ist bewusst deutsch wie die Rechtstexte selbst. Alles Verbindliche
   prüft und protokolliert der Server (/api/legal/*, /api/account/*). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var ACTION = {
    accepted: '<span class="acc-ok">✓ zugestimmt</span>',
    declined: '<span class="acc-no">✗ abgelehnt</span>',
    acknowledged: '<span class="acc-ok">✓ zur Kenntnis genommen</span>',
    license_site: "Lizenz gewählt: wie die Seite (AGPL-3.0 / CC BY-SA 4.0)",
    license_own: "Lizenz gewählt: eigene Lizenz",
    account_deleted: "Konto gelöscht"
  };
  var LICENSE_NAMES = { "LicenseRef-All-Rights-Reserved": "alle Rechte vorbehalten" };
  var me = null, docs = {};

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function when(ts) {
    if (!ts) return "—";
    try { return new Date(ts * 1000).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }); }
    catch (e) { return "—"; }
  }
  function api(path, body) {
    var opts = { credentials: "same-origin", headers: {} };
    if (body !== undefined) { opts.method = "POST"; opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) { var e = new Error(d.error || "HTTP " + r.status); e.data = d; throw e; }
        return d;
      });
    });
  }

  function renderInfo(user) {
    var ways = [];
    if (user.hasPassword) ways.push("Passwort");
    (user.authProviders || []).forEach(function (p) { ways.push(p.charAt(0).toUpperCase() + p.slice(1)); });
    $("accInfo").innerHTML =
      "<dt>Benutzername</dt><dd>" + esc(user.username) + "</dd>" +
      "<dt>Anzeigename</dt><dd>" + esc(user.displayName) + "</dd>" +
      "<dt>Konto seit</dt><dd>" + when(user.createdAt) + "</dd>" +
      "<dt>Anmeldung über</dt><dd>" + esc(ways.join(", ") || "—") + "</dd>" +
      "<dt>2FA</dt><dd>" + (user.twofaEnabled ? "aktiv" : "nicht eingerichtet") + "</dd>";
    $("accPwWrap").hidden = !user.hasPassword;
  }

  function renderDocs(data) {
    docs = {};
    var restricted = data.restricted || [];
    $("accDocs").innerHTML = (data.documents || []).map(function (d) {
      docs[d.id] = d;
      var a = d.answer, state;
      if (a && d.current) state = ACTION[a.action] + "<br><span class=\"acc-small\">am " + when(a.at) + "</span>";
      else if (a) state = '<span class="acc-open">offen</span><br><span class="acc-small">zuletzt: ' + (ACTION[a.action] || esc(a.action)) + " für Fassung " + esc(a.version) + "</span>";
      else state = '<span class="acc-open">offen</span>';
      var buttons = "";
      if (d.kind === "notice") {
        if (!d.done) buttons = '<button class="acc-btn primary" data-act="acknowledged" data-doc="' + esc(d.id) + '">Zur Kenntnis genommen</button>';
      } else {
        var accepted = d.current && a && a.action === "accepted";
        var declined = d.current && a && a.action === "declined";
        if (!accepted) buttons += '<button class="acc-btn primary" data-act="accepted" data-doc="' + esc(d.id) + '">Zustimmen</button>';
        if (!declined && !accepted) buttons += '<button class="acc-btn" data-act="declined" data-doc="' + esc(d.id) + '">Ablehnen</button>';
      }
      var changes = (d.changes || []).length
        ? '<details><summary class="acc-small">Was ist neu?</summary><ul>' + d.changes.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul></details>"
        : "";
      return "<tr><td><a href=\"" + esc(d.url) + "\" target=\"_blank\" rel=\"noopener\">" + esc(d.title) + "</a>" +
        '<br><span class="acc-small">' + (d.kind === "notice" ? "Information" : "Zustimmung erforderlich") + "</span>" + changes + "</td>" +
        "<td>" + esc(d.date || d.version) + '<br><code class="sha" title="SHA-256 des Textes">' + esc((d.sha256 || "").slice(0, 12)) + "</code></td>" +
        "<td>" + state + "</td><td><div class=\"acc-btns\">" + buttons + "</div></td></tr>";
    }).join("");
    var box = $("accRestricted");
    if (restricted.length) {
      var names = restricted.map(function (id) { return docs[id] ? docs[id].title : id; }).join(" und ");
      box.innerHTML = "<strong>Veröffentlichen ist gerade gesperrt.</strong> Der aktuellen Fassung von " + esc(names) +
        " hast du noch nicht zugestimmt. Für dich gilt bis dahin die bisherige Fassung: spielen, anmelden, Daten " +
        "herunterladen und das Konto löschen geht weiter; Spiele anlegen, einreichen oder live stellen erst nach Zustimmung.";
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }

  function renderHistory(data) {
    var rows = (data.history || []).map(function (r) {
      var what = r.doc === "license"
        ? "Lizenz für Spiel „" + esc(r.subject) + "“"
        : (docs[r.doc] ? esc(docs[r.doc].title) : esc(r.doc));
      var answer = ACTION[r.action] || esc(r.action);
      if (r.details && r.details.license === "own") {
        answer += " — Code: " + esc(LICENSE_NAMES[r.details.code] || r.details.code) + ", Inhalte: " + esc(LICENSE_NAMES[r.details.content] || r.details.content);
      }
      if (r.details && r.details.holder) answer += " · Namensnennung: " + esc(r.details.holder);
      return "<tr><td>" + when(r.ts) + "</td><td>" + what + "</td><td>" + esc(r.version || "—") + "</td><td>" + answer +
        "</td><td><code class=\"sha\">" + esc((r.sha256 || "").slice(0, 12)) + "</code></td></tr>";
    }).join("");
    $("accHistory").innerHTML = rows || '<tr><td colspan="5" class="acc-small">Noch keine Einträge.</td></tr>';
    $("accRetention").textContent = "Das Protokoll ist nur um neue Einträge erweiterbar. Nach einer Kontolöschung bleibt es " +
      Math.round((data.retentionDays || 1095) / 365) + " Jahre als Nachweis erhalten und wird dann gelöscht.";
  }

  function load() {
    return api("/api/account/consents").then(function (data) {
      renderDocs(data);
      renderHistory(data);
    });
  }

  $("accDocs").addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-act]");
    if (!btn) return;
    var d = docs[btn.dataset.doc];
    var act = btn.dataset.act;
    if (act === "declined" && !confirm("Der aktuellen Fassung von „" + d.title + "“ nicht zustimmen?\n\n" +
        "Für dich gilt dann die bisherige Fassung weiter. Spielen, Anmelden, Daten herunterladen und Konto löschen bleiben möglich; " +
        "neue Inhalte veröffentlichen kannst du erst nach Zustimmung. Der Anbieter kann den Vertrag mit vier Wochen Frist kündigen.")) return;
    btn.disabled = true;
    api("/api/legal/respond", { doc: d.id, version: d.version, action: act, via: "account" })
      .then(function () { $("accDocsMsg").textContent = "Gespeichert."; if (window.BrettAuth) window.BrettAuth.refresh(); return load(); })
      .catch(function (err) {
        $("accDocsMsg").textContent = err.message === "version_outdated"
          ? "Inzwischen gibt es eine neuere Fassung — die Tabelle wurde aktualisiert."
          : "Konnte nicht gespeichert werden (" + err.message + ").";
        return load();
      });
  });

  $("accConfirm").addEventListener("input", function () {
    $("accDelete").disabled = !me || this.value.trim().toLowerCase() !== me.username.toLowerCase();
  });
  $("accDelete").addEventListener("click", function () {
    if (!me) return;
    if (!confirm("Konto „" + me.username + "“ jetzt endgültig löschen?")) return;
    $("accDelete").disabled = true;
    api("/api/account/delete", { confirm: $("accConfirm").value.trim(), password: $("accPw").value })
      .then(function () {
        $("accMain").hidden = true;
        $("accLoading").hidden = false;
        $("accLoading").textContent = "Dein Konto wurde gelöscht. Danke fürs Mitspielen!";
        try { sessionStorage.clear(); } catch (e) {}
        setTimeout(function () { location.href = "/"; }, 2500);
      })
      .catch(function (err) {
        var map = { invalid_password: "Das Passwort stimmt nicht.", confirm_mismatch: "Der eingetippte Name passt nicht.",
                    cannot_target_admin: "Administrator-Konten lassen sich hier nicht löschen." };
        $("accDeleteMsg").textContent = map[err.message] || ("Löschen fehlgeschlagen (" + err.message + ").");
        $("accDelete").disabled = false;
      });
  });
  $("accLoginBtn").addEventListener("click", function () { if (window.BrettAuth) window.BrettAuth.open(); });

  function show(state) {
    $("accLoading").hidden = true;
    if (!state || !state.authenticated || !state.user) {
      me = null; $("accMain").hidden = true; $("accLogin").hidden = false; return;
    }
    me = state.user;
    $("accLogin").hidden = true; $("accMain").hidden = false;
    renderInfo(me);
    load().catch(function () { $("accDocsMsg").textContent = "Zustimmungen konnten nicht geladen werden."; });
  }
  window.addEventListener("brettspiele-auth-change", function (e) {
    var st = e.detail;
    if (!st || !me || !st.user || st.user.username !== me.username) show(st);
  });
  if (window.BrettAuth) window.BrettAuth.refresh();
})();
