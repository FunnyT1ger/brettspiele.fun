/* LevelUp — 3D table scene (Three.js).
   Pure presentation layer: game.js feeds it a plain data snapshot via
   LevelUp3D.sync(payload) on every render(); this file never mutates game
   state and has no network/game-rule knowledge. Table, cards and the
   fallback meeple avatar are built procedurally from Three.js primitives
   plus canvas-drawn textures; player characters (chair + sit/stand pose
   included) are external GLB models, see CHAR_MODEL_FILES below.

   SEIT 2026-10-14: Raum, Licht, Tisch, Meeples/Stühle (+ Ersatzfigur) und
   Namensschilder kommen aus der gemeinsamen Vorlage ../../assets/tisch3d/
   (window.BFTisch3D, siehe LIESMICH.md dort) — Änderungen am Look dort, dann
   gelten sie für alle Kartentisch-Spiele. three.js ist r164 (gemeinsam, über
   assets/tisch3d/three-global.js). Hinweise unten auf CHAR_MODEL_FILES,
   SEAT_MODEL_FILES, eigene models/-Kopien oder „keine gemeinsamen Imports"
   sind damit überholt.

   Scale convention: 1 unit ≈ 1 meter (seated avatar ~1.5m tall, table ~3.1m
   across), so the table reads as a real card table with people sitting
   around it rather than a tiny figure at a giant slab.

   ============================================================================
   REUSE MAP — for another game's session reading this file (e.g. to build the
   same table+HUD look). Every other game on this site is a separate sandbox
   (own directory, no shared imports possible — see this game's CLAUDE.md), so
   "reuse" here always means: read this file, then copy/adapt the relevant
   piece into your own game's render file. Nothing below is LevelUp-specific
   by accident; the split is deliberate. Each generic piece is additionally
   tagged "[REUSABLE]" at its definition below, so grep -n "\[REUSABLE\]" in
   this file gives you the same list with line numbers.

   Generic table/camera engine — copy near-verbatim into any seated-players-
   around-a-table game (card or board):
   - Orbit camera (ORBIT_* consts, updateOrbitCamera, attachOrbitPointerEvents):
     drag-to-look-around + wheel-zoom, capped so it can't flip upside down,
     clip through the table, or spin a full 360° away from your own seat.
     Knows nothing about cards — works for any tabletop scene.
   - Camera-anchored HUD trick (scene.add(camera) + camera.add(hudGroup)):
     the standard way to dock any UI group (hand fan, a preview panel, a
     scoreboard) to a fixed spot on screen regardless of camera orbit.
   - Camera-space conversion math (HAND_TILT_COS/SIN, FAN_ROLL_AXIS): the fix
     for "I put a HUD group at a steep tilt, and now positions/rotations I set
     on its children don't move/rotate the way I expect on screen." Needed
     for ANY tilted camera-child group, not just a card fan — e.g. a tilted
     dice tray or tile rack would hit the exact same distortion.
   - Hover-vs-hitbox separation (buildHandFan's hitMesh, pickHandCard): never
     raycast against a mesh that hover itself animates — always keep a second,
     static, invisible hitbox at the resting pose. Applies to any hoverable/
     draggable object in any 3D scene, not just cards.
   - Painter's-algorithm overlap via renderOrder + depthTest:false (see
     buildHandFan/tickHandFan comments): needed whenever a fanned/stacked
     visual's *rendered* depth is deliberately distorted (a bow, an arc) so
     real z-depth is no longer a valid overlap order.
   - Seat ring layout + avatar rig (seatAngle, ensureSeats, buildAvatar): a
     generic "seat N players evenly around an ellipse, build a simple fallback
     meeple, keep an idle wobble that doesn't fight lookAt()" kit — reusable
     for literally any multiplayer tabletop game here.
   - lookAt() + idle-animation composition fix (see ensureSeats/tick comments
     on baseQuat + wobbleQuat multiplication): applies to any object that both
     faces a target via lookAt() and has its own idle motion on top.
   - clearGroup (→ BFKarten K.leeren, assets/tisch3d/karten.js): recursive Three.js scene cleanup for
     rebuild-every-sync() rendering — generic hygiene, not card-specific.
   - Flight animation (spawnFlight → assets/tisch3d/karten-anim.js): a generic "animate
     a transient object flying from world point A to world point B with an
     arc, then dispose it" helper — usable for cards, dice, tokens, anything.
   - Canvas-texture helpers (now K.textur / K.rundRechteck in assets/tisch3d/karten.js): generic
     draw-a-rounded-rect-to-a-CanvasTexture infra, useful for any procedural
     card/tile/token face, not just this game's number cards.
   - makeNameSprite: generic "name badge floating above a seat/avatar" sprite.

   LevelUp-specific (rules-aware) layer — do NOT copy as-is, reimplement per
   game's own rules instead:
   - getCardFrontTexture/getBackTexture/CARD_COLOR_*: this game's card faces.
   - buildPiles/buildMelds/buildPendingSkips/buildLayZones: draw-pile/discard/
     "Phase" (level group)/skip-card layout, specific to Phase-10-style rules.
   - sync()'s payload shape: LevelUp's own snapshot fields (table, myHand,
     uiMode, ...) — another game will have a different shape entirely.
   ============================================================================ */
(function () {
  'use strict';
  if (typeof THREE === 'undefined' || !window.BFTisch3D) { window.LevelUp3D = { mount(){}, sync(){}, onMeldLupe(){}, pickSeat(){ return null; }, setHoveredSeat(){}, pickHandCard(){ return null; }, pickPile(){ return null; }, pileScreen(){ return null; }, pickLayZone(){ return null; }, pickLayZoneCard(){ return null; }, pickMeld(){ return null; }, setHoveredLayZone(){}, setDragTargets(){}, setHandDragging(){}, isOverHandBand(){ return false; }, loadCharacterThumbnails(){ return Promise.resolve({}); }, mountCharPreview(){}, setCharPreview(){ return Promise.resolve(); } }; return; }
  // Gemeinsame Vorlage (../../assets/tisch3d/): Raum, Licht, Tisch, Meeples/Stühle, Namensschilder.
  const T = window.BFTisch3D.create(THREE);

  const SEAT_COLORS = ['#5ec8a6', '#e0483a', '#2f6fd6', '#e0ac2b', '#8b5cf6', '#ff8fb3'];

  // Figuren + Stühle kommen aus der Vorlage (Modelle aus der Sammlung
  // /modelle/). Stehende, normierte Figur = Auswahlraster/Vorschau.
  function instantiateCharacter(id) { return T.stehend(id); }

  // Small standalone lighting/camera rig shared by the char-select grid
  // thumbnails and the big preview canvas — both just need "one normalized
  // meeple, nicely lit, framed the same way", independent of the main table
  // scene/renderer/camera.
  function ensurePreviewRig(canvasEl, w, h) {
    const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const scene = new THREE.Scene();
    T.vorschauLicht(scene);
    const camera = new THREE.PerspectiveCamera(32, w / h, 0.05, 10);
    camera.position.set(0, 0.62, 1.45);
    camera.lookAt(0, 0.42, 0);
    return { renderer, scene, camera };
  }
  // Instantiates `id`, renders exactly one frame into rig, removes the
  // instance again (rig.scene stays empty between calls — callers read the
  // pixels off rig.renderer.domElement right after this resolves, either via
  // toDataURL for an offscreen thumbnail or directly since a mounted
  // #charPreviewCanvas already shows whatever was last rendered onto it).
  function renderCharacterFrame(rig, id) {
    return instantiateCharacter(id).then(inst => {
      rig.scene.add(inst);
      rig.renderer.render(rig.scene, rig.camera);
      rig.scene.remove(inst);
      return true;
    });
  }
  // Renders all characters once each into a shared offscreen canvas and
  // returns {id: dataURL}. Sequential (one GLTFLoader().load + render at a
  // time) rather than parallel — keeps GPU/memory pressure low for what's a
  // one-off, cached-after-first-open cost (see game.js's charThumbCache).
  function loadCharacterThumbnails() {
    const size = 192;
    const off = document.createElement('canvas'); off.width = size; off.height = size;
    const rig = ensurePreviewRig(off, size, size);
    const out = {};
    let chain = Promise.resolve();
    T.figuren.forEach(id => {
      chain = chain.then(() => renderCharacterFrame(rig, id)).then(() => { out[id] = rig.renderer.domElement.toDataURL('image/png'); });
    });
    return chain.then(() => { rig.renderer.dispose(); return out; }, err => { rig.renderer.dispose(); throw err; });
  }
  // Big rotating... actually static, re-rendered-on-select preview shown
  // next to the char-select grid. Mounted once and reused across
  // open/cancel/reopen cycles of the char-select screen (a fresh
  // WebGLRenderer per open would leak GL contexts — browsers cap those
  // globally, and the main table canvas already holds one).
  let bigPreviewRig = null, lastPreviewId = null;
  function mountCharPreview(canvasEl) {
    if (bigPreviewRig && bigPreviewRig.canvas === canvasEl) { resizeCharPreview(); return; }
    const rect = canvasEl.getBoundingClientRect();
    const w = Math.max(64, Math.round(rect.width || 220)), h = Math.max(64, Math.round(rect.height || 220));
    bigPreviewRig = Object.assign(ensurePreviewRig(canvasEl, w, h), { canvas: canvasEl });
  }
  function resizeCharPreview() {
    if (!bigPreviewRig) return;
    const rect = bigPreviewRig.canvas.getBoundingClientRect();
    const w = Math.max(64, Math.round(rect.width || 220)), h = Math.max(64, Math.round(rect.height || 220));
    bigPreviewRig.renderer.setSize(w, h, false);
    bigPreviewRig.camera.aspect = w / h;
    bigPreviewRig.camera.updateProjectionMatrix();
  }
  function setCharPreview(id) {
    lastPreviewId = id;
    if (!bigPreviewRig) return Promise.resolve();
    return renderCharacterFrame(bigPreviewRig, id);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => { if (bigPreviewRig && lastPreviewId) { resizeCharPreview(); renderCharacterFrame(bigPreviewRig, lastPreviewId); } });
  }
  const CARD_COLOR_HEX = { red: '#e0483a', blue: '#2f6fd6', green: '#2f9c60', yellow: '#e0ac2b' };
  const CARD_COLOR_BG = { red: ['#fff0ee', '#ffb7ac'], blue: ['#eaf3ff', '#a9c9ff'], green: ['#eafff3', '#9fe8bd'], yellow: ['#fff8df', '#ffce54'] };
  // Card number/border ink: everywhere else this just reuses CARD_COLOR_HEX,
  // but that hex IS the text color there too, and e0ac2b ("yellow") is a
  // light gold — on the pale yellow background it's low-contrast/hard to
  // read (both colors sit in the same light end of the scale). red/blue/
  // green's hues are dark enough against their own pale backgrounds to read
  // fine, so only yellow needs a dedicated, much darker ink for the number
  // and border while the background keeps its recognizable yellow hue.
  const CARD_COLOR_INK = { yellow: '#6b4400' };

  const CARD_W = 0.22, CARD_H = 0.305, CARD_T = 0.008;
  const TABLE_R = 1.55, TABLE_OVAL = 0.8, TABLE_TOP_Y = 0.72;
  // Felt top face sits at TABLE_TOP_Y + half its 0.06 thickness = 0.75. Anything
  // lying flat on the table needs clearance well above that or it z-fights with
  // the felt and flickers in and out depending on the camera angle/frame.
  const SURFACE_Y = TABLE_TOP_Y + 0.05;
  const SEAT_RX = 2.2, SEAT_RZ = 1.8;
  // Stuhl, Ersatzfigur und Platz-Spot: siehe ../../assets/tisch3d/ (T.platz).

  // Orbit camera: position is recomputed every frame from these spherical
  // coordinates around ORBIT_TARGET (see updateOrbitCamera()/tick()), instead
  // of a single fixed camera.position set once in mount(). Azimuth is capped
  // well short of a full 360 — dragging peeks left/right at the neighboring
  // seats, it never spins around to look at the table from behind the
  // player's own seat. Elevation is capped so it can't flatten into a
  // straight top-down view or dip below the table edge. Radius (wheel zoom)
  // is capped so it can't zoom through the table or out past the fog.
  const ORBIT_TARGET = new THREE.Vector3(0, 0.62, 0);
  // Zoomed in further (Nutzerwunsch: table almost as wide as the viewport,
  // opponents near the screen edge) from the original 4.6/2.6/6.4.
  const ORBIT_RADIUS_DEFAULT = 2.7;
  const ORBIT_RADIUS_MIN = 1.9;
  const ORBIT_RADIUS_MAX = 3.9;
  const ORBIT_ELEV_DEFAULT = THREE.MathUtils.degToRad(54);
  const ORBIT_ELEV_MIN = THREE.MathUtils.degToRad(38);
  const ORBIT_ELEV_MAX = THREE.MathUtils.degToRad(74);
  const ORBIT_AZ_MAX = THREE.MathUtils.degToRad(62);
  const ORBIT_AZ_SENSITIVITY = 0.0055;
  const ORBIT_EL_SENSITIVITY = 0.0045;
  const ORBIT_ZOOM_SENSITIVITY = 0.0016;
  const ORBIT_EASE = 0.12;
  const WOBBLE_AXIS = new THREE.Vector3(0, 1, 0);

  // The hand fan is parented to the camera (camera-local space, not table
  // world space) so it behaves like a Tabletop-Simulator-style HUD docked to
  // the bottom edge of the view — always in the same place on screen,
  // regardless of the table underneath, and never overlapping it.
  const HAND_SCALE = 1.25;
  const HAND_TILT_X = 1.15;
  const HAND_Z = -1.55;
  // Raised from -0.66 (Nutzerwunsch: the leftmost card's corner number was
  // getting clipped by the bottom/edge of the canvas).
  const HAND_Y = -0.38;
  // How far the whole hand fan HUD drops (further local -Y, eased) while a
  // card is actively being dragged — Nutzerwunsch: the on-table lay-zone
  // plates (see buildLayZones) sit low/close to the camera and were getting
  // covered by the resting hand fan sitting right in front of them. Dropping
  // the fan mostly out of frame during a drag reveals them. Purely a
  // game.render3d.js-local animation, driven by setHandDragging() below —
  // game.js just reports drag start/end, same split as everywhere else in
  // this file (game.js owns rules, this file owns how state looks).
  const HAND_DRAG_DROP = 0.85;
  const HAND_DRAG_EASE = 0.22;
  // Dedicated light for the hand fan (Nutzerwunsch-Bugfix, 2026-09-08: "der
  // Fokusstrahler sollte sich beim Rauszoomen mit den Handkarten bewegen").
  // The hand fan is camera-anchored HUD (see handFanGroup below) so its
  // WORLD position moves every time the camera orbits/zooms, but until now
  // it was lit only by the fixed, narrow overhead table spot (see mount())
  // plus the near-black ambient/fill — as soon as zooming out moved the fan
  // out of that spot's cone, the hand went almost completely dark. Fix: a
  // small PointLight parented to the camera itself (not to handFanGroup,
  // whose local axes are tilted by HAND_TILT_X — a point light has no
  // direction, so camera-local coordinates are simpler here), positioned
  // just above/in front of the fan so it always travels with it regardless
  // of orbit/zoom. Distance is capped short so it doesn't meaningfully spill
  // onto the table itself and fight the "dark room, one spotlight" look.
  const HAND_LIGHT_Y = 0.55, HAND_LIGHT_Z = HAND_Z + 0.55;
  // Physikalisches Licht (three r164, gemeinsamer Tisch): unter dem Himmelslicht der Vorlage reicht wenig.
  const HAND_LIGHT_INTENSITY = 0.5, HAND_LIGHT_DISTANCE = 2.6, HAND_LIGHT_DECAY = 2;
  // renderOrder values used to force hand-card draw order (see buildHandFan)
  // well above every other renderOrder already in use in the scene (name
  // sprites use 10) so hand cards always draw over the table/avatars, and a
  // hovered card always draws over its resting neighbors.
  const HAND_CARD_RENDER_BASE = 100;
  const HAND_CARD_RENDER_HOVER = 5000;
  // Meld cards sit flat, overlapping side-by-side at the exact same Y within
  // a group (see buildMelds) — without a forced draw order that's classic
  // z-fighting (cards flicker/shimmer through each other depending on camera
  // angle/frame). Same painter's-algorithm fix as the hand fan: renderOrder
  // ascending by card RANK (not array position) + depthTest:false/
  // depthWrite:false, so the highest-ranked card in the group always ends up
  // drawn last, i.e. visibly on top, regardless of viewing angle. Kept well
  // below HAND_CARD_RENDER_BASE so the hand fan HUD always wins over table
  // melds if the two ever overlap on screen.
  const MELD_CARD_RENDER_BASE = 20;
  const MELD_CARD_STEP_Y = 0.0025;
  // How far the hovered card should visually move in camera/screen space —
  // up, and a bit toward the viewer — converted into the fan group's own
  // (tilted) local axes in tickHandFan() via the inverse of its rotation.x.
  // Setting these as plain local-Y/Z offsets instead (the naive approach)
  // mostly pushed the card toward the camera and barely upward, or even
  // slightly *down* toward the screen edge, because the fan group's local Y
  // axis is tilted ~66° away from screen-up by HAND_TILT_X.
  //
  // This animated pivot is purely cosmetic — picking is done in
  // buildHandFan()/pickHandCard() against a separate, never-animated hitbox
  // per card. It didn't use to be: picking used to raycast this same
  // animated mesh, which caused a hover flicker / "can't select a card" bug
  // — lifting a card rotates and shifts its thin box (and, for anything off
  // the camera's dead center, moving it toward the camera also drifts its
  // screen position via ordinary perspective parallax), so a ray aimed at a
  // fixed screen point could stop hitting the very card it had just started
  // hovering, dropping the hover, letting it ease back down, bringing it
  // back under the ray, re-triggering the hover — an oscillation, with
  // clicks landing mid-swing just missing. A hitbox that never moves removes
  // that feedback loop regardless of how the visual pivot is animated.
  const HOVER_LIFT_Y = 0.42;
  const HOVER_FORWARD_Z = 0.14;
  const HAND_TILT_COS = Math.cos(HAND_TILT_X), HAND_TILT_SIN = Math.sin(HAND_TILT_X);
  // Resting-fan bow: how far the outermost cards dip below the center card,
  // in the same camera-space-Y sense as HOVER_LIFT_Y above (converted via
  // the same HAND_TILT_COS/SIN inverse-rotation). A plain local-Y dip here
  // (the old approach, magnitude 0.09) barely read as an arc on screen for
  // the same reason a naive hover offset didn't: the fan group's local Y
  // axis is tilted ~66° away from screen-up, so most of a local-Y-only
  // offset shows up as depth, not screen height. Routing it through
  // camera-space first is what makes the resting hand actually look like a
  // held fan of cards (center highest, ends curling down and away) instead
  // of a nearly flat row.
  const FAN_BOW_SCREEN_Y = 0.62;
  // Per-card "opened outward" tilt: each card should look rolled around the
  // CAMERA's own forward axis (like a real hand of cards fanned open toward
  // the viewer) — that reads as a clean, obvious bevel per card. Rotating
  // the pivot around its own local Z axis instead (the naive approach) rolls
  // it around an axis that itself sits inside the tilted fan group, which —
  // exactly like the naive position offsets above — ends up mixed with the
  // group's HAND_TILT_X and looks like a much weaker, skewed tilt instead of
  // a clean fan-blade opening. The fix is the same trick as the position
  // conversions above, just for a rotation instead of a translation: the
  // local axis that maps to the camera's actual forward (Z) axis once
  // HAND_TILT_X is applied is (0, sinθ, cosθ) — i.e. (0, HAND_TILT_SIN,
  // HAND_TILT_COS) — so rotating each card around THAT local axis (via
  // quaternion, not plain Euler rotation.z) is what actually shows up on
  // screen as the card rolling open around its own vertical screen axis.
  const FAN_ROLL_AXIS = new THREE.Vector3(0, HAND_TILT_SIN, HAND_TILT_COS);
  const X_AXIS = new THREE.Vector3(1, 0, 0);

  let renderer, scene, camera, canvas, resizeObs;
  let tableGroup, pilesGroup, meldsGroup, skipsGroup, handFanGroup, layZoneGroup, flightGroup;
  const seats = []; // {group, nameSprite, glow, stackGroup, seed}
  let raf = null;
  let t0 = null;
  const _wobbleQuat = new THREE.Quaternion();

  // orbitAzimuth/orbitElevation are the eased (current) camera angles;
  // orbitTargetAzimuth/orbitTargetElevation are set instantly by drag input
  // and tick() eases toward them each frame — this is what makes the swing
  // feel like a smooth pan around the table instead of snapping the view.
  let orbitAzimuth = 0, orbitElevation = ORBIT_ELEV_DEFAULT, orbitRadius = ORBIT_RADIUS_DEFAULT;
  let orbitTargetAzimuth = 0, orbitTargetElevation = ORBIT_ELEV_DEFAULT, orbitTargetRadius = ORBIT_RADIUS_DEFAULT;
  let orbitDragging = false, orbitLastX = 0, orbitLastY = 0;

  // Hand-card picking/hover state. handCardEntries holds one entry per hand
  // card: {pivot, mesh, cardId, base:{x,y,z,rotZ}, hoverT}. hoverT eases
  // toward 1 for the pointed-at card and 0 for the rest each tick(), giving
  // the lift/enlarge/"turn to face you" animation without any extra libs.
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const handBandVec = new THREE.Vector3();
  let hand = null;            // K.hand(handFanGroup) — Bogen, Anheben, Treffen; siehe mount()
  let touchHoverTimer = null;

  // Discard-pile and laid-down-meld hover: same "ease hoverT toward 0/1, lift
  // + enlarge" idea as the hand fan, but these live in table/world space, not
  // camera space, so there's no HAND_TILT_X conversion needed — a plain
  // local-Y lift already reads as "up" here since these meshes aren't inside
  // a heavily tilted parent group. discardEntry is null when there's no
  // discard pile yet. meldEntries holds one entry per laid-down group
  // ("Phase" in the German ruleset naming) — {pivot, key, baseY, hoverT} —
  // hovering any card in a group lifts the whole pivot, not just that card.
  let discardEntry = null;
  let hoveredDiscard = false;
  let meldEntries = [];
  let hoveredMeldKey = null;
  const PILE_HOVER_LIFT = 0.09;
  const PILE_HOVER_SCALE = 0.22;
  const MELD_HOVER_LIFT = 0.15;
  const MELD_HOVER_SCALE = 0.22;
  // "Where can this dragged card legally go?" — set once per drag by
  // game.js via setDragTargets() (see computeDropTargets() there), null
  // whenever no drag is in progress. tickDiscardHover()/tickMeldHover() ease
  // toward a lower, constant "armed" lift/scale for anything in here even
  // without the pointer actually being over it, on top of the existing
  // hover-only lift for whatever the pointer IS currently over — so a player
  // sees every legal drop spot light up the instant they start dragging, not
  // just the one they happen to be pointing at.
  let dragArmed = null;
  const ARMED_LEVEL = 0.45;
  // Set by setHandDragging() (called from game.js's startCardDrag once an
  // actual drag crosses the DRAG_THRESHOLD, cleared on pointerup) — distinct
  // from dragArmed above, which also gets set for a purely tap-selected
  // "Anlegen" target with no pointer drag in progress at all. Only a REAL
  // drag should drop the hand fan out of the way.
  let handDragActive = false;
  let handDragT = 0;

  // renderOrder for card flights (formerly also the 3D meld preview, now the HTML
  // meld magnifier in game.js — see onMeldLupe()).
  const MELD_PREVIEW_RENDER = 8000;

  // On-table lay-down zones: shown only while uiMode==='laying', one flat
  // plate per group letter (A/B/…) in front of the player's own seat —
  // world-space (children of tableGroup), unlike the camera-fixed hand fan/
  // meld preview, since this is meant to read as a literal spot on the
  // table to drop a card onto, redundant with (not a replacement for) the
  // HTML #layTrayBox trays. layZoneEntries mirrors meldEntries' shape.
  let layZoneEntries = [];
  // One entry per card currently resting on a lay zone plate (assigned via
  // layAssignment but not yet confirmed) — {mesh, cardId, trayIndex}. Lets a
  // pointerdown directly on such a card start a drag to re-assign it to a
  // different tray, the on-table counterpart of re-dragging a chip between
  // the HTML #layTrayBox trays (see pickLayZoneCard()/game.js's tableCanvas
  // pointerdown handler).
  let layZoneCardEntries = [];
  let hoveredLayZoneIndex = null;
  // Auslege-Felder liegen seit 2026-11-30 direkt unter (= zum eigenen Platz hin vor)
  // Nachzieh- und Ablagestapel, bei zwei Gruppen nebeneinander — vorher dicht vor dem
  // eigenen Platz, wo der Handfächer sie meist verdeckte.
  // Breite: im Hochformat (Handy) schmaler, sonst ragen zwei Felder nebeneinander aus dem Bild.
  const LAY_ZONE_D = CARD_H * 1.4;
  let LAY_ZONE_W = CARD_W * 3.6;
  const LAY_ZONE_GAP = 0.06;
  const LAY_ZONE_OPACITY_BASE = 0.16;
  const LAY_ZONE_OPACITY_HOVER = 0.34;

  // Flight animations: transient cards that fly from a pile to a hand (draw)
  // or from a hand to a pile/seat (discard, skip). World-space (children of
  // scene directly, not tableGroup, to keep the math simple — tableGroup
  // has no offset of its own so the two spaces coincide anyway) so a plain
  // raycaster-independent lerp works regardless of the current orbit
  // camera. Purely decorative: the "real" state (new hand, new pile height)
  // is already rendered underneath by the same sync() call that spawned the
  // flight, so a flight is free to be dropped/skipped without desyncing
  // anything.
  // Kartenflüge: 0,5 s im Bogen 0,32 (FLIGHT_DURATION/FLIGHT_ARC).
  const flights = window.BFKartenAnim.create(THREE, { dauer: 0.5, bogen: 0.32 });
  let lastHandledEventId = null;
  let lastTickTime = null;
  const SHUFFLE_FLIGHT_COUNT = 8;
  const DECK_POS = new THREE.Vector3(-0.16, SURFACE_Y + 0.01, 0);
  const DISCARD_POS = new THREE.Vector3(0.16, SURFACE_Y + 0.015, 0);

  function cardKey(card) {
    if (!card) return 'back';
    if (card.type === 'wild') return 'wild';
    if (card.type === 'skip') return 'skip';
    return card.color + '-' + card.value;
  }

  // Karten aus der gemeinsamen Bibliothek (assets/tisch3d/karten.js, BFKarten):
  // Mesh, Texturen-Cache, Aufräumen, Handfächer. Hier steht nur das Aussehen.
  function drawFront(c, w, h, card) {
    if (card.type === 'wild') {
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#f0a8ff'); g.addColorStop(.4, '#8b5cf6'); g.addColorStop(.7, '#65a8ff'); g.addColorStop(1, '#57d68d');
      c.fillStyle = g; K.rundRechteck(c, 8, 8, w - 16, h - 16, 26); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#fff'; c.font = 'bold ' + Math.round(h * 0.34) + 'px Georgia,serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('★', w / 2, h / 2 + 4);
    } else if (card.type === 'skip') {
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#4b5563'); g.addColorStop(1, '#1f2430');
      c.fillStyle = g; K.rundRechteck(c, 8, 8, w - 16, h - 16, 26); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 4; c.stroke();
      c.strokeStyle = '#ff8f8f'; c.lineWidth = Math.round(w * 0.09);
      c.beginPath(); c.arc(w / 2, h / 2, w * 0.28, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(w * 0.32, h * 0.68); c.lineTo(w * 0.68, h * 0.32); c.stroke();
    } else {
      const bg = CARD_COLOR_BG[card.color] || ['#fff', '#ddd'];
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, bg[0]); g.addColorStop(1, bg[1]);
      c.fillStyle = g; K.rundRechteck(c, 8, 8, w - 16, h - 16, 26); c.fill();
      const ink = CARD_COLOR_INK[card.color] || CARD_COLOR_HEX[card.color] || '#333';
      c.strokeStyle = ink; c.lineWidth = 4; c.stroke();
      c.fillStyle = ink;
      c.font = 'bold ' + Math.round(h * 0.4) + 'px Georgia,serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(card.value), w / 2, h / 2 + 6);
      c.font = 'bold ' + Math.round(h * 0.13) + 'px Georgia,serif';
      c.textAlign = 'left'; c.fillText(String(card.value), w * 0.12, h * 0.18);
    }
  }
  const K = window.BFKarten.create(THREE, {
    masse: { b: CARD_W, h: CARD_H, d: CARD_T },
    textur: [128, 178], kante: 0xf4f4f4, rauheit: { hinten: 0.5 }, schatten: false,
    schluessel: cardKey,
    vorderseite: drawFront,
    rueckseite: { grund: ['#1d4d43', '#0a1a17'], einzug: 6, radius: 22, rand: '#5ec8a6', randBreite: 5,
      linien: { farbe: 'rgba(94,200,166,.55)', schritt: 16, breite: 3, kreuz: false, innen: false },
      zeichen: '10', zeichenGroesse: 0.22, schrift: 'system-ui,sans-serif' }
  });
  // [REUSABLE] Canvas-Textur-Helfer liegt jetzt in BFKarten (K.textur, K.rundRechteck).
  const makeCanvasTexture = K.textur;
  function cardMesh(card, faceUp) { return K.karte(faceUp ? card : null); }

  // Two lines: name on top, level + hand-card count below — "Lv"/"×" are
  // left untranslated on purpose, matching how this badge already hardcoded
  // "Lv" before hand-count was added: it's a compact 3D decoration built
  // from plain numbers, not a UI string, so game.js never passes it through
  // tr()/i18n (see buildSyncPayload/sync() — only player.name is user text).
  // [REUSABLE] generic name-badge-over-avatar sprite — see file-top REUSE MAP.
  function makeNameSprite(name, sub, hex) {
    const spr = T.namensschild(name, sub, hex);
    spr.scale.set(1.0, 0.34, 1);
    return spr;
  }

  // [REUSABLE] generic fallback-meeple avatar rig — see file-top REUSE MAP.
  function buildAvatar(hex) {
    // Meeple auf Stuhl, Ersatzfigur, Leuchtring und Platz-Spot aus der Vorlage.
    const seat = T.platz(hex);
    const g = seat.group;

    const nameSprite = makeNameSprite('', '', '#' + hex.toString(16).padStart(6, '0'));
    nameSprite.position.set(0, 1.62, 0);
    g.add(nameSprite);

    // Handkarten der Mitspieler: aufrechter Fächer vor der Figur in Handhöhe,
    // Rückseiten zur Tischmitte (wie Durak; vorher flach auf den Knien).
    const stackGroup = new THREE.Group();
    stackGroup.position.set(0, 0.74, 0.5);
    stackGroup.rotation.x = -0.45;
    g.add(stackGroup);

    return Object.assign(seat, { nameSprite, stackGroup, seed: Math.random() * 10 });
  }

  // Meeple + Stuhl tauschen; macht nur bei Änderung etwas (sync() ruft es ständig).
  function setSeatCharacter(seat, characterId, seatId) { T.figurSetzen(seat, characterId, seatId); }

  // Disposes geometries/materials recursively (hand-fan cards are wrapped in
  // pivot groups, so children are no longer always meshes directly). Texture
  // maps are never disposed here — they all come from textureCache/
  // backTexture and are meant to be reused across rebuilds.
  // [REUSABLE] generic recursive Three.js dispose — see file-top REUSE MAP.
  const clearGroup = g => K.leeren(g);


  // [REUSABLE] generic even-ring seat layout — see file-top REUSE MAP.
  function seatAngle(localIndex, n) {
    // local index 0 = nearest the camera (front); spread evenly around the ellipse.
    return Math.PI / 2 + (localIndex / n) * Math.PI * 2;
  }

  function ensureSeats(n) {
    for (let i = 0; i < n; i++) {
      if (seats[i]) continue;
      const hex = SEAT_COLORS[i % SEAT_COLORS.length];
      const av = buildAvatar(new THREE.Color(hex).getHex());
      seats.push(av);
      tableGroup.add(av.group);
    }
    for (let i = seats.length - 1; i >= n; i--) {
      tableGroup.remove(seats[i].group);
      seats.pop();
    }
    seats.forEach((av, i) => {
      const a = seatAngle(i, n);
      const x = Math.cos(a) * SEAT_RX, z = Math.sin(a) * SEAT_RZ;
      av.group.userData.baseX = x;
      av.group.userData.baseZ = z;
      av.group.position.set(x, 0, z);
      av.group.lookAt(0, 0.55, 0);
      // tick()'s idle wobble must rotate relative to THIS orientation rather
      // than overwrite rotation.y directly. lookAt() here tilts the seat
      // toward table height, which mixes into all three Euler axes at once —
      // it is not a pure yaw. Stomping rotation.y each frame (the previous
      // code) discarded that mix and re-derived a bogus one from the
      // leftover x/z, which is what threw seated avatars face-first into the
      // table instead of a small idle sway. Storing the quaternion and
      // composing the wobble on top (see tick()) keeps the base pose intact.
      av.group.userData.baseQuat = av.group.quaternion.clone();
    });
  }

  function buildTable() { return T.tisch({ rx: TABLE_R, rz: TABLE_R * TABLE_OVAL, topY: TABLE_TOP_Y }); }

  function mount(canvasEl) {
    canvas = canvasEl;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(50, 1, 0.05, 30);
    // Position/orientation are driven every frame from orbitAzimuth/
    // orbitElevation by updateOrbitCamera() (see tick()), not set once here.
    // Added to the scene graph (not left parentless) purely so its children
    // — the camera-anchored hand-fan HUD — get traversed and rendered too;
    // this does not change the camera's own world transform above.
    scene.add(camera);

    T.ambiente(scene, renderer, { tischY: TABLE_TOP_Y });

    tableGroup = new THREE.Group();
    tableGroup.add(buildTable());
    scene.add(tableGroup);

    pilesGroup = new THREE.Group();
    tableGroup.add(pilesGroup);

    meldsGroup = new THREE.Group();
    tableGroup.add(meldsGroup);

    skipsGroup = new THREE.Group();
    tableGroup.add(skipsGroup);

    layZoneGroup = new THREE.Group();
    tableGroup.add(layZoneGroup);

    // Not parented to tableGroup: flights are timed, one-shot effects that
    // should keep flying at their own pace even if a future change ever
    // gives tableGroup its own transform/animation — scene-direct avoids
    // that coupling, and today the two spaces are identical anyway (see
    // DECK_POS/DISCARD_POS comment above).
    flightGroup = new THREE.Group();
    scene.add(flightGroup);

    // Own hand fan: parented to the camera (see HAND_* consts) so it reads as
    // a HUD docked to the bottom edge of the screen, like Tabletop
    // Simulator's hand tray — independent of the table underneath it.
    handFanGroup = new THREE.Group();
    handFanGroup.position.set(0, HAND_Y, HAND_Z);
    handFanGroup.rotation.x = HAND_TILT_X;
    hand = K.hand(handFanGroup, { kipp: HAND_TILT_X, skala: HAND_SCALE, renderBasis: HAND_CARD_RENDER_BASE,
      renderHover: HAND_CARD_RENDER_HOVER, anheben: HOVER_LIFT_Y, vor: HOVER_FORWARD_Z, bogen: FAN_BOW_SCREEN_Y });
    camera.add(handFanGroup);

    // See HAND_LIGHT_* comment above — rides along with the camera (and
    // therefore the hand fan) instead of being fixed to the table.
    const handLight = new THREE.PointLight(0xfff2d8, HAND_LIGHT_INTENSITY, HAND_LIGHT_DISTANCE, HAND_LIGHT_DECAY);
    handLight.position.set(0, HAND_LIGHT_Y, HAND_LIGHT_Z);
    camera.add(handLight);


    resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(canvas.parentElement);
    onResize();
    attachHandPointerEvents();
    attachOrbitPointerEvents();
    updateOrbitCamera();

    t0 = performance.now();
    tick();
  }

  // [REUSABLE] generic orbit-camera math — see file-top REUSE MAP.
  function updateOrbitCamera() {
    const horiz = orbitRadius * Math.cos(orbitElevation);
    camera.position.set(
      horiz * Math.sin(orbitAzimuth),
      ORBIT_TARGET.y + orbitRadius * Math.sin(orbitElevation),
      horiz * Math.cos(orbitAzimuth)
    );
    camera.lookAt(ORBIT_TARGET);
  }

  // Drag-to-orbit swings the camera azimuth left/right and its elevation
  // between a shallower and a steeper look-down angle, like leaning over the
  // table to see past the seats on either side. Only engages when the
  // pointer doesn't land on a hand card (checked via the same raycast
  // game.js uses), so it never competes with the card-drag started there —
  // and it tracks pointermove/up on window rather than the canvas, matching
  // that same drag's pattern, so the swing keeps following the pointer even
  // if it leaves the canvas mid-drag. Wheel zoom just adjusts orbitRadius
  // within the same eased target/current pair as azimuth/elevation.
  // [REUSABLE] generic drag-to-orbit + wheel-zoom input handling — see
  // file-top REUSE MAP. The only game-specific line is the pickHandCard/
  // pickPile guard in the pointerdown handler below — swap that for
  // whatever your own game's "don't start an orbit here" check is.
  function attachOrbitPointerEvents() {
    canvas.addEventListener('pointerdown', e => {
      if (pickHandCard(e.clientX, e.clientY) || pickPile(e.clientX, e.clientY) || pickLayZoneCard(e.clientX, e.clientY)) return;
      orbitDragging = true;
      orbitLastX = e.clientX; orbitLastY = e.clientY;
    });
    window.addEventListener('pointermove', e => {
      if (!orbitDragging) return;
      const dx = e.clientX - orbitLastX, dy = e.clientY - orbitLastY;
      orbitLastX = e.clientX; orbitLastY = e.clientY;
      orbitTargetAzimuth = THREE.MathUtils.clamp(orbitTargetAzimuth - dx * ORBIT_AZ_SENSITIVITY, -ORBIT_AZ_MAX, ORBIT_AZ_MAX);
      orbitTargetElevation = THREE.MathUtils.clamp(orbitTargetElevation + dy * ORBIT_EL_SENSITIVITY, ORBIT_ELEV_MIN, ORBIT_ELEV_MAX);
    });
    window.addEventListener('pointerup', () => { orbitDragging = false; });
    window.addEventListener('pointercancel', () => { orbitDragging = false; });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      orbitTargetRadius = THREE.MathUtils.clamp(orbitTargetRadius + e.deltaY * ORBIT_ZOOM_SENSITIVITY, ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX);
    }, { passive: false });
  }

  function pickHandCard(clientX, clientY) {
    return hand ? hand.ziel(clientX, clientY, camera, canvas) : null;
  }


  // Table-space counterpart of pickHandCard(): lets a click directly on the
  // draw pile or the discard pile's top card draw from it, instead of only
  // through the drawDeckBtn/drawDiscardBtn buttons. Returns 'deck',
  // 'discard' or null — game.js still does all the turn/rule validation
  // before actually calling act('draw', ...), this only answers "what's
  // under the pointer".
  function pickPile(clientX, clientY) {
    if (!camera || !canvas || !pilesGroup || !pilesGroup.children.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const meshes = pilesGroup.children.filter(m => m.userData.hoverKind === 'deck' || (m.userData.hoverKind === 'discard' && (!discardEntry || m !== discardEntry.mesh)));
    if (!meshes.length) return null;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.hoverKind : null;
  }

  // Bildschirmpunkt des Nachzieh- ('deck') bzw. Ablagestapels ('discard') —
  // Startpunkt, wenn neue Karten in die HTML-Hand fliegen. null ohne Stapel.
  function pileScreen(kind) {
    if (!camera || !canvas || !pilesGroup) return null;
    const meshes = pilesGroup.children.filter(m => m.userData.hoverKind === kind);
    return meshes.length ? flights.bildschirmPunkt(meshes[meshes.length - 1], camera, canvas) : null;
  }

  function setHoveredCard(cardId) {
    if (!hand || !hand.hover(cardId)) return;
    canvas.style.cursor = cardId ? 'pointer' : '';
  }

  // Raycasts against the discard-pile top card and every laid-down-meld
  // card — the table-space counterpart of pickHandCard(), used only to
  // drive the hover-lift/enlarge look (see tickDiscardHover()/
  // tickMeldHover()), never for clicks: the 3D table stays non-interactive
  // beyond the hand, laying down/hitting still goes through the 2D
  // #tableMelds list.
  function pickWorldHover(clientX, clientY) {
    if (!camera || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const meshes = [];
    if (discardEntry) meshes.push(discardEntry.hit);
    meldEntries.forEach(e => meshes.push(e.hit));
    if (!meshes.length) return null;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData : null;
  }

  function setHoveredDiscard(on) { hoveredDiscard = on; }
  function setHoveredMeld(key) { hoveredMeldKey = key; }

  // Called by game.js's startCardDrag() once per drag (drag-start with the
  // freshly computed targets, drag-end with null) — see dragArmed above.
  function setDragTargets(targets) {
    if (!targets) { dragArmed = null; return; }
    dragArmed = {
      layZones: new Set(targets.layZones || []),
      melds: new Set(targets.melds || []),
      discard: !!targets.discard,
      seats: new Set(targets.seats || [])
    };
  }

  // Aussetzer-Karte auf eine Figur ziehen (2026-11-30): welche Figur (Spieler-id) liegt
  // unter dem Zeiger? Trifft Figur, Stuhl, Kartenfächer und Namensschild des Platzes.
  let hoveredSeatPid = null;
  function setHoveredSeat(pid) { hoveredSeatPid = pid || null; }
  function pickSeat(clientX, clientY) {
    if (!camera || !canvas || !seats.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(seats.map(s => s.group), true);
    for (const h of hits) {
      let o = h.object;
      while (o && !seats.some(s => s.group === o)) o = o.parent;
      const seat = o && seats.find(s => s.group === o);
      if (seat && seat.pid) return seat.pid;
    }
    return null;
  }
  // Leuchtringe: mögliche Ziele pulsieren, das Ziel unter dem Zeiger leuchtet voll.
  function tickSeatArmed(t) {
    const armedSet = dragArmed && dragArmed.seats && dragArmed.seats.size ? dragArmed.seats : null;
    seats.forEach(s => {
      if (!s.glow) return;
      const armed = armedSet && armedSet.has(s.pid);
      s.glow.material.opacity = armed ? (s.pid === hoveredSeatPid ? 1 : 0.4 + 0.3 * Math.sin(t * 6)) : (s.glowBase || 0);
    });
  }

  // Raycast counterpart used on drop (startCardDrag's onUp): which laid-down
  // group, if any, is under the pointer — returns {pid,groupIndex} or null.
  // Restricted to meldEntries' own card meshes (buildMelds tags each with
  // meldPid/meldGroupIndex), the same set pickWorldHover() already uses for
  // hover, just resolved to concrete ids instead of the opaque hover key.
  function pickMeld(clientX, clientY) {
    if (!camera || !canvas || !meldEntries.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const meshes = [];
    meldEntries.forEach(e => meshes.push(e.hit));
    if (!meshes.length) return null;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const ud = hits[0].object.userData;
    return ud.meldPid != null ? { pid: ud.meldPid, groupIndex: ud.meldGroupIndex } : null;
  }

  // Mouse gets continuous hover (pointermove). Touch has no hover concept,
  // so a touchstart on a card triggers the same lift as a "peek" and it
  // settles back down shortly after release — the closest touch equivalent
  // to a mouse hover, as requested.
  function attachHandPointerEvents() {
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const cardId = pickHandCard(e.clientX, e.clientY);
      setHoveredCard(cardId);
      if (cardId) {
        setHoveredDiscard(false);
        setHoveredMeld(null);
      } else {
        const hit = pickWorldHover(e.clientX, e.clientY);
        setHoveredDiscard(!!(hit && hit.hoverKind === 'discard'));
        setHoveredMeld(hit && hit.hoverKind === 'meld' ? hit.meldKey : null);
        // Cursor-only affordance for "this pile is clickable" — game.js does
        // the actual turn/rule validation when the click lands, this just
        // hints that something is there before the click.
        canvas.style.cursor = (pickPile(e.clientX, e.clientY) || pickLayZoneCard(e.clientX, e.clientY)) ? 'pointer' : '';
      }
    });
    canvas.addEventListener('pointerleave', e => {
      if (e.pointerType === 'touch') return;
      setHoveredCard(null);
      setHoveredDiscard(false);
      setHoveredMeld(null);
    });
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      if (touchHoverTimer) { clearTimeout(touchHoverTimer); touchHoverTimer = null; }
      setHoveredCard(pickHandCard(e.clientX, e.clientY));
      // Touch hat kein Hover: Tippen auf eine ausgelegte Gruppe öffnet ihre Lupe,
      // nochmal tippen oder woanders hin tippen schließt sie.
      const hit = pickWorldHover(e.clientX, e.clientY);
      const k = hit && hit.hoverKind === 'meld' ? hit.meldKey : null;
      setHoveredMeld(k && k !== hoveredMeldKey ? k : null);
    });
    window.addEventListener('pointerup', e => {
      if (e.pointerType !== 'touch' || !hand || !hand.hoverId) return;
      touchHoverTimer = setTimeout(() => { setHoveredCard(null); touchHoverTimer = null; }, 380);
    });
  }

  function onResize() {
    if (!canvas || !canvas.parentElement) return;
    const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // Stapel in der Tischmitte etwas größer als die übrigen Karten — von den
  // Sitzplätzen aus sonst schwer zu erkennen (Nutzerwunsch 2026-10-19).
  const PILE_SCALE = 1.4;
  // Unsichtbare, NIE animierte Trefferflächen (2026-11-30): Hover hebt/vergrößert die sichtbaren
  // Karten — würde man gegen die raycasten, rutschen sie unter der Maus weg und das Hover blinkt
  // (gleiche Falle wie früher beim 3D-Handfächer, siehe CLAUDE.md). Optik und Treffer getrennt.
  const HIT_MAT = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  function hitBox(w, d, rotY) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), HIT_MAT);
    m.rotation.y = rotY;
    m.renderOrder = -1;
    return m;
  }
  // Feste „Zufalls“-Lage je Karte (aus ihrer id), damit der Stapel nicht bei jedem sync springt.
  function cardJitter(id, salt) {
    let h = 2166136261 ^ salt;
    const str = String(id);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 10000) / 10000 - 0.5;   // -0.5 … 0.5
  }
  // Ablage chaotisch (2026-11-30): die letzten Karten liegen sichtbar darunter, jede etwas
  // verschoben und verdreht wie hingeworfen. Lage hängt fest an der Karten-id.
  const DISCARD_SPREAD = 0.09, DISCARD_TWIST = 0.8;
  function discardPose(card) {
    return {
      x: cardJitter(card.id, 1) * DISCARD_SPREAD * 2,
      z: cardJitter(card.id, 2) * DISCARD_SPREAD,
      rot: cardJitter(card.id, 3) * DISCARD_TWIST * 2
    };
  }
  function buildPiles(drawCount, discardTop, discardRecent) {
    clearGroup(pilesGroup);
    discardEntry = null;
    const n = Math.min(20, Math.max(0, drawCount));
    for (let i = 0; i < n; i++) {
      const m = cardMesh(null, false);
      m.scale.setScalar(PILE_SCALE);
      m.position.set(-0.16 * PILE_SCALE, SURFACE_Y + i * 0.009 * PILE_SCALE, 0);
      m.rotation.y = cardJitter('deck' + i, 4) * 0.06;
      // Tagged on every card in the stack (not just the visual top one) so
      // pickPile() hits the pile regardless of which card-back the ray
      // happens to land on.
      m.userData.hoverKind = 'deck';
      pilesGroup.add(m);
    }
    if (discardTop) {
      const below = (discardRecent || []).filter(c => c && c.id !== discardTop.id);
      below.forEach((c, i) => {
        const pose = discardPose(c);
        const u = cardMesh(c, true);
        u.scale.setScalar(PILE_SCALE);
        u.position.set(0.16 * PILE_SCALE + pose.x, SURFACE_Y + 0.004 + i * 0.004, pose.z);
        u.rotation.y = pose.rot;
        pilesGroup.add(u);
      });
      const baseY = SURFACE_Y + 0.008 + below.length * 0.004;
      const pose = discardPose(discardTop);
      const m = cardMesh(discardTop, true);
      m.scale.setScalar(PILE_SCALE);
      m.position.set(0.16 * PILE_SCALE + pose.x, baseY, pose.z);
      m.rotation.y = pose.rot;
      m.userData.hoverKind = 'discard';
      pilesGroup.add(m);
      // Trefferfläche etwas größer als die Karte, damit das angehobene Hover nicht wegrutscht
      const hit = hitBox(CARD_W * PILE_SCALE + 0.05, CARD_H * PILE_SCALE + 0.05, m.rotation.y);
      hit.position.set(m.position.x, baseY + 0.01, m.position.z);
      hit.userData.hoverKind = 'discard';
      pilesGroup.add(hit);
      discardEntry = { mesh: m, hit, baseY, baseScale: PILE_SCALE, hoverT: 0 };
    }
  }

  // Laid-down level groups, arranged as clean readable rows on the table
  // between each player's seat and the center — so everyone can see at a
  // glance what is already down and whether their cards could extend it.
  // Each group ("Phase" in the German ruleset naming) gets its own pivot so
  // hovering any card in it can lift/enlarge the whole group as one piece —
  // see tickMeldHover() — rather than just the single card under the mouse.
  function buildMelds(table, seatOrder) {
    clearGroup(meldsGroup);
    meldEntries = [];
    seatOrder.forEach((pid, i) => {
      const groups = table[pid];
      if (!groups || !groups.length) return;
      const seat = seats[i];
      if (!seat) return;
      const bx = seat.group.userData.baseX, bz = seat.group.userData.baseZ;
      const dist = Math.hypot(bx, bz) || 1;
      const outX = bx / dist, outZ = bz / dist;
      const tanX = -outZ, tanZ = outX;
      const anchorX = bx * 0.46, anchorZ = bz * 0.46;
      groups.forEach((grp, gi) => {
        const rowStep = gi * 0.32;
        const rowX = anchorX - outX * rowStep, rowZ = anchorZ - outZ * rowStep;
        const cardGap = CARD_W * 0.62;
        const baseY = SURFACE_Y + gi * 0.004;
        const key = pid + '-' + gi;
        const pivot = new THREE.Group();
        pivot.position.set(rowX, baseY, rowZ);
        meldsGroup.add(pivot);
        const rotY = Math.atan2(tanX, tanZ);
        // Cards within a group all sit flat at the exact same Y, overlapping
        // side-by-side by design (cardGap < CARD_W) — without a forced draw
        // order that's z-fighting (see MELD_CARD_RENDER_BASE above), cards
        // flicker/shimmer through their neighbors depending on camera angle.
        // Fixed via the same painter's-algorithm trick as the hand fan:
        // renderOrder ascending by RANK (not array/spread position), plus
        // depthTest:false/depthWrite:false, so the group always looks like a
        // clean stack with its highest card fully on top, regardless of
        // where that card happens to sit in the row or how the camera is
        // angled.
        const rankOf = c => (typeof c.repValue === 'number') ? c.repValue : (typeof c.value === 'number') ? c.value : 99;
        const rankOrder = grp.cards.map((c, ci) => ci).sort((a, b) => rankOf(grp.cards[a]) - rankOf(grp.cards[b]));
        const drawOrder = new Array(grp.cards.length);
        rankOrder.forEach((ci, order) => { drawOrder[ci] = order; });
        grp.cards.forEach((card, ci) => {
          const spread = (ci - (grp.cards.length - 1) / 2) * cardGap;
          const m = cardMesh(card, true);
          // Positioned relative to the pivot (which already sits at rowX/
          // rowZ), so this only needs the tangential spread — the pivot
          // itself is never rotated, so world-aligned tanX/tanZ still apply
          // directly as a local offset here.
          // 2026-11-30: Statt depthTest:false (zeichnete ausgelegte Gruppen
          // IMMER über den Nachziehstapel, auch wo der sie verdecken müsste)
          // liegt jede Karte nach Rang ein paar Millimeter höher — die
          // Überdeckung innerhalb der Gruppe bleibt gleich, aber der Stapel
          // verdeckt sie wieder korrekt über den normalen Tiefentest.
          m.position.set(tanX * spread, drawOrder[ci] * MELD_CARD_STEP_Y, tanZ * spread);
          m.rotation.y = rotY;
          m.renderOrder = MELD_CARD_RENDER_BASE + gi * 20 + drawOrder[ci];
          m.userData.hoverKind = 'meld';
          m.userData.meldKey = key;
          m.userData.meldPid = pid;
          m.userData.meldGroupIndex = gi;
          pivot.add(m);
        });
        // Trefferfläche über die ganze Gruppe in Ruhelage (+Rand), nicht Kind des Pivots.
        // Karten liegen mit der langen Seite entlang tan → Länge (n-1)·Abstand + CARD_H, Tiefe CARD_W.
        const hit = hitBox((grp.cards.length - 1) * cardGap + CARD_H + 0.06, CARD_W + 0.06, Math.atan2(-tanZ, tanX));
        hit.position.set(rowX, baseY + 0.01, rowZ);
        Object.assign(hit.userData, { hoverKind: 'meld', meldKey: key, meldPid: pid, meldGroupIndex: gi });
        meldsGroup.add(hit);
        meldEntries.push({ pivot, hit, key, baseY, hoverT: 0, cards: grp.cards });
      });
    });
  }

  // A pending skip (Aussetzer) card sits face-up closer to its target's seat
  // than any meld row (0.74 here vs. buildMelds' 0.46 anchor) — a visible
  // marker that the card has already been played against this player and
  // their next turn is spoken for, instead of the old invisible flag that
  // only showed up as a toast once the skip actually happened.
  function buildPendingSkips(players, seatOrder) {
    clearGroup(skipsGroup);
    seatOrder.forEach((pid, i) => {
      const p = players.find(pl => pl.id === pid);
      if (!p || !p.pendingSkipCard) return;
      const seat = seats[i];
      if (!seat) return;
      const bx = seat.group.userData.baseX, bz = seat.group.userData.baseZ;
      const dist = Math.hypot(bx, bz) || 1;
      const outX = bx / dist, outZ = bz / dist;
      const m = cardMesh(p.pendingSkipCard, true);
      m.position.set(bx * 0.74, SURFACE_Y + 0.012, bz * 0.74);
      m.rotation.y = Math.atan2(outX, outZ);
      skipsGroup.add(m);
    });
  }

  // On-table counterpart of the HTML #layTrayBox: one translucent plate per
  // group letter, laid out in front of the player's OWN seat (always local
  // index 0, see sync()'s `order` construction) using the same seat-relative
  // anchor math as buildMelds, just parked further out (closer to the seat)
  // so it doesn't collide with actual laid-down groups once confirmed. Cards
  // already assigned to a tray (layAssignment) are shown resting on top of
  // its plate, mirroring the HTML tray's own card chips — and ARE the only
  // place they're shown once assigned (buildHandFan filters them out of the
  // hand, see there), so a card visibly moves from the fan to its phase
  // instead of appearing in both places at once. Pickable via
  // pickLayZoneCard() so they can be re-dragged straight into a different
  // tray.
  // Beschriftung einer Auslege-Kachel (2026-11-30): flacher Streifen am vorderen Rand der Kachel,
  // aus Spielersicht lesbar. Texturen je Text gecacht (clearGroup gibt Texturen nicht frei).
  const LAY_LABEL_H = 0.075;
  const layLabelTex = new Map();
  function layLabelTexture(lab, w) {
    const key = lab.text + '|' + lab.count + '|' + (lab.ok ? 1 : 0) + '|' + w.toFixed(2);
    let t = layLabelTex.get(key);
    if (t) return t;
    const W = Math.round(1024 * w / (CARD_W * 3.6)), H = Math.round(W * LAY_LABEL_H / w);
    t = makeCanvasTexture((g, cw, ch) => {
      g.clearRect(0, 0, cw, ch);
      g.font = '800 ' + Math.round(ch * 0.62) + 'px system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = ch * 0.18;
      const right = lab.ok ? '✓' : lab.count;
      g.textAlign = 'right';
      g.fillStyle = lab.ok ? '#8ff0a4' : '#f4ece0';
      g.fillText(right, cw - ch * 0.3, ch * 0.54);
      const rw = g.measureText(right).width + ch * 0.8;
      g.textAlign = 'left';
      g.fillStyle = lab.ok ? '#8ff0a4' : '#b8f0dc';
      let txt = lab.text;
      while (txt.length > 3 && g.measureText(txt).width > cw - rw - ch * 0.3) txt = txt.slice(0, -2) + '…';
      g.fillText(txt, ch * 0.3, ch * 0.54);
    }, W, H);
    layLabelTex.set(key, t);
    if (layLabelTex.size > 200) layLabelTex.clear();
    return t;
  }
  function buildLayZones(trayCount, layAssignment, myHand, labels) {
    clearGroup(layZoneGroup);
    layZoneEntries = [];
    layZoneCardEntries = [];
    if (!trayCount) return;
    const seat = seats[0];
    if (!seat) return;
    const bx = seat.group.userData.baseX, bz = seat.group.userData.baseZ;
    const dist = Math.hypot(bx, bz) || 1;
    const outX = bx / dist, outZ = bz / dist;
    const tanX = -outZ, tanZ = outX;
    LAY_ZONE_W = camera && camera.aspect < 1 ? CARD_W * 2.6 : CARD_W * 3.6;
    // Mitte der Felder: halbe Stapelhöhe (Stapel sind PILE_SCALE groß) + Abstand + halbe Feldtiefe.
    const zoneDist = CARD_H * PILE_SCALE / 2 + LAY_ZONE_GAP + LAY_ZONE_D / 2;
    const anchorX = outX * zoneDist, anchorZ = outZ * zoneDist;
    // Plate rotation is derived differently from buildMelds'/buildPendingSkips'
    // card rotation.y (also atan2(tanX,tanZ)) because those are plain box
    // cards that already lie flat by default — rotation.y alone re-aims their
    // local X axis. This plate is a PlaneGeometry that first gets flattened
    // (flattenQuat, R_x(-90°): local X stays world X, local Y -> world -Z,
    // normal -> world +Y) and only THEN spun around world Y — so the angle
    // needed to land the plate's local-X (its long CARD_W*3.6 side) on the
    // tangential (tanX,tanZ) direction is atan2(-tanZ,tanX), not
    // atan2(tanX,tanZ). Using the latter (the old bug) rotated the plate's
    // LONG side onto the RADIAL axis instead — i.e. stretched away from/
    // toward the player ("vertical" in front of them) instead of sideways
    // ("horizontal") like the card row resting on top of it.
    const rotY = Math.atan2(-tanZ, tanX);
    for (let i = 0; i < trayCount; i++) {
      // nebeneinander entlang der Tischkante (tan), von links nach rechts aus Spielersicht
      const side = (i - (trayCount - 1) / 2) * (LAY_ZONE_W + LAY_ZONE_GAP);
      const rowX = anchorX - tanX * side, rowZ = anchorZ - tanZ * side;
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(LAY_ZONE_W, LAY_ZONE_D),
        new THREE.MeshBasicMaterial({ color: (labels[i] && labels[i].ok) ? 0x6fe08a : 0x5ec8a6, transparent: true, opacity: LAY_ZONE_OPACITY_BASE, side: THREE.DoubleSide, depthWrite: false })
      );
      // Composed as quaternions (flatten around world X, THEN spin around
      // world Y), not plain rotation.x + rotation.z — setting both Euler
      // components on the same object at once doesn't mean "flatten, then
      // spin in-plane": with THREE's default 'XYZ' order the Z term is
      // applied in the ORIGINAL (pre-flatten) frame, so for rotY != 0 the
      // plate tilts up out of horizontal instead of staying flat and just
      // changing heading. Spinning around world Y *after* flattening keeps
      // it flat at any angle, same principle as the fan-roll/hover-lift
      // camera-space conversions elsewhere in this file.
      const flattenQuat = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -Math.PI / 2);
      const spinQuat = new THREE.Quaternion().setFromAxisAngle(WOBBLE_AXIS, rotY);
      plate.quaternion.copy(spinQuat).multiply(flattenQuat);
      plate.position.set(rowX, SURFACE_Y - 0.003, rowZ);
      plate.userData.hoverKind = 'layzone';
      plate.userData.trayIndex = i;
      layZoneGroup.add(plate);
      if (labels[i]) {
        const lw = LAY_ZONE_W * 0.96;
        const lab = new THREE.Mesh(new THREE.PlaneGeometry(lw, LAY_LABEL_H),
          new THREE.MeshBasicMaterial({ map: layLabelTexture(labels[i], lw), transparent: true, depthWrite: false }));
        lab.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(WOBBLE_AXIS, Math.atan2(outX, outZ))).multiply(flattenQuat);
        const edge = LAY_ZONE_D / 2 - LAY_LABEL_H / 2 - 0.008;   // vorderer Rand (zum Spieler)
        lab.position.set(rowX + outX * edge, SURFACE_Y - 0.001, rowZ + outZ * edge);
        layZoneGroup.add(lab);
      }

      const ids = (layAssignment[i] || []);
      const cards = ids.map(id => myHand.find(c => c.id === id)).filter(Boolean);
      // im Feld bleiben: bei vielen Karten enger zusammenrücken (Eckzahl bleibt sichtbar)
      const cardGap = cards.length > 1 ? Math.min(CARD_W * 0.62, (LAY_ZONE_W - CARD_W) / (cards.length - 1)) : 0;
      cards.forEach((card, ci) => {
        const spread = (ci - (cards.length - 1) / 2) * cardGap;
        const m = cardMesh(card, true);
        // etwas Richtung Stapel versetzt, damit die Beschriftung am vorderen Rand frei bleibt
        const shift = -(LAY_LABEL_H / 2 + 0.004);
        m.position.set(rowX - tanX * spread + outX * shift, SURFACE_Y + 0.006 + ci * 0.0025, rowZ - tanZ * spread + outZ * shift);
        // Karten-Boxen liegen schon flach: aufrecht aus Spielersicht, Oberkante vom Platz weg
        // (wie buildPendingSkips; die Platten-Formel stellte sie auf den Kopf).
        m.rotation.y = Math.atan2(outX, outZ);
        // Pickable so a card already sitting in a tray can be picked straight
        // back up and dragged into a DIFFERENT tray (see pickLayZoneCard()) —
        // the same startCardDrag() flow already used for hand cards and the
        // HTML tray chips, just a third possible pointerdown origin.
        m.userData.hoverKind = 'layzoneCard';
        m.userData.cardId = card.id;
        layZoneGroup.add(m);
        layZoneCardEntries.push({ mesh: m, cardId: card.id, trayIndex: i });
      });
      layZoneEntries.push({ trayIndex: i, plate });
    }
  }

  // Raycast counterpart used by game.js's drag-drop (startCardDrag): returns
  // the trayIndex of the on-table zone under the pointer, or null.
  function pickLayZone(clientX, clientY) {
    if (!camera || !canvas || !layZoneEntries.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(layZoneEntries.map(e => e.plate), false);
    return hits.length ? hits[0].object.userData.trayIndex : null;
  }

  // Raycast counterpart for picking a card that's already resting on a lay
  // zone (i.e. already assigned to a tray), so game.js's tableCanvas
  // pointerdown handler can start a drag from it — moving it to a different
  // tray works exactly like moving it from the hand, just with a different
  // pick source feeding the same startCardDrag(). Checked before pickPile()
  // but the caller must check it before/alongside pickHandCard() too — since
  // assigned cards are no longer shown in the hand fan (see buildHandFan),
  // the two pick sets never overlap for the same card.
  function pickLayZoneCard(clientX, clientY) {
    if (!camera || !canvas || !layZoneCardEntries.length) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(layZoneCardEntries.map(e => e.mesh), false);
    return hits.length ? hits[0].object.userData.cardId : null;
  }

  function setHoveredLayZone(idx) { hoveredLayZoneIndex = idx == null ? null : idx; }

  function tickLayZones() {
    layZoneEntries.forEach(e => {
      const target = e.trayIndex === hoveredLayZoneIndex ? LAY_ZONE_OPACITY_HOVER : LAY_ZONE_OPACITY_BASE;
      e.plate.material.opacity += (target - e.plate.material.opacity) * 0.25;
    });
  }

  // Cards overlap into a fan (tangential arc + roll per card, like a real hand
  // of cards); n increases -> arc widens but per-card gap tightens, mirroring
  // how a real hand fans out with more cards without running off-screen.
  function buildHandFan(cards, uiState) {
    const ui = uiState || {};
    const selectedSet = new Set(ui.selectedIds || []);
    const layAssignment = ui.layAssignment || [];
    // A card already assigned to a lay-down tray is drawn resting on its
    // on-table zone plate instead (see buildLayZones) — showing it a second
    // time here, still in the hand, read as "it's still in my hand" even
    // though it's already spoken for. Filtering it out of the fan entirely
    // is what actually moves it "into the phase" visually; picking it back
    // up to reassign it goes through pickLayZoneCard() instead of
    // pickHandCard() from this point on.
    const assignedIds = new Set();
    layAssignment.forEach(g => g.forEach(id => assignedIds.add(id)));
    const visibleCards = assignedIds.size ? cards.filter(c => !assignedIds.has(c.id)) : cards;
    // Bogen, Überdeckung (renderOrder statt Tiefe) und die ruhenden Ersatzboxen
    // fürs Treffen — Begründungen siehe K.hand() in ../../assets/tisch3d/karten.js.
    hand.setzen(visibleCards, { id: card => card.id, leuchten: card => selectedSet.has(card.id) ? 0x5ec8a6 : null });
  }

  // Spawns one transient flying card. faceUp/card control the texture shown
  // mid-flight — deck draws fly as an anonymous card-back (nobody but the
  // drawer should "see" it), discard draws/discards/skips fly face-up since
  // that card is genuinely public knowledge at that point (it's either
  // coming off, or going onto, the shared discard pile).
  // [REUSABLE] generic fly-object-A-to-B-with-arc-then-dispose animation —
  // see file-top REUSE MAP. faceUp/card here are this game's texture choice;
  // swap for whatever visual the flying object should show in another game.
  // opts.delay staggers the start of this flight (seconds, ticked down
  // before the flight itself starts moving) and
  // opts.spins sets how many full turns it makes over the flight, both used
  // by the reshuffle flourish below to make several cards flutter off at
  // slightly different times instead of moving as one rigid block; ordinary
  // single-card draw/discard/skip flights just take the defaults.
  function spawnFlight(from, to, faceUp, card, opts) {
    const o = opts || {};
    const delay = o.delay || 0;
    const spins = o.spins != null ? o.spins : 0.25;
    const m = cardMesh(faceUp ? card : null, faceUp);
    m.renderOrder = MELD_PREVIEW_RENDER + 1;
    m.material.forEach(mat => { mat.depthTest = false; mat.depthWrite = false; });
    m.visible = delay <= 0;
    flightGroup.add(m);
    // Gemeinsame Bibliothek (assets/tisch3d/karten-anim.js). Drehung wie
    // bisher von 0 auf spins Umdrehungen um Y: Start- und Zielwinkel = Ende,
    // negative drehungen spulen ihn von 0 aus auf.
    const endRot = [0, Math.PI * 2 * spins, 0];
    flights.flug(m, { pos: to, rot: endRot }, {
      von: { pos: from, rot: endRot }, drehungen: -spins, verzoegerung: delay,
      beimStart: mesh => { mesh.visible = true; },
      entfernen: true, danach: mesh => K.entsorgen(mesh)
    });
  }

  // Resolves the world-space point a flight should start/end at for a given
  // player: the camera-anchored hand-fan HUD origin for "me" (converted to
  // world space through the CURRENT camera transform — good enough for a
  // half-second flight even though the orbit camera can itself move), or
  // the opponent's face-down stack near their seat otherwise.
  function handPoint(playerIsMe, seatIndex) {
    const v = new THREE.Vector3();
    if (playerIsMe) { handFanGroup.getWorldPosition(v); return v; }
    const seat = seats[seatIndex];
    if (!seat) return null;
    seat.stackGroup.getWorldPosition(v);
    return v;
  }

  // Reacts to payload.lastEvent (see game.js recordEvent()) by spawning the
  // matching flight — deduped by id so re-renders that don't carry a new
  // event (language switch, a second sync() with the same snapshot) don't
  // replay the same animation.
  function handleSyncEvent(ev, players, order) {
    if (!ev || ev.id === lastHandledEventId || !flightGroup) return;
    lastHandledEventId = ev.id;
    const seatIndexOf = pid => order.indexOf(pid);
    const actor = players.find(p => p.id === ev.actorId);
    if (!actor) return;
    const actorSeatIdx = seatIndexOf(ev.actorId);
    if (ev.type === 'draw') {
      const from = ev.source === 'discard' ? DISCARD_POS : DECK_POS;
      const to = handPoint(actor.isMe, actorSeatIdx);
      if (to) spawnFlight(from, to, ev.source === 'discard', ev.card);
    } else if (ev.type === 'discard') {
      const from = handPoint(actor.isMe, actorSeatIdx);
      if (from) spawnFlight(from, DISCARD_POS, true, ev.card);
    } else if (ev.type === 'skipPlayed') {
      const from = handPoint(actor.isMe, actorSeatIdx);
      const targetSeatIdx = seatIndexOf(ev.targetId);
      const targetSeat = seats[targetSeatIdx];
      if (from && targetSeat) {
        const bx = targetSeat.group.userData.baseX, bz = targetSeat.group.userData.baseZ;
        const to = new THREE.Vector3(bx * 0.74, SURFACE_Y + 0.012, bz * 0.74);
        spawnFlight(from, to, true, ev.card);
      }
    } else if (ev.type === 'reshuffle') {
      // Clearly reads as "the discard pile just got shuffled back into the
      // draw pile" (Nutzerwunsch): several anonymous card-backs flutter from
      // the discard spot to the deck spot with staggered start delays and
      // extra spin, instead of one plain single-card flight — a deliberately
      // busier, more chaotic motion than a normal draw/discard.
      for (let i = 0; i < SHUFFLE_FLIGHT_COUNT; i++) {
        const from = new THREE.Vector3(
          DISCARD_POS.x + (Math.random() - 0.5) * 0.12,
          DISCARD_POS.y + 0.015 + i * 0.002,
          DISCARD_POS.z + (Math.random() - 0.5) * 0.12
        );
        const to = new THREE.Vector3(
          DECK_POS.x + (Math.random() - 0.5) * 0.1,
          DECK_POS.y + 0.015 + i * 0.002,
          DECK_POS.z + (Math.random() - 0.5) * 0.1
        );
        spawnFlight(from, to, false, null, { delay: Math.random() * 0.3, spins: 1.5 + Math.random() * 1.5 });
      }
    }
  }

  function sync(payload) {
    if (!scene) return;
    const players = payload.players || [];
    const myIdx = Math.max(0, players.findIndex(p => p.isMe));
    const n = Math.max(2, players.length);
    ensureSeats(n);
    const order = [];
    for (let i = 0; i < n; i++) order.push(players[(myIdx + i) % players.length]?.id);

    players.forEach((p, idx) => {
      const localIndex = (idx - myIdx + players.length) % players.length;
      const seat = seats[localIndex];
      if (!seat) return;
      seat.nameSprite.material.map.dispose();
      const hex = SEAT_COLORS[localIndex % SEAT_COLORS.length];
      const spr = makeNameSprite(
        (p.name || '?') + (p.isMe ? ' •' : ''),
        'Lv' + (p.level || 1) + '   ×' + (p.handCount || 0),
        hex
      );
      seat.group.remove(seat.nameSprite);
      spr.position.set(0, 1.62, 0);
      seat.nameSprite = spr;
      seat.group.add(spr);
      seat.glowBase = p.active ? 0.55 : 0;
      seat.glow.material.opacity = seat.glowBase;
      seat.pid = p.id;
      setSeatCharacter(seat, p.character || null, p.seat || null);

      // My own hand is shown face-up in the dedicated static fan instead —
      // showing it a second time face-down here would just be visual noise.
      K.faecherVerdeckt(seat.stackGroup, p.isMe ? 0 : (p.handCount || 0), { max: 14, spreizung: 0.22, breite: 1.4 });
    });

    buildPiles(payload.drawCount || 0, payload.discardTopCard || null, payload.discardRecent || []);
    buildMelds(payload.table || {}, order);
    buildPendingSkips(players, order);
    // Die eigene Hand liegt seit 2026-10-19 als HTML-Fächer über dem Tisch (game.js,
    // BFKartenHand aus ../../assets/tisch3d/karten-hand.js, wie Durak/Hellhound) — der
    // 3D-Fächer an der Kamera bleibt leer (Flüge zielen weiter auf seinen Ort).
    buildHandFan([], { uiMode: payload.uiMode, selectedIds: payload.selectedIds, layAssignment: payload.layAssignment });
    buildLayZones(payload.uiMode === 'laying' ? (payload.layAssignment || []).length : 0, payload.layAssignment || [], payload.myHand || [], payload.layLabels || []);
    if (hoveredDiscard && !discardEntry) hoveredDiscard = false;
    if (hoveredMeldKey && !meldEntries.some(e => e.key === hoveredMeldKey)) hoveredMeldKey = null;
    if (hoveredLayZoneIndex != null && !layZoneEntries.some(e => e.trayIndex === hoveredLayZoneIndex)) hoveredLayZoneIndex = null;
    handleSyncEvent(payload.lastEvent, players, order);
  }

  // Same ease-and-lift idea as the hand fan (K.hand().tick()), but in plain table/world space
  // (no camera-tilt conversion needed): lifts the discard pile's top card
  // toward the camera and enlarges it while hovered.
  function tickDiscardHover() {
    if (!discardEntry) return;
    const armed = !!(dragArmed && dragArmed.discard);
    const target = hoveredDiscard ? 1 : (armed ? ARMED_LEVEL : 0);
    discardEntry.hoverT += (target - discardEntry.hoverT) * 0.22;
    if (Math.abs(discardEntry.hoverT - target) < 0.002) discardEntry.hoverT = target;
    const ht = discardEntry.hoverT;
    discardEntry.mesh.position.y = discardEntry.baseY + ht * PILE_HOVER_LIFT;
    discardEntry.mesh.scale.setScalar(discardEntry.baseScale * (1 + ht * PILE_HOVER_SCALE));
  }

  // Lifts/enlarges an entire laid-down meld group ("Phase") at once when any
  // of its cards is hovered, by animating the group's shared pivot rather
  // than a single card — see buildMelds(). Also eases toward a lower, steady
  // "armed" level while a drag is in progress and this group is one of the
  // legal drop targets (see dragArmed/setDragTargets), even before the
  // pointer is actually over it.
  function tickMeldHover() {
    meldEntries.forEach(entry => {
      const armed = !!(dragArmed && dragArmed.melds.has(entry.key));
      const target = entry.key === hoveredMeldKey ? 1 : (armed ? ARMED_LEVEL : 0);
      entry.hoverT += (target - entry.hoverT) * 0.22;
      if (Math.abs(entry.hoverT - target) < 0.002) entry.hoverT = target;
      const ht = entry.hoverT;
      entry.pivot.position.y = entry.baseY + ht * MELD_HOVER_LIFT;
      entry.pivot.scale.setScalar(1 + ht * MELD_HOVER_SCALE);
    });
  }

  // Meld-Lupe (2026-11-30): Statt einer 3D-Kartenreihe am oberen Rand (bei vielen
  // Karten unschön/verdeckt) meldet die Szene nur noch, WELCHE Gruppe gerade unter dem
  // Zeiger liegt und WO sie auf dem Bildschirm ist — game.js zeigt daneben eine
  // HTML-Lupe (#meldLupe). Gemeldet wird nur bei Wechsel (Schlüssel + Kartenzahl).
  let meldLupeCb = null, meldLupeSig = null;
  const _lupeBox = new THREE.Box3(), _lupeV = new THREE.Vector3();
  function onMeldLupe(fn) { meldLupeCb = fn; }
  function meldScreenRect(entry) {
    if (!camera || !canvas) return null;
    _lupeBox.setFromObject(entry.pivot);
    const r = canvas.getBoundingClientRect();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      _lupeV.set(i & 1 ? _lupeBox.max.x : _lupeBox.min.x, i & 2 ? _lupeBox.max.y : _lupeBox.min.y, i & 4 ? _lupeBox.max.z : _lupeBox.min.z).project(camera);
      const x = r.left + (_lupeV.x + 1) / 2 * r.width, y = r.top + (1 - _lupeV.y) / 2 * r.height;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { left: x0, top: y0, right: x1, bottom: y1 };
  }
  // Ein Level kann aus 1 oder 2 Gruppen bestehen → gemeldet wird der ganze Spieler
  // (alle seine Gruppen) samt umschließendem Bildschirmrechteck, damit die Lupe
  // keine davon verdeckt; groupIndex = die Gruppe unter dem Zeiger.
  function tickMeldPreview() {
    const entry = hoveredMeldKey ? meldEntries.find(e => e.key === hoveredMeldKey) : null;
    const ud = entry && entry.pivot.children[0] ? entry.pivot.children[0].userData : null;
    const all = ud ? meldEntries.filter(e => e.pivot.children[0] && e.pivot.children[0].userData.meldPid === ud.meldPid) : [];
    const sig = ud ? entry.key + '|' + all.map(e => e.cards.length).join(',') : null;
    if (sig === meldLupeSig) return;
    meldLupeSig = sig;
    if (!meldLupeCb) return;
    if (!ud) { meldLupeCb(null); return; }
    let rect = null;
    all.forEach(e => {
      const r = meldScreenRect(e); if (!r) return;
      rect = rect ? { left: Math.min(rect.left, r.left), top: Math.min(rect.top, r.top), right: Math.max(rect.right, r.right), bottom: Math.max(rect.bottom, r.bottom) } : r;
    });
    meldLupeCb({ pid: ud.meldPid, groupIndex: ud.meldGroupIndex, rect });
  }

  function tick() {
    raf = requestAnimationFrame(tick);
    if (!renderer) return;
    const t = (performance.now() - t0) / 1000;
    const dt = lastTickTime == null ? 1 / 60 : Math.min(0.1, t - lastTickTime);
    lastTickTime = t;
    seats.forEach((s, i) => {
      // Seat 0 is always "me" — keep it steady so the readable hand fan in
      // front of it never jitters; opponents get a small idle bob for life.
      if (i === 0) return;
      s.group.position.y = Math.sin(t * 0.9 + s.seed) * 0.01;
      const wobble = Math.sin(t * 0.6 + s.seed) * 0.025;
      _wobbleQuat.setFromAxisAngle(WOBBLE_AXIS, wobble);
      s.group.quaternion.copy(s.group.userData.baseQuat).multiply(_wobbleQuat);
    });
    orbitAzimuth += (orbitTargetAzimuth - orbitAzimuth) * ORBIT_EASE;
    orbitElevation += (orbitTargetElevation - orbitElevation) * ORBIT_EASE;
    orbitRadius += (orbitTargetRadius - orbitRadius) * ORBIT_EASE;
    updateOrbitCamera();
    handDragT += ((handDragActive ? 1 : 0) - handDragT) * HAND_DRAG_EASE;
    if (Math.abs(handDragT) < 0.001) handDragT = 0;
    if (handFanGroup) handFanGroup.position.y = HAND_Y - handDragT * HAND_DRAG_DROP;
    hand.tick();
    tickDiscardHover();
    tickMeldHover();
    tickMeldPreview();
    tickSeatArmed(t);
    tickLayZones();
    flights.tick(dt);
    renderer.render(scene, camera);
  }

  // Called from game.js's startCardDrag() on every pointermove once dragging
  // (not just once at DRAG_THRESHOLD) and again on pointerup (false) — see
  // handDragActive above for why this is a separate signal from
  // setDragTargets(). Continuous rather than a one-shot "true for the whole
  // drag" flag since isOverHandBand() below needs live input to decide
  // whether the fan should currently be up or retracted.
  function setHandDragging(active) { handDragActive = !!active; }

  // Projects a point given in the hand fan's own camera-local space (see
  // HAND_Y/HAND_Z) to a screen-space Y in CSS pixels — used only by
  // isOverHandBand() below, kept separate so that function reads as "top
  // edge of the band" + "is the pointer below that" rather than inline
  // projection math.
  function projectCamLocalY(camY, rect) {
    handBandVec.set(0, camY, HAND_Z);
    handBandVec.applyMatrix4(camera.matrixWorld);
    handBandVec.project(camera);
    return (1 - (handBandVec.y * 0.5 + 0.5)) * rect.height + rect.top;
  }
  // Answers "is this screen point roughly over the hand fan's rest area",
  // deliberately measured against where the fan WOULD sit at rest
  // (HAND_Y, ignoring the current handDragT retract offset) rather than its
  // live animated position — otherwise, once the fan starts retracting the
  // band would retract right along with it and a drag could never re-enter
  // it, defeating the whole point (Nutzerwunsch: while hovering back over the
  // hand during a manual-sort drag, the fan should rise back up so there's
  // something to sort against; only actually pulling the card away from the
  // hand should send it back down). The top edge is derived by projecting a
  // point offset from the fan's origin (in the same camera-local Y sense as
  // HAND_Y itself) and reading off the resulting pixel delta, rather than a
  // guessed screen-pixel constant — that way it automatically scales with
  // viewport size/FOV instead of drifting out of sync if HAND_Y or the
  // camera setup ever changes. +0.5 is generous slack ABOVE the fan's own
  // rest position, not the fan's own extent (FAN_BOW_SCREEN_Y/HOVER_LIFT_Y
  // above are themselves coefficients scaled down by trig/easing factors
  // before use, not literal camera-space offsets — a naive reading of those
  // as "0.62/0.42 units tall" would put the band top far above the visible
  // frustum at this depth; tuned empirically instead against the actual
  // on-screen fan, landing the band top roughly mid-canvas).
  function isOverHandBand(clientX, clientY) {
    if (!camera || !canvas) return false;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const bandTop = projectCamLocalY(HAND_Y + 0.5, rect);
    return clientY >= bandTop;
  }

  window.LevelUp3D = { mount, sync, onMeldLupe, pickSeat, setHoveredSeat, pickHandCard, pickPile, pileScreen, pickLayZone, pickLayZoneCard, pickMeld, setHoveredLayZone, setDragTargets, setHandDragging, isOverHandBand, loadCharacterThumbnails, mountCharPreview, setCharPreview };
})();
