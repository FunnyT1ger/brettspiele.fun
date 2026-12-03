/* Quadrum – Skins: ein Config-Objekt je Skin (nur Daten). Darstellung liest sie in welt3d.js,
 * Töne in klang.js, Logo/Akzent in game.js. Neuer Skin = Eintrag hier + i18n `qd.skin.<id>`.
 *
 *  welt.himmel   [oben, unten]   Verlauf der Himmelskugel
 *  welt.nebel    Farbe + [nah, fern]
 *  welt.licht    hemi [himmel, boden, stärke], sonne [farbe, stärke], rand [farbe, stärke]
 *  welt.partikel { farbe, n, groesse, radius:[min,max] }
 *  welt.deko     'hoehle' | 'sternwarte' | 'tempel' | 'neon' (prozedural in welt3d.js)
 *  zelle.form    'kristall' | 'stein' | 'wuerfel'
 *  zelle.farben  Zustandsfarben der Zellen
 *  zelle.material MeshStandardMaterial-Werte (emissive = Eigenleuchten in Zellfarbe)
 *  symbole       Symbolsatz für „Skin-Symbole“
 *  effekte       Farben für Reihe / Ebene / Sieg / Ping
 *  klang         Klangfarbe der Effekte (klang.js)
 *  accessoire    Zubehör an den Meeples (welt3d.js → zubehoer)
 */
(function (g) {
  'use strict';
  g.QuadrumSkins = {
    kristall: {
      id: 'kristall', akzent: '#5ee6d0', akzent2: '#b98cff', logo: ['#9ffcef', '#b98cff', '#3e7bff'],
      welt: {
        himmel: ['#0b1730', '#05070f'], nebel: ['#071022', 14, 55],
        licht: { hemi: ['#b6fff2', '#1b0f33', 1.4], sonne: ['#ffffff', 2.0], rand: ['#b98cff', 1.6] },
        partikel: { farbe: '#8ffff0', n: 500, groesse: 0.12, radius: [9, 30] }, deko: 'hoehle'
      },
      zelle: {
        form: 'kristall',
        farben: { leer: '#1c3a52', start: '#2f6f8a', eigen: '#1fae9b', nachbar: '#3c6fa8', gleich: '#8d5cf0', auswahl: '#ffd166', falsch: '#ff4d6d', hinweis: '#5cf08d', block: '#2fb3c9' },
        material: { roughness: 0.12, metalness: 0.2, emissive: 0.22, opacity: 0.9 }
      },
      symbole: 'edelsteine',
      effekte: { reihe: '#c6fff7', ebene: '#b98cff', sieg: '#fff1a8', ping: '#ffd166' },
      klang: { welle: 'sine', grund: 660, hall: 0.6 },
      accessoire: 'helmlampe', rahmen: '#5ee6d0'
    },
    sternwarte: {
      id: 'sternwarte', akzent: '#ffcf6b', akzent2: '#7aa2ff', logo: ['#fff0b8', '#7aa2ff', '#3a3f9c'],
      welt: {
        himmel: ['#0a0f2c', '#02030a'], nebel: ['#05081c', 30, 90],
        licht: { hemi: ['#c9d6ff', '#120a24', 1.3], sonne: ['#fff2d6', 2.2], rand: ['#7aa2ff', 1.2] },
        partikel: { farbe: '#dfe7ff', n: 1400, groesse: 0.16, radius: [35, 80] }, deko: 'sternwarte'
      },
      zelle: {
        form: 'wuerfel',
        farben: { leer: '#1b2350', start: '#33408c', eigen: '#4b5fd6', nachbar: '#3d4f9e', gleich: '#9a6bff', auswahl: '#ffcf6b', falsch: '#ff5d6c', hinweis: '#6bffb0', block: '#5470c8' },
        material: { roughness: 0.35, metalness: 0.35, emissive: 0.12, opacity: 0.92 }
      },
      symbole: 'sterne',
      effekte: { reihe: '#fff3c4', ebene: '#9fb6ff', sieg: '#ffe08a', ping: '#ffcf6b' },
      klang: { welle: 'triangle', grund: 523, hall: 0.8 },
      accessoire: 'sternenhut', rahmen: '#7aa2ff'
    },
    tempel: {
      id: 'tempel', akzent: '#e8a64a', akzent2: '#6fd1a0', logo: ['#f3d39a', '#b07a3a', '#6e5236'],
      welt: {
        himmel: ['#2a1d14', '#0d0805'], nebel: ['#1a120c', 16, 55],
        licht: { hemi: ['#ffd9a8', '#2a1a10', 1.2], sonne: ['#ffcf8f', 2.4], rand: ['#6fd1a0', 0.9] },
        partikel: { farbe: '#ffb45c', n: 260, groesse: 0.1, radius: [6, 22] }, deko: 'tempel'
      },
      zelle: {
        form: 'stein',
        farben: { leer: '#3a3128', start: '#6b5a48', eigen: '#8c6a3c', nachbar: '#5c5446', gleich: '#5f8f6a', auswahl: '#ffb347', falsch: '#d9483b', hinweis: '#7fe08a', block: '#7d6a52' },
        material: { roughness: 0.85, metalness: 0.05, emissive: 0.04, opacity: 1 }
      },
      symbole: 'runen',
      effekte: { reihe: '#ffd27a', ebene: '#6fd1a0', sieg: '#ffcf6b', ping: '#ffb347' },
      klang: { welle: 'triangle', grund: 330, hall: 0.9 },
      accessoire: 'fackel', rahmen: '#c28a4a'
    },
    neon: {
      id: 'neon', akzent: '#ff3dcd', akzent2: '#2de2ff', logo: ['#2de2ff', '#ff3dcd', '#7b2dff'],
      welt: {
        himmel: ['#14002b', '#020008'], nebel: ['#0a0018', 20, 70],
        licht: { hemi: ['#d0b0ff', '#100020', 1.0], sonne: ['#ffffff', 1.4], rand: ['#ff3dcd', 1.8] },
        partikel: { farbe: '#ff8ae6', n: 300, groesse: 0.1, radius: [20, 60] }, deko: 'neon'
      },
      zelle: {
        form: 'wuerfel',
        farben: { leer: '#241450', start: '#5530b8', eigen: '#13b6dc', nachbar: '#6a3ac0', gleich: '#d0279f', auswahl: '#fff04d', falsch: '#ff2a4f', hinweis: '#3dff8e', block: '#7a45d8' },
        material: { roughness: 0.25, metalness: 0.4, emissive: 0.45, opacity: 0.92 }
      },
      symbole: 'zahlen',
      effekte: { reihe: '#2de2ff', ebene: '#ff3dcd', sieg: '#fff04d', ping: '#fff04d' },
      klang: { welle: 'square', grund: 440, hall: 0.4 },
      accessoire: 'neonring', rahmen: '#ff3dcd'
    }
  };
  g.QuadrumSkinListe = ['kristall', 'sternwarte', 'tempel', 'neon'];
})(window);
