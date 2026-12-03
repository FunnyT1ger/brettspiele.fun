/* Tessera — Plättchensets (Datentabelle, gilt für ALLE Skins).

   Ein Plättchen ist ein Quadrat. Jede Kante hat drei „Anschlüsse“ (Ports), im
   Uhrzeigersinn gezählt:  N0 N1 N2 | E0 E1 E2 | S0 S1 S2 | W0 W1 W2
       N0 = Nordkante, westliches Ende   N1 = Mitte   N2 = östliches Ende
       E0 = Ostkante, nördliches Ende …  S0 = Südkante, östliches Ende …  W0 = Westkante, südliches Ende …
   „N“ ohne Ziffer = alle drei Anschlüsse der Kante.

   kanten: Nord, Ost, Süd, West — S = Siedlung, W = Weg, L = Land.
   gebiete: die zusammenhängenden Gebiete auf dem Plättchen
       a: "S" Siedlung | "W" Weg | "L" Land | "M" Wahrzeichen (Mitte, keine Anschlüsse)
       p: belegte Anschlüsse,  b: Bonussymbole (nur Siedlung)
   n: Anzahl im Set (das Startplättchen kommt EINMAL zusätzlich dazu).

   Neue Plättchen/Erweiterungen: einfach weitere Einträge bzw. ein weiteres Set
   anlegen. Die Logik (logik.js) leitet alles Weitere ab; tests/logik.test.mjs prüft,
   dass jede Kante zu den Gebieten passt und jeder Anschluss genau einmal vorkommt. */
(function (g) {
  "use strict";
  var basis = {
    id: "basis",
    start: "kappeGerade",
    plaettchen: [
      // ---- Wahrzeichen ----
      { id: "mal",          kanten: "LLLL", n: 4, gebiete: [{ a: "M" }, { a: "L", p: "N E S W" }] },
      { id: "malWeg",       kanten: "LLWL", n: 3, gebiete: [{ a: "M" }, { a: "W", p: "S1" }, { a: "L", p: "N E S0 S2 W" }] },
      // ---- Siedlung über mehrere Kanten ----
      { id: "voll",         kanten: "SSSS", n: 1, gebiete: [{ a: "S", p: "N E S W", b: 1 }] },
      { id: "drei",         kanten: "SSLS", n: 3, gebiete: [{ a: "S", p: "N E W" }, { a: "L", p: "S" }] },
      { id: "dreiB",        kanten: "SSLS", n: 1, gebiete: [{ a: "S", p: "N E W", b: 1 }, { a: "L", p: "S" }] },
      { id: "dreiWeg",      kanten: "SSWS", n: 1, gebiete: [{ a: "S", p: "N E W" }, { a: "W", p: "S1" }, { a: "L", p: "S0" }, { a: "L", p: "S2" }] },
      { id: "dreiWegB",     kanten: "SSWS", n: 2, gebiete: [{ a: "S", p: "N E W", b: 1 }, { a: "W", p: "S1" }, { a: "L", p: "S0" }, { a: "L", p: "S2" }] },
      { id: "ecke",         kanten: "SLLS", n: 3, gebiete: [{ a: "S", p: "N W" }, { a: "L", p: "E S" }] },
      { id: "eckeB",        kanten: "SLLS", n: 2, gebiete: [{ a: "S", p: "N W", b: 1 }, { a: "L", p: "E S" }] },
      { id: "eckeWeg",      kanten: "SWWS", n: 3, gebiete: [{ a: "S", p: "N W" }, { a: "W", p: "E1 S1" }, { a: "L", p: "E2 S0" }, { a: "L", p: "E0 S2" }] },
      { id: "eckeWegB",     kanten: "SWWS", n: 2, gebiete: [{ a: "S", p: "N W", b: 1 }, { a: "W", p: "E1 S1" }, { a: "L", p: "E2 S0" }, { a: "L", p: "E0 S2" }] },
      { id: "band",         kanten: "SLSL", n: 1, gebiete: [{ a: "S", p: "N S" }, { a: "L", p: "E" }, { a: "L", p: "W" }] },
      { id: "bandB",        kanten: "SLSL", n: 2, gebiete: [{ a: "S", p: "N S", b: 1 }, { a: "L", p: "E" }, { a: "L", p: "W" }] },
      // ---- getrennte Siedlungskappen ----
      { id: "zweiKappen",   kanten: "SLSL", n: 3, gebiete: [{ a: "S", p: "N" }, { a: "S", p: "S" }, { a: "L", p: "E W" }] },
      { id: "eckKappen",    kanten: "SSLL", n: 2, gebiete: [{ a: "S", p: "N" }, { a: "S", p: "E" }, { a: "L", p: "S W" }] },
      { id: "kappe",        kanten: "SLLL", n: 5, gebiete: [{ a: "S", p: "N" }, { a: "L", p: "E S W" }] },
      { id: "kappeKurveR",  kanten: "SWWL", n: 3, gebiete: [{ a: "S", p: "N" }, { a: "W", p: "E1 S1" }, { a: "L", p: "E2 S0" }, { a: "L", p: "E0 S2 W" }] },
      { id: "kappeKurveL",  kanten: "SLWW", n: 3, gebiete: [{ a: "S", p: "N" }, { a: "W", p: "S1 W1" }, { a: "L", p: "S2 W0" }, { a: "L", p: "E S0 W2" }] },
      { id: "kappeGerade",  kanten: "SWLW", n: 3, gebiete: [{ a: "S", p: "N" }, { a: "W", p: "E1 W1" }, { a: "L", p: "E0 W2" }, { a: "L", p: "E2 S W0" }] },
      { id: "kappeKreuz",   kanten: "SWWW", n: 3, gebiete: [{ a: "S", p: "N" }, { a: "W", p: "E1" }, { a: "W", p: "S1" }, { a: "W", p: "W1" },
                                                            { a: "L", p: "E0 W2" }, { a: "L", p: "E2 S0" }, { a: "L", p: "S2 W0" }] },
      // ---- nur Wege ----
      { id: "gerade",       kanten: "WLWL", n: 8, gebiete: [{ a: "W", p: "N1 S1" }, { a: "L", p: "N2 E S0" }, { a: "L", p: "S2 W N0" }] },
      { id: "kurve",        kanten: "LLWW", n: 9, gebiete: [{ a: "W", p: "S1 W1" }, { a: "L", p: "S2 W0" }, { a: "L", p: "N E S0 W2" }] },
      { id: "gabel",        kanten: "LWWW", n: 4, gebiete: [{ a: "W", p: "E1" }, { a: "W", p: "S1" }, { a: "W", p: "W1" },
                                                            { a: "L", p: "N E0 W2" }, { a: "L", p: "E2 S0" }, { a: "L", p: "S2 W0" }] },
      { id: "kreuz",        kanten: "WWWW", n: 1, gebiete: [{ a: "W", p: "N1" }, { a: "W", p: "E1" }, { a: "W", p: "S1" }, { a: "W", p: "W1" },
                                                            { a: "L", p: "N2 E0" }, { a: "L", p: "E2 S0" }, { a: "L", p: "S2 W0" }, { a: "L", p: "W2 N0" }] }
    ]
  };
  var sets = { basis: basis };
  if (typeof module !== "undefined" && module.exports) module.exports = sets;
  g.TesseraSets = sets;
})(typeof window !== "undefined" ? window : globalThis);
