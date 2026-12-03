/* Quadrum – Spielsteuerung: Menü + Mehrspieler (BFRaum), Solo, Tutorial, Bedienung, Zeit, Speichern.
 * Logik: kern/kern.js (Rätsel), kern/partie.js (Solo-Spielstand), kern/mehrspieler.js (Koop, Wettrennen,
 * Revierkampf; Lösung nur beim Gastgeber). Darstellung: welt3d.js, Skins: skins.js, Töne: klang.js.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const K = window.QuadrumKern, P = window.QuadrumPartie, S = window.QuadrumSpeicher, M = window.QuadrumMehrspieler;
  const SKINS = window.QuadrumSkins, KL = window.QuadrumKlang;
  const I18N = window.BFI18N || null;
  const tr = (key, vars, fb) => (I18N ? I18N.t(key, vars || {}, fb) : (fb || key));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const GAME = 'quadrum';

  function toast(msg) {
    const t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
  }
  const akzent = () => (SKINS[skinAktiv || E.skin] || SKINS.kristall).akzent;
  const dlg = o => BFMenu.dialog(Object.assign({ thema: 'dunkel', akzent: akzent(), klasse: 'qd-fenster' }, o));

  // ------------------------------------------------------------- Einstellungen ---
  const STANDARD = {
    form: 'wuerfel', n: 4, block: 'aus', kanten: 'geteilt', unterwuerfel: false, schwierigkeit: 'mittel', symbole: 'skin', skin: 'kristall',
    fehler: 'konflikte', notizen: true, autoKandidaten: false, hinweisLimit: 3, zeit: 'stoppuhr', countdown: 20,
    startansicht: 'ganz', animation: 1, empfindlichkeit: 1
  };
  let E = Object.assign({}, STANDARD);
  let erweitert = false;

  function specVon(e) {
    if (e.form === 'oberflaeche') return { form: 'oberflaeche', n: +e.n, kanten: e.kanten };
    if (e.form === 'hyper') return { form: 'hyper', n: +e.n, block: e.block };
    if (e.form === 'quadrat') return { form: 'quadrat', n: +e.n };
    return { form: e.form, n: +e.n, block: e.block, unterwuerfel: !!e.unterwuerfel };
  }
  const symbolSatz = (sym, skin) => sym === 'skin' ? (SKINS[skin] || SKINS.kristall).symbole : sym;
  function verfuegbar(id, wert, e) {
    const m = K.moeglich(specVon(Object.assign({}, e, { [id]: wert })));
    return m.ok ? { ok: true } : { ok: false, grund: tr(m.grund, {}, m.grund) };
  }
  function bereinigen(e) {
    if (e.unterwuerfel && !verfuegbar('unterwuerfel', true, e).ok) e.unterwuerfel = false;
    if (!verfuegbar('block', e.block, e).ok) e.block = 'aus';
    if (!verfuegbar('n', e.n, e).ok) e.n = [4, 3, 6, 9, 8].find(n => verfuegbar('n', n, e).ok) || 4;
    if (!SKINS[e.skin]) e.skin = 'kristall';
    return e;
  }
  const groesseText = (n, e) => e.form === 'oberflaeche' ? '6 × ' + n + '×' + n : e.form === 'hyper' ? n + '×' + n + '×' + n + '×' + n : n + ' × ' + n + ' × ' + n;

  const FELDER = [
    { id: 'form', gruppe: 'raetsel', einfach: true, label: ['qd.set.form', 'Spielform'], optionen: [
      ['wuerfel', 'qd.form.cube', 'Würfel (3D)'], ['oberflaeche', 'qd.form.surface', 'Oberfläche'], ['hyper', 'qd.form.hyper', 'Hyperwürfel (4D)']] },
    { id: 'n', gruppe: 'raetsel', einfach: true, zahl: true, label: ['qd.set.size', 'Größe'], optionen: [[3], [4], [6], [8], [9]],
      text: (w, e) => groesseText(w, e), zeigen: (w, e) => e.form === 'hyper' ? (+w === 3 || +w === 4) : +w !== 3 },
    { id: 'kanten', gruppe: 'raetsel', einfach: true, wenn: e => e.form === 'oberflaeche', label: ['qd.set.edges', 'Kanten'], info: ['qd.set.edgesInfo', 'Jede Seite ist ein eigenes Sudoku.'], optionen: [
      ['geteilt', 'qd.edges.shared', 'Geteilt'], ['aus', 'qd.edges.off', 'Unabhängig']] },
    { id: 'schwierigkeit', gruppe: 'raetsel', einfach: true, label: ['qd.set.diff', 'Schwierigkeit'], optionen: [
      ['leicht', 'qd.diff.easy', 'Leicht'], ['mittel', 'qd.diff.medium', 'Mittel'], ['schwer', 'qd.diff.hard', 'Schwer'], ['experte', 'qd.diff.expert', 'Experte']] },
    { id: 'skin', gruppe: 'raetsel', einfach: true, label: ['qd.set.skin', 'Welt'], optionen: window.QuadrumSkinListe.map(id => [id, 'qd.skin.' + id, id]) },
    { id: 'symbole', gruppe: 'raetsel', einfach: true, label: ['qd.set.symbols', 'Symbole'], optionen: [
      ['skin', 'qd.sym.skin', 'Passend zur Welt'], ['zahlen', 'qd.sym.numbers', 'Zahlen'], ['formen', 'qd.sym.shapes', 'Farben + Formen'], ['buchstaben', 'qd.sym.letters', 'Buchstaben']] },
    { id: 'block', gruppe: 'regeln', wenn: e => e.form === 'wuerfel' || e.form === 'hyper', label: ['qd.set.block', 'Blockregel'], info: ['qd.set.blockInfo', 'Zusätzlich enthält jeder Block einer Ebene jedes Symbol einmal.'], optionen: [
      ['aus', 'qd.block.off', 'Aus'], ['horizontal', 'qd.block.horizontal', 'Nur waagrechte Ebenen'], ['alle', 'qd.block.all', 'Alle Ausrichtungen (Experte)']] },
    { id: 'unterwuerfel', gruppe: 'regeln', schalter: true, wenn: e => e.form === 'wuerfel', label: ['qd.set.subcube', 'Unterwürfel-Regel'], info: ['qd.set.subcubeInfo', 'Jeder 2×2×2-Unterwürfel enthält jedes Symbol einmal (nur 8×8×8).'] },
    { id: 'fehler', gruppe: 'hilfen', label: ['qd.set.errors', 'Fehlerprüfung'], optionen: [
      ['sofort', 'qd.err.instant', 'Sofort'], ['konflikte', 'qd.err.conflicts', 'Nur Widersprüche'], ['abgabe', 'qd.err.submit', 'Beim Abgeben'], ['aus', 'qd.err.off', 'Aus']] },
    { id: 'notizen', gruppe: 'hilfen', schalter: true, label: ['qd.set.notes', 'Notizen erlauben'] },
    { id: 'autoKandidaten', gruppe: 'hilfen', schalter: true, label: ['qd.set.autoCand', 'Kandidaten automatisch eintragen'] },
    { id: 'hinweisLimit', gruppe: 'hilfen', zahl: true, label: ['qd.set.hints', 'Hinweise'], optionen: [
      [0, 'qd.hints.none', 'Keine'], [3, 'qd.hints.3', '3 pro Rätsel'], [5, 'qd.hints.5', '5 pro Rätsel'], [-1, 'qd.hints.inf', 'Unbegrenzt']] },
    { id: 'zeit', gruppe: 'hilfen', label: ['qd.set.time', 'Zeit'], optionen: [
      ['ohne', 'qd.time.none', 'Ohne'], ['stoppuhr', 'qd.time.stopwatch', 'Stoppuhr'], ['countdown', 'qd.time.countdown', 'Countdown']] },
    { id: 'countdown', gruppe: 'hilfen', zahl: true, wenn: e => e.zeit === 'countdown', label: ['qd.set.countdown', 'Countdown (Minuten)'], optionen: [[5], [10], [20], [30], [60]] },
    { id: 'startansicht', gruppe: 'ansicht', label: ['qd.set.view', 'Startansicht'], optionen: [
      ['ganz', 'qd.view.whole', 'Ganzer Würfel'], ['ebene', 'qd.view.layers', 'Ebenen'], ['explosion', 'qd.view.explode', 'Explosion']] },
    { id: 'animation', gruppe: 'ansicht', zahl: true, label: ['qd.set.anim', 'Animationen'], optionen: [
      [0, 'qd.anim.off', 'Aus'], [0.5, 'qd.anim.low', 'Dezent'], [1, 'qd.anim.full', 'Voll']] },
    { id: 'empfindlichkeit', gruppe: 'ansicht', bereich: [0.4, 2, 0.1], label: ['qd.set.sens', 'Kamera-Empfindlichkeit'] }
  ];
  const GRUPPEN = [['raetsel', 'qd.grp.puzzle', 'Rätsel'], ['regeln', 'qd.grp.rules', 'Regeln'], ['hilfen', 'qd.grp.help', 'Hilfen & Zeit'], ['ansicht', 'qd.grp.view', 'Ansicht & Bedienung']];

  function einstellungenHtml() {
    let h = '<div class="qd-einst">';
    h += '<div class="qd-umschalt" role="tablist"><button type="button" data-qd-modus="einfach" class="' + (erweitert ? '' : 'an') + '">' + esc(tr('qd.set.simple', {}, 'Einfach')) + '</button>' +
      '<button type="button" data-qd-modus="erweitert" class="' + (erweitert ? 'an' : '') + '">' + esc(tr('qd.set.advanced', {}, 'Erweitert')) + '</button></div>';
    GRUPPEN.forEach(([gid, key, fb]) => {
      const felder = FELDER.filter(f => f.gruppe === gid && (erweitert || f.einfach) && (!f.wenn || f.wenn(E)));
      if (!felder.length) return;
      h += '<fieldset class="qd-gruppe"><legend>' + esc(tr(key, {}, fb)) + '</legend>';
      felder.forEach(f => {
        const label = esc(tr(f.label[0], {}, f.label[1]));
        const info = f.info ? '<small>' + esc(tr(f.info[0], {}, f.info[1])) + '</small>' : '';
        if (f.schalter) {
          const v = verfuegbar(f.id, true, E);
          h += '<label class="qd-schalter' + (v.ok ? '' : ' aus') + '"><input type="checkbox" data-qd-feld="' + f.id + '"' + (E[f.id] ? ' checked' : '') + (v.ok ? '' : ' disabled') + '><span>' + label + info + (v.ok ? '' : '<em>' + esc(v.grund) + '</em>') + '</span></label>';
        } else if (f.bereich) {
          h += '<label class="qd-feld"><span>' + label + ' <b data-qd-wert="' + f.id + '">' + E[f.id].toFixed(1) + '×</b></span><input type="range" min="' + f.bereich[0] + '" max="' + f.bereich[1] + '" step="' + f.bereich[2] + '" value="' + E[f.id] + '" data-qd-feld="' + f.id + '"></label>';
        } else {
          let grund = '';
          const opts = f.optionen.filter(([w]) => !f.zeigen || f.zeigen(w, E)).map(([w, k, fb2]) => {
            const v = verfuegbar(f.id, w, E);
            const text = f.text ? f.text(w, E) : k ? tr(k, {}, fb2) : (fb2 || String(w));
            if (String(E[f.id]) === String(w) && !v.ok) grund = v.grund;
            return '<option value="' + esc(w) + '"' + (String(E[f.id]) === String(w) ? ' selected' : '') + (v.ok ? '' : ' disabled') + '>' + esc(text) + (v.ok ? '' : ' — ' + esc(v.grund)) + '</option>';
          }).join('');
          h += '<label class="qd-feld"><span>' + label + info + '</span><select class="bfm-input" data-qd-feld="' + f.id + '">' + opts + '</select>' + (grund ? '<em>' + esc(grund) + '</em>' : '') + '</label>';
        }
      });
      h += '</fieldset>';
    });
    if (erweitert) {
      h += '<fieldset class="qd-gruppe"><legend>' + esc(tr('qd.grp.presets', {}, 'Voreinstellungen')) + '</legend><div class="qd-presets" id="qdPresets"></div>' +
        '<div class="qd-reihe"><input class="bfm-input" id="qdPresetName" maxlength="24" placeholder="' + esc(tr('qd.preset.name', {}, 'Name')) + '"><button type="button" class="qd-knopf" id="qdPresetSave">💾 ' + esc(tr('qd.preset.save', {}, 'Speichern')) + '</button></div></fieldset>';
    }
    return h + '</div>';
  }

  async function presetsZeigen(root) {
    const box = root.querySelector('#qdPresets'); if (!box) return;
    const p = await S.presets(), namen = Object.keys(p);
    box.innerHTML = namen.length ? namen.map(n => '<span class="qd-preset"><button type="button" data-qd-preset="' + esc(n) + '">' + esc(n) + '</button><button type="button" data-qd-preset-weg="' + esc(n) + '" aria-label="×">×</button></span>').join('')
      : '<small>' + esc(tr('qd.preset.none', {}, 'Noch keine gespeichert.')) + '</small>';
  }

  // --------------------------------------------------------------- Solo-Dialog ---
  let soloFenster = null;
  async function soloDialog() {
    KL.notiz();
    const gespeichert = await S.partie('frei');
    const inhalt = document.createElement('div');
    inhalt.className = 'qd-solo';
    const zeichnenD = () => {
      let h = '';
      if (gespeichert && !gespeichert.fertig) {
        h += '<button type="button" class="bfm-knopf qd-weiter" id="qdWeiter"><span class="bfm-icon">↺</span><span class="bfm-knopftext"><span>' + esc(tr('qd.resume', {}, 'Weiterspielen')) + '</span><small>' +
          esc(beschreibung(gespeichert.spec, gespeichert.schwierigkeit)) + ' · ' + zeitText(gespeichert.zeitMs) + '</small></span></button>';
      }
      h += einstellungenHtml();
      inhalt.innerHTML = h;
      presetsZeigen(inhalt);
      const w = inhalt.querySelector('#qdWeiter');
      if (w) w.addEventListener('click', () => { if (soloFenster) soloFenster.schliesse(); soloStarten('frei', gespeichert); });
    };
    inhalt.addEventListener('change', e => {
      const el = e.target.closest('[data-qd-feld]'); if (!el) return;
      const id = el.dataset.qdFeld, f = FELDER.find(x => x.id === id);
      E[id] = el.type === 'checkbox' ? el.checked : (f.zahl || f.bereich) ? Number(el.value) : el.value;
      bereinigen(E); S.einstellungenSpeichern(E);
      if (id === 'skin') skinAnwenden(E.skin);
      zeichnenD();
    });
    inhalt.addEventListener('input', e => {
      const el = e.target.closest('input[type=range]'); if (!el) return;
      E[el.dataset.qdFeld] = Number(el.value);
      const b = inhalt.querySelector('[data-qd-wert="' + el.dataset.qdFeld + '"]'); if (b) b.textContent = Number(el.value).toFixed(1) + '×';
    });
    inhalt.addEventListener('click', async e => {
      const m = e.target.closest('[data-qd-modus]');
      if (m) { erweitert = m.dataset.qdModus === 'erweitert'; zeichnenD(); return; }
      const p = e.target.closest('[data-qd-preset]');
      if (p) { const all = await S.presets(); Object.assign(E, all[p.dataset.qdPreset]); bereinigen(E); S.einstellungenSpeichern(E); skinAnwenden(E.skin); zeichnenD(); toast(tr('qd.preset.loaded', {}, 'Geladen')); return; }
      const w = e.target.closest('[data-qd-preset-weg]');
      if (w) { await S.presetLoeschen(w.dataset.qdPresetWeg); presetsZeigen(inhalt); return; }
      if (e.target.closest('#qdPresetSave')) {
        const n = (inhalt.querySelector('#qdPresetName').value || '').trim();
        if (!n) { inhalt.querySelector('#qdPresetName').focus(); return; }
        await S.presetSpeichern(n, Object.assign({}, E)); presetsZeigen(inhalt); toast(tr('qd.preset.saved', {}, 'Gespeichert'));
      }
    });
    zeichnenD();
    soloFenster = dlg({
      titel: { key: 'qd.solo', fallback: 'Allein spielen' }, inhalt, breit: true,
      knoepfe: [{ icon: '▶', text: { key: 'qd.newPuzzle', fallback: 'Neues Rätsel' }, primaer: true, onClick: () => soloNeu('frei', String(Date.now()) + Math.random()) }]
    });
  }

  function formText(f) { return { wuerfel: tr('qd.form.cube', {}, 'Würfel (3D)'), oberflaeche: tr('qd.form.surface', {}, 'Oberfläche'), hyper: tr('qd.form.hyper', {}, 'Hyperwürfel (4D)'), quadrat: tr('qd.form.square', {}, 'Quadrat (2D)') }[f]; }
  function stufeText(st) { return { leicht: tr('qd.diff.easy', {}, 'Leicht'), mittel: tr('qd.diff.medium', {}, 'Mittel'), schwer: tr('qd.diff.hard', {}, 'Schwer'), experte: tr('qd.diff.expert', {}, 'Experte') }[st] || ''; }
  function beschreibung(spec, stufe) {
    const regel = spec.block && spec.block !== 'aus' ? ' · ' + tr('qd.short.block', {}, 'Blöcke') : '';
    if (spec.form === 'oberflaeche') return formText('oberflaeche') + ' 6 × ' + spec.n + '×' + spec.n + ' · ' + (spec.kanten === 'geteilt' ? tr('qd.short.shared', {}, 'geteilte Kanten') : tr('qd.short.separate', {}, 'unabhängig')) + ' · ' + stufeText(stufe);
    if (spec.form === 'quadrat') return formText('quadrat') + ' ' + spec.n + '×' + spec.n + ' · ' + stufeText(stufe);
    return formText(spec.form) + ' ' + groesseText(spec.n, spec) + regel + (spec.unterwuerfel ? ' · ' + tr('qd.short.subcube', {}, 'Unterwürfel') : '') + ' · ' + stufeText(stufe);
  }
  function kurz(spec) {
    const f = spec.form;
    return (f === 'oberflaeche' ? '⬚ ' + spec.n + '×' + spec.n + (spec.kanten === 'geteilt' ? ' ⛓' : '') : f === 'hyper' ? '⧉ ' + spec.n + '⁴' : f === 'quadrat' ? '▦ ' + spec.n + '×' + spec.n : spec.n + '³') + (spec.block && spec.block !== 'aus' ? ' ▦' : '');
  }
  function zeitText(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sek = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sek).padStart(2, '0');
  }

  // ------------------------------------------------------------------ Skins ---
  function logoSvg(sk) {
    const [a, b, c] = sk.logo;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="48" fill="#0a0e1c"/>' +
      '<g stroke="#0a0e1c" stroke-width="6" stroke-linejoin="round"><path d="M128 34 L212 82 L128 130 L44 82 Z" fill="' + a + '"/><path d="M44 82 L128 130 L128 226 L44 178 Z" fill="' + b + '"/><path d="M212 82 L128 130 L128 226 L212 178 Z" fill="' + c + '"/>' +
      '<path d="M72 66 L156 114 M100 114 L184 66 M72 98 L72 194 M100 114 L100 210 M44 114 L128 162 M44 146 L128 194 M184 98 L184 194 M156 114 L156 210 M212 114 L128 162 M212 146 L128 194" fill="none" stroke-opacity=".5" stroke-width="4"/></g>' +
      '<path d="M128 66 L156 82 L128 98 L100 82 Z" fill="' + sk.akzent + '"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  let skinAktiv = null;
  function skinAnwenden(id) {
    const sk = SKINS[id] || SKINS.kristall;
    document.querySelectorAll('.bfm-logo').forEach(img => { const l = logoSvg(sk); if (img.src !== l) img.src = l; });
    if (skinAktiv === sk.id) return;
    skinAktiv = sk.id;
    if (welt) welt.skin(sk);
    KL.skin(sk.klang);
    const r = document.documentElement.style;
    r.setProperty('--qd-akzent', sk.akzent); r.setProperty('--qd-akzent2', sk.akzent2);
    if (raum && raum.menu && raum.menu.element) raum.menu.element.style.setProperty('--bfm-akzent', sk.akzent);
    document.body.dataset.skin = sk.id;
  }

  // ---------------------------------------------------------------- Erzeugen ---
  let worker = null, workerId = 0;
  const wartend = new Map();
  function erzeugen(spec, seed, stufe) {
    if (!worker) {
      try {
        worker = new Worker('worker.js?v=20261112a');
        worker.onmessage = e => { const w = wartend.get(e.data.id); if (!w) return; wartend.delete(e.data.id); e.data.ok ? w.ok(e.data.raetsel) : w.fehler(new Error(e.data.fehler)); };
        worker.onerror = () => { worker = null; };
      } catch (e) { worker = null; }
    }
    if (!worker) return new Promise(ok => setTimeout(() => ok(K.erzeugen(spec, seed, stufe)), 30));
    const id = ++workerId;
    return new Promise((ok, fehler) => { wartend.set(id, { ok, fehler }); worker.postMessage({ id, spec, seed, stufe }); });
  }
  function ladeAnzeige(an) { $('laden').hidden = !an; }

  // ===================================================================== SPIEL ===
  // art: 'solo' | 'mp' | null. Solo: `partie` (kern/partie.js). Mehrspieler: Stand vom Gastgeber
  // (raum.kit.state) + Lokales (Notizen, Auswahl; Wettrennen: eigene Werte).
  let art = null, welt = null, topo = null;
  let partie = null, platz = 'frei';
  let auswahl = -1, notizModus = false, hinweisZelle = -1, abgabeMarkiert = null;
  let laufend = false, letzterTick = 0, speicherTimer = 0;
  let tutorial = null;

  function spielAnzeigen(spec, symbole, ansicht) {
    topo = K.topologie(spec);
    auswahl = -1; notizModus = false; hinweisZelle = -1; abgabeMarkiert = null;
    raum.menu.zeige(null);
    BFMenu.schliesseAlle();
    document.body.classList.add('qd-im-spiel'); document.body.classList.remove('qd-lobby');
    $('spiel').hidden = false;
    welt.laden(topo, { symbole, ansicht: ansicht || 'ganz' });
    welt.animation(E.animation); welt.empfindlichkeit(E.empfindlichkeit);
    symbolleiste(symbole);
    ansichtKnoepfe();
  }
  function spielVerlassen() {
    art = null; laufend = false; partie = null; mp.st = null; tutorial = null;
    $('tutorial').hidden = true;
    document.body.classList.remove('qd-im-spiel');
    $('spiel').hidden = true;
    welt.leeren();
  }

  // ------------------------------------------------------------------- Solo ---
  async function soloNeu(pl, seed, vorgabe) {
    const e = vorgabe || E;
    ladeAnzeige(true);
    try {
      const r = await erzeugen(specVon(e), seed, e.schwierigkeit);
      const p = P.neu(r, { fehler: e.fehler, notizen: e.notizen, autoKandidaten: e.autoKandidaten, hinweisLimit: e.hinweisLimit, zeit: e.zeit, countdown: e.countdown,
        symbole: symbolSatz(e.symbole, e.skin), skin: e.skin, startansicht: e.startansicht });
      soloStarten(pl, p);
    } catch (err) { toast(tr('qd.genFail', {}, 'Rätsel konnte nicht erzeugt werden.')); console.error(err); }
    finally { ladeAnzeige(false); }
  }
  function soloStarten(pl, p) {
    art = 'solo'; platz = pl; partie = p;
    skinAnwenden(p.einstellungen.skin || E.skin);
    spielAnzeigen(p.spec, p.einstellungen.symbole || 'zahlen', p.einstellungen.startansicht);
    if (p.einstellungen.autoKandidaten && p.einstellungen.notizen && p.verlauf.length === 0) P.autoKandidaten(p, topo);
    const w = raum.menu.wahl();
    welt.spieler([{ id: 'ich', figur: w.figur, farbe: akzent(), name: '', ich: true }]);
    laufend = !p.fertig; letzterTick = performance.now();
    zeichnen(); speichern();
  }
  function soloBeenden() { speichern(); spielVerlassen(); raum.menu.zeige('start'); skinAnwenden(E.skin); }

  function speichern() {
    if (art !== 'solo' || !partie || tutorial) return;
    S.partieSpeichern(platz, Object.assign({}, partie, { verlauf: partie.verlauf.slice(-80), zukunft: [] }));
  }
  function spaeterSpeichern() { clearTimeout(speicherTimer); speicherTimer = setTimeout(speichern, 600); }

  function tick() {
    const jetzt = performance.now();
    if (art === 'solo' && partie && laufend && !document.hidden && !BFMenu.offen()) {
      const vorher = partie.zeitMs;
      partie.zeitMs += jetzt - letzterTick;
      if (partie.einstellungen.zeit === 'countdown' && partie.zeitMs >= partie.einstellungen.countdown * 60000) zeitAbgelaufen();
      infoZeichnen();
      if (Math.floor(partie.zeitMs / 5000) !== Math.floor(vorher / 5000)) speichern();
    }
    if (art === 'mp') { infoZeichnen(); spielerLeiste(); }
    letzterTick = jetzt;
  }
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', () => { letzterTick = performance.now(); if (document.hidden) speichern(); });

  // ---------------------------------------------------------------- Eingabe ---
  function waehle(c) {
    auswahl = c; hinweisZelle = -1;
    if (art === 'mp') cursorMelden();
    tutorialPruefen('auswahl');
    zeichnen();
  }
  function eingabe(wert) {
    if (auswahl < 0) { toast(tr('qd.pickCell', {}, 'Zuerst eine Zelle antippen.')); return; }
    if (art === 'mp') return mpEingabe(wert);
    if (!partie || partie.fertig) return;
    if (partie.start[auswahl] >= 0) { toast(tr('qd.given', {}, 'Startzahl – nicht änderbar.')); return; }
    abgabeMarkiert = null;
    if (notizModus && wert >= 0 && partie.einstellungen.notizen) {
      if (partie.werte[auswahl] >= 0) { toast(tr('qd.noteFilled', {}, 'Zelle ist schon gefüllt.')); return; }
      P.notiz(partie, topo, auswahl, wert); KL.notiz(); zeichnen(); spaeterSpeichern(); return;
    }
    const r = P.setze(partie, topo, auswahl, wert);
    if (!r.ok) return;
    if (partie.werte[auswahl] < 0) KL.loeschen();
    else if (r.falsch && partie.einstellungen.fehler === 'sofort') { KL.falsch(); toast(tr('qd.wrong', {}, 'Das passt nicht.')); }
    else KL.setzen(partie.werte[auswahl]);
    if (r.neueHaeuser.length) { r.neueHaeuser.forEach(hi => welt.effektReihe(topo.haeuser[hi].zellen)); KL.reihe(); }
    topo.ebenen.forEach(eb => {
      if (eb.zellen.includes(auswahl) && eb.zellen.every(z => partie.werte[z] >= 0 && partie.werte[z] === partie.loesung[z])) { welt.effektEbene(eb.zellen); KL.ebene(); }
    });
    tutorialPruefen('eingabe');
    pruefeFertig();
    zeichnen(); spaeterSpeichern();
  }
  function pruefeFertig() {
    if (partie.werte.some(v => v < 0)) return;
    if (P.geloest(partie)) return gewonnen();
    toast(partie.einstellungen.fehler === 'abgabe' ? tr('qd.fullSubmit', {}, 'Alles gefüllt – jetzt abgeben?') : tr('qd.fullWrong', {}, 'Alles gefüllt, aber noch nicht richtig.'));
  }
  async function gewonnen() {
    if (partie.fertig) return;
    partie.fertig = true; laufend = false;
    welt.effektSieg(); KL.sieg();
    if (tutorial) { zeichnen(); tutorialPruefen('geloest'); return; }
    const key = platz.startsWith('tag-') ? platz : 'frei:' + JSON.stringify(partie.spec) + ':' + partie.schwierigkeit;
    const b = partie.einstellungen.zeit !== 'ohne' ? await S.bestzeitMelden(key, Math.round(partie.zeitMs)) : null;
    speichern(); zeichnen();
    setTimeout(() => {
      const zeilen = '<p class="qd-sieg-zeit">⏱ ' + zeitText(partie.zeitMs) + '</p>' +
        (b ? '<p class="qd-mitte">' + (b.neu ? '🏆 ' + esc(tr('qd.newBest', {}, 'Neue Bestzeit!')) : esc(tr('qd.best', {}, 'Bestzeit')) + ': ' + zeitText(b.beste)) + '</p>' : '') +
        '<p class="qd-klein">' + esc(tr('qd.stats', { f: partie.fehler, h: partie.hinweise }, 'Fehler: {f} · Hinweise: {h}')) + '</p>';
      dlg({ titel: { key: 'qd.solved', fallback: 'Gelöst!' }, inhalt: zeilen, knoepfe: [
        { icon: '▶', text: { key: 'qd.newPuzzle', fallback: 'Neues Rätsel' }, primaer: true, onClick: () => { soloBeenden(); soloDialog(); } },
        { icon: '🧊', text: { key: 'qd.admire', fallback: 'Würfel ansehen' } },
        { icon: '⌂', text: { key: 'qd.toMenu', fallback: 'Hauptmenü' }, leise: true, onClick: soloBeenden }
      ] });
    }, 1300 * (E.animation ? 1 : 0.1));
  }
  function zeitAbgelaufen() {
    laufend = false; partie.fertig = true; speichern(); zeichnen();
    dlg({ titel: { key: 'qd.timeUp', fallback: 'Zeit abgelaufen' }, text: tr('qd.progress', { p: Math.round(P.fortschritt(partie) * 100) }, 'Geschafft: {p} %'), knoepfe: [
      { icon: '▶', text: { key: 'qd.newPuzzle', fallback: 'Neues Rätsel' }, primaer: true, onClick: () => { soloBeenden(); soloDialog(); } },
      { icon: '⌂', text: { key: 'qd.toMenu', fallback: 'Hauptmenü' }, leise: true, onClick: soloBeenden }] });
  }
  function abgeben() {
    const r = P.pruefe(partie, topo);
    if (r.geloest) return gewonnen();
    abgabeMarkiert = new Set(r.falsch); partie.fehler += r.falsch.length;
    KL.falsch();
    toast(tr('qd.submitResult', { f: r.falsch.length, l: r.leer.length }, '{f} falsch, {l} leer'));
    zeichnen(); spaeterSpeichern();
  }
  const TECHNIK = ['qd.tech.reveal', 'qd.tech.single', 'qd.tech.hidden', 'qd.tech.locked', 'qd.tech.pair', 'qd.tech.triple'];
  function hinweis() {
    if (art === 'mp') { zug({ t: 'hinweis' }); return; }
    if (!partie || partie.fertig) return;
    const h = P.hinweis(partie, topo);
    if (h.art === 'leer') { toast(tr('qd.noHints', {}, 'Keine Hinweise mehr.')); return; }
    if (h.art === 'falsch') { auswahl = h.zelle; hinweisZelle = h.zelle; toast(tr('qd.hintWrong', {}, 'Diese Zelle stimmt nicht.')); }
    else if (h.art === 'setzen') { auswahl = h.zelle; hinweisZelle = h.zelle; KL.setzen(h.wert); toast(tr(TECHNIK[h.technik] || TECHNIK[0], {}, 'Hinweis')); pruefeFertig(); }
    zeichnen(); spaeterSpeichern();
  }
  function rueck(vor) {
    if (art !== 'solo' || !partie || partie.fertig) return;
    const a = vor ? P.wiederholen(partie) : P.rueckgaengig(partie);
    if (a && a[0]) auswahl = a[0].c;
    zeichnen(); spaeterSpeichern();
  }
  function loeschen() {
    if (auswahl < 0) return;
    if (art === 'mp') {
      mp.notizen[auswahl] = 0;
      if (mp.st && mp.st.modus === 'rennen' && mp.werte[auswahl] >= 0 && mp.st.start[auswahl] < 0) mp.werte[auswahl] = -1;
      mpLokalSpeichern(); zeichnen(); return;
    }
    if (!partie) return;
    if (partie.werte[auswahl] >= 0) eingabe(partie.werte[auswahl]);
    else if (partie.notizen[auswahl]) { partie.notizen[auswahl] = 0; zeichnen(); }
  }

  // ============================================================== MEHRSPIELER ===
  // Gastgeber: wendet Züge an (M.anwenden), hält die Lösung in `mp.geheim`. Alle: zeichnen den Stand.
  const mp = { st: null, geheim: null, werte: [], notizen: [], ereignisN: 0, pingN: 0, hinweisN: 0, cursorT: 0, erzeugt: false };
  let raum = null;
  const ich = () => raum && raum.kit ? raum.kit.me.id : null;
  const istHost = () => !!(raum && raum.kit && raum.kit.host);
  function meinIndex() { return mp.st ? mp.st.spieler.findIndex(p => p.id === ich()) : -1; }

  const opt = (w, key, fb) => ({ wert: w, text: { key, fallback: fb } });
  function feldSpec(f) { return specVon({ form: f.form || 'wuerfel', n: +f.n || 4, block: f.block || 'aus', kanten: f.kanten || 'geteilt' }); }
  const ausGrund = (id, w) => f => { const m = K.moeglich(feldSpec(Object.assign({}, f, { [id]: w }))); return m.ok ? '' : { key: m.grund, fallback: m.grund }; };
  function lobbyFelder() {
    const nur = m => f => (f.modus || 'koop') === m;
    return [
      { id: 'modus', typ: 'auswahl', label: { key: 'qd.set.mode', fallback: 'Spielmodus' }, optionen: [opt('koop', 'qd.mode.coop', 'Koop – gemeinsam lösen'), opt('rennen', 'qd.mode.race', 'Wettrennen – jeder seine Kopie'), opt('revier', 'qd.mode.territory', 'Revierkampf – reihum setzen')] },
      { id: 'form', typ: 'auswahl', label: { key: 'qd.set.form', fallback: 'Spielform' }, optionen: [opt('wuerfel', 'qd.form.cube', 'Würfel (3D)'), opt('oberflaeche', 'qd.form.surface', 'Oberfläche'), opt('hyper', 'qd.form.hyper', 'Hyperwürfel (4D)')] },
      { id: 'n', typ: 'auswahl', label: { key: 'qd.set.size', fallback: 'Größe' }, wert: '4', optionen: ['3', '4', '6', '8', '9'].map(n => ({ wert: n, text: n, aus: ausGrund('n', n) })) },
      { id: 'kanten', typ: 'auswahl', wenn: f => f.form === 'oberflaeche', label: { key: 'qd.set.edges', fallback: 'Kanten' }, optionen: [opt('geteilt', 'qd.edges.shared', 'Geteilt'), opt('aus', 'qd.edges.off', 'Unabhängig')] },
      { id: 'block', typ: 'auswahl', wenn: f => f.form !== 'oberflaeche', label: { key: 'qd.set.block', fallback: 'Blockregel' }, optionen: [['aus', 'qd.block.off', 'Aus'], ['horizontal', 'qd.block.horizontal', 'Nur waagrecht'], ['alle', 'qd.block.all', 'Alle Ausrichtungen']].map(([w, k, fb]) => Object.assign(opt(w, k, fb), { aus: ausGrund('block', w) })) },
      { id: 'schwierigkeit', typ: 'auswahl', wert: 'mittel', label: { key: 'qd.set.diff', fallback: 'Schwierigkeit' }, optionen: [opt('leicht', 'qd.diff.easy', 'Leicht'), opt('mittel', 'qd.diff.medium', 'Mittel'), opt('schwer', 'qd.diff.hard', 'Schwer'), opt('experte', 'qd.diff.expert', 'Experte')] },
      { id: 'skin', typ: 'auswahl', label: { key: 'qd.set.skin', fallback: 'Welt' }, optionen: window.QuadrumSkinListe.map(id => opt(id, 'qd.skin.' + id, id)) },
      { id: 'symbole', typ: 'auswahl', label: { key: 'qd.set.symbols', fallback: 'Symbole' }, optionen: [opt('skin', 'qd.sym.skin', 'Passend zur Welt'), opt('zahlen', 'qd.sym.numbers', 'Zahlen'), opt('formen', 'qd.sym.shapes', 'Farben + Formen'), opt('buchstaben', 'qd.sym.letters', 'Buchstaben')] },
      { id: 'aufteilung', typ: 'auswahl', wenn: nur('koop'), label: { key: 'qd.set.split', fallback: 'Aufteilung' }, optionen: [opt('frei', 'qd.split.free', 'Frei: alle setzen überall'), opt('bereiche', 'qd.split.areas', 'Bereiche: Ebenen/Seiten/Würfel reihum')] },
      { id: 'fehlerLimit', typ: 'auswahl', wenn: nur('koop'), label: { key: 'qd.set.errLimit', fallback: 'Gemeinsames Fehlerlimit' }, optionen: [opt('0', 'qd.none', 'Keines'), { wert: '3', text: '3' }, { wert: '5', text: '5' }, { wert: '10', text: '10' }] },
      { id: 'countdownMin', typ: 'auswahl', wenn: nur('koop'), label: { key: 'qd.set.coopTime', fallback: 'Gemeinsamer Countdown' }, optionen: [opt('0', 'qd.none', 'Keiner'), { wert: '10', text: '10 min' }, { wert: '20', text: '20 min' }, { wert: '30', text: '30 min' }] },
      { id: 'sieg', typ: 'auswahl', wenn: nur('rennen'), label: { key: 'qd.set.win', fallback: 'Gewonnen hat' }, optionen: [opt('erster', 'qd.win.first', 'wer zuerst fertig ist'), opt('zeit', 'qd.win.points', 'die meisten Punkte nach Zeitablauf')] },
      { id: 'zeitMin', typ: 'auswahl', wenn: f => f.modus === 'rennen' && f.sieg === 'zeit', label: { key: 'qd.set.raceTime', fallback: 'Spielzeit' }, optionen: [{ wert: '5', text: '5 min' }, { wert: '10', text: '10 min' }, { wert: '15', text: '15 min' }] },
      { id: 'strafSek', typ: 'auswahl', wenn: nur('rennen'), label: { key: 'qd.set.penalty', fallback: 'Strafzeit je Fehler' }, optionen: [opt('0', 'qd.none', 'Keine'), { wert: '10', text: '10 s' }, { wert: '30', text: '30 s' }] },
      { id: 'zuege', typ: 'auswahl', wenn: nur('revier'), label: { key: 'qd.set.moves', fallback: 'Zahlen pro Zug' }, optionen: [{ wert: '1', text: '1' }, { wert: '2', text: '2' }, { wert: '3', text: '3' }] },
      { id: 'zugSek', typ: 'auswahl', wenn: nur('revier'), label: { key: 'qd.set.turnTime', fallback: 'Zugzeit' }, optionen: [opt('0', 'qd.none', 'Ohne Limit'), { wert: '30', text: '30 s' }, { wert: '60', text: '60 s' }, { wert: '120', text: '120 s' }] },
      { id: 'punkte', typ: 'auswahl', wenn: nur('revier'), label: { key: 'qd.set.points', fallback: 'Punkte' }, optionen: [opt('normal', 'qd.points.normal', 'Normal'), opt('hoch', 'qd.points.high', 'Hohe Boni'), opt('zellen', 'qd.points.cells', 'Nur Zellen')] },
      { id: 'hinweise', typ: 'auswahl', wenn: f => (f.modus || 'koop') !== 'koop', label: { key: 'qd.set.hintsPP', fallback: 'Hinweise pro Spieler' }, optionen: [opt('0', 'qd.none', 'Keine'), { wert: '1', text: '1' }, { wert: '3', text: '3' }] },
      { id: 'joker', typ: 'schalter', wert: true, wenn: nur('revier'), label: { key: 'qd.set.joker', fallback: 'Joker (1× Zelle sperren, 1× Doppelzug)' } },
      { id: 'falschZeigen', typ: 'schalter', wenn: nur('revier'), label: { key: 'qd.set.showWrong', fallback: 'Falsche Zahl allen zeigen' } }
    ];
  }

  async function mpStart(lobby, kit) {
    const f = lobby.felder || {};
    const spec = feldSpec(f), m = K.moeglich(spec);
    if (!m.ok) { raum.menu.toast(tr(m.grund, {}, m.grund)); return; }
    if (mp.erzeugt) return;
    mp.erzeugt = true;
    raum.menu.toast(tr('qd.generating', {}, 'Rätsel wird erzeugt …'));
    try {
      const r = await erzeugen(spec, 'mp-' + Date.now() + Math.random(), f.schwierigkeit || 'mittel');
      const regeln = { modus: f.modus || 'koop', aufteilung: f.aufteilung || 'frei', fehlerLimit: +f.fehlerLimit || 0, countdownMin: +f.countdownMin || 0,
        sieg: f.sieg || 'erster', zeitMin: +f.zeitMin || 5, strafSek: +f.strafSek || 0, hinweise: +(f.hinweise || 0),
        zuege: +f.zuege || 1, zugSek: +f.zugSek || 0, punkte: f.punkte || 'normal', joker: f.joker !== false, falschZeigen: !!f.falschZeigen };
      const { st, geheim } = M.neu(r, lobby.spieler, regeln, Date.now());
      st.anzeige = { skin: f.skin || 'kristall', symbole: symbolSatz(f.symbole || 'skin', f.skin || 'kristall') };
      mp.geheim = Object.assign(geheim, { seed: st.seed });
      kit.setState(st);
    } catch (err) { console.error(err); raum.menu.toast(tr('qd.genFail', {}, 'Rätsel konnte nicht erzeugt werden.')); }
    finally { mp.erzeugt = false; }
  }

  function hostAnwenden(op, von) {
    const kit = raum.kit, st = kit && kit.state;
    if (!st || st.phase !== 'spiel') return;
    if (!mp.geheim || mp.geheim.seed !== st.seed) { mp.geheim = Object.assign(M.geheimAus(st), { seed: st.seed }); }
    const r = M.anwenden(st, op, von, mp.geheim, Date.now());
    if (r.st === st) { if (r.ereignis && r.ereignis.art === 'fremd') { const n = JSON.parse(JSON.stringify(st)); n.ereignis = Object.assign({ n: ((st.ereignis && st.ereignis.n) || 0) + 1 }, r.ereignis); kit.setState(n); } return; }
    if (r.ereignis) r.st.ereignis = Object.assign({ n: ((st.ereignis && st.ereignis.n) || 0) + 1 }, r.ereignis);
    if (r.st.phase === 'ende') endeTexte(r.st);
    kit.setState(r.st);
  }
  function endeTexte(st) {
    const t = st.ende.titel;
    const sieger = st.ende.zeilen.find(z => z.sieger);
    st.ende.titel = t === 'gewonnen' ? tr('qd.end.coopWin', {}, 'Gemeinsam gelöst!') : t === 'verloren' ? tr('qd.end.coopLost', {}, 'Fehlerlimit erreicht') :
      t === 'zeitAus' ? tr('qd.end.timeUp', {}, 'Die Zeit ist abgelaufen') : sieger && st.modus !== 'koop' ? tr('qd.end.winner', { name: sieger.name }, '{name} gewinnt!') : tr('qd.end.over', {}, 'Spielende');
    st.ende.text = tr('qd.end.time', { t: zeitText(st.ende.zeitMs) }, 'Spielzeit: {t}');
  }
  setInterval(() => {
    if (!istHost() || !raum.kit.state || raum.kit.state.phase !== 'spiel') return;
    const n = M.tick(raum.kit.state, Date.now());
    if (n) { if (n.phase === 'ende') endeTexte(n); raum.kit.setState(n); }
  }, 1000);

  function zug(op) {
    const kit = raum && raum.kit; if (!kit) return;
    if (kit.host) hostAnwenden(op, kit.me.id); else kit.send(op);
  }
  function cursorMelden() {
    clearTimeout(mp.cursorTimer);
    const senden = () => { mp.cursorT = Date.now(); zug({ t: 'cursor', zelle: auswahl }); };
    if (Date.now() - mp.cursorT > 300) senden(); else mp.cursorTimer = setTimeout(senden, 300);
  }

  function mpEingabe(wert) {
    const st = mp.st; if (!st || st.phase !== 'spiel') return;
    if (st.start[auswahl] >= 0) { toast(tr('qd.given', {}, 'Startzahl – nicht änderbar.')); return; }
    const belegt = st.modus === 'rennen' ? mp.werte[auswahl] >= 0 : st.werte[auswahl] >= 0;
    if (notizModus) {
      if (belegt) { toast(tr('qd.noteFilled', {}, 'Zelle ist schon gefüllt.')); return; }
      mp.notizen[auswahl] ^= 1 << wert; KL.notiz(); mpLokalSpeichern(); zeichnen(); return;
    }
    if (st.modus === 'rennen') {
      if (st.rennen[ich()] && st.rennen[ich()].ok.includes(auswahl)) return;   // bestätigt richtig: bleibt
      mp.werte[auswahl] = wert; mp.notizen[auswahl] = 0;
      for (const o of topo.nachbarn[auswahl]) mp.notizen[o] &= ~(1 << wert);
      mpLokalSpeichern();
    } else {
      if (belegt) return;
      if (st.modus === 'revier' && st.dran !== meinIndex()) { toast(tr('qd.notYourTurn', {}, 'Du bist gerade nicht dran.')); return; }
      if (st.modus === 'revier' && st.gesperrt[auswahl] !== undefined && st.gesperrt[auswahl] !== meinIndex()) { toast(tr('qd.locked', {}, 'Diese Zelle ist gesperrt.')); return; }
    }
    zug({ t: 'setzen', zelle: auswahl, wert });
    zeichnen();
  }
  const mpKey = () => 'quadrum.mp.' + (mp.st ? mp.st.seed : '');
  function mpLokalSpeichern() { try { sessionStorage.setItem(mpKey(), JSON.stringify({ w: mp.werte, n: mp.notizen })); } catch (e) { /* privat */ } }
  function mpLokalLaden() {
    try { const d = JSON.parse(sessionStorage.getItem(mpKey()) || 'null'); if (d && d.w && d.w.length === mp.st.start.length) { mp.werte = d.w; mp.notizen = d.n; return; } } catch (e) { /* privat */ }
    mp.werte = Array.from(mp.st.start); mp.notizen = new Array(mp.st.start.length).fill(0);
  }

  function mpStand(st) {
    if (!st || !welt) return;
    if (st.phase === 'lobby') {
      if (art === 'mp') spielVerlassen();
      lobbyVorschau();
      return;
    }
    if (st.phase !== 'spiel' && st.phase !== 'ende') return;
    if (!st.spec) return;
    if (art === 'solo') { speichern(); spielVerlassen(); }
    welt.lobby(null); document.body.classList.remove('qd-lobby');
    const neu = !mp.st || mp.st.seed !== st.seed || art !== 'mp';
    mp.st = st;
    if (neu) {
      art = 'mp';
      skinAnwenden(st.anzeige ? st.anzeige.skin : 'kristall');
      spielAnzeigen(st.spec, st.anzeige ? st.anzeige.symbole : 'zahlen', 'ganz');
      mpLokalLaden();
      mp.ereignisN = st.ereignis ? st.ereignis.n : 0; mp.pingN = st.ping ? st.ping.n : 0;
      const h = st.hinweis && st.hinweis[ich()]; mp.hinweisN = h ? h.n : 0;
      if (st.phase === 'spiel') { KL.dran(); toast(tr('qd.mode.' + { koop: 'coop', rennen: 'race', revier: 'territory' }[st.modus] + 'Help', {}, '')); }
    }
    const ev = st.ereignis;
    if (ev && ev.n > mp.ereignisN) {
      mp.ereignisN = ev.n;
      const vonMir = ev.von === ich(), sp = st.spieler.find(p => p.id === ev.von);
      if (ev.art === 'richtig') {
        if (st.modus !== 'rennen' || vonMir) KL.setzen(Math.max(0, st.modus === 'rennen' ? mp.werte[ev.zelle] : st.werte[ev.zelle]));
        if (ev.zellen && ev.zellen.length) { ev.zellen.forEach(z => welt.effektReihe(z)); KL.reihe(); }
      } else if (ev.art === 'falsch') {
        if (vonMir) { KL.falsch(); toast(st.modus === 'koop' ? tr('qd.coopWrong', {}, 'Falsch – zählt als gemeinsamer Fehler.') : tr('qd.wrong', {}, 'Das passt nicht.')); }
        else if (st.modus === 'revier' && sp) toast(tr('qd.otherWrong', { name: sp.name }, '{name} lag daneben.'));
      } else if (ev.art === 'fremd' && vonMir) toast(tr('qd.notYourArea', {}, 'Diese Zelle gehört zum Bereich eines Mitspielers.'));
    }
    if (st.ping && st.ping.n > mp.pingN) {
      mp.pingN = st.ping.n;
      const sp = st.spieler.find(p => p.id === st.ping.von);
      welt.ping(st.ping.zelle, sp ? sp.farbe : null); KL.ping();
      if (st.ping.von !== ich() && sp) toast(tr('qd.pinged', { name: sp.name }, '{name} zeigt dir eine Zelle'));
    }
    const h = st.hinweis && st.hinweis[ich()];
    if (h && h.n > mp.hinweisN) {
      mp.hinweisN = h.n; auswahl = h.zelle; hinweisZelle = h.zelle;
      toast(tr('qd.mpHint', { n: h.wert + 1 }, 'Hinweis: Hier gehört die {n} hin.'));
    }
    if (st.modus === 'revier' && st.phase === 'spiel') {
      const dranId = st.spieler[st.dran] && st.spieler[st.dran].id;
      const sig = st.runde + ':' + st.dran;
      if (dranId === ich() && mp.dranWar !== sig) { KL.dran(); toast(tr('qd.yourTurn', {}, 'Du bist dran!')); }
      mp.dranWar = sig;
    }
    if (st.phase === 'ende' && mp.endeGespielt !== st.seed) { mp.endeGespielt = st.seed; welt.effektSieg(); KL.sieg(); }
    zeichnen();
  }
  function infoText(st, p) {
    return st.modus === 'revier' ? p.punkte + ' ★' : st.modus === 'rennen' ? Math.round(st.rennen[p.id].ok.length / M.offen(st) * 100) + ' %' : p.zellen + ' ▣';
  }
  function figurenMp() {
    const st = mp.st; if (!st) return;
    welt.spieler(st.spieler.map(p => ({
      id: p.id, figur: p.figur || lookVon(p.id), farbe: p.farbe, name: p.name, ich: p.id === ich(), info: infoText(st, p),
      zelle: p.id === ich() ? auswahl : (st.cursor[p.id] != null ? st.cursor[p.id] : -1)
    })));
  }
  function lookVon(id) { const l = raum.kit && raum.kit.state && raum.kit.state.lobby; return l && l.looks && l.looks[id] ? l.looks[id].figur : null; }

  // 3D-Lobby: Meeples aller Spieler mit Name + Bereit-Status
  function lobbyVorschau() {
    const kit = raum && raum.kit;
    if (!kit || !kit.state || kit.state.phase !== 'lobby' || !welt) return;
    const l = kit.state.lobby || {};
    document.body.classList.add('qd-lobby');
    skinAnwenden((l.felder && l.felder.skin) || E.skin);
    welt.lobby(kit.players().map((p, i) => ({
      id: p.id, figur: (l.looks && l.looks[p.id] && l.looks[p.id].figur) || (p.id === ich() ? raum.menu.wahl().figur : null), farbe: M.FARBEN[i % 4], name: p.name,
      info: p.host ? '👑' : (l.bereit && l.bereit[p.id]) ? '✓' : '⏳'
    })));
    requestAnimationFrame(lobbyRaender);
  }

  // ---------------------------------------------------------------- Zeichnen ---
  function raenderMessen() {
    if (!welt || $('spiel').hidden) return;
    const h = window.innerHeight, o = document.querySelector('.qd-oben').getBoundingClientRect(), u = document.querySelector('.qd-unten').getBoundingClientRect();
    welt.raender({ oben: Math.max(0, o.bottom), unten: Math.max(0, h - u.top), links: 0 });
  }
  // Lobby: Meeples in die Fläche neben (breit) bzw. über (hochkant) dem Menü
  function lobbyRaender() {
    const r = $('menu').getBoundingClientRect(), breit = window.innerWidth >= 900;
    welt.raender(breit ? { links: r.right, oben: 0, unten: 0 } : { links: 0, oben: 0, unten: Math.max(0, window.innerHeight - r.top) });
  }
  function weltZustand() {
    if (art === 'solo') {
      const mod = partie.einstellungen.fehler;
      let markiert = P.markierungen(partie, topo, mod === 'abgabe' || mod === 'aus' ? 'nichts' : mod);
      if (abgabeMarkiert) markiert = new Set([...markiert, ...abgabeMarkiert]);
      return { werte: partie.werte, start: partie.start, notizen: partie.notizen, auswahl, markiert, hinweis: hinweisZelle };
    }
    const st = mp.st;
    if (st.modus === 'rennen') {
      const r = st.rennen[ich()], ok = new Set(r ? r.ok : []);
      // Fehler zeigt der Gastgeber über den Zähler an: eigene Einträge, die er nicht bestätigt hat, sind falsch
      const markiert = new Set();
      if (r && r.fehler) mp.werte.forEach((v, c) => { if (v >= 0 && st.start[c] < 0 && !ok.has(c)) markiert.add(c); });
      return { werte: mp.werte, start: st.start, notizen: mp.notizen, auswahl, markiert, hinweis: hinweisZelle };
    }
    const b = M.bereich(topo, st, meinIndex());
    const fremd = b ? new Set([...Array(topo.zahl).keys()].filter(c => !b.has(c))) : null;
    return {
      werte: st.werte, start: st.start, notizen: mp.notizen.map((n, c) => st.werte[c] >= 0 ? 0 : n), auswahl, hinweis: hinweisZelle, markiert: new Set(),
      besitzer: st.besitzer.map(i => i >= 0 && st.spieler[i] ? st.spieler[i].farbe : null),
      gesperrt: st.gesperrt ? new Set(Object.keys(st.gesperrt).map(Number)) : null, fremd
    };
  }
  function zeichnen() {
    if (!art) return;
    requestAnimationFrame(raenderMessen);
    welt.aktualisiere(weltZustand());
    if (art === 'mp') figurenMp();
    infoZeichnen(); leisteZeichnen(); ebenenLeiste(); spielerLeiste();
  }

  function infoZeichnen() {
    let html = '';
    if (art === 'solo' && partie) {
      const e = partie.einstellungen;
      let zeit = '';
      if (e.zeit === 'stoppuhr') zeit = '⏱ ' + zeitText(partie.zeitMs);
      else if (e.zeit === 'countdown') zeit = '⏳ ' + zeitText(e.countdown * 60000 - partie.zeitMs);
      const lim = e.hinweisLimit, hin = lim === 0 ? '' : '💡 ' + (lim < 0 ? '∞' : Math.max(0, lim - partie.hinweise));
      html = '<span class="qd-pille" title="' + esc(beschreibung(partie.spec, partie.schwierigkeit)) + '">' + kurz(partie.spec) + ' · ' + esc(stufeText(partie.schwierigkeit)) + (platz.startsWith('tag-') ? ' · 📅' : '') + (tutorial ? ' · 🎓' : '') + '</span>' +
        (zeit ? '<span class="qd-pille qd-zeit">' + zeit + '</span>' : '') + '<span class="qd-pille">' + Math.round(P.fortschritt(partie) * 100) + ' %</span>' + (hin ? '<span class="qd-pille">' + hin + '</span>' : '');
    } else if (art === 'mp' && mp.st) {
      const st = mp.st, R = st.regeln, lauf = (st.phase === 'ende' && st.ende ? st.ende.zeitMs : Date.now() - st.startZeit);
      const modus = { koop: '🤝', rennen: '🏁', revier: '⚔' }[st.modus];
      let zeit = '⏱ ' + zeitText(lauf);
      if (st.modus === 'koop' && R.countdownMin) zeit = '⏳ ' + zeitText(R.countdownMin * 60000 - lauf);
      if (st.modus === 'rennen' && R.sieg === 'zeit') zeit = '⏳ ' + zeitText(R.zeitMin * 60000 - lauf);
      html = '<span class="qd-pille">' + modus + ' ' + kurz(st.spec) + ' · ' + esc(stufeText(st.schwierigkeit)) + '</span><span class="qd-pille qd-zeit">' + zeit + '</span>';
      if (st.modus === 'koop' && R.fehlerLimit) html += '<span class="qd-pille">❤ ' + Math.max(0, R.fehlerLimit - st.fehlerGesamt) + '</span>';
      if (st.modus === 'revier' && st.zugEnde && st.phase === 'spiel') html += '<span class="qd-pille qd-zeit">⌛ ' + Math.max(0, Math.ceil((st.zugEnde - Date.now()) / 1000)) + ' s</span>';
      if (st.modus === 'revier' && st.phase === 'spiel') { const d = st.spieler[st.dran]; if (d) html += '<span class="qd-pille qd-dran" style="--f:' + d.farbe + '">' + (d.id === ich() ? esc(tr('qd.yourTurnShort', {}, 'Du bist dran')) : esc(tr('qd.turnOf', { name: d.name }, '{name} ist dran'))) + (st.zugRest > 1 ? ' ×' + st.zugRest : '') + '</span>'; }
      const me = st.spieler[meinIndex()];
      if (me && R.hinweise > 0 && st.modus !== 'koop') html += '<span class="qd-pille">💡 ' + Math.max(0, R.hinweise - me.hinweise) + '</span>';
    }
    if ($('info').innerHTML !== html) $('info').innerHTML = html;
  }
  function spielerLeiste() {
    const box = $('spielerLeiste');
    if (art !== 'mp' || !mp.st) { box.hidden = true; return; }
    const st = mp.st;
    box.hidden = false;
    const html = st.spieler.map((p, i) => {
      const proz = st.modus === 'rennen' ? Math.round(st.rennen[p.id].ok.length / M.offen(st) * 100) : 0;
      const balken = st.modus === 'rennen' ? '<i class="qd-balken"><b style="width:' + proz + '%"></b></i>' : '';
      const extra = st.modus === 'revier' && st.regeln.joker ? '<small>' + (p.joker.sperren ? '🔒' : '') + (p.joker.doppelt ? '⏩' : '') + '</small>' : st.modus === 'rennen' && st.rennen[p.id].fertigMs ? '<small>✔</small>' : '';
      return '<span class="qd-sp' + (st.modus === 'revier' && st.dran === i && st.phase === 'spiel' ? ' dran' : '') + (p.id === ich() ? ' ich' : '') + '" style="--f:' + p.farbe + '"><span class="qd-sp-name">' + esc(p.name) + '</span><b>' + infoText(st, p) + '</b>' + extra + balken + '</span>';
    }).join('');
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  function symbolleiste(satz) {
    const box = $('symbole');
    box.innerHTML = ''; box.style.setProperty('--qd-n', topo.n);
    const S3 = window.Quadrum3D.SAETZE[satz] || window.Quadrum3D.SAETZE.zahlen;
    for (let i = 0; i < topo.n; i++) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'qd-sym'; b.dataset.wert = i;
      b.setAttribute('aria-label', tr('qd.symbol', { n: i + 1 }, 'Symbol {n}')); b.title = String(i + 1);
      const c = document.createElement('canvas'); c.width = c.height = 96; c.className = 'qd-sym-bild';
      const x = c.getContext('2d');
      if (S3.farbig) {   // weißes Symbol einfärben (multiply), danach mit seiner eigenen Form maskieren
        const m = document.createElement('canvas'); m.width = m.height = 96;
        window.Quadrum3D.zeichneSymbol(m.getContext('2d'), satz, i, 48, 48, 96);
        x.drawImage(m, 0, 0);
        x.globalCompositeOperation = 'multiply'; x.fillStyle = S3.farben[i]; x.fillRect(0, 0, 96, 96);
        x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0);
      } else window.Quadrum3D.zeichneSymbol(x, satz, i, 48, 48, 96);
      b.appendChild(c); box.appendChild(b);
    }
  }

  function leisteZeichnen() {
    const solo = art === 'solo', st = mp.st;
    const e = solo ? partie.einstellungen : null;
    $('notizBtn').hidden = solo ? !e.notizen : false;
    $('notizBtn').setAttribute('aria-pressed', notizModus ? 'true' : 'false');
    $('autoBtn').hidden = !solo || !e.notizen;
    $('abgebenBtn').hidden = !solo || e.fehler !== 'abgabe';
    $('rueckBtn').hidden = $('vorBtn').hidden = !solo;
    $('hinweisBtn').hidden = solo ? e.hinweisLimit === 0 : !(st && st.modus !== 'koop' && st.regeln.hinweise > 0);
    $('pingBtn').hidden = !(art === 'mp' && st && st.modus === 'koop');
    const jokerAn = art === 'mp' && st && st.modus === 'revier' && st.regeln.joker;
    const me = jokerAn ? st.spieler[meinIndex()] : null, dran = jokerAn && st.dran === meinIndex();
    $('sperrBtn').hidden = !jokerAn; $('doppelBtn').hidden = !jokerAn;
    if (jokerAn) { $('sperrBtn').disabled = !dran || !me || !me.joker.sperren; $('doppelBtn').disabled = !dran || !me || !me.joker.doppelt; }
    if (solo) { $('rueckBtn').disabled = !partie.verlauf.length || partie.fertig; $('vorBtn').disabled = !partie.zukunft.length || partie.fertig; }
    document.body.classList.toggle('qd-notiz', notizModus);
    document.body.classList.toggle('qd-warten', !!(art === 'mp' && st && st.modus === 'revier' && st.dran !== meinIndex() && !notizModus));
    const w = weltZustand(), n = topo.n, zaehl = new Array(n).fill(0);
    w.werte.forEach(v => { if (v >= 0) zaehl[v]++; });
    const proSymbol = topo.zahl / n;
    $('symbole').querySelectorAll('.qd-sym').forEach(b => {
      const v = +b.dataset.wert;
      b.classList.toggle('gewaehlt', auswahl >= 0 && w.werte[auswahl] === v);
      b.classList.toggle('notiert', auswahl >= 0 && w.werte[auswahl] < 0 && !!(w.notizen[auswahl] & (1 << v)));
      b.classList.toggle('fertig', topo.spec.form !== 'oberflaeche' && zaehl[v] >= proSymbol);
    });
  }

  function ansichtKnoepfe() {
    const m = welt.modus(), si = welt.schichtInfo();
    document.querySelectorAll('#spiel [data-ansicht]').forEach(b => {
      b.setAttribute('aria-pressed', m.ansicht === b.dataset.ansicht ? 'true' : 'false');
      b.hidden = (!si.achsen && b.dataset.ansicht !== 'ganz') || (b.dataset.ansicht === 'schnitt' && si.oberflaeche);
    });
    $('roentgenBtn').setAttribute('aria-pressed', m.roentgen ? 'true' : 'false');
    ebenenLeiste();
  }
  function ebenenLeiste() {
    const m = welt.modus(), si = welt.schichtInfo();
    const zeigen = si.achsen > 0 && (m.ansicht === 'ebene' || m.ansicht === 'explosion' || m.ansicht === 'schnitt');
    $('ebenen').hidden = !zeigen;
    if (!zeigen) return;
    document.querySelectorAll('#spiel [data-achse]').forEach(b => {
      const a = +b.dataset.achse;
      b.hidden = si.achsen < 2 || a >= si.achsen || (a === 3 && (m.ansicht === 'schnitt' || m.ansicht === 'explosion'));
      b.setAttribute('aria-pressed', a === m.achse ? 'true' : 'false');
    });
    const blaettern = m.ansicht === 'ebene' || m.ansicht === 'schnitt';
    const nrText = si.oberflaeche ? tr('qd.layer.face', {}, 'Seite') + ' ' : si.hyper && m.achse === 3 ? tr('qd.layer.cube', {}, 'Würfel') + ' ' : '';
    $('ebeneNr').textContent = blaettern ? nrText + (m.ebene + 1) + ' / ' + si.anzahl : '';
    $('ebeneZurueck').hidden = $('ebeneVor').hidden = !blaettern;
  }
  function ebeneBlaettern(d) {
    const m = welt.modus(), si = welt.schichtInfo();
    let ziel = m.ebene + d;
    if (si.oberflaeche || (si.hyper && m.achse === 3)) ziel = (ziel + si.anzahl) % si.anzahl;
    welt.ebene(null, ziel);
    if (auswahl >= 0 && m.ansicht === 'ebene') auswahl = welt.naechsteInSchicht(auswahl);
    tutorialPruefen('blaettern');
    zeichnen();
  }
  function bewegen(was, vz) {
    if (!topo) return;
    if (auswahl < 0) { waehle(welt.ersteZelle()); return; }
    if (welt.modus().ansicht === 'ebene' && was === 'hinten') { ebeneBlaettern(vz); return; }
    const c = welt.naechste(auswahl, was, vz);
    if (c >= 0) waehle(c);
  }

  // ---------------------------------------------------------------- Tutorial ---
  // Schritt für Schritt: 2D → Würfel → Oberfläche → Hyperwürfel. Jedes Kapitel ein kleines Rätsel
  // mit Erklärkarte; der Text rückt weiter, wenn man tut, was dort steht.
  const TUTORIAL = [
    { spec: { form: 'quadrat', n: 4 }, stufe: 'leicht', titel: 'qd.tut.t1', schritte: [['qd.tut.1a', 'auswahl'], ['qd.tut.1b', 'eingabe'], ['qd.tut.1c', 'geloest']] },
    { spec: { form: 'wuerfel', n: 4, block: 'aus' }, stufe: 'leicht', titel: 'qd.tut.t2', schritte: [['qd.tut.2a', 'drehen'], ['qd.tut.2b', 'ansicht:ebene'], ['qd.tut.2c', 'blaettern'], ['qd.tut.2d', 'roentgen'], ['qd.tut.2e', 'geloest']] },
    { spec: { form: 'oberflaeche', n: 4, kanten: 'geteilt' }, stufe: 'leicht', titel: 'qd.tut.t3', schritte: [['qd.tut.3a', 'auswahl'], ['qd.tut.3b', 'geloest']] },
    { spec: { form: 'hyper', n: 3, block: 'aus' }, stufe: 'leicht', titel: 'qd.tut.t4', schritte: [['qd.tut.4a', 'auswahl'], ['qd.tut.4b', 'ansicht:ebene'], ['qd.tut.4c', 'blaettern'], ['qd.tut.4d', 'geloest']] }
  ];
  async function tutorialStart(nr) {
    const T = TUTORIAL[nr]; if (!T) return;
    ladeAnzeige(true);
    try {
      const r = await erzeugen(T.spec, 'tutorial-' + nr, T.stufe);
      const p = P.neu(r, { fehler: 'sofort', notizen: true, hinweisLimit: -1, zeit: 'ohne', symbole: 'zahlen', skin: E.skin });
      tutorial = null;
      soloStarten('tutorial', p);
      tutorial = { nr, schritt: 0 };
      tutorialZeigen(); infoZeichnen();
    } finally { ladeAnzeige(false); }
  }
  function tutorialZeigen() {
    const T = TUTORIAL[tutorial.nr], s = T.schritte[tutorial.schritt];
    const fertig = !s;
    $('tutorial').hidden = false;
    $('tutorialTitel').textContent = tr(T.titel, {}, '') + ' · ' + (tutorial.nr + 1) + '/' + TUTORIAL.length;
    $('tutorialText').innerHTML = fertig ? esc(tr('qd.tut.done', {}, 'Geschafft!')) : tr(s[0], {}, '');
    $('tutorialWeiter').hidden = !fertig;
    $('tutorialWeiter').textContent = tutorial.nr + 1 < TUTORIAL.length ? tr('qd.tut.next', {}, 'Nächstes Kapitel ▶') : tr('qd.tut.finish', {}, 'Tutorial beenden');
    requestAnimationFrame(raenderMessen);
  }
  function tutorialPruefen(was) {
    if (!tutorial) return;
    const T = TUTORIAL[tutorial.nr], s = T.schritte[tutorial.schritt];
    if (!s) return;
    if (was === 'geloest') { tutorial.schritt = T.schritte.length; tutorialZeigen(); return; }
    if (s[1] === was) { tutorial.schritt++; tutorialZeigen(); }
  }

  // ---------------------------------------------------------------- Menüs ---
  function regelnHtml() {
    return '<h2>' + esc(tr('qd.rules.title', {}, 'So spielst du Quadrum')) + '</h2>' + tr('qd.rules.html', {}, '') + tr('qd.rules.mp', {}, '');
  }
  function spielmenue() {
    const k = [{ std: 'weiter' }, { std: 'regeln', onClick: () => BFMenu.regeln(regelnHtml(), { thema: 'dunkel', akzent: akzent() }) }];
    if (!tutorial) k.push({ icon: '▶', text: { key: 'qd.newPuzzle', fallback: 'Neues Rätsel' }, onClick: () => { soloBeenden(); soloDialog(); } });
    k.push({ icon: '⌂', text: { key: 'qd.toMenu', fallback: 'Hauptmenü' }, leise: true, onClick: soloBeenden });
    BFMenu.spielmenue({ thema: 'dunkel', akzent: akzent(), knoepfe: k });
  }
  const TAGES = {
    wuerfel: { form: 'wuerfel', n: 4, block: 'horizontal', unterwuerfel: false, schwierigkeit: 'schwer' },
    oberflaeche: { form: 'oberflaeche', n: 4, kanten: 'geteilt', schwierigkeit: 'schwer' },
    hyper: { form: 'hyper', n: 4, block: 'aus', schwierigkeit: 'mittel' }
  };
  async function tagesraetsel() {
    KL.notiz();
    const heute = new Date();
    const knoepfe = await Promise.all(Object.keys(TAGES).map(async f => {
      const pl = K.tagesSeed(heute, f), alt = await S.partie(pl), b = await S.bestzeit(pl);
      return { icon: { wuerfel: '🧊', oberflaeche: '⬚', hyper: '⧉' }[f], text: beschreibung(specVon(TAGES[f]), TAGES[f].schwierigkeit),
        sub: alt && alt.fertig ? '✔ ' + (b ? zeitText(b) : '') : alt ? '↺ ' + zeitText(alt.zeitMs) : '', onClick: () => tagesStart(f) };
    }));
    dlg({ titel: { key: 'qd.daily', fallback: 'Tagesrätsel' }, text: tr('qd.dailyText', {}, 'Jeden Tag ein festes Rätsel je Spielform – für alle gleich.'), knoepfe });
  }
  async function tagesStart(form) {
    const pl = K.tagesSeed(new Date(), form), alt = await S.partie(pl);
    if (alt) return soloStarten(pl, alt);
    soloNeu(pl, pl, Object.assign({}, E, TAGES[form], { zeit: 'stoppuhr', fehler: 'konflikte', hinweisLimit: 0 }));
  }
  function tutorialMenue() {
    KL.notiz();
    dlg({ titel: { key: 'qd.tutorial', fallback: 'Tutorial' }, text: tr('qd.tut.intro', {}, 'Erst flach, dann Würfel, dann vierdimensional.'),
      knoepfe: TUTORIAL.map((T, i) => ({ icon: ['▦', '🧊', '⬚', '⧉'][i], text: tr(T.titel, {}, ''), primaer: i === 0, onClick: () => tutorialStart(i) })) });
  }

  // ---------------------------------------------------------------- Tastatur ---
  function tasten(e) {
    if (!art || $('spiel').hidden || BFMenu.offen()) return;
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    const n = topo.n, k = e.key, strg = e.ctrlKey || e.metaKey;
    if (strg && (k === 'z' || k === 'Z')) { e.preventDefault(); rueck(e.shiftKey); return; }
    if (strg && (k === 'y' || k === 'Y')) { e.preventDefault(); rueck(true); return; }
    if (strg) return;
    const ziffer = /^Digit([1-9])$/.exec(e.code) || /^Numpad([1-9])$/.exec(e.code);
    if (ziffer && +ziffer[1] <= n) {
      e.preventDefault();
      if (e.shiftKey) { const alt = notizModus; notizModus = true; eingabe(+ziffer[1] - 1); notizModus = alt; leisteZeichnen(); }
      else eingabe(+ziffer[1] - 1);
      return;
    }
    switch (k) {
      case 'ArrowLeft': e.preventDefault(); bewegen('rechts', -1); break;
      case 'ArrowRight': e.preventDefault(); bewegen('rechts', 1); break;
      case 'ArrowUp': e.preventDefault(); bewegen('oben', 1); break;
      case 'ArrowDown': e.preventDefault(); bewegen('oben', -1); break;
      case 'PageUp': case 'e': case 'E': e.preventDefault(); bewegen('hinten', 1); break;
      case 'PageDown': case 'q': case 'Q': e.preventDefault(); bewegen('hinten', -1); break;
      case 'Backspace': case 'Delete': case '0': e.preventDefault(); loeschen(); break;
      case 'n': case 'N': notizModus = !notizModus; leisteZeichnen(); break;
      case 'h': case 'H': if (!$('hinweisBtn').hidden) hinweis(); break;
      case 'p': case 'P': if (!$('pingBtn').hidden) $('pingBtn').click(); break;
      case 'x': case 'X': $('roentgenBtn').click(); break;
      case 'v': case 'V': { const r = ['ganz', 'ebene', 'explosion', 'schnitt']; const m = welt.modus().ansicht; ansichtWechseln(r[(r.indexOf(m) + 1) % r.length]); break; }
      case 'Escape': if (auswahl >= 0) { auswahl = -1; zeichnen(); } break;
    }
  }
  function ansichtWechseln(a) { welt.ansicht(a); ansichtKnoepfe(); tutorialPruefen('ansicht:' + a); zeichnen(); }

  // ---------------------------------------------------------------- Verdrahtung ---
  async function wire() {
    const gespeichert = await S.einstellungen();
    if (gespeichert) E = bereinigen(Object.assign({}, STANDARD, gespeichert));

    if (!window.THREE || !window.Quadrum3D) { $('ohne3d').hidden = false; }
    else {
      let T3 = null;
      try { if (window.BFTisch3D && window.THREE.GLTFLoader) T3 = window.BFTisch3D.create(window.THREE, { GLTFLoader: window.THREE.GLTFLoader }); } catch (e) { T3 = null; }
      try {
        welt = window.Quadrum3D.create($('welt3d'), {
          animation: E.animation, empfindlichkeit: E.empfindlichkeit,
          figurLaden: id => T3 ? T3.stehend(id).then(f => f.clone(true)) : Promise.reject(new Error('ohne Figuren'))
        });
      } catch (err) { console.error(err); $('ohne3d').hidden = false; welt = null; }
    }

    raum = window.BFRaum.start({
      spiel: GAME,
      element: $('menu'),
      zurueck: false,
      menu: {
        rahmen: 'karte',
        titel: { key: 'qd.title', fallback: 'Quadrum' },
        untertitel: { key: 'qd.menuIntro', fallback: 'Sudoku in drei und vier Dimensionen.' },
        logo: './button.svg', akzent: '#5ee6d0', thema: 'dunkel',
        figur: true, stuhl: false,
        felder: lobbyFelder(),
        knoepfe: welt ? [
          { icon: '▶', text: { key: 'qd.solo', fallback: 'Allein spielen' }, sub: { key: 'qd.soloSub', fallback: 'Würfel, Oberfläche, Hyperwürfel' }, primaer: true, onClick: soloDialog },
          { icon: '📅', text: { key: 'qd.daily', fallback: 'Tagesrätsel' }, sub: { key: 'qd.dailySub', fallback: 'Jeden Tag neue Rätsel' }, onClick: tagesraetsel },
          { icon: '🎓', text: { key: 'qd.tutorial', fallback: 'Tutorial' }, sub: { key: 'qd.tutorialSub', fallback: 'Von 2D bis 4D, Schritt für Schritt' }, onClick: tutorialMenue }
        ] : []
      },
      regeln: regelnHtml,
      onStart: (lobby, kit) => mpStart(lobby, kit),
      onOp: (op, von) => hostAnwenden(op, von),
      onState: st => mpStand(st),
      onPlayers: liste => {
        if (istHost() && raum.kit.state && raum.kit.state.phase === 'spiel') {
          const namen = {}; liste.forEach(p => { namen[p.id] = p.name; });
          const n = M.spielerAbgleich(raum.kit.state, liste.map(p => p.id), namen, Date.now());
          if (n) raum.kit.setState(n);
        }
        lobbyVorschau();
      },
      onVerlassen: () => { if (art === 'mp') spielVerlassen(); if (welt) { welt.lobby(null); welt.spieler([]); } document.body.classList.remove('qd-lobby'); skinAnwenden(E.skin); }
    });
    skinAnwenden(E.skin);
    window.__brettBack = {
      atTop: () => !art && raum.zurueck.atTop(),
      up: () => {
        if (BFMenu.offen()) { BFMenu.schliesseAlle(); return; }
        if (art === 'solo') { spielmenue(); return; }
        raum.zurueck.up();
      }
    };
    if (!welt) return;

    // Tippen: vorderste Zelle. Nochmal auf dieselbe Stelle tippen → nächste Zelle dahinter (ins Innere).
    let tiefeTipp = false;
    welt.onTippen((c, liste) => {
      if (c < 0) { if (auswahl >= 0) { auswahl = -1; zeichnen(); } return; }
      const i = liste ? liste.indexOf(auswahl) : -1;
      if (i >= 0 && liste.length > 1) { waehle(liste[(i + 1) % liste.length]); return; }
      waehle(c);
      if (!tiefeTipp && liste && liste.length > 1 && welt.modus().ansicht === 'ganz') { tiefeTipp = true; toast(tr('qd.tapDeeper', {}, 'Nochmal tippen wählt die Zelle dahinter.')); }
    });
    welt.onWischen(d => ebeneBlaettern(d));
    let ziehStart = null;
    $('welt3d').addEventListener('pointerdown', e => { ziehStart = [e.clientX, e.clientY]; });
    $('welt3d').addEventListener('pointerup', e => { if (art && ziehStart && Math.hypot(e.clientX - ziehStart[0], e.clientY - ziehStart[1]) > 30 && welt.modus().ansicht !== 'ebene') tutorialPruefen('drehen'); });

    $('symbole').addEventListener('click', e => { const b = e.target.closest('.qd-sym'); if (b) eingabe(+b.dataset.wert); });
    $('loeschBtn').addEventListener('click', loeschen);
    $('notizBtn').addEventListener('click', () => { notizModus = !notizModus; leisteZeichnen(); });
    $('autoBtn').addEventListener('click', () => { const n = P.autoKandidaten(partie, topo); toast(n ? tr('qd.autoDone', {}, 'Kandidaten eingetragen') : tr('qd.autoNone', {}, 'Nichts zu ergänzen')); zeichnen(); spaeterSpeichern(); });
    $('rueckBtn').addEventListener('click', () => rueck(false));
    $('vorBtn').addEventListener('click', () => rueck(true));
    $('hinweisBtn').addEventListener('click', hinweis);
    $('abgebenBtn').addEventListener('click', abgeben);
    $('pingBtn').addEventListener('click', () => { if (auswahl < 0) { toast(tr('qd.pickCell', {}, 'Zuerst eine Zelle antippen.')); return; } zug({ t: 'ping', zelle: auswahl }); });
    $('sperrBtn').addEventListener('click', () => { if (auswahl < 0) { toast(tr('qd.pickCell', {}, 'Zuerst eine Zelle antippen.')); return; } zug({ t: 'joker', art: 'sperren', zelle: auswahl }); });
    $('doppelBtn').addEventListener('click', () => zug({ t: 'joker', art: 'doppelt' }));
    $('menuBtn').addEventListener('click', () => (art === 'solo' ? spielmenue() : raum.spielmenue()));
    document.querySelectorAll('#spiel [data-ansicht]').forEach(b => b.addEventListener('click', () => ansichtWechseln(b.dataset.ansicht)));
    $('roentgenBtn').addEventListener('click', () => {
      const an = !welt.modus().roentgen; welt.roentgen(an); ansichtKnoepfe();
      if (an) tutorialPruefen('roentgen');
      if (an && auswahl < 0) toast(tr('qd.xrayHint', {}, 'Röntgen: Zelle antippen – nur ihre Reihen bleiben sichtbar.'));
    });
    $('zentrumBtn').addEventListener('click', () => welt.zentrieren());
    document.querySelectorAll('#spiel [data-achse]').forEach(b => b.addEventListener('click', () => {
      const a = +b.dataset.achse;
      welt.ebene(a, auswahl >= 0 && topo.coords[auswahl].length > a && topo.spec.form !== 'oberflaeche' ? topo.coords[auswahl][a] : null);
      ansichtKnoepfe(); zeichnen();
    }));
    $('ebeneZurueck').addEventListener('click', () => ebeneBlaettern(-1));
    $('ebeneVor').addEventListener('click', () => ebeneBlaettern(1));
    $('tutorialWeiter').addEventListener('click', () => {
      const nr = tutorial.nr + 1;
      if (nr < TUTORIAL.length) { spielVerlassen(); tutorialStart(nr); } else soloBeenden();
    });
    document.addEventListener('keydown', tasten);
    window.addEventListener('pagehide', speichern);
    window.addEventListener('resize', () => requestAnimationFrame(raenderMessen));
    window.addEventListener('brettspiele-language-change', () => { if (art) { infoZeichnen(); leisteZeichnen(); ebenenLeiste(); spielerLeiste(); if (tutorial) tutorialZeigen(); } });
    // Menü-Logo im Skin: nach jedem Neuzeichnen des Menüs (Sprache, Ansicht) nachziehen
    new MutationObserver(() => skinAnwenden(skinAktiv || E.skin)).observe($('menu'), { childList: true, subtree: true });
  }

  // Test-Zugang für Browser-Tests (nur mit ?qddev in der Adresse)
  if (/[?&]qddev\b/.test(location.search)) window.__qd = {
    partie: () => partie, topo: () => topo, auswahl: () => auswahl, mp: () => mp, art: () => art, raum: () => raum,
    waehle, eingabe, notizModus: v => { notizModus = v; leisteZeichnen(); }, tutorial: () => tutorial, welt: () => welt
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
