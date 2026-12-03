/* =============================================================================
 * game-credits.js — geteilter Lizenz-/Attributions-Footer für Spiele.
 * -----------------------------------------------------------------------------
 * Bindet man ein Spiel per <script src="../../assets/game-credits.js"> ein,
 * zeigt es am Seitenende automatisch seine Lizenz und die Attribution für
 * mitgeliefertes Fremdmaterial. Datenquelle:
 *
 *   games/<slug>/game.json  →  "license": { inherit, code, content, holder,
 *                                            year, thirdParty:[…] }
 *   games/LICENSE.json      →  Site-Standardlizenz, die geerbt wird
 *
 * Die Vererbung wird hier clientseitig aufgelöst — mit denselben Regeln wie
 * tools/generate_catalog.py (siehe games/LICENSE). So funktioniert der Footer
 * sofort, sobald man die Vorlage kopiert, ohne dass erst der Build laufen muss.
 * Additiv und fehlertolerant: fehlt eine Datei, wird schlicht nichts angezeigt.
 * ============================================================================= */
(function () {
  'use strict';
  if (window.__brettCreditsWired) return;
  window.__brettCreditsWired = true;

  var I18N = window.BFI18N || null;

  // Vollständige Übersetzung der drei Footer-Labels für alle Site-Sprachen —
  // hält game-credits.js unabhängig von den geteilten i18n-Packs. Gibt es zu
  // credits.* doch einen Eintrag in BFI18N, gewinnt dieser.
  var LABELS = {
    de: { code: 'Code', content: 'Inhalte',  includes: 'Enthält', reserved: 'Alle Rechte vorbehalten' },
    en: { code: 'Code', content: 'Content',  includes: 'Includes', reserved: 'All rights reserved' },
    fr: { code: 'Code', content: 'Contenus', includes: 'Comprend', reserved: 'Tous droits réservés' },
    es: { code: 'Código', content: 'Contenido', includes: 'Incluye', reserved: 'Todos los derechos reservados' },
    it: { code: 'Codice', content: 'Contenuti', includes: 'Include', reserved: 'Tutti i diritti riservati' },
    ru: { code: 'Код', content: 'Контент', includes: 'Включает', reserved: 'Все права защищены' },
    zh: { code: '代码', content: '内容', includes: '包含', reserved: '保留所有权利' },
    ja: { code: 'コード', content: 'コンテンツ', includes: '収録', reserved: 'All rights reserved' }
  };
  function lang() {
    var l = document.documentElement.getAttribute('data-locale') || document.documentElement.lang || 'de';
    return (l.slice(0, 2)).toLowerCase();
  }
  function t(key, vars, fallback) {
    if (I18N) {
      var v = I18N.t(key, vars || {}, '');
      if (v && v !== key) return v;
    }
    var short = key.indexOf('.') >= 0 ? key.split('.').pop() : key;
    var pack = LABELS[lang()] || LABELS.de;
    return pack[short] || fallback || key;
  }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Ordner-Slug aus dem Pfad: …/games/<slug>/… — funktioniert auch unter /<lang>/.
  function gameSlug() {
    var segs = location.pathname.split('/').filter(Boolean);
    var i = segs.indexOf('games');
    return (i >= 0 && segs[i + 1]) ? segs[i + 1] : '';
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function stripComments(obj) {
    var out = {};
    for (var k in obj) if (k.charAt(0) !== '_') out[k] = obj[k];
    return out;
  }

  function dedupThirdParty(list) {
    var byName = {}, order = [];
    (list || []).forEach(function (e) {
      if (!e || !e.name) return;
      var key = String(e.name).toLowerCase();
      if (!(key in byName)) order.push(key);
      byName[key] = stripComments(e);
    });
    return order.map(function (k) { return byName[k]; });
  }

  // Muss zur Auflösung in tools/generate_catalog.py passen.
  function resolveLicense(gameLic, siteDefault) {
    var game = (gameLic && typeof gameLic === 'object') ? gameLic : {};
    var inherit = game.inherit !== false;
    var fields = {};
    for (var k in game) if (k !== 'inherit' && k !== 'thirdParty' && k.charAt(0) !== '_') fields[k] = game[k];

    var base = {}, third;
    if (inherit) {
      for (var s in siteDefault) if (s !== 'thirdParty' && s.charAt(0) !== '_') base[s] = siteDefault[s];
      for (var f in fields) if (String(fields[f]).trim() !== '') base[f] = fields[f];
      third = (siteDefault.thirdParty || []).concat(game.thirdParty || []);
    } else {
      base = fields;
      third = game.thirdParty || [];
    }
    third = dedupThirdParty(third);
    if (third.length) base.thirdParty = third;
    return base;
  }

  // Bekannte SPDX-Kürzel für hübsche Anzeige; alles andere wird 1:1 gezeigt.
  var NICE = { 'MIT': 'MIT', 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'CC-BY-NC-4.0': 'CC BY-NC 4.0',
    'CC0-1.0': 'CC0 1.0', 'OFL-1.1': 'OFL 1.1', 'APACHE-2.0': 'Apache 2.0', 'GPL-3.0': 'GPL 3.0',
    'GPL-3.0-OR-LATER': 'GPL-3.0+', 'AGPL-3.0-OR-LATER': 'AGPL-3.0+' };
  function nice(id) {
    var key = String(id || '').toUpperCase();
    if (key === 'LICENSEREF-ALL-RIGHTS-RESERVED') return t('credits.reserved', {}, 'Alle Rechte vorbehalten');
    return NICE[key] || id;
  }

  function render(lic) {
    if (!lic || (!lic.code && !lic.content && !(lic.thirdParty && lic.thirdParty.length))) return;

    var parts = [];
    if (lic.code) parts.push(esc(t('credits.code', {}, 'Code')) + ': ' + esc(nice(lic.code)));
    if (lic.content) parts.push(esc(t('credits.content', {}, 'Inhalte')) + ': ' + esc(nice(lic.content)));
    var copyright = '';
    if (lic.holder) copyright = '© ' + (lic.year ? esc(lic.year) + ' ' : '') + esc(lic.holder);

    var third = '';
    if (lic.thirdParty && lic.thirdParty.length) {
      var items = lic.thirdParty.map(function (e) {
        var label = esc(e.name) + (e.license ? ' (' + esc(nice(e.license)) + ')' : '');
        return e.url ? '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">' + label + '</a>' : label;
      }).join(', ');
      third = '<div class="gc-third">' + esc(t('credits.includes', {}, 'Enthält')) + ': ' + items + '</div>';
    }

    var foot = document.createElement('footer');
    foot.className = 'game-credits';
    foot.innerHTML =
      '<div class="gc-line">' +
        (copyright ? '<span class="gc-copy">' + copyright + '</span>' : '') +
        (parts.length ? '<span class="gc-lic">' + parts.join(' · ') + '</span>' : '') +
      '</div>' + third;
    // Platz im Spiel: <div data-game-credits></div> (z. B. unten im Menü) — so
    // bleibt ein Spiel, das genau das Fenster füllt, ohne Seiten-Scrollleiste
    // (Regel 7 in assets/SPIELFLAECHE.md). Ohne Platzhalter: ans Seitenende.
    var slot = document.querySelector('[data-game-credits]');
    if (slot) { foot.classList.add('gc-inline'); slot.appendChild(foot); }
    else document.body.appendChild(foot);

    if (!document.getElementById('gc-style')) {
      var st = document.createElement('style');
      st.id = 'gc-style';
      st.textContent =
        '.game-credits{max-width:960px;margin:8px auto 20px;padding:14px 16px;font:400 .78rem/1.5 "Geist",system-ui,sans-serif;' +
        'opacity:.62;text-align:center}' +
        '.game-credits a{color:inherit;text-decoration:underline;text-underline-offset:2px}' +
        '.game-credits .gc-line{display:flex;gap:6px 14px;justify-content:center;flex-wrap:wrap}' +
        '.game-credits .gc-third{margin-top:4px}' +
        '.game-credits.gc-inline{max-width:none;margin:0;padding:6px 8px}';
      document.head.appendChild(st);
    }
  }

  function init() {
    var slug = gameSlug();
    if (!slug) return;
    Promise.all([
      fetchJson('/games/' + encodeURIComponent(slug) + '/game.json'),
      fetchJson('/games/LICENSE.json')
    ]).then(function (res) {
      var meta = res[0] || {};
      var site = stripComments(res[1] || {});
      render(resolveLicense(meta.license, site));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
