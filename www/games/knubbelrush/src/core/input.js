// Eingabe: Tastatur + Maus (Pointer-Lock), Touch (Stick + Knöpfe, Kamera per Wischen), Gamepad.
// Liefert je Bild: move {x,y} (-1..1, y = vorwärts), look {dx,dy}, Flanken jump/dive/bump.
export function createInput(canvas, touchRoot) {
  const keys = new Set();
  const st = {
    move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 },
    jump: false, dive: false, bump: false, punch: false, jumpHeld: false,
    sens: 1, enabled: false, touch: false, lockable: true
  };
  const pressed = { jump: false, dive: false, bump: false, punch: false };

  const isTyping = e => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
  addEventListener('keydown', e => {
    if (!st.enabled || isTyping(e)) return;
    const k = e.code;
    if (['Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
    if (!keys.has(k)) {
      if (k === 'Space') pressed.jump = true;
      if (k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyC') pressed.dive = true;
      if (k === 'KeyE') pressed.bump = true;
      if (k === 'KeyQ') pressed.punch = true;
    }
    keys.add(k);
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // Maus: Klick ins Bild fängt den Zeiger, dann dreht Bewegung die Kamera.
  // Erster Klick fängt den Zeiger, danach ist die linke Maustaste Schlag (bzw. Wurf als Zuschauer)
  // Rechtsklick = Hechtsprung (eine Taste, ohne Umschalt)
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => {
    if (st.enabled && e.button === 2) { e.preventDefault(); if (document.pointerLockElement === canvas) pressed.dive = true; return; }
    if (!st.enabled || e.button !== 0) return;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
      if (!st.lockable) return;
      try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
      if (!st.lockFirst) return;
    }
    pressed.punch = true;
  });
  // Ziehen mit gedrückter Maustaste dreht die Kamera auch ohne gefangenen Zeiger (z.B. als Zuschauer)
  // Zuschauer (Zeiger frei): kurzer Klick ohne Ziehen = Wurf
  let drag = false, dragX = 0, dragY = 0, dragT = 0;
  canvas.addEventListener('mousedown', e => { if (e.button === 0) { drag = true; dragX = e.clientX; dragY = e.clientY; dragT = performance.now(); } });
  addEventListener('mouseup', e => {
    if (e.button !== 0) return;
    if (drag && st.enabled && st.tapThrows && document.pointerLockElement !== canvas &&
        Math.hypot(e.clientX - dragX, e.clientY - dragY) < 8 && performance.now() - dragT < 350) pressed.punch = true;
    drag = false;
  });
  addEventListener('mousemove', e => {
    if (!st.enabled || (document.pointerLockElement !== canvas && !drag)) return;
    st.look.dx += e.movementX * 0.0025 * st.sens;
    st.look.dy += e.movementY * 0.0025 * st.sens;
  });

  // Touch: linke Hälfte = Stick (erscheint am Finger), rechts wischen = Kamera.
  const stick = touchRoot.querySelector('.kr-stick'), knob = touchRoot.querySelector('.kr-knob');
  let stickId = null, sx = 0, sy = 0, lookId = null, lx = 0, ly = 0, lookStart = 0, lookMoved = 0;
  let R = 52;
  function tStart(e) {
    if (!st.enabled) return;
    st.touch = true; document.body.classList.add('kr-touchmode');
    for (const t of e.changedTouches) {
      if (t.target.closest && t.target.closest('.kr-btn')) continue;
      if (t.clientX < innerWidth * 0.45 && stickId === null) {
        stickId = t.identifier;
        // Nahe am ruhenden Stick: dessen Mitte ist der Nullpunkt; sonst springt er unter den Finger
        const rb = stick.getBoundingClientRect(), cx = rb.left + rb.width / 2, cy = rb.top + rb.height / 2;
        R = rb.width * 0.4;
        if (Math.hypot(t.clientX - cx, t.clientY - cy) < rb.width * 0.75) { sx = cx; sy = cy; }
        else { sx = t.clientX; sy = t.clientY; stick.style.left = sx + 'px'; stick.style.top = sy + 'px'; }
        stick.classList.add('on');
        tMove({ changedTouches: [t], preventDefault() {} });
      } else if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; lookStart = performance.now(); lookMoved = 0; }
    }
    e.preventDefault();
  }
  function tMove(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) {
        let dx = t.clientX - sx, dy = t.clientY - sy;
        const d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        knob.style.transform = `translate(${dx}px,${dy}px)`;
        st.move.x = dx / R; st.move.y = -dy / R;
      } else if (t.identifier === lookId) {
        lookMoved += Math.abs(t.clientX - lx) + Math.abs(t.clientY - ly);
        st.look.dx += (t.clientX - lx) * 0.006 * st.sens; st.look.dy += (t.clientY - ly) * 0.005 * st.sens;
        lx = t.clientX; ly = t.clientY;
      }
    }
    e.preventDefault();
  }
  function tEnd(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) { stickId = null; st.move.x = st.move.y = 0; knob.style.transform = ''; stick.classList.remove('on'); stick.style.left = stick.style.top = ''; }
      if (t.identifier === lookId) { lookId = null; if (st.tapThrows && lookMoved < 12 && performance.now() - lookStart < 300) pressed.punch = true; }
    }
  }
  const pad = touchRoot.querySelector('.kr-pad');
  pad.addEventListener('touchstart', tStart, { passive: false });
  pad.addEventListener('touchmove', tMove, { passive: false });
  pad.addEventListener('touchend', tEnd); pad.addEventListener('touchcancel', tEnd);
  // Ist der Controller ausgeblendet (Zuschauer), dreht Wischen übers Bild die Kamera; Tippen = Wurf
  function cStart(e) {
    if (!st.enabled) return;
    st.touch = true; document.body.classList.add('kr-touchmode');
    for (const t of e.changedTouches) if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; lookStart = performance.now(); lookMoved = 0; }
    e.preventDefault();
  }
  canvas.addEventListener('touchstart', cStart, { passive: false });
  canvas.addEventListener('touchmove', tMove, { passive: false });
  canvas.addEventListener('touchend', tEnd); canvas.addEventListener('touchcancel', tEnd);
  touchRoot.querySelectorAll('.kr-btn').forEach(b => {
    const act = b.dataset.act;
    b.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); st.touch = true; pressed[act] = true; b.classList.add('gedrueckt'); if (act === 'jump') b.dataset.held = '1'; if (navigator.vibrate) try { navigator.vibrate(8); } catch (_) {} }, { passive: false });
    const los = e => { e.preventDefault(); delete b.dataset.held; b.classList.remove('gedrueckt'); };
    b.addEventListener('touchend', los); b.addEventListener('touchcancel', los);
    b.addEventListener('mousedown', e => { e.preventDefault(); pressed[act] = true; });
  });
  const jumpBtn = touchRoot.querySelector('.kr-btn[data-act=jump]');

  let padPrev = null;   // null = nach Pause/Menü: gedrückt gehaltene Knöpfe nicht als neuen Druck werten
  function poll() {
    // Tastatur (nur wenn kein Stick aktiv)
    if (stickId === null) {
      let x = 0, y = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
      const l = Math.hypot(x, y) || 1;
      st.move.x = x / l; st.move.y = y / l;
    }
    st.jumpHeld = keys.has('Space') || !!(jumpBtn && jumpBtn.dataset.held);
    // Gamepad: vereinheitlicht über BFGamepad.lesen() (auch Nicht-Standard-Pads), sonst roh als Standard-Belegung
    const dz = v => Math.abs(v) < 0.18 ? 0 : v;
    let P = null;
    if (window.BFGamepad && BFGamepad.lesen) P = BFGamepad.lesen();
    else {
      const gp = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).find(g => g && g.buttons && g.buttons.length >= 4);
      if (gp) {
        const n = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'ls', 'rs', 'hoch', 'runter', 'links', 'rechts'], k = {};
        n.forEach((m, i) => { const q = gp.buttons[i]; if (q && (q.pressed || q.value > 0.5)) k[m] = true; });
        P = { da: true, k, lx: gp.axes[0] || 0, ly: gp.axes[1] || 0, rx: gp.axes[2] || 0, ry: gp.axes[3] || 0 };
      }
    }
    if (P && P.da) {
      const k = P.k;
      if (dz(P.lx) || dz(P.ly)) { st.move.x = dz(P.lx); st.move.y = -dz(P.ly); }
      else if (k.hoch || k.runter || k.links || k.rechts) {   // Steuerkreuz läuft auch
        const x = (k.rechts ? 1 : 0) - (k.links ? 1 : 0), y = (k.hoch ? 1 : 0) - (k.runter ? 1 : 0), l = Math.hypot(x, y) || 1;
        st.move.x = x / l; st.move.y = y / l;
      }
      st.look.dx += dz(P.rx) * 0.05 * st.sens; st.look.dy += dz(P.ry) * 0.04 * st.sens;
      // A Springen · B/LT/LB Hechten · X/RT Schlagen · Y/RB Rempeln
      const now = { jump: !!k.a, dive: !!(k.b || k.lb || k.lt), punch: !!(k.x || k.rt), bump: !!(k.y || k.rb) };
      if (padPrev) for (const q in now) if (now[q] && !padPrev[q]) pressed[q] = true;
      if (now.jump) st.jumpHeld = true;
      padPrev = now;
    }
    st.jump = pressed.jump; st.dive = pressed.dive; st.bump = pressed.bump; st.punch = pressed.punch;
    pressed.jump = pressed.dive = pressed.bump = pressed.punch = false;
    if (!st.enabled) { st.move.x = st.move.y = 0; st.jump = st.dive = st.bump = st.punch = false; }
  }
  function consumeLook() { const l = { dx: st.look.dx, dy: st.look.dy }; st.look.dx = st.look.dy = 0; return l; }
  // Zeiger automatisch wieder fangen: Wer ihn einmal gefangen hatte, bekommt ihn nach Zwischenkarten
  // und Pause zurück, ohne ins Bild zu klicken. Nach einem exitPointerLock() aus dem Skript erlauben
  // Browser das erneute Fangen auch ohne Klick; sonst greift der nächste Tastendruck (Nutzergeste).
  let wantLock = false;
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === canvas) wantLock = true; });
  function tryLock() {
    if (!wantLock || st.touch || !st.enabled || !st.lockable || document.pointerLockElement === canvas || !canvas.requestPointerLock) return;
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {}
  }
  addEventListener('keydown', e => { if (!isTyping(e) && !['Escape', 'KeyP', 'F11'].includes(e.code)) tryLock(); });
  function setEnabled(on) {
    const was = st.enabled;
    st.enabled = on;
    if (on && !was) padPrev = null;
    if (!on) { keys.clear(); if (document.pointerLockElement === canvas) document.exitPointerLock(); }
    else if (!was) tryLock();
  }
  // Zwischenmenüs (Rundenkarte, Ergebnis, Siegerehrung): Zeiger frei lassen
  function setLockable(on) {
    const was = st.lockable;
    st.lockable = on;
    if (!on && document.pointerLockElement === canvas) document.exitPointerLock();
    if (on && !was) tryLock();
  }
  return { state: st, poll, consumeLook, setEnabled, setLockable };
}
