// Knubbel Rush — Einstieg. Menüs/Lobby/Netz aus der gemeinsamen Bibliothek (BFRaum),
// gespielt wird lokal im Browser: Physik, Figuren, Bots und Level laufen auf diesem Gerät.
// Ablauf einer Show: 3 verschiedene Minispiele (src/core/show.js), danach Siegerehrung.
import * as THREE from '../../../assets/vendor/three/three.module.min-0.164.1.js';
import { createEngine } from './core/engine.js?v=202611302354';
import { createInput } from './core/input.js?v=202611302354';
import { createCameraRig } from './core/camera.js?v=202611302354';
import { Knubbel, COLORS, PATTERNS, HATS } from './player/knubbel.js?v=202611302354';
import { Show, KINDS, makePlan } from './core/show.js?v=202611302354';
import { THEMES } from './levels/themes.js?v=202611302354';
import { makeAI, resetAI } from './bots/bot.js?v=202611302354';
import * as sfx from './audio/sfx.js?v=202611302354';
import * as music from './audio/music.js?v=202611302354';
import { Fx } from './core/fx.js?v=202611302354';
import { createHud } from './ui/hud.js?v=202611302354';
import { createStage } from './ui/stage.js?v=202611302354';

const GAME = 'knubbelrush';
const $ = id => document.getElementById(id);
const tr = (k, v, f) => (window.BFI18N ? window.BFI18N.t(k, v || {}, f) : f);

// ---- Einstellungen + Aussehen (pro Gerät) ------------------------------------
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('knubbelrush.' + k)); return v ?? d; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('knubbelrush.' + k, JSON.stringify(v)); } catch (_) {} }
};
// Handy: ab Werk mittlere Grafik (volle Auflösung + 2048er Schatten sprengt dort den Grafikspeicher)
const coarse = matchMedia('(pointer: coarse)').matches;
const settings = Object.assign({ volume: 0.8, music: 0.8, sens: 1, quality: coarse ? 'mittel' : 'hoch' }, store.get('settings', {}));
const look = Object.assign({ color: COLORS[Math.floor(Math.random() * COLORS.length)], pattern: 'uni', hat: 'propeller' }, store.get('look', {}));
sfx.setVolume(settings.volume);
music.setVolume(settings.music);

const BOT_NAMES = ['Knuffel', 'Wobbel', 'Bommel', 'Plüschi', 'Krümel', 'Flummi', 'Pudding', 'Murmel', 'Zuckerle', 'Hopsi',
  'Gummi', 'Keksi', 'Wackel', 'Brösel', 'Schnuffi', 'Kugelblitz', 'Toffee', 'Mochi', 'Sprinkel', 'Bonbonni', 'Dotz', 'Wuschel'];

// ---- 3D ----------------------------------------------------------------------
const canvas = $('krCanvas');
const engine = createEngine(canvas);
const fx = new Fx(engine.scene);
// Ereignis → kurzer Effekt über der Figur (läuft auf jedem Gerät, auch beim Gast)
const FX_EV = {
  pickup: { text: '+1', color: '#fff6a8', n: 7 },
  gold: { text: '+3', color: '#ffd23c', n: 14, big: true },
  smack: { color: '#ffffff', n: 5 },                 // leichter Schlag sitzt
  pass: { color: '#ffb347', n: 10 }                 // Heißer Pudding wechselt den Träger
};
const CONFETTI = ['#ff5a7a', '#ffd23c', '#5ad1ff', '#7be07b', '#c78bff'];
function fxEvent(ev, c, dist) {
  if (dist > 28) return;                             // weit weg: kein Gewusel am Bildrand
  if (ev === 'hit') { if (dist < 16) fx.stars(c.pos); return; }   // kräftig getroffen → kullert, Sterne um den Kopf
  const d = FX_EV[ev]; if (!d) return;
  if (ev === 'pass' && c.player === me) { fx.pop(c.pos, Object.assign({}, d, { big: true, n: 16 })); hud.toast(tr('kr.fx.yours', {}, 'Du hast ihn!'), 'bad'); return; }
  fx.pop(c.pos, d);
}
engine.setQuality(settings.quality);
// WebGL-Kontext verloren und nicht zurück (Brave/Android, viele Tabs bzw. zu wenig Grafikspeicher):
// sonst bleibt die Fläche WEISS. Nach 3 s Grafik eine Stufe runter, merken, neu laden — der
// Wiedereinstieg in den Raum klappt nach dem Neuladen (siehe CLAUDE.md). Höchstens 2× je Sitzung.
canvas.addEventListener('webglcontextlost', () => {
  let n = 0; try { n = +sessionStorage.getItem('knubbelrush.ctxReload') || 0; } catch (_) {}
  if (n >= 2) return;
  let zurueck = false;
  canvas.addEventListener('webglcontextrestored', () => { zurueck = true; }, { once: true });
  setTimeout(() => {
    if (zurueck) return;
    const stufe = { hoch: 'mittel', mittel: 'niedrig' }[settings.quality];
    if (stufe) { settings.quality = stufe; store.set('settings', settings); }
    try { sessionStorage.setItem('knubbelrush.ctxReload', String(n + 1)); } catch (_) {}
    location.reload();
  }, 3000);
});
const input = createInput(canvas, $('krTouch'));
input.state.sens = settings.sens;
const rig = createCameraRig(engine.camera);
const hud = createHud();
const stage = createStage(engine);
const myKnubbel = new Knubbel(look);
stage.setHero(myKnubbel);
stage.show();

// ---- Zustand ------------------------------------------------------------------
let show = null, me = null;           // me = mein Spieler-Eintrag
let phase = 'menu', phaseT = 0, lastBeep = 0, fast = false;
let specIdx = 0, specChar = null, intro = null, throwCd = 0, spectating_ = false;
const isHost = () => !!(raum && raum.kit && raum.kit.host);
// Online: 'host' rechnet Regeln, Bots und den Ablauf; 'guest' nur die eigene Figur
let role = 'solo', krSeen = null, krHost = '';
const looks = {};                     // Host: Aussehen der Mitspieler (kommt per Zug 'kr.look')
const online = () => !!(raum && raum.kit && raum.kit.players().length > 1);
const solo = () => role === 'solo' || (role === 'host' && !online());

// ⏩ Vorspulen: allein immer; online erst, wenn kein Mensch mehr selbst läuft (sonst würde es
// den anderen ihre Runde beschleunigen). Host führt den Schalter, Gäste bitten per 'kr.fast'.
function canFast() {
  if (solo()) return true;
  return !!(show && show.round && !show.chars.some(c => c.player && !c.player.bot && !c.out && !c.hidden));
}
function toggleFast() {
  if (!canFast()) return;
  if (role === 'guest') { fast = !fast; raum.kit && raum.kit.send({ t: 'kr.fast', ri: show.roundIdx, on: fast ? 1 : 0 }); }
  else fast = !fast;
}
function myChar() { return show && show.chars.find(c => c.player === me); }

// Host: Teilnehmer (Menschen im Raum + Bots) und Plan festlegen → st.kr für alle Geräte
function hostSetup(st) {
  const kit = raum.kit;
  const F = st.felder || {};
  const rnd = Math.random;
  const humans = kit.players().map(p => ({ id: p.id, name: p.name || '?', look: p.me ? look : (looks[p.id] || null) })).slice(0, 20);
  const nBots = Math.max(humans.length > 1 ? 0 : 3, Math.min(19, st.bots ?? 19, 20 - humans.length));
  const spieler = humans.map(h => ({ id: h.id, name: h.name, look: h.look || randomLook(rnd) }));
  const names = BOT_NAMES.slice().sort(() => rnd() - 0.5);
  for (let i = 0; i < nBots; i++) spieler.push({ id: 'bot' + i, name: (st.botNamen && st.botNamen[i]) || names[i % names.length], look: randomLook(rnd), bot: true });
  const plan = testPlan || makePlan(spieler.length, rnd, { rounds: Number(F.runden) || 3, final: F.finale || 'zufall', punkte: F.wertung === 'punkte' });
  return { start: st.start, host: kit.me.id, spieler, plan, punkte: F.wertung === 'punkte', ri: -1, step: 'intro', n: 0 };
}
function randomLook(rnd) {
  return { color: COLORS[Math.floor(rnd() * COLORS.length)], pattern: PATTERNS[Math.floor(rnd() * 3)], hat: HATS[Math.floor(rnd() * HATS.length)] };
}
// asGuest: Show läuft schon, ich habe aber keinen eigenen Stand (Neuladen/Wiedereinstieg als Gastgeber)
// → erst wie ein Gast nachbauen, danach übernimmt render() per takeOver()
function startShow(st, kr, asGuest) {
  stopShow();
  curStart = kr.start; rdy = {}; waitNames = null;
  const F = st.felder || {};
  const myId = raum.kit ? raum.kit.me.id : 'me';
  role = kr.host === myId && !asGuest ? 'host' : 'guest';
  const players = kr.spieler.map(sp => {
    const mine = sp.id === myId;
    return {
      id: sp.id, name: sp.name, bot: !!sp.bot, alive: true,
      knubbel: mine ? myKnubbel : new Knubbel(sp.look || {}),
      ai: sp.bot ? makeAI(Math.random, F.botstaerke) : null,
      // Wer rechnet diese Figur? Eigene immer hier, Bots beim Host, andere Menschen auf ihrem Gerät
      remote: !mine && (role === 'guest' || !sp.bot)
    };
  });
  for (const p of players) p.knubbel.setName(p.name);
  me = players.find(p => p.id === myId) || { id: myId, name: '', alive: false, points: 0, watcher: true };
  stage.setHero(null); stage.hide();
  myKnubbel.root.visible = players.includes(me);
  show = new Show(engine, players, kr.plan, { punkte: !!kr.punkte, role });
  show.on('out', c => {
    if (c.player === me) { sfx.play('out'); hud.toast(tr('kr.youOut', {}, 'Ausgeschieden!'), 'bad'); }
  });
  show.on('qualified', c => {
    // Rennen: Konfetti + Platz über der Figur (Überleben/Punkte: alle gleichzeitig am Ende → nichts)
    if (show && show.round && show.round.type === 'race' && phase === 'run') fx.pop(c.pos, { text: '#' + show.round.qualified.length, colors: CONFETTI, textColor: '#ffffff', n: 16, big: c.player === me });
    if (c.player === me) { sfx.play('finish'); hud.center(tr('kr.qualified', {}, 'Qualifiziert!'), 'go'); setTimeout(() => phase === 'run' && hud.center(''), 1500); }
  });
  show.on('checkpoint', c => { sfx.play('checkpoint'); hud.toast(tr('kr.checkpoint', {}, 'Checkpoint!')); });
  show.on('roundOver', () => { if (role !== 'guest') { overPhase(); announce('over'); } });
  show.on('throw', (from, t, k) => net.throwAt(from, t, k));
  hud.show(true);
  input.setLockable(false);
  input.setEnabled(true);
}
function overPhase() { phase = 'over'; phaseT = 1.6; hud.center(tr('kr.roundOver', {}, 'Runde vorbei!'), 'go'); sfx.play('go'); }
// Figuren anderer Geräte: Treffer weiterreichen, Position weich nachführen
function wireChars() {
  for (const c of show.chars) {
    if (!c.remote) continue;
    c.onRemoteHit = (imp, strong, stun) => net.hit(c.player.id, imp, strong, stun);
    c.net = { p: c.pos.clone(), v: new THREE.Vector3(), yaw: c.yaw, at: performance.now(), seen: performance.now() };
    c.netStep = dt => {
      const n = c.net, age = Math.min(0.25, (performance.now() - n.at) / 1000);
      _tmp.copy(n.p).addScaledVector(n.v, age);
      if (c.pos.distanceToSquared(_tmp) > 16) c.pos.copy(_tmp); else c.pos.lerp(_tmp, 1 - Math.exp(-dt * 14));
      c.vel.copy(n.v);
      let d = n.yaw - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.yaw += d * Math.min(1, dt * 14);
    };
  }
}
function stopShow() {
  if (show) { show.dispose(); show = null; }
  fx.clear();
  role = 'solo'; krSeen = null;
  hud.show(false); hud.card(null);
  input.setEnabled(false);
  phase = 'menu'; fast = false;
  document.body.classList.remove('kr-winner', 'kr-hot');
  stage.setHero(myKnubbel); stage.show();
}

function modeName(kind) { return tr('kr.mode.' + kind, {}, { rennen: 'Rennen', fallnicht: 'Fall nicht!', kreisel: 'Kreisel', schrumpf: 'Tortenschrumpf', obstregen: 'Obstregen', heisserpudding: 'Heißer Pudding', wackelpudding: 'Wackelpudding' }[kind]); }
function themeName(id) { const n = THEMES[id].name; return tr(n.key, {}, n.fallback); }

// Host: nächstes Minispiel (oder Siegerehrung) — und allen Bescheid geben
function nextRound() {
  if (!show.next()) { winnerPhase(); announce('winner'); return; }
  introRound();
  announce('intro');
}
// Ansage vor jedem Spiel: Regelkarte bleibt, bis jeder Mensch mit eigener Figur „Bereit!“ gedrückt hat
// (Knopf, Enter, Leertaste ab 2 s). Online höchstens INTRO_MAX s, damit Abwesende niemanden aufhalten.
const INTRO_T = 10, INTRO_MAX = 60;
let meReady = false;
function iPlay() { const c = myChar(); return !!(c && !c.out && !me.watcher); }
function pressReady() {
  if (phase !== 'intro' || meReady || !iPlay()) return;
  meReady = true; rdySendT = 0; sfx.play('beep');
  hud.cardReady(true); waitNames = null;
  if (role === 'guest') hud.cardStatus(tr('kr.youReady', {}, 'Du bist bereit!'));
}
function introRound() {
  wireChars();
  waitNames = null; rdySendT = 0; meReady = false;
  const R = show.round, n = show.chars.length;
  phase = 'intro'; phaseT = INTRO_T; fast = false;
  specChar = null;
  const goal = show.points
    ? tr('kr.goal.points', { n }, `Punkte-Show: Je besser dein Platz, desto mehr Punkte (Erster ${n}). Wer am Ende die meisten hat, gewinnt.`)
    : R.final
    ? (R.type === 'race' ? tr('kr.goal.finalRace', {}, 'Langes Finale: Wer zuerst im Ziel ist, gewinnt die Show!') : tr('kr.goal.finalLms', {}, 'Finale: Wer als Letzter übrig bleibt, gewinnt die Show!'))
    : (R.type === 'race' ? tr('kr.goal.race', { keep: R.keep, n }, `Die ersten ${R.keep} im Ziel kommen weiter.`)
      : R.type === 'score' ? tr('kr.goal.score', { keep: R.keep, n }, `Sammle Obst! Die besten ${R.keep} von ${n} kommen weiter.`)
      : tr('kr.goal.survive', { keep: R.keep, n }, `Bleib oben! ${R.keep} von ${n} kommen weiter.`));
  const howto = tr('kr.howto.' + R.kind, {}, '');
  hud.card({
    icon: KINDS[R.kind].icon,
    kicker: (R.final ? tr('kr.final', {}, 'Finale') : tr('kr.gameOf', { i: show.roundIdx + 1, n: show.plan.length }, `Spiel ${show.roundIdx + 1} von ${show.plan.length}`)) + ' · ' + themeName(R.theme),
    title: modeName(R.kind), text: '<b class="kr-goal">' + goal + '</b>',
    howto: howto ? { head: tr('kr.howtoHead', {}, 'So geht’s'), text: howto } : null,
    button: iPlay() ? tr('kr.ready', {}, 'Bereit!') : '', status: ' ',
    cls: 'intro' + (R.final ? ' final' : '')
  }, pressReady);
  hud.round(`${KINDS[R.kind].icon} <b>${modeName(R.kind)}</b> <span class="kr-k">${show.roundIdx + 1}/${show.plan.length}</span>`);
  // Kamerafahrt: Rennen vom Ziel zum Start, Arenen im Kreis
  intro = { t: 0, race: R.type === 'race', len: show.level.length || 0 };
  hud.touch(false);
}
function runPhase() {
  phase = 'run'; show.start(); sfx.play('go'); hud.center(tr('kr.go', {}, 'Los!'), 'go'); setTimeout(() => phase === 'run' && hud.center(''), 700);
}
function beginCountdown() {
  hud.card(null); waitNames = null;
  phase = 'countdown'; phaseT = 3; lastBeep = 4;
  hud.card(null); hud.touch(true);
  const c = myChar();
  if (c) { rig.target = c.pos; rig.yaw = c.yaw + Math.PI; rig.pitch = show.round.type === 'race' ? 0.38 : 0.62; rig.snap = true; }
}
function resultsPhase() {
  const R = show.round;
  phase = 'results'; phaseT = R.final ? 0 : 6;
  hud.center('');
  if (R.final) { if (role !== 'guest') { winnerPhase(); announce('winner'); } return; }
  if (role !== 'guest') announce('results');
  if (show.points) return pointsResults(R);
  const meIn = R.qualified.includes(me);
  const sc = p => { const c = show.chars.find(x => x.player === p); return c ? c.score : 0; };
  const rows = R.qualified.map((p, i) => ({ name: p.name, cls: 'ok' + (p === me ? ' me' : ''), tag: R.type === 'race' ? '#' + (i + 1) : R.type === 'score' ? '🍎' + sc(p) : '✓' }))
    .concat(R.out.slice().reverse().map(p => ({ name: p.name, cls: 'bad' + (p === me ? ' me' : ''), tag: R.type === 'score' ? '🍎' + sc(p) : '✗' })));
  hud.card({
    icon: meIn ? '🎉' : (me.alive ? '' : '👀'),
    kicker: modeName(R.kind) + ' · ' + tr('kr.results', {}, 'Ergebnis'),
    title: meIn ? tr('kr.youQualified', {}, 'Du bist weiter!') : (R.out.includes(me) ? tr('kr.youOutTitle', {}, 'Ausgeschieden …') : tr('kr.spectating', {}, 'Du schaust zu')),
    text: tr('kr.qualifiedCount', { q: R.qualified.length, n: R.qualified.length + R.out.length }, `${R.qualified.length} von ${R.qualified.length + R.out.length} weiter`),
    rows, button: role === 'guest' ? '' : tr('kr.next', {}, 'Weiter'), bar: 6
  }, () => { if (phase === 'results' && role !== 'guest') nextRound(); });
  hud.touch(false); hud.spectate(false);
}
// Punkte-Show: Platz dieser Runde + Gesamtstand
function pointsResults(R) {
  const mine = R.ranks.find(r => r.p === me);
  const total = show.ranking();
  const place = r => r.place + 1;
  const rows = total.map((p, i) => {
    const r = R.ranks.find(x => x.p === p);
    return { name: (i + 1) + '. ' + p.name, cls: (i < 3 ? 'ok' : '') + (p === me ? ' me' : ''), tag: p.points + (r ? ' (+' + r.pts + ')' : '') };
  });
  const last = show.roundIdx >= show.plan.length - 1;
  hud.card({
    icon: mine && mine.place === 0 ? '🎉' : '⭐',
    kicker: modeName(R.kind) + ' · ' + tr('kr.gameOf', { i: show.roundIdx + 1, n: show.plan.length }, `Spiel ${show.roundIdx + 1} von ${show.plan.length}`),
    title: mine ? tr('kr.pts.place', { p: place(mine), pts: mine.pts }, `Platz ${place(mine)} · +${mine.pts} Punkte`) : tr('kr.results', {}, 'Ergebnis'),
    text: mine ? tr('kr.pts.standing', { p: total.indexOf(me) + 1, n: total.length, pts: me.points }, `Gesamt: Platz ${total.indexOf(me) + 1} von ${total.length} (${me.points} Punkte)`) : '',
    rows, button: role === 'guest' ? '' : last ? tr('kr.pts.toCeremony', {}, 'Zur Siegerehrung') : tr('kr.next', {}, 'Weiter'), bar: last ? 8 : 7
  }, () => { if (phase === 'results' && role !== 'guest') nextRound(); });
  if (!last) phaseT = 7; else phaseT = 8;
  hud.touch(false); hud.spectate(false);
}
function winnerPhase(rankIds) {
  phase = 'winner'; phaseT = 7;
  input.setLockable(false);
  document.body.classList.add('kr-winner'); document.body.classList.remove('kr-hot');
  const rank = rankIds ? rankIds.map(id => show.players.find(p => p.id === id)).filter(Boolean) : show.ranking();
  const win = rank[0];
  show.dispose();
  for (const p of show.players) p.knubbel.root.visible = true;
  stage.setHero(win.knubbel, true); stage.show();
  engine.scene.background = new THREE.Color('#bfe6ff');
  engine.scene.fog.color.set('#d9efff');
  sfx.play('finish');
  hud.round(''); hud.status(''); hud.touch(false); hud.spectate(false); hud.center('');
  hud.card({
    icon: '👑', kicker: tr('kr.showOver', {}, 'Show vorbei'),
    title: win === me ? tr('kr.youWin', {}, 'Du gewinnst die Show!') : tr('kr.winner', { name: win.name }, `${win.name} gewinnt!`),
    text: rank.includes(me) ? tr('kr.yourPlace', { p: rank.indexOf(me) + 1, n: rank.length }, `Dein Platz: ${rank.indexOf(me) + 1} von ${rank.length}`)
      + (show.points ? ' · ' + tr('kr.pts.total', { pts: me.points }, `${me.points} Punkte`) : '') : '',
    cls: 'winner', bar: 7
  });
  showRanking = rank;
}
let showRanking = null;
let testPlan = null;   // nur für Tests: window.__kr.plan = [...] vor dem Start
function endToLobby() {
  const rank = showRanking || [];
  const roundOf = p => { const i = show ? show.outOrder.indexOf(p) : -1; return i; };
  const pts = show && show.points;
  const zeilen = rank.map((p, i) => ({ name: p.name, wert: (i === 0 ? '👑' : '#' + (i + 1)) + (pts ? ' · ' + p.points : ''), sieger: i === 0 }));
  if (isHost()) raum.kit.setState({ phase: 'ende', ende: { titel: tr('kr.winner', { name: rank[0] ? rank[0].name : '' }, (rank[0] ? rank[0].name : '') + ' gewinnt!'), zeilen } });
  else hud.card({ icon: '⏳', title: tr('kr.waitHost', {}, 'Warte auf den Gastgeber …') });
  void roundOf;
}


// ---- Online (Host rechnet, Gäste steuern ihre eigene Figur) ----------------------
// Grober Ablauf (Runde, Phase, Ergebnis) steht in st.kr (kit.setState, übersteht Neuladen).
// Schnelles läuft über Züge (kit.send, an alle):
//   kr.s  Host → alle, 20×/s: Zeit, alle Figuren [x,y,z,yaw,vx,vy,vz,flags,punkte,ereignisse], Level-Zustand
//   kr.m  Gast → alle, 20×/s: eigene Figur + Boden-Körper + Ereignisse
//   kr.h  Treffer auf eine Figur, die einem anderen Gerät gehört (das wendet ihn an)
//   kr.v  Gemüsewurf (Anzeige auf allen Geräten)
//   kr.look  Gast → Host: Aussehen für die nächste Show
const NET_EV = new Set(['jump', 'punch', 'bump', 'dive', 'hit', 'smack', 'pop', 'pass', 'gold', 'pickup', 'fall', 'land']);
const RULE_EV = new Set(['pop', 'pass', 'gold', 'pickup']);   // entstehen beim Host auch an fremden Figuren
const r2 = v => Math.round(v * 100) / 100;
const charFlags = c => (c.out ? 1 : 0) | (c.hidden ? 2 : 0) | (c.done ? 4 : 0) | (c.diving > 0 ? 8 : 0) | (c.tumble > 0 ? 16 : 0) | (c.ground ? 32 : 0) | (c.fell ? 64 : 0);
const charOf = id => show && show.chars.find(c => c.player.id === id);
const hostOwned = c => c.player.bot || c.player.id === krHost;
function packChar(c) { return [r2(c.pos.x), r2(c.pos.y), r2(c.pos.z), r2(c.yaw), r2(c.vel.x), r2(c.vel.y), r2(c.vel.z), charFlags(c)]; }
function setNet(c, a) {
  if (!c.net) return;
  c.net.p.set(a[0], a[1], a[2]); c.net.yaw = a[3]; c.net.v.set(a[4], a[5], a[6]);
  c.net.at = c.net.seen = performance.now();
  const f = a[7];
  c.diving = f & 8 ? 0.05 : 0; c.tumble = f & 16 ? 0.05 : 0; c.ground = !!(f & 32);
}
function netEvents(c, e, onlyRules) {
  if (!e) return;
  for (const ev of String(e).split(',')) { if (onlyRules && !RULE_EV.has(ev)) continue; if (ev === 'punch') c.k.punch(); if (ev === 'jump') c.k.kick(0.55); c.events.push(ev); }
}
function applyFlags(c, f, score) {
  if (f & 1 && !c.out) { c.out = true; c.outT = 0; c.done = !!(f & 4); show.emit(c.done ? 'qualified' : 'out', c); }
  c.done = !!(f & 4);
  const hid = !!(f & 2);
  if (hid !== !!c.hidden) { c.hidden = hid; c.k.root.visible = !hid; c.k.shadow.visible = !hid; }
  c.score = score;
}
let lastSend = 0, lastStale = 0;
const net = {
  tick() {
    if (!show || !show.round || !raum.kit) return;
    const now = performance.now();
    if (now - lastSend < 50) return;
    lastSend = now;
    // Host: Mitspieler, von denen nichts mehr kommt (Verbindung weg, alter Gastgeber): nach 6 s raus
    if (role === 'host' && now - lastStale > 1000 && show.round.started && !show.round.over) {
      lastStale = now;
      for (const c of show.chars) if (c.remote && !c.out && c.net && now - c.net.seen > 6000) show.eliminate(c);
    }
    if (!online()) { for (const c of show.chars) c.netEv = null; return; }
    if (role === 'host') {
      const cs = show.chars.map(c => { const a = packChar(c); a.push(c.score || 0, c.netEv ? c.netEv.join(',') : 0); c.netEv = null; return a; });
      raum.kit.send({ t: 'kr.s', ri: show.roundIdx, ff: fast ? 1 : 0, rt: r2(show.round.t), lt: r2(show.level.time), c: cs, lv: show.level.netGet ? show.level.netGet() : null });
    } else if (role === 'guest') {
      const c = myChar(); if (!c) return;
      const gb = c.ground && c.groundBody ? show.world.bodies.indexOf(c.groundBody) : -1;
      raum.kit.send({ t: 'kr.m', ri: show.roundIdx, p: packChar(c), gb, e: c.netEv ? c.netEv.join(',') : 0 });
      c.netEv = null;
    }
  },
  hit(to, imp, strong, stun) {
    if (online()) raum.kit.send({ t: 'kr.h', ri: show.roundIdx, to, i: [r2(imp.x), r2(imp.y), r2(imp.z)], s: strong ? 1 : 0, st: stun || 0 });
  },
  throwAt(from, target, k) {
    if (online()) raum.kit.send({ t: 'kr.v', ri: show.roundIdx, to: target.player.id, f: [r2(from.x), r2(from.y), r2(from.z)], k });
  },
  onOp(op, from) {
    if (!op || typeof op.t !== 'string') return;
    if (op.t === 'kr.look') { if (op.look && typeof op.look === 'object') looks[from] = op.look; return; }
    if (op.t === 'kr.rdy') { if (op.s === curStart) rdy[from] = op.ri; return; }
    if (op.t === 'kr.wait') { if (role === 'guest' && phase === 'intro' && op.ri === (show && show.roundIdx) && Array.isArray(op.w)) showWaiting(op.w.filter(n => n !== me.name)); return; }
    if (!show || !show.round || op.ri !== show.roundIdx) return;
    if (op.t === 'kr.s') {
      if (role !== 'guest' || from !== krHost) return;
      const R = show.round, L = show.level;
      // Uhr an den Host angleichen (sanft, große Sprünge sofort)
      const dl = op.lt + 0.05 - L.time; L.time += Math.abs(dl) > 0.4 ? dl : dl * 0.15;
      if (R.started) { const dr = op.rt + 0.05 - R.t; R.t += Math.abs(dr) > 0.4 ? dr : dr * 0.15; }
      (op.c || []).forEach((a, i) => {
        const c = show.chars[i]; if (!c) return;
        applyFlags(c, a[7], a[8]);
        if (c.remote && hostOwned(c)) { setNet(c, a); netEvents(c, a[9]); } else netEvents(c, a[9], true);
      });
      if (L.netSet && op.lv) L.netSet(op.lv);
      fast = !!op.ff;
    } else if (op.t === 'kr.m') {
      const c = charOf(from); if (!c || !c.remote || !Array.isArray(op.p)) return;
      setNet(c, op.p); netEvents(c, op.e);
      if (role === 'host') {
        c.groundBody = op.gb >= 0 ? show.world.bodies[op.gb] || null : null;
        const R = show.round;
        if (R.started && !R.over && !c.out && R.type !== 'race' && ((op.p[7] & 64) || op.p[1] < (show.world.killY ?? -20))) show.eliminate(c);
      }
    } else if (op.t === 'kr.h') {
      const c = charOf(op.to);
      if (c && !c.remote && Array.isArray(op.i)) c.hit(new THREE.Vector3(op.i[0], op.i[1], op.i[2]), !!op.s, Math.min(1, +op.st || 0));
    } else if (op.t === 'kr.fast') {
      if (role === 'host' && canFast()) fast = !!op.on;
    } else if (op.t === 'kr.v') {
      const c = charOf(op.to);
      if (c && show.veggies && Array.isArray(op.f)) show.veggies.throw(new THREE.Vector3(op.f[0], op.f[1], op.f[2]), c, op.k || 1);
    }
  }
};
// Host: Countdown erst, wenn jeder Mensch mit Figur „Bereit!“ gedrückt hat (Gäste melden kr.rdy,
// erst nach dem Drücken — dann steht auch ihre Strecke). Liefert die Namen der Fehlenden.
let curStart = 0, rdy = {}, rdySendT = 0, waitNames = null;
function missingReady() {
  if (!show) return [];
  const here = online() ? new Set(raum.kit.players().map(p => p.id)) : null;
  return show.chars.filter(c => !c.player.bot && !c.out && (c.player === me
    ? !meReady && iPlay()
    : c.remote && here && here.has(c.player.id) && rdy[c.player.id] !== show.roundIdx)).map(c => c.player.name);
}
function showWaiting(names) {
  const key = names.join(', ');
  if (key === waitNames) return;
  waitNames = key;
  hud.cardStatus(key ? tr('kr.waitFor', { names: key }, 'Warte auf: ' + key)
    : !meReady && iPlay() && online() ? tr('kr.waitYou', {}, 'Alle warten auf dich!') : meReady ? tr('kr.youReady', {}, 'Du bist bereit!') : '');
}
// Host: Phasenwechsel an alle (landet in st.kr)
function announce(step) {
  if (role !== 'host' || !raum.kit || !show) return;
  const st = raum.kit.state;
  const kr = Object.assign({}, st.kr, { ri: show.roundIdx, step, n: ((st.kr && st.kr.n) || 0) + 1, alive: show.players.filter(p => p.alive).map(p => p.id) });
  delete kr.res; delete kr.rank;
  kr.pts = Object.fromEntries(show.players.map(p => [p.id, p.points || 0]));
  if (step === 'results' && show.round) {
    const R = show.round;
    kr.res = { q: R.qualified.map(p => p.id), o: R.out.map(p => p.id), rk: (R.ranks || []).map(r => [r.p.id, r.place, r.pts]), sc: show.chars.map(c => c.score || 0) };
  }
  if (step === 'winner') kr.rank = (showRanking || []).map(p => p.id);
  krSeen = kr.n;
  raum.kit.setState(Object.assign({}, st, { kr }));
}
// Gast: Stand des Hosts nachspielen
function applyKr(kr) {
  if (!show || krSeen === kr.n) return;
  krSeen = kr.n; krHost = kr.host;
  const byId = id => show.players.find(p => p.id === id);
  if (kr.pts) for (const p of show.players) p.points = kr.pts[p.id] || 0;
  if (kr.step === 'winner') { if (phase !== 'winner') winnerPhase(kr.rank || []); return; }
  if (kr.ri < 0) return;
  if (kr.ri !== show.roundIdx || !show.round) { show.buildRound(kr.ri, kr.alive); introRound(); }
  if (kr.step === 'countdown' || kr.step === 'run') {
    if (phase === 'intro') beginCountdown();
    if (kr.step === 'run' && phase === 'countdown') runPhase();
  } else if (kr.step === 'over') {
    if (!show.round.started) show.start();
    if (phase !== 'over') { show.round.over = true; overPhase(); }
  } else if (kr.step === 'results' && kr.res) {
    const R = show.round, res = kr.res;
    R.over = true;
    R.qualified = res.q.map(byId).filter(Boolean); R.out = res.o.map(byId).filter(Boolean);
    R.ranks = res.rk.map(([id, place, pts]) => ({ p: byId(id), place, pts })).filter(r => r.p);
    (res.sc || []).forEach((v, i) => { if (show.chars[i]) show.chars[i].score = v; });
    if (!show.points) for (const p of R.out) p.alive = false;
    if (phase !== 'results') resultsPhase();
  }
}
// Gastgeber weg → dieses Gerät übernimmt: Bots rechnen, Ablauf weiterführen
function takeOver() {
  if (!show || role !== 'guest') return;
  role = 'host'; show.role = 'host'; krHost = raum.kit.me.id;
  if (show.level) show.level.guest = false;
  for (const c of show.chars) if (c.player.bot) { c.remote = false; c.netStep = null; c.onRemoteHit = null; if (c.player.ai) resetAI(c.player.ai); }
  const st = raum.kit.state;
  if (st && st.kr) raum.kit.setState(Object.assign({}, st, { kr: Object.assign({}, st.kr, { host: krHost }) }));
  phaseT = Math.min(phaseT, phase === 'results' ? 3 : 1.5);
  if (phase === 'winner') phaseT = Math.min(phaseT, 3);
  const step = { intro: 'intro', countdown: 'countdown', run: 'run', over: 'over', results: 'results', winner: 'winner' }[phase];
  if (step) announce(step);
}
let lookSent = 0;
function sendLook() {
  const kit = raum && raum.kit;
  if (!kit || kit.host || Date.now() - lookSent < 1500) return;
  lookSent = Date.now();
  kit.send({ t: 'kr.look', look });
}

// ---- Zuschauer ----------------------------------------------------------------
function spectateNext(dir = 1) {
  if (!show) return;
  let list = show.chars.filter(c => !c.hidden && !c.out);
  if (!list.length) list = show.chars.filter(c => !c.hidden);
  if (!list.length) return;
  specIdx = (specIdx + dir + list.length) % list.length;
  specChar = list[specIdx];
  rig.target = specChar.pos; rig.snap = false;
}
$('krSpec').addEventListener('click', e => {
  const b = e.target.closest('[data-spec]'); if (!b) return;
  if (b.dataset.spec === 'next') spectateNext(1);
  if (b.dataset.spec === 'prev') spectateNext(-1);
  if (b.dataset.spec === 'fast') toggleFast();
});

// ---- Spielschleife -------------------------------------------------------------
const FIXED = 1 / 120, THINK = 1 / 60;
let thinkAcc = 0;
let acc = 0, last = performance.now();
const edges = { jump: false, dive: false, bump: false, punch: false };
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _tmp = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  hud.fps(dt);
  music.setMusic(phase === 'menu' || phase === 'winner' ? 'knubbel-bummel' : 'knubbel-rush');
  if (phase === 'menu' || phase === 'winner') {
    stage.update(dt);
    if (phase === 'winner') { phaseT -= dt; if (phaseT <= 0 && phaseT > -dt * 1.5) endToLobby(); }
    engine.render();
    return;
  }
  if (!show) return;
  const menuOpen = !!(window.BFMenu && window.BFMenu.offen && window.BFMenu.offen());
  // Allein: Menü hält das Spiel an. Online läuft die Show für die anderen weiter.
  const paused = menuOpen && solo();
  input.setEnabled(!menuOpen);
  if (paused) { input.setLockable(false); engine.render(); return; }

  input.poll();
  const l = input.consumeLook();
  rig.look(l.dx, l.dy);
  rig.forward(_fwd); _right.set(-_fwd.z, 0, _fwd.x);
  const m = input.state.move;
  const cmd = {
    x: _fwd.x * m.y + _right.x * m.x, z: _fwd.z * m.y + _right.z * m.x,
    jump: input.state.jump || edges.jump, jumpHeld: input.state.jumpHeld, dive: input.state.dive || edges.dive,
    bump: input.state.bump || edges.bump, punch: input.state.punch || edges.punch
  };
  const R = show.round, mine = myChar();
  const playing = !!(mine && !mine.out);
  const spectating = !playing && (phase === 'run' || phase === 'over');
  spectating_ = spectating;
  // Zuschauer: Zeiger frei lassen, damit ◀ ▶ / ⏩ klickbar sind (Kamera per Ziehen, Klick wirft)
  input.setLockable((phase === 'countdown' || phase === 'run' || phase === 'over') && !spectating);

  // Phasen
  if (phase === 'intro') {
    phaseT -= dt; intro.t += dt;
    const L = show.level, k = Math.min(1, intro.t / (INTRO_T - 0.3));
    const cam = engine.camera;
    if (intro.race) {
      const z = -intro.len * (1 - k) + 6 * k;
      cam.position.set(Math.sin(intro.t * 0.5) * 8, 9 - k * 3, z + 12); cam.lookAt(0, 1, z - 6);
    } else {
      const a = intro.t * 0.45, r = 26 - k * 8;
      cam.position.set(Math.cos(a) * r, 13 - k * 4, Math.sin(a) * r); cam.lookAt(L.center);
    }
    // Leertaste erst nach 2 s (sonst zählt ein noch gedrückter Sprung schon als „Bereit“)
    if (input.state.jump && intro.t > 2) pressReady();
    if (role === 'guest') {
      // dem Host melden: bereit (wiederholt, falls etwas verloren geht oder der Host wechselt)
      rdySendT -= dt;
      if (meReady && rdySendT <= 0) { rdySendT = 1; raum.kit && raum.kit.send({ t: 'kr.rdy', s: curStart, ri: show.roundIdx }); }
    } else {
      const miss = missingReady();
      showWaiting(miss.filter(n => n !== me.name));
      if (online()) { rdySendT -= dt; if (rdySendT <= 0) { rdySendT = 1; raum.kit.send({ t: 'kr.wait', ri: show.roundIdx, w: miss }); } }
      const anyHuman = iPlay() || show.chars.some(c => c.remote && !c.player.bot && !c.out);
      const go = miss.length ? online() && intro.t > INTRO_MAX : intro.t > (anyHuman ? 1 : 5);
      if (go) { beginCountdown(); announce('countdown'); }
    }
  } else if (phase === 'countdown') {
    phaseT -= dt;
    const n = Math.ceil(phaseT);
    if (n !== lastBeep && n >= 1 && n <= 3) { lastBeep = n; sfx.play('beep'); hud.center(String(n), 'count'); }
    if (phaseT <= 0 && role !== 'guest') { runPhase(); announce('run'); }
  } else if (phase === 'over') {
    phaseT -= dt;
    if (phaseT <= 0 && role !== 'guest') resultsPhase();
  } else if (phase === 'results') {
    phaseT -= dt;
    if (input.state.jump && phaseT < 4.5 && role !== 'guest') phaseT = 0;
    if (phaseT <= 0 && role !== 'guest') { hud.card(null); nextRound(); }
  }
  if (phase === 'results' || phase === 'winner') { engine.render(); return; }

  // Zuschauen: Leertaste/Tippen wechselt, F spult vor
  input.state.tapThrows = spectating;
  if (window.BFGamepad && BFGamepad.verbunden()) {
    if (padHint < 1 && phase === 'countdown' && playing) { padHint = 1; hud.toast(tr('kr.pad', {}, '🎮 A Springen · B Hechten · X Schlagen · Y Rempeln · Start Pause'), '', 5000); }
    else if (padHint < 2 && spectating && phase === 'run') { padHint = 2; hud.toast(tr('kr.padSpec', {}, '🎮 LB/RB wechseln · X Gemüse werfen · Y vorspulen'), '', 5000); }
  }
  if (spectating) {
    if (!specChar || specChar.hidden || (specChar.out && show.activeChars().length)) spectateNext(1);
    if (input.state.jump) spectateNext(1);
    if (input.state.dive) toggleFast();
    if (specChar) rig.target = specChar.pos;
    // Klick/Tippen: faules Gemüse auf den, dem ich zuschaue
    throwCd -= dt;
    if (input.state.punch && specChar && !specChar.out && throwCd <= 0 && phase === 'run') {
      throwCd = 0.55;
      const cam = engine.camera;
      const from = cam.position.clone().add(new THREE.Vector3(0, -0.6, 0)).addScaledVector(cam.getWorldDirection(_tmp), 1.2);
      show.veggies.throw(from, specChar, 1);
      net.throwAt(from, specChar, 1);
    }
  } else if (mine) rig.target = mine.pos;
  hud.spectate(spectating && phase === 'run', specChar ? specChar.name : '', fast, canFast());
  hud.touch(playing && (phase === 'run' || phase === 'countdown'));

  // Physik in festen Schritten (Flanken nur im ersten Teilschritt)
  if (fast && !canFast()) fast = false;
  const scale = spectating && fast ? 3 : 1;
  acc += dt * scale;
  let first = true, steps = 0;
  while (acc >= FIXED && steps < 40) {
    acc -= FIXED; steps++;
    // Bots/Regeln im festen Spieltakt (unabhängig von Bildrate und Schnellvorlauf)
    thinkAcc += FIXED;
    if (thinkAcc >= THINK) { thinkAcc -= THINK; if (phase !== 'intro') show.frame(THINK); }
    show.step(FIXED, playing ? cmd : { x: 0, z: 0 });
    if (first) { cmd.jump = cmd.dive = cmd.bump = cmd.punch = false; first = false; }
  }
  // Bild ohne Physikschritt (hohe Bildrate): Tastendruck/Klick fürs nächste Bild aufheben
  edges.jump = cmd.jump; edges.dive = cmd.dive; edges.bump = cmd.bump; edges.punch = cmd.punch;
  if (steps >= 40) acc = 0;
  const ear = (specChar && spectating ? specChar.pos : mine ? mine.pos : show.level.center) || _tmp;
  for (const c of show.chars) {
    if (c.hidden) continue;
    c.sync(dt, show.world);
    for (const ev of c.events) { sfx.play(ev, c.pos.distanceTo(ear)); fxEvent(ev, c, c.pos.distanceTo(ear)); // Regel-Ereignisse (Obst, Pudding …) entstehen nur beim Host: der Gast schickt sie NICHT zurück,
      // sonst laufen sie endlos hin und her (+3-Effekt in Dauerschleife)
      if (NET_EV.has(ev) && (c.remote ? role === 'host' && RULE_EV.has(ev) : !(role === 'guest' && RULE_EV.has(ev)))) (c.netEv || (c.netEv = [])).push(ev); }
    c.events.length = 0;
  }
  net.tick();
  fx.update(dt);

  if (show.veggies) {
    for (const ev of show.veggies.events) sfx.play(ev.type, ev.pos.distanceTo(ear));
    show.veggies.events.length = 0;
  }
  // HUD
  if (R) {
    const active = show.activeChars().length;
    if (R.type === 'race') hud.status(`<span class="kr-k">${show.points ? tr('kr.inGoal', {}, 'Im Ziel') : tr('kr.qualifiedShort', {}, 'Qualifiziert')}</span> <b>${R.qualified.length}/${R.keep}</b>`, R.qualified.length >= R.keep - 2 ? 'hot' : '');
    else if (R.type === 'score') {
      const ranked = show.chars.slice().sort((a, b) => b.score - a.score);
      const who = mine || specChar, pl = who ? ranked.indexOf(who) + 1 : 0;
      hud.status(`🍎 <b>${who ? who.score : 0}</b> <span class="kr-k">${tr('kr.place', {}, 'Platz')}</span> <b>${pl}</b><span class="kr-k">/${ranked.length} → ${R.keep}</span>`, pl > R.keep ? 'hot' : '');
    }
    else hud.status(`<span class="kr-k">${tr('kr.alive', {}, 'Noch dabei')}</span> <b>${active}</b>${R.final ? '' : ` <span class="kr-k">→ ${R.keep}</span>`}`, active <= R.keep + 2 ? 'hot' : '');
    if (show.level.pudding && R.started) hud.timer(show.level.pudding.fuse, true);
    else if (R.timeLimit && R.type !== 'race') hud.timer(R.timeLimit - R.t, true); else hud.timer(R.t);
    if (show.level.pudding && mine && R.started) document.body.classList.toggle('kr-hot', show.level.pudding.holders.has(mine));
  }
  hud.bump(mine ? mine.bumpCd / 2 : 0);

  if (phase !== 'intro') rig.update(dt);
  const sunAt = (rig.target || show.level.center);
  engine.followSun(sunAt);
  engine.render();
}
requestAnimationFrame(frame);

// Touch-Geräte: Knöpfe gleich zeigen
// Touch-Geräte (Handy/Tablet): Controller gleich zeigen — nicht bei Maus-Geräten mit Touchscreen
if (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches)) document.body.classList.add('kr-touch-ready');
document.querySelector('.kr-pause').addEventListener('click', () => { if (phase !== 'menu') raum.spielmenue(); });
// Esc bei gefangener Maus löst nur den Zeiger (Browser); erst ein weiteres Esc bei freier Maus öffnet das Menü.
// Manche Browser schicken das Lösen-Esc trotzdem als keydown (vor oder kurz nach pointerlockchange) → wegfiltern.
let unlockAt = -1e9;
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) unlockAt = performance.now(); });
addEventListener('keydown', e => {
  if (phase === 'menu' || (window.BFMenu && BFMenu.offen && BFMenu.offen())) return;
  if (e.code === 'Escape' && (document.pointerLockElement || e.repeat || performance.now() - unlockAt < 400)) return;
  // Pause: Esc (bei freier Maus) oder P öffnet das Spielmenü
  if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); raum.spielmenue(); }
  if (e.code === 'KeyF' && spectating_) toggleFast();
  if (spectating_ && !e.repeat && (e.code === 'KeyA' || e.code === 'ArrowLeft')) spectateNext(-1);
  if (spectating_ && !e.repeat && (e.code === 'KeyD' || e.code === 'ArrowRight')) spectateNext(1);
  if (e.code === 'Enter' && phase === 'intro') pressReady();
  else if (e.code === 'Enter' && phase === 'results' && role !== 'guest') phaseT = 0;
});
// Controller (assets/menu/gamepad.js): Menüs per Steuerkreuz/Stick + A/B, Start = Pause.
// Im Spiel liest input.js das Pad selbst (Laufen, Kamera, A/B/X/Y); hier nur Zusatzknöpfe.
let padHint = 0;   // 1 = Spielhinweis gezeigt, 2 = auch Zuschauerhinweis
// Controller-Anzeige im Menü: zeigt dauerhaft, ob ein Pad da ist (Browser melden es erst nach einem Knopfdruck)
{
  const el = document.getElementById('krPad');
  let last = '';
  const touch = matchMedia('(pointer: coarse)').matches;
  setInterval(() => {
    if (!el) return;
    const inMenu = !document.body.classList.contains('kr-ingame');
    const P = window.BFGamepad && BFGamepad.lesen ? BFGamepad.lesen() : null;
    const name = P && P.da ? (String(P.id).replace(/\s*\(.*$/, '').trim().slice(0, 32) || 'Controller') : '';
    const key = (inMenu ? 1 : 0) + '|' + name;
    if (key === last) return; last = key;
    if (!inMenu || (!name && touch)) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.toggle('ok', !!name);
    el.textContent = name ? tr('kr.padReady', { name }, '🎮 {name} bereit – A wählen · B zurück')
                          : tr('kr.padNone', {}, '🎮 Controller? Einmal einen Knopf drücken');
  }, 400);
}
// Pad erkannt → kurz anzeigen, damit man sieht, dass der Browser ihn hat (Browser melden ihn erst nach einem Knopfdruck)
document.addEventListener('bf-gamepad-da', e => {
  const id = String((e.detail && e.detail.id) || '').replace(/\s*\(.*$/, '').slice(0, 40) || 'Controller';
  hud.toast(tr('kr.padFound', { name: id }, '🎮 Controller erkannt: {name}'), '', 3500);
});
// Fehlt die Bibliothek (live erst nach Site-Deploy), die Ersatzkopie im Spiel laden
if (!window.BFGamepad) { try { await import('./lib/gamepad.js?v=202611302354'); } catch (e) { console.warn('gamepad.js', e); } }
if (window.BFGamepad) {
  BFGamepad.init({
    menuAktiv: () => phase === 'menu' || !!(window.BFMenu && BFMenu.offen && BFMenu.offen()),
    start: () => { if (phase === 'menu') return false; raum.spielmenue(); return true; },
    knopf: n => {
      sfx.unlock();
      if (spectating_ && (n === 'lb' || n === 'links')) spectateNext(-1);
      if (spectating_ && (n === 'rb' || n === 'rechts')) spectateNext(1);
      if (spectating_ && n === 'y') toggleFast();
    }
  });
}
// Ton braucht eine erste Berührung
addEventListener('pointerdown', () => { sfx.unlock(); music.unlock(); }, { capture: true });
addEventListener('keydown', () => { sfx.unlock(); music.unlock(); }, { capture: true });

// ---- Einstellungen (Spielmenü) ------------------------------------------------
function openSettings() {
  const box = document.createElement('div');
  box.className = 'kr-settings';
  box.innerHTML = `
    <label><span>${tr('kr.set.volume', {}, 'Lautstärke')}</span><input type="range" min="0" max="1" step="0.05" value="${settings.volume}" data-k="volume"></label>
    <label><span>${tr('kr.set.music', {}, 'Musik')}</span><input type="range" min="0" max="1" step="0.05" value="${settings.music}" data-k="music"></label>
    <label><span>${tr('kr.set.sens', {}, 'Mausempfindlichkeit')}</span><input type="range" min="0.3" max="2.5" step="0.1" value="${settings.sens}" data-k="sens"></label>
    <label><span>${tr('kr.set.quality', {}, 'Grafikqualität')}</span><select data-k="quality">
      ${['niedrig', 'mittel', 'hoch'].map(q => `<option value="${q}"${q === settings.quality ? ' selected' : ''}>${tr('kr.q.' + q, {}, q)}</option>`).join('')}
    </select></label>`;
  box.addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    settings[k] = k === 'quality' ? e.target.value : Number(e.target.value);
    if (k === 'volume') { sfx.setVolume(settings.volume); sfx.play('jump'); }
    if (k === 'music') music.setVolume(settings.music);
    if (k === 'sens') input.state.sens = settings.sens;
    if (k === 'quality') engine.setQuality(settings.quality);
    store.set('settings', settings);
  });
  window.BFMenu.dialog({ titel: tr('kr.settings', {}, 'Einstellungen'), inhalt: box, knoepfe: [{ text: tr('menu.close', {}, 'Schließen'), primaer: true, onClick: () => {} }] });
}

// ---- Menüs / Raum (gemeinsame Bibliothek) ------------------------------------
function regeln() {
  return '<h2>' + tr('menu.howto', {}, 'Anleitung') + '</h2>' + tr('kr.rules', {}, '');
}
const raum = window.BFRaum.start({
  spiel: GAME,
  element: $('menu'),
  menu: {
    rahmen: 'szene',
    titel: { key: 'kr.title', fallback: 'Knubbel Rush' },
    untertitel: { key: 'kr.subtitle', fallback: 'Party-Hindernislauf in der Riesen-Spielzeugwelt' },
    logo: './button.svg',
    akzent: '#ff7ab6',
    bots: { min: 3, max: 19, wert: 19, kompakt: true },
    felder: [
      { id: 'wertung', typ: 'auswahl', label: { key: 'kr.set.scoring', fallback: 'Wertung' }, wert: 'ko',
        optionen: [{ wert: 'ko', text: { key: 'kr.set.scoringKo', fallback: 'Ausscheiden' } },
          { wert: 'punkte', text: { key: 'kr.set.scoringPts', fallback: 'Punkte je Platz' } }] },
      { id: 'runden', typ: 'auswahl', label: { key: 'kr.set.rounds', fallback: 'Minispiele je Show' }, wert: '3',
        optionen: ['2', '3', '4', '5', '6', '7', '8', '10'].map(n => ({ wert: n, text: n })) },
      { id: 'finale', typ: 'auswahl', label: { key: 'kr.set.final', fallback: 'Finale' }, wert: 'zufall',
        optionen: [{ wert: 'zufall', text: { key: 'kr.set.finalRandom', fallback: 'Zufall' } },
          { wert: 'rennen', text: { key: 'kr.set.finalRace', fallback: 'Langes Rennen' } },
          { wert: 'lms', text: { key: 'kr.set.finalLms', fallback: 'Last Man Standing' } }] },
      { id: 'botstaerke', typ: 'auswahl', label: { key: 'kr.set.botLevel', fallback: 'Bot-Stärke' }, wert: 'gemischt',
        optionen: [{ wert: 'leicht', text: { key: 'kr.set.botEasy', fallback: 'Leicht' } },
          { wert: 'gemischt', text: { key: 'kr.set.botMixed', fallback: 'Gemischt' } },
          { wert: 'schwer', text: { key: 'kr.set.botHard', fallback: 'Schwer' } }] }
    ],
    bereit: false
  },
  regeln,
  spielmenue: [{ icon: '⛶', text: { key: 'game.fullscreen', fallback: 'Vollbild' }, onClick: () => window.BFVollbild && window.BFVollbild.umschalten() },
    { icon: '⚙', text: { key: 'kr.settings', fallback: 'Einstellungen' }, onClick: openSettings }],
  onStart: (lobby, kit) => kit.setState({ phase: 'spiel', start: Date.now(), bots: lobby.bots, botNamen: lobby.botNamen || [], felder: lobby.felder || {} }),
  onOp: (op, from) => net.onOp(op, from),
  onState: st => render(st),
  onPlayers: () => sendLook(),
  // Raum verlassen (auch mitten in der Siegerehrung): Spiel hier ganz abbauen, sonst bleibt sie stehen
  onVerlassen: () => { shownStart = 0; stopShow(); document.body.classList.remove('kr-ingame'); },
  onHost: () => { if (raum.kit && raum.kit.host && show && role === 'guest') takeOver(); }
});

let shownStart = 0;
function render(st) {
  const inGame = !!st && st.phase === 'spiel';
  if (!inGame) {
    if (phase !== 'menu' || show) { shownStart = 0; stopShow(); }
    document.body.classList.remove('kr-ingame');
    if (st && st.phase === 'lobby') sendLook();
    return;
  }
  document.body.classList.add('kr-ingame');
  const kit = raum.kit;
  if (kit.host && (!st.kr || st.kr.start !== st.start)) {
    // Host: Show einmal je Start einrichten und allen mitteilen
    if (shownStart === st.start) return;
    shownStart = st.start;
    const kr = hostSetup(st);
    krHost = kr.host;
    startShow(st, kr);
    kit.setState(Object.assign({}, st, { kr }));
    nextRound();
    return;
  }
  const kr = st.kr;
  if (!kr || kr.start !== st.start) { if (phase === 'menu') hud.card({ icon: '⏳', title: tr('kr.waitHost', {}, 'Warte auf den Gastgeber …') }); return; }
  // Neue Show — oder ich hänge noch in der Siegerehrung, der Host ist aber schon weiter: neu aufbauen
  if (shownStart !== st.start || (phase === 'winner' && kr.step !== 'winner')) { shownStart = st.start; krHost = kr.host; startShow(st, kr, true); }
  if (role === 'guest') {
    try { applyKr(kr); }
    catch (e) {
      // sichtbar machen statt still blau zu bleiben (Fehler bitte melden)
      console.error(e);
      hud.card({ icon: '⚠️', title: tr('kr.netError', {}, 'Verbindungsfehler'), text: String(e && e.message || e).slice(0, 160) });
    }
    // Ich bin (wieder) Gastgeber, die Show lief aber ohne mich weiter bzw. stand still (Handy hat die Seite
    // neu geladen, App-Wechsel …) → Stand übernehmen und weiterführen, sonst bleibt alles stehen
    if (kit.host && show) takeOver();
  }
}

// Testzugriff
window.__kr = { input, get role() { return role; }, get spectating() { return spectating_; }, get show() { return show; }, get me() { return myChar(); }, get phase() { return phase; }, rig, engine, skip() { phaseT = 0; }, set fast(v) { fast = v; }, set plan(v) { testPlan = v; } };
