/* three.js r164 als globales THREE für Spiele mit klassischen Skripten
   (LevelUp, Texas Hold'em, Lacuna) — damit alle Tische dieselbe three.js-
   Fassung und damit dasselbe Licht haben wie die ES-Modul-Spiele.

   Einbinden statt three.min.js/GLTFLoader.js:
     <script src="../../assets/tisch3d/tisch3d.js?v=…"></script>
     <script type="module" src="../../assets/tisch3d/three-global.js?v=…"
             data-danach="game.render3d.js?v=… game.js?v=…"></script>

   Lädt three + GLTFLoader, setzt window.THREE (inkl. THREE.GLTFLoader) und
   lädt danach die Skripte aus data-danach der Reihe nach. Scheitert three,
   laufen die Skripte trotzdem (die Renderer haben einen Ersatz ohne 3D). */
const tag = document.querySelector("script[data-danach]");
window.__bfThreeGestartet = true;   // für den Wächter in tisch3d.js
try {
  // Mit Zeitgrenze: hängt der Import (am iPhone beobachtet), sollen die Spiel-Skripte
  // trotzdem laden — dann eben mit dem Ersatz ohne 3D statt gar nicht.
  const [T, G] = await Promise.race([
    Promise.all([
      import("../vendor/three/three.module.min-0.164.1.js"),
      import("../vendor/three/GLTFLoader-0.164.1.js")
    ]),
    new Promise((_, nein) => setTimeout(() => nein(new Error("Zeitüberschreitung nach 25 s")), 25000))
  ]);
  window.THREE = Object.assign({}, T, { GLTFLoader: G.GLTFLoader });
} catch (e) {
  console.warn("[tisch3d] three.js nicht geladen:", e);
  // Netzfehler (nicht die Zeitgrenze): Seite einmal neu laden lassen (assets/nachladen.js)
  if (!/Zeitüberschreitung/.test(e && e.message) && window.BFNachladen && window.BFNachladen("three.js")) await new Promise(() => {});
}
// Laden übernimmt tisch3d.js (BFDanach) — genau einmal, auch wenn der Wächter schneller war.
if (window.BFDanach) window.BFDanach("three-global");
else for (const src of (tag && tag.dataset.danach || "").split(/\s+/).filter(Boolean)) {
  await new Promise(done => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = s.onerror = done;
    document.body.appendChild(s);
  });
}
