(function () {
  const KEY = "brettspiele.consent.v1";
  const root = document.documentElement;
  // Self-contained CSS, damit Banner + Privatsphären-Button überall korrekt
  // aussehen/positioniert sind — auch auf Seiten, die site.css nicht laden
  // (alle Spiele & Templates laden nur game-chrome.css, nicht site.css).
  function injectCss() {
    if (document.getElementById("brett-consent-css")) return;
    const css = `
.consent-banner{position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;display:grid;grid-template-columns:minmax(220px,1fr) auto auto;gap:16px;align-items:center;padding:18px;border:1px solid var(--hairline,rgba(255,255,255,.16));border-radius:22px;background:color-mix(in srgb,var(--paper,#111827) 94%,transparent);color:var(--ink,#f8fafc);box-shadow:0 24px 80px rgba(0,0,0,.32);backdrop-filter:blur(18px)}
.consent-copy strong{display:block;font-size:18px;margin-bottom:4px}
.consent-copy p{margin:0;color:var(--muted,#9ca3af);line-height:1.45}
.consent-options{display:flex;gap:12px;flex-wrap:wrap}
.consent-options label{display:flex;gap:6px;align-items:center;font-weight:800;color:var(--ink,#f8fafc);white-space:nowrap}
.consent-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.consent-actions button{border:0;border-radius:999px;padding:10px 14px;font-weight:900;cursor:pointer;background:var(--paper-2,rgba(255,255,255,.1));color:var(--ink,#f8fafc);border:1px solid var(--hairline,rgba(255,255,255,.16))}
.consent-actions button.primary{background:var(--accent,#f59e0b);color:#111827;border-color:transparent}
.privacy-floating-button{position:fixed;right:14px;bottom:14px;z-index:9998;transition:right .18s ease,bottom .18s ease;border:1px solid var(--hairline,rgba(255,255,255,.16));border-radius:999px;padding:8px 11px;background:color-mix(in srgb,var(--paper,#111827) 88%,transparent);color:var(--muted,#9ca3af);backdrop-filter:blur(12px);font:700 12px/1 system-ui,sans-serif;cursor:pointer}
@media (max-width:800px){.consent-banner{grid-template-columns:1fr}.consent-actions{justify-content:flex-start}}`;
    const style = document.createElement("style");
    style.id = "brett-consent-css";
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  const i18n = window.BFI18N;
  const lang = () => (i18n && i18n.getLanguage ? i18n.getLanguage() : (navigator.language || "de").slice(0,2));
  const L = {
    de: {
      title: "Cookies, Speicher & Spielstatistik",
      text: "Wir nutzen notwendige lokale Speicher für Sprache, Theme, Login-Session und Spielräume. Besucherzähler und Bewertungen aktivieren wir nur mit deiner Zustimmung. Keine Werbe-Cookies, keine Drittanbieter-Tracker, keine Datenkrake mit Meeple-Hut.",
      necessary: "Notwendig",
      analytics: "Besucherzähler",
      ratings: "Bewertungen",
      acceptAll: "Alle akzeptieren",
      necessaryOnly: "Nur notwendig",
      save: "Auswahl speichern",
      settings: "Cookie-Einstellungen",
      change: "Privatsphäre"
    },
    en: { title:"Cookies, storage & game stats", text:"Necessary local storage keeps language, theme, login session and game rooms working. Visitor counters and ratings only run with your consent. No ad cookies, no third-party trackers, no meeple-shaped data monster.", necessary:"Necessary", analytics:"Visitor counter", ratings:"Ratings", acceptAll:"Accept all", necessaryOnly:"Necessary only", save:"Save selection", settings:"Cookie settings", change:"Privacy" },
    fr: { title:"Cookies, stockage et statistiques", text:"Le stockage nécessaire garde la langue, le thème et les salles de jeu. Le compteur de visites et les avis ne fonctionnent qu’avec ton accord.", necessary:"Nécessaire", analytics:"Compteur", ratings:"Avis", acceptAll:"Tout accepter", necessaryOnly:"Nécessaire seulement", save:"Enregistrer", settings:"Paramètres cookies", change:"Confidentialité" },
    es: { title:"Cookies, almacenamiento y estadísticas", text:"El almacenamiento necesario mantiene idioma, tema y salas. El contador y las valoraciones solo se activan con tu consentimiento.", necessary:"Necesario", analytics:"Contador", ratings:"Valoraciones", acceptAll:"Aceptar todo", necessaryOnly:"Solo necesario", save:"Guardar", settings:"Ajustes de cookies", change:"Privacidad" },
    it: { title:"Cookie, memoria e statistiche", text:"La memoria necessaria mantiene lingua, tema e stanze. Contatore e valutazioni funzionano solo con consenso.", necessary:"Necessario", analytics:"Contatore", ratings:"Valutazioni", acceptAll:"Accetta tutto", necessaryOnly:"Solo necessari", save:"Salva", settings:"Impostazioni cookie", change:"Privacy" },
    ru: { title:"Cookie, хранилище и статистика", text:"Необходимое хранилище нужно для языка, темы и комнат. Счётчик и оценки работают только с согласием.", necessary:"Необходимо", analytics:"Счётчик", ratings:"Оценки", acceptAll:"Принять всё", necessaryOnly:"Только необходимое", save:"Сохранить", settings:"Настройки cookie", change:"Приватность" },
    zh: { title:"Cookie、本地存储与统计", text:"必要存储用于语言、主题和房间。访问计数和评分仅在同意后启用。", necessary:"必要", analytics:"访问计数", ratings:"评分", acceptAll:"全部接受", necessaryOnly:"仅必要", save:"保存选择", settings:"Cookie 设置", change:"隐私" },
    ja: { title:"Cookie・保存・統計", text:"必要な保存は言語、テーマ、ルームに使います。訪問数と評価は同意後のみ有効です。", necessary:"必須", analytics:"訪問数", ratings:"評価", acceptAll:"すべて許可", necessaryOnly:"必須のみ", save:"保存", settings:"Cookie設定", change:"プライバシー" }
  };
  function t(key) { const d = L[lang()] || L.en; return d[key] || L.en[key] || key; }
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }
  function normalize(c) {
    return {
      necessary: true,
      analytics: !!(c && c.analytics),
      ratings: !!(c && c.ratings),
      decided: !!(c && c.decided),
      updatedAt: c && c.updatedAt || null
    };
  }
  function write(consent) {
    const next = normalize({ ...consent, decided: true, updatedAt: new Date().toISOString() });
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) {}
    root.dataset.consentAnalytics = next.analytics ? "1" : "0";
    root.dataset.consentRatings = next.ratings ? "1" : "0";
    window.dispatchEvent(new CustomEvent("brettspiele-consent-change", { detail: next }));
    return next;
  }
  function current() { return normalize(read()); }
  function has(kind) { const c = current(); return kind === "necessary" || !!c[kind]; }
  function gameId() {
    const html = document.documentElement;
    if (html.dataset.game) return html.dataset.game;
    const m = location.pathname.match(/\/games\/([^/]+)/);
    return m ? m[1] : "site";
  }
  async function recordVisit() {
    if (!has("analytics")) return;
    try {
      await fetch("/api/visit", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ game: gameId(), path: location.pathname }) });
      window.dispatchEvent(new CustomEvent("brettspiele-visit-recorded"));
    } catch (e) {}
  }
  function banner() {
    const existing = document.querySelector(".consent-banner");
    if (existing) existing.remove();
    const c = current();
    const el = document.createElement("section");
    el.className = "consent-banner";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", t("settings"));
    el.innerHTML = `
      <div class="consent-copy"><strong>${t("title")}</strong><p>${t("text")}</p></div>
      <div class="consent-options">
        <label><input type="checkbox" checked disabled> ${t("necessary")}</label>
        <label><input type="checkbox" data-consent-analytics ${c.analytics ? "checked" : ""}> ${t("analytics")}</label>
        <label><input type="checkbox" data-consent-ratings ${c.ratings ? "checked" : ""}> ${t("ratings")}</label>
      </div>
      <div class="consent-actions">
        <button type="button" data-consent-necessary>${t("necessaryOnly")}</button>
        <button type="button" data-consent-save>${t("save")}</button>
        <button type="button" class="primary" data-consent-all>${t("acceptAll")}</button>
      </div>`;
    document.body.appendChild(el);
    el.querySelector("[data-consent-necessary]").addEventListener("click", () => { write({ analytics:false, ratings:false }); el.remove(); recordVisit(); });
    el.querySelector("[data-consent-all]").addEventListener("click", () => { write({ analytics:true, ratings:true }); el.remove(); recordVisit(); });
    el.querySelector("[data-consent-save]").addEventListener("click", () => {
      write({ analytics: el.querySelector("[data-consent-analytics]").checked, ratings: el.querySelector("[data-consent-ratings]").checked });
      el.remove(); recordVisit();
    });
  }
  function privacyButton() {
    if (document.querySelector(".privacy-floating-button")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "privacy-floating-button";
    btn.style.position = "fixed";
    btn.style.zIndex = "9998";
    btn.textContent = t("change");
    btn.addEventListener("click", banner);
    document.body.appendChild(btn);
    schedulePlace();
  }
  // --- Platzierung am unteren Bildschirmrand mit Ausweichen vor anderen
  //     fixen/klebenden Schaltflächen (Touch-Pads, Aktionsleisten etc.) ---
  const MARGIN = 14, GAP = 10;
  function isFloating(el) {
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const pos = getComputedStyle(n).position;
      if (pos === "fixed" || pos === "sticky") return true;
    }
    return false;
  }
  // Seit der Regel „Site-Knöpfe frei“ (assets/SPIELFLAECHE.md) gehört der Rand
  // der Site: Spiele halten die Zonen frei. Der Knopf weicht deshalb nur noch
  // den anderen Site-Knöpfen aus (Zurück, Leiste, Controller-Hinweise) und steht
  // so immer an derselben Stelle — früher wich er auch Spielknöpfen aus und
  // wanderte dabei mitten ins Spiel.
  const SITE_CHROME = ".game-top-actions, .game-top-left, .bfpad-hints";
  function obstacleRects(btn) {
    const sel = 'button, a[href], [role="button"], input:not([type="hidden"]), select, textarea, .bfpad-hints';
    const out = [];
    // Nur auf Spielseiten (dort gilt die Regel); andere Seiten weichen wie bisher allem aus.
    const spielSeite = !!document.querySelector(".game-top-actions");
    document.querySelectorAll(sel).forEach((el) => {
      if (el === btn || btn.contains(el) || el.contains(btn)) return;
      if (spielSeite && !el.closest(SITE_CHROME)) return;
      if (el.closest(".consent-banner, .brett-back-overlay")) return;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.pointerEvents === "none" || cs.opacity === "0") return;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      if (r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) return;
      if (!isFloating(el)) return;
      out.push(r);
    });
    return out;
  }
  function intersects(a, b, gap) {
    return !(a.right + gap <= b.left || a.left - gap >= b.right || a.bottom + gap <= b.top || a.top - gap >= b.bottom);
  }
  function placePrivacy() {
    const btn = document.querySelector(".privacy-floating-button");
    if (!btn || getComputedStyle(btn).display === "none") return;
    const W = window.innerWidth, H = window.innerHeight;
    const rect0 = btn.getBoundingClientRect();
    const bw = rect0.width, bh = rect0.height;
    if (!bw || !bh) return;
    const obs = obstacleRects(btn);
    // Kandidaten: erst die rechte Spalte nach oben, dann die untere Zeile nach links.
    const candidates = [];
    // Handy-Spielseite: Site-Knöpfe liegen alle unten in EINER Zeile (assets/SPIELFLAECHE.md),
    // damit die Freihaltezone flach bleibt — erst die Lücke zwischen „← Menü“ und ☰ versuchen,
    // senkrecht mittig zum ☰-Knopf.
    const toggle = document.querySelector(".game-actions-toggle");
    const tr = toggle && toggle.offsetParent ? toggle.getBoundingClientRect() : null;
    if (tr && W <= 680 && tr.bottom > H / 2) {
      const rowBottom = Math.max(0, Math.round(H - tr.bottom + (tr.height - bh) / 2));
      for (let r = Math.round(W - tr.left) + GAP; r + bw <= W - MARGIN; r += 4) candidates.push({ right: r, bottom: rowBottom, px: true });
    }
    for (let b = MARGIN; b + bh <= H - MARGIN; b += bh + GAP) candidates.push({ right: MARGIN, bottom: b });
    for (let r = MARGIN + bw + GAP; r + bw <= W - MARGIN; r += bw + GAP) candidates.push({ right: r, bottom: MARGIN });
    let chosen = candidates[0] || { right: MARGIN, bottom: MARGIN };
    for (const c of candidates) {
      const box = { left: W - c.right - bw, right: W - c.right, top: H - c.bottom - bh, bottom: H - c.bottom };
      if (!obs.some((o) => intersects(box, o, GAP))) { chosen = c; break; }
    }
    if (chosen.px) { // aus echten Knopf-Positionen gemessen — Safe-Area steckt schon drin
      btn.style.right = chosen.right + "px";
      btn.style.bottom = chosen.bottom + "px";
      return;
    }
    btn.style.right = "calc(" + chosen.right + "px + env(safe-area-inset-right, 0px))";
    btn.style.bottom = "calc(" + chosen.bottom + "px + env(safe-area-inset-bottom, 0px))";
  }
  let placeScheduled = false;
  function schedulePlace() {
    if (placeScheduled) return;
    placeScheduled = true;
    requestAnimationFrame(() => { placeScheduled = false; placePrivacy(); });
  }
  let watching = false;
  function watchLayout() {
    if (watching) return;
    watching = true;
    addEventListener("resize", schedulePlace);
    addEventListener("orientationchange", schedulePlace);
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        const node = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (node && node.closest && node.closest(".privacy-floating-button")) continue;
        schedulePlace();
        return;
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class", "hidden", "aria-hidden"] });
  }
  function init() {
    injectCss();
    const c = current();
    root.dataset.consentAnalytics = c.analytics ? "1" : "0";
    root.dataset.consentRatings = c.ratings ? "1" : "0";
    privacyButton();
    watchLayout();
    if (!c.decided) banner(); else recordVisit();
  }
  window.BrettConsent = { current, has, write, showSettings: banner, recordVisit, gameId };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.addEventListener("brettspiele-language-change", () => {
    document.querySelector(".privacy-floating-button")?.remove();
    privacyButton();
    if (document.querySelector(".consent-banner")) banner();
  });
})();
