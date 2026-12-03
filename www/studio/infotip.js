// Studio: längere Erklärungstexte hinter ein (i) klappen.
// Erfasst beim Laden alle nicht-leeren p.hint / p.pick-lead ab MIN Zeichen.
// Ausnahme: data-keep (bleibt sichtbar). Leere Hinweise (Status, später per JS gefüllt)
// bleiben unberührt. Das <p> selbst bleibt erhalten, damit id/hidden/data-for weiter wirken.
(function () {
  var MIN = 70;
  var css =
    ".info-fold{display:flex;align-items:flex-start;gap:6px}" +
    ".info-fold[hidden]{display:none}" +
    ".info-btn{flex:none;width:18px;height:18px;padding:0;border-radius:50%;border:1px solid var(--line);" +
    "background:var(--chip);color:var(--muted);font:italic 700 11px/16px Georgia,serif;cursor:pointer}" +
    ".info-btn:hover,.info-btn[aria-expanded=true]{color:var(--text);border-color:var(--gold)}" +
    ".info-body{flex:1;min-width:0}" +
    ".info-fold:not(.open) .info-body{display:none}" +
    ".info-part{display:block;margin:0 0 6px}.info-part:last-child{margin:0}";
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  function candidate(el) {
    return el && el.matches && el.matches("p.hint, p.pick-lead") && !el.hasAttribute("data-keep") &&
      !el.querySelector("input, select, textarea, button") && el.textContent.trim().length >= MIN;
  }

  function fold(p) {
    var body = document.createElement("span");
    body.className = "info-body";
    // direkt folgende Erklärungen ohne id zu einem (i) zusammenfassen
    var parts = [p], n = p.nextElementSibling;
    while (candidate(n) && !n.id && !n.hasAttribute("data-for")) { parts.push(n); n = n.nextElementSibling; }
    parts.forEach(function (q, i) {
      var box = body;
      if (parts.length > 1) { box = document.createElement("span"); box.className = "info-part"; body.appendChild(box); }
      while (q.firstChild) box.appendChild(q.firstChild);
      if (i) q.remove();
    });
    var b = document.createElement("button");
    b.type = "button";
    b.className = "info-btn";
    b.textContent = "i";
    b.title = "Erklärung anzeigen";
    b.setAttribute("aria-label", "Erklärung anzeigen");
    b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", function (e) {
      e.preventDefault();
      var open = p.classList.toggle("open");
      b.setAttribute("aria-expanded", String(open));
      b.title = open ? "Erklärung ausblenden" : "Erklärung anzeigen";
    });
    p.classList.add("info-fold");
    p.appendChild(b);
    p.appendChild(body);
  }

  function run() {
    Array.prototype.slice.call(document.querySelectorAll("p.hint, p.pick-lead"))
      .filter(function (p) { return p.isConnected && candidate(p); })
      .forEach(function (p) { if (p.isConnected && !p.classList.contains("info-fold")) fold(p); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
