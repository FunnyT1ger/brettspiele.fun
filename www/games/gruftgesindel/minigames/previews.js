// ============================================================================
//  Minigame video previews — a short, auto-playing demo loop per minigame, built
//  to actually resemble each real game (same camera, palette, props and mechanic).
//
//  Two render paths:
//   • 3D games  -> ONE shared WebGL renderer draws the scene; its frame is blitted
//     onto each target's 2D canvas. (A browser only allows ~16 live WebGL contexts,
//     so one-context-for-all is what keeps 28 tiles from dropping/scrambling.)
//   • 2D games  -> drawn straight onto the target's 2D canvas, matching the real
//     flat games (draw/fish/simon/bomb/drum/tower/climb/trace/puzzle).
//
//  window.GruftPreviews[kind](ctx) -> {stop}.  ctx = {cv, W, H, T, sampleFig, reduce}
// ============================================================================
(function(){
  const P = (window.GruftPreviews = window.GruftPreviews || {});

  // ---- the single shared 3D renderer (offscreen), created lazily ----
  let SHARED = null;
  function shared(T){ if(SHARED) return SHARED;
    try{ const canvas = document.createElement('canvas');
      const renderer = new T.WebGLRenderer({ canvas, antialias:true, alpha:false, preserveDrawingBuffer:true });
      const dpr = Math.min(2, window.devicePixelRatio || 1); renderer.setPixelRatio(dpr);
      SHARED = { renderer, canvas, dpr, w:0, h:0 };
    }catch(e){ SHARED = null; }
    return SHARED; }

  // ---- driver: one RAF loop renders every active preview (3D blit or 2D direct) ----
  const ACTIVE = new Set(); let driverRAF = 0, driverLast = 0;
  function tickFig(f, dt){ const ud = f && f.userData; if(!ud || !ud.anim || !ud.anim.mixer) return;
    if(!ud._pvWalk){ ud._pvWalk = 1; if(ud.anim.setBase && ud.walkClip) ud.anim.setBase(ud.walkClip); }
    ud.anim.mixer.update(dt); }
  function renderRec(rec, S, t, dt){
    const env = rec.env, w = rec.W, h = rec.H; if(w < 1 || h < 1) return;
    const bw = Math.round(w * S.dpr), bh = Math.round(h * S.dpr);
    if(S.w !== w || S.h !== h){ S.renderer.setSize(w, h, false); S.w = w; S.h = h; }
    rec.step(t - rec.t0, dt);
    for(const f of env._figs) tickFig(f, dt);
    S.renderer.render(env.scene, env.camera);
    const tc = rec.target; if(tc.width !== bw) tc.width = bw; if(tc.height !== bh) tc.height = bh;
    rec.tctx.clearRect(0, 0, bw, bh); rec.tctx.drawImage(S.renderer.domElement, 0, 0, bw, bh);
  }
  function renderRec2D(rec, t, dt){
    const dpr = rec.dpr, w = rec.W, h = rec.H, tc = rec.target;
    const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if(tc.width !== bw || tc.height !== bh){ tc.width = bw; tc.height = bh; }
    rec.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    rec.draw(rec.g, t - rec.t0, dt, w, h);
  }
  function driver(now){
    if(!driverLast) driverLast = now; let dt = (now - driverLast) / 1000; if(dt > 0.05) dt = 0.05; driverLast = now;
    const t = now / 1000;
    ACTIVE.forEach(rec => { if(rec.dead) return;
      try{ if(rec.is2d) renderRec2D(rec, t, dt); else if(SHARED) renderRec(rec, SHARED, t, dt); }
      catch(e){ rec.dead = true; } });
    ACTIVE.forEach(rec => { if(rec.dead){ if(rec.env) disposeEnv(rec.env); ACTIVE.delete(rec); } });
    if(ACTIVE.size){ driverRAF = requestAnimationFrame(driver); } else { driverRAF = 0; driverLast = 0; }
  }
  function kick(){ if(!driverRAF){ driverLast = 0; driverRAF = requestAnimationFrame(driver); } }
  function disposeEnv(env){ try{ env.scene.traverse(n => { if(n.geometry) n.geometry.dispose();
      if(n.material){ (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose()); } }); }catch(_){ }
    try{ for(const k in env._tex) env._tex[k].dispose(); }catch(_){ } }

  // ---- base (3D): build scene+camera, register with the driver ----
  function base(ctx, build){
    const T = ctx.T || window.THREE; const S = shared(T); if(!S) return { stop(){} };
    let tctx; try{ tctx = ctx.cv.getContext('2d'); }catch(e){ return { stop(){} }; }
    if(!tctx) return { stop(){} };
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(60, ctx.W / ctx.H, 0.1, 140);
    scene.add(new T.AmbientLight(0x9a7bd6, 0.85));
    const keyL = new T.DirectionalLight(0xffffff, 0.65); keyL.position.set(2.5, 5, 4); scene.add(keyL);
    const env = { T, scene, camera, W: ctx.W, H: ctx.H, ctx, _tex: {}, _figs: [] };
    let step; try{ step = build(env) || function(){}; }catch(e){ disposeEnv(env); return { stop(){} }; }
    const rec = { env, step, target: ctx.cv, tctx, W: ctx.W, H: ctx.H, t0: (performance.now() / 1000), dead: false };
    if(ctx.reduce){ try{ if(S.w !== ctx.W || S.h !== ctx.H){ S.renderer.setSize(ctx.W, ctx.H, false); S.w = ctx.W; S.h = ctx.H; }
        step(1.2, 0); for(const f of env._figs) tickFig(f, 0.4); S.renderer.render(scene, camera);
        const bw = Math.round(ctx.W * S.dpr), bh = Math.round(ctx.H * S.dpr); rec.target.width = bw; rec.target.height = bh;
        tctx.drawImage(S.renderer.domElement, 0, 0, bw, bh); }catch(e){}
      return { stop(){ disposeEnv(env); } }; }
    ACTIVE.add(rec); kick();
    return { stop(){ if(rec.dead) return; rec.dead = true; ACTIVE.delete(rec); disposeEnv(env); } };
  }

  // ---- base2D: draw straight onto the target 2D canvas ----
  function base2D(ctx, build){
    let g; try{ g = ctx.cv.getContext('2d'); }catch(e){ return { stop(){} }; } if(!g) return { stop(){} };
    let draw; try{ draw = build() || function(){}; }catch(e){ return { stop(){} }; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rec = { is2d: true, g, draw, target: ctx.cv, W: ctx.W, H: ctx.H, dpr, t0: (performance.now() / 1000), dead: false };
    if(ctx.reduce){ try{ renderRec2D(rec, rec.t0 + 1.0, 0); }catch(e){} return { stop(){} }; }
    ACTIVE.add(rec); kick();
    return { stop(){ rec.dead = true; ACTIVE.delete(rec); } };
  }

  // ---- 3D helpers ----
  function tex(env, emoji){ if(env._tex[emoji]) return env._tex[emoji];
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.font = '92px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emoji, 64, 72);
    const t = new env.T.CanvasTexture(c); t.anisotropy = 2; env._tex[emoji] = t; return t; }
  function emo(env, emoji, size){ const s = new env.T.Sprite(new env.T.SpriteMaterial({ map: tex(env, emoji), transparent: true, depthWrite: false }));
    s.scale.set(size, size, size); return s; }
  function glow(env, color, r, emis){ return new env.T.Mesh(new env.T.SphereGeometry(r, 14, 12),
    new env.T.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: emis == null ? 1.1 : emis, roughness: 0.4 })); }
  function plane(env, w, h, color, rough){ return new env.T.Mesh(new env.T.PlaneGeometry(w, h),
    new env.T.MeshStandardMaterial({ color: color, roughness: rough == null ? 1 : rough })); }
  function bg(env, color, near, far){ env.scene.background = new env.T.Color(color); env.scene.fog = new env.T.Fog(color, near, far); }
  function orbit(env, dist, elev, ty){ ty = ty || 0; env.camera.position.set(0, ty + dist * Math.sin(elev), dist * Math.cos(elev)); env.camera.lookAt(0, ty, 0); }
  function light(env, color, intensity, dist, x, y, z){ const l = new env.T.PointLight(color, intensity, dist); l.position.set(x, y, z); env.scene.add(l); return l; }
  function hero(env, i){ try{ const f = env.ctx.sampleFig(i); if(f){ env._figs.push(f); return f; } }catch(e){}
    return new env.T.Mesh(new env.T.SphereGeometry(0.4, 16, 14), new env.T.MeshStandardMaterial({ color: 0xcccccc })); }

  // Studio-Modell aus der Sammlung laden (geteilter Cache, damit Kachel + Spiel nur einmal laden).
  // fit = gewünschte Länge (z) in Welteinheiten; Ursprung bleibt unten Mitte.
  function loadGLB(env, url, fit, cb){ const T = env.T; if(typeof T.GLTFLoader !== 'function') return;
    if(T.Cache) T.Cache.enabled = true;
    try{ new T.GLTFLoader().load(url, gltf => { const root = gltf.scene, box = new T.Box3().setFromObject(root);
        const s = fit / ((box.max.z - box.min.z) || 1); root.scale.setScalar(s); root.position.y = -box.min.y * s;
        root.traverse(n => { if(n.isMesh) n.frustumCulled = false; });
        let mixer = null; if(gltf.animations && gltf.animations.length){ mixer = new T.AnimationMixer(root);
          const a = gltf.animations.find(c => c.name === 'Fahren'); if(a) mixer.clipAction(a).play(); }
        try{ cb(root, mixer, box, s); }catch(_){} }, undefined, () => {}); }catch(_){} }
  function canvasTex(env, key, w, h, draw, rep){ if(env._tex[key]) return env._tex[key];
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'));
    const t = new env.T.CanvasTexture(c); t.wrapS = t.wrapT = env.T.RepeatWrapping; if(rep) t.repeat.set(rep[0], rep[1]);
    env._tex[key] = t; return t; }
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ======================================================================
  //  3D scenes
  // ======================================================================

  // Teufels-Hatz — corridor from behind, the whole pack weaves lanes, fireballs fly at camera.
  // Matches the game since 2026-09-30: translucent rivals ahead of you, torches streaming past.
  P.flee = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x160810, 9, 30);
    env.camera.position.set(0, 2.3, 4.6); env.camera.lookAt(0, 0.6, -9);
    light(env, 0xff6a2a, 1.3, 16, 0, 2, 2);
    const f = plane(env, 7, 160, 0x2a1016); f.rotation.x = -Math.PI / 2; f.position.z = -52; env.scene.add(f);
    [-3.2, 3.2].forEach(x => { const w = plane(env, 160, 8, 0x1a0a10); w.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; w.position.set(x, 3, -52); env.scene.add(w); });
    const LANES = [-1.7, 0, 1.7];
    const p = hero(env, 0); p.rotation.y = Math.PI; p.scale.setScalar(0.95); env.scene.add(p);
    // rivals ahead, ghosted like in the game
    const rivals = [1, 2].map((k, i) => { const g = hero(env, k); g.rotation.y = Math.PI; g.scale.setScalar(0.85);
      g.traverse(n => { if(n.material){ (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => { m.transparent = true; m.opacity = 0.55; }); } });
      g.position.set(LANES[i * 2] + (i ? 0.45 : -0.45), 0, -4.4 - i * 2.8); env.scene.add(g);
      return { g, lane: i * 2, off: i ? 0.45 : -0.45, x: LANES[i * 2], t: rnd(0, 0.9) }; });
    // wall torches streaming past = the pack is running
    const torches = []; for(let i = 0; i < 9; i++){ const zz = -38 + i * 4.8;
      [-3.05, 3.05].forEach(sx => { const m = glow(env, 0xff8a2a, 0.17, 1.5); m.position.set(sx, 2.5, zz); env.scene.add(m); torches.push(m); }); }
    const balls = []; let spawn = 0, laneT = 0, lane = 1, tgt = 1;
    return (t, dt) => {
      laneT -= dt; if(laneT <= 0){ laneT = rnd(0.7, 1.3); tgt = Math.floor(rnd(0, 3)); }
      lane += (tgt - lane) * Math.min(1, dt * 6); const px = LANES[0] + (LANES[2] - LANES[0]) * (lane / 2);
      p.position.x += (px - p.position.x) * Math.min(1, dt * 10); p.position.y = Math.abs(Math.sin(t * 8)) * 0.08;
      for(const r of rivals){ r.t -= dt; if(r.t <= 0){ r.t = rnd(0.6, 1.2); r.lane = Math.floor(rnd(0, 3)); }
        const rx = LANES[r.lane] + r.off; r.x += (rx - r.x) * Math.min(1, dt * 8);
        r.g.position.x = r.x; r.g.position.y = Math.abs(Math.sin(t * 8 + r.off)) * 0.07; }
      for(const m of torches){ m.position.z += 6.5 * dt; if(m.position.z > 6) m.position.z -= 48; }
      spawn -= dt; if(spawn <= 0){ spawn = 0.45; const b = glow(env, 0xff7a1a, 0.42); b.position.set(LANES[Math.floor(rnd(0, 3))], 0.9, -16); env.scene.add(b); balls.push(b); }
      for(let i = balls.length - 1; i >= 0; i--){ balls[i].position.z += 13 * dt; balls[i].rotation.x += dt * 8; if(balls[i].position.z > 6){ env.scene.remove(balls[i]); balls.splice(i, 1); } }
    };
  });

  // Grabraub — a warden sweeps its light cone across the yard while a robber dashes from a
  // freshly dug grave to the glowing crypt, loot bobbing over its head.
  P.loot = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0b1712, 12, 34);
    env.camera.position.set(0, 7.4, 7.0); env.camera.lookAt(0, 0.5, -0.6);
    light(env, 0xbfe6c0, 0.85, 44, -5, 11, 6);
    const ground = plane(env, 26, 26, 0x14211a); ground.rotation.x = -Math.PI / 2; env.scene.add(ground);

    // crypt at the near edge
    const stone = new T.MeshStandardMaterial({ color: 0x7a8189, roughness: 0.85, flatShading: true });
    const crypt = new T.Group(); crypt.position.set(0, 0, 3.6); env.scene.add(crypt);
    [-0.85, 0.85].forEach(x => { const c = new T.Mesh(new T.BoxGeometry(0.55, 1.9, 0.6), stone); c.position.set(x, 0.95, 0); crypt.add(c); });
    const lin = new T.Mesh(new T.BoxGeometry(2.25, 0.45, 0.7), stone); lin.position.set(0, 2.12, 0); crypt.add(lin);
    const maw = new T.Mesh(new T.PlaneGeometry(1.2, 1.7), new T.MeshBasicMaterial({ color: 0x2fbf6a, transparent: true, opacity: 0.5 }));
    maw.position.set(0, 0.9, 0.33); crypt.add(maw);
    const cl = light(env, 0x49c26a, 1.1, 7, 0, 1.4, 4.4);

    // graves with will-o'-wisps advertising their worth
    const graves = [];
    for(const [z, row] of [[-3.6, 0], [-1.0, 1]]) for(const x of [-3.0, 0, 3.0]){
      const g = new T.Group(); g.position.set(x, 0, z); env.scene.add(g);
      const mound = new T.Mesh(new T.SphereGeometry(0.8, 14, 10), new T.MeshStandardMaterial({ color: 0x24331f, roughness: 1 }));
      mound.scale.set(1, 0.35, 1.2); mound.position.y = 0.1; g.add(mound);
      const hs = new T.Mesh(new T.BoxGeometry(0.85, 1.1, 0.22), new T.MeshStandardMaterial({ color: 0x6d7680, roughness: 0.9, flatShading: true }));
      hs.position.set(0, 0.72, -0.52); g.add(hs);
      const n = row === 0 ? 3 : 1 + Math.floor(rnd(0, 2)), col = n >= 3 ? 0xff9a20 : n === 2 ? 0xffd24a : 0x8fe0a8, wisps = [];
      for(let i = 0; i < n; i++){ const m = new T.Mesh(new T.SphereGeometry(0.1, 8, 6), new T.MeshBasicMaterial({ color: col }));
        m.position.set(-0.36 + i * 0.36, 0.95, 0.1); g.add(m); wisps.push(m); }
      graves.push({ g, wisps });
    }

    // the warden and its light cone
    const FOV = 84 * Math.PI / 180;
    const w = hero(env, 6); w.scale.setScalar(1.05);   // PALETTE index 6 = the Schnitter
    const wr = new T.Group(); wr.add(w); wr.position.set(-2.4, 0, -1.2); env.scene.add(wr);
    const cone = new T.Mesh(new T.ConeGeometry(Math.tan(FOV / 2), 1, 18, 1, true),
      new T.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.13, side: T.DoubleSide, depthWrite: false }));
    cone.rotation.x = -Math.PI / 2; cone.position.z = 0.5;
    const coneG = new T.Group(); coneG.add(cone); coneG.position.y = 0.14; coneG.scale.set(5.4, 2.4, 5.4); wr.add(coneG);
    light(env, 0xffd9a0, 0.8, 8, -2.4, 1.5, -0.8);

    // the robber, running its loop: grave -> crypt -> back
    const rb = hero(env, 0); rb.scale.setScalar(0.95);
    const rig = new T.Group(); rig.add(rb); env.scene.add(rig);
    const carry = new T.Group(); carry.position.y = 1.8; rig.add(carry);
    const gems = []; for(let i = 0; i < 6; i++){ const m = new T.Mesh(new T.OctahedronGeometry(0.13, 0),
      new T.MeshStandardMaterial({ color: 0xffd24a, emissive: 0xffb020, emissiveIntensity: 1.3 }));
      const a = i * 1.05; m.position.set(Math.cos(a) * 0.28, (i > 2 ? 0.18 : 0), Math.sin(a) * 0.28); m.visible = false; carry.add(m); gems.push(m); }
    const LOOP = 7.2;   // dig 2s -> run home 2.2s -> bank -> run back 2.2s
    return (t, dt) => {
      const ph = t % LOOP;
      let rx, rz, held = 0;
      if(ph < 2.0){ rx = 0; rz = -3.0; held = 0; rig.rotation.z = 0.14; rig.position.y = -0.05 + Math.abs(Math.sin(t * 9)) * 0.05; }
      else if(ph < 4.4){ const k = (ph - 2.0) / 2.4; rx = 0; rz = -3.0 + k * 6.0; held = 5; rig.rotation.z = 0; rig.position.y = 0; }
      else if(ph < 4.9){ rx = 0; rz = 3.0; held = 0; rig.rotation.z = 0; rig.position.y = 0; }
      else { const k = (ph - 4.9) / (LOOP - 4.9); rx = 0; rz = 3.0 - k * 6.0; held = 0; rig.rotation.z = 0; rig.position.y = 0; }
      rig.position.x = rx; rig.position.z = rz;
      rb.rotation.y = (ph >= 2.0 && ph < 4.4) ? 0 : Math.PI;
      for(let i = 0; i < gems.length; i++) gems[i].visible = i < held;
      carry.rotation.y += dt * 1.5;
      cl.intensity = 1.1 + (held ? Math.sin(t * 6) * 0.5 : 0);
      // warden sweeps its cone back and forth over the yard
      wr.rotation.y = Math.sin(t * 0.55) * 1.25;
      wr.position.x = -2.4 + Math.sin(t * 0.33) * 1.6;
      for(let i = 0; i < graves.length; i++) for(let k = 0; k < graves[i].wisps.length; k++)
        graves[i].wisps[k].position.y = 0.95 + Math.sin(t * 2.1 + i * 0.7 + k * 1.3) * 0.13;
    };
  });

  // Broom-through-pillars canyon, shared by Höllenflug (1 rider) and Tandem-Flug (2 riders, teal).
  function broomScene(env, teal, riders){
    const T = env.T; bg(env, teal ? 0x08181f : 0x140a1e, 9, 30);
    env.camera.position.set(0, teal ? 0.7 : 0.6, 6.6); env.camera.lookAt(0, 0, -6);
    light(env, teal ? 0x5ce0c0 : 0xb48aff, 1.3, 14, 0, 0, 1);
    const FLOOR = -3.9, CEIL = 3.9, trackCol = teal ? 0x123028 : 0x241634;
    const fl = plane(env, 26, 160, trackCol); fl.rotation.x = -Math.PI / 2; fl.position.set(0, FLOOR, -52); env.scene.add(fl);
    const cl = plane(env, 26, 160, trackCol); cl.rotation.x = Math.PI / 2; cl.position.set(0, CEIL, -52); env.scene.add(cl);
    [-6, 6].forEach(x => { const w = plane(env, 160, 10, 0x1c1030); w.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; w.position.set(x, 0, -52); env.scene.add(w); });
    const craft = new T.Group();
    const handle = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 2.5, 10), new T.MeshStandardMaterial({ color: 0x5a3a1e, roughness: 0.7 })); handle.rotation.x = Math.PI / 2; handle.position.set(0, 0.28, 0.1); craft.add(handle);
    const brush = new T.Mesh(new T.ConeGeometry(0.28, 0.8, 10), new T.MeshStandardMaterial({ color: 0xcaa24a, roughness: 0.95, flatShading: true })); brush.rotation.x = -Math.PI / 2; brush.position.set(0, 0.28, 1.55); craft.add(brush);
    if(riders >= 2){ [[-0.42, 3], [0.42, 5]].forEach(([x, i]) => { const f = hero(env, i); f.rotation.y = Math.PI; f.scale.setScalar(0.8); f.position.set(x, -0.15, 0); craft.add(f); }); }
    else { const f = hero(env, 5); f.rotation.y = Math.PI; f.scale.setScalar(0.9); f.position.set(0, -0.15, 0); craft.add(f); }
    env.scene.add(craft);
    const pillars = []; let spawn = 0;
    return (t, dt) => {
      craft.position.y = Math.sin(t * 1.7) * 1.7; craft.rotation.z = Math.cos(t * 1.7) * 0.12;
      spawn -= dt; if(spawn <= 0){ spawn = 0.62; const gapH = 2.6, gapY = (FLOOR + gapH / 2 + 0.3) + Math.random() * ((CEIL - gapH / 2 - 0.3) - (FLOOR + gapH / 2 + 0.3));
        const topH = CEIL - (gapY + gapH / 2), botH = (gapY - gapH / 2) - FLOOR; const grp = new T.Group();
        const rm = new T.MeshStandardMaterial({ color: teal ? 0x2a3a4a : 0x3a2a4c, roughness: 0.95, flatShading: true });
        const top = new T.Mesh(new T.BoxGeometry(1.7, topH, 1.5), rm); top.position.y = CEIL - topH / 2; grp.add(top);
        const bot = new T.Mesh(new T.BoxGeometry(1.7, botH, 1.5), rm); bot.position.y = FLOOR + botH / 2; grp.add(bot);
        grp.position.z = -30; env.scene.add(grp); pillars.push(grp); }
      for(let i = pillars.length - 1; i >= 0; i--){ pillars[i].position.z += 13 * dt; if(pillars[i].position.z > 7){ env.scene.remove(pillars[i]); pillars.splice(i, 1); } }
    };
  }
  P.tandem = ctx => base(ctx, env => broomScene(env, true, 2));

  // Höllenflug — escape over the night graveyard: broom rises over gravestones, gates & a church.
  P.fly = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0c0a1a, 14, 44);
    const XW = 4.6; const stoneMat = new T.MeshStandardMaterial({ color: 0x8790a0, roughness: 0.95, flatShading: true });
    const wallMat = new T.MeshStandardMaterial({ color: 0x2a2436, roughness: 1, flatShading: true }), roofMat = new T.MeshStandardMaterial({ color: 0x3a1a24, roughness: 1, flatShading: true });
    const g = plane(env, 2 * XW + 6, 240, 0x141a12); g.rotation.x = -Math.PI / 2; g.position.z = -80; env.scene.add(g);
    const moon = new T.Mesh(new T.SphereGeometry(3.2, 18, 14), new T.MeshStandardMaterial({ color: 0xf0f4d0, emissive: 0xdfe6b0, emissiveIntensity: 1.3 })); moon.position.set(6, 11, -55); env.scene.add(moon);
    light(env, 0xdfe6c0, 0.5, 120, 6, 11, -50); light(env, 0xb48aff, 1.2, 14, 0, 0, 1.5);
    const box = (w, h, d, mat, x, y, z) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
    const rider = hero(env, 5); rider.rotation.y = Math.PI; rider.scale.setScalar(0.9); const craft = new T.Group();
    const handle = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 2.2, 10), new T.MeshStandardMaterial({ color: 0x5a3a1e, roughness: 0.7 })); handle.rotation.x = Math.PI / 2; handle.position.set(0, 0.28, 0.1); craft.add(handle);
    const brush = new T.Mesh(new T.ConeGeometry(0.26, 0.75, 10), new T.MeshStandardMaterial({ color: 0xcaa24a, roughness: 0.95, flatShading: true })); brush.rotation.x = -Math.PI / 2; brush.position.set(0, 0.28, 1.45); craft.add(brush);
    rider.position.set(0, -0.15, 0); craft.add(rider); env.scene.add(craft);
    // fellow fliers (other players / bots) share the screen
    const comps = [0, 2].map((ci) => { const c = new T.Group(); const f = hero(env, ci); f.rotation.y = Math.PI; f.scale.setScalar(0.68); f.position.set(0, -0.15, 0); c.add(f);
      const hh = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 1.8, 8), new T.MeshStandardMaterial({ color: 0x5a3a1e })); hh.rotation.x = Math.PI / 2; hh.position.set(0, 0.24, 0.1); c.add(hh); env.scene.add(c); return c; });
    const coinTex = (()=>{ const c=document.createElement('canvas'); c.width=c.height=128; const gg=c.getContext('2d');
      const gold='#ffce3e', goldHi='#ffef9c', goldLo='#c9820f', engrave='#7a4a08';
      const grd=gg.createRadialGradient(56,50,8,64,64,66); grd.addColorStop(0,goldHi); grd.addColorStop(0.55,gold); grd.addColorStop(1,goldLo);
      gg.fillStyle=grd; gg.beginPath(); gg.arc(64,64,63,0,7); gg.fill();
      gg.lineWidth=7; gg.strokeStyle='rgba(122,74,8,.75)'; gg.beginPath(); gg.arc(64,64,57,0,7); gg.stroke();
      function skull(cx,cy,s,col){ gg.fillStyle=col;
        gg.beginPath(); gg.moveTo(cx-0.50*s, cy-0.06*s);
        gg.bezierCurveTo(cx-0.56*s,cy-0.66*s, cx+0.56*s,cy-0.66*s, cx+0.50*s,cy-0.06*s);
        gg.lineTo(cx+0.40*s, cy+0.14*s); gg.lineTo(cx+0.27*s, cy+0.19*s); gg.lineTo(cx+0.22*s, cy+0.44*s);
        gg.lineTo(cx-0.22*s, cy+0.44*s); gg.lineTo(cx-0.27*s, cy+0.19*s); gg.lineTo(cx-0.40*s, cy+0.14*s); gg.closePath(); gg.fill();
        gg.fillStyle=goldLo;
        gg.beginPath(); gg.ellipse(cx-0.20*s,cy-0.10*s,0.14*s,0.16*s, 0.35,0,7); gg.fill();
        gg.beginPath(); gg.ellipse(cx+0.20*s,cy-0.10*s,0.14*s,0.16*s,-0.35,0,7); gg.fill();
        gg.beginPath(); gg.moveTo(cx,cy-0.01*s); gg.lineTo(cx-0.07*s,cy+0.13*s); gg.lineTo(cx+0.07*s,cy+0.13*s); gg.closePath(); gg.fill();
        gg.lineWidth=2.5; gg.strokeStyle=goldLo;
        for(let k=-2;k<=2;k++){ const tx2=cx+k*0.09*s; gg.beginPath(); gg.moveTo(tx2,cy+0.22*s); gg.lineTo(tx2,cy+0.44*s); gg.stroke(); } }
      skull(64,58,58,engrave); return new T.CanvasTexture(c); })();
    const coinMat = new T.MeshStandardMaterial({ color: 0xffffff, map: coinTex, emissive: 0xffffff, emissiveMap: coinTex, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.35 });
    const coin = (grp, x, y) => { const m = new T.Mesh(new T.CylinderGeometry(0.3, 0.3, 0.055, 16), coinMat); m.rotation.x = Math.PI / 2; m.position.set(x, y, 0); grp.add(m); };
    const items = []; let spawn = 0, n = 0;
    function spawnRow(){ const grp = new T.Group(); grp.position.z = -38; const kind = n % 3; n++;
      if(kind === 0){ for(let i = 0; i < 7; i++){ if(i === 3) continue; const gx = -XW + (i + 0.5) * (2 * XW / 7), h = 1.2 + Math.random() * 1.0; grp.add(box(0.75, h, 0.34, stoneMat, gx, h / 2, 0)); grp.add(box(0.8, 0.18, 0.38, stoneMat, gx, h, 0)); } coin(grp, 0, 1.4); }
      else if(kind === 1){ const ox = (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random() * 1.0), ow = 1.2, oy = 4.2, ph = oy + 1.2; grp.add(box(0.5, ph, 0.5, stoneMat, ox - ow, ph / 2, 0)); grp.add(box(0.5, ph, 0.5, stoneMat, ox + ow, ph / 2, 0)); grp.add(box(2 * ow + 0.5, 0.7, 0.5, stoneMat, ox, oy + 0.35, 0)); grp.add(box(0.22, 0.9, 0.22, stoneMat, ox, oy + 1.25, 0)); grp.add(box(0.6, 0.2, 0.22, stoneMat, ox, oy + 1.1, 0)); coin(grp, ox, 2.2); }
      else { const side = Math.random() < 0.5 ? -1 : 1, bw = 3, bh = 3.2, cx = side * (XW - bw / 2 + 0.4); grp.add(box(bw, bh, 3, wallMat, cx, bh / 2, 0));
        const roof = new T.Mesh(new T.ConeGeometry(bw * 0.72, 1.5, 4), roofMat); roof.rotation.y = Math.PI / 4; roof.position.set(cx, bh + 0.75, 0); grp.add(roof);
        grp.add(box(0.7, 2.2, 0.7, wallMat, cx, bh + 1.1, 0)); grp.add(box(0.22, 0.9, 0.22, stoneMat, cx, bh + 2.7, 0)); grp.add(box(0.6, 0.2, 0.22, stoneMat, cx, bh + 2.55, 0)); }
      env.scene.add(grp); items.push(grp); }
    return (t, dt) => {
      const px = Math.sin(t * 1.1) * 3.0, py = 2.4 + Math.sin(t * 0.8 + 1) * 1.5;
      craft.position.set(px, py, -3.8); craft.rotation.z = -Math.cos(t * 1.1) * 0.22; craft.rotation.x = -Math.cos(t * 0.8) * 0.14;
      comps.forEach((c, k) => { const ph = t * 1.0 + k * 2.3; c.position.set(Math.sin(ph) * 2.6 + (k ? 1.8 : -1.8), 2.5 + Math.cos(ph * 0.8) * 1.2, -6 - k * 2.4); c.rotation.z = -Math.cos(ph) * 0.2; });
      moon.material.emissiveIntensity = 1.2 + Math.sin(t * 2) * 0.2;
      spawn -= dt; if(spawn <= 0){ spawn = 1.1; spawnRow(); }
      for(let i = items.length - 1; i >= 0; i--){ items[i].position.z += 9 * dt; if(items[i].position.z > 9){ env.scene.remove(items[i]); items.splice(i, 1); } }
      env.camera.position.set(px * 0.3, py * 0.35 + 2.4, 7.2); env.camera.lookAt(px * 0.12, py * 0.45 + 0.5, -12);
    };
  });

  // Geisterjagd — hero at the bottom firing up at swooping bats & skulls.
  P.shoot = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x08161e, 12, 34);
    env.camera.position.set(0, 2.6, 5.2); env.camera.lookAt(0, 1.0, -10);
    const g = plane(env, 24, 40, 0x0e2230); g.rotation.x = -Math.PI / 2; g.position.z = -12; env.scene.add(g);
    const p = hero(env, 1); p.position.set(0, 0, 2.2); env.scene.add(p);
    const foes = [], shots = []; let sp = 0, fire = 0;
    return (t, dt) => {
      p.position.x = Math.sin(t * 1.6) * 1.6;
      sp -= dt; if(sp <= 0){ sp = 0.7; const e = emo(env, Math.random() < 0.5 ? '🦇' : '💀', 1.1); e.position.set(rnd(-3.5, 3.5), 1.3, -14); foes.push(e); env.scene.add(e); }
      fire -= dt; if(fire <= 0){ fire = 0.32; const s = glow(env, 0x4ad6ff, 0.16); s.position.set(p.position.x, 1, 2); shots.push(s); env.scene.add(s); }
      for(let i = foes.length - 1; i >= 0; i--){ foes[i].position.z += 4 * dt; foes[i].position.y = 1.3 + Math.sin(t * 4 + i) * 0.25; if(foes[i].position.z > 4){ env.scene.remove(foes[i]); foes.splice(i, 1); } }
      for(let i = shots.length - 1; i >= 0; i--){ shots[i].position.z -= 14 * dt; let hit = false;
        for(let j = foes.length - 1; j >= 0; j--){ if(Math.abs(foes[j].position.z - shots[i].position.z) < 0.9 && Math.abs(foes[j].position.x - shots[i].position.x) < 0.9){ env.scene.remove(foes[j]); foes.splice(j, 1); hit = true; break; } }
        if(hit || shots[i].position.z < -15){ env.scene.remove(shots[i]); shots.splice(i, 1); } }
    };
  });

  // Grufthorde — top-down-ish, hero centre, zombies close in from all sides, firing outward.
  P.horde = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0c1408, 16, 50); orbit(env, 8, 0.95, 0);
    const g = plane(env, 26, 26, 0x16220f); g.rotation.x = -Math.PI / 2; env.scene.add(g);
    const p = hero(env, 2); env.scene.add(p);
    const foes = [], shots = []; let sp = 0, fire = 0, aim = 0;
    return (t, dt) => {
      aim = t * 1.2; p.rotation.y = -aim;
      sp -= dt; if(sp <= 0){ sp = 0.4; const a = rnd(0, Math.PI * 2); const e = emo(env, '🧟', 0.9); e.position.set(Math.cos(a) * 9, 0.6, Math.sin(a) * 9); foes.push(e); env.scene.add(e); }
      fire -= dt; if(fire <= 0){ fire = 0.25; const s = glow(env, 0x7ad64a, 0.16); s.position.set(0, 0.6, 0); s.userData.d = new T.Vector3(Math.cos(-aim + Math.PI / 2), 0, Math.sin(-aim + Math.PI / 2)); shots.push(s); env.scene.add(s); }
      for(const e of foes){ const d = Math.atan2(-e.position.z, -e.position.x); e.position.x += Math.cos(d) * 1.6 * dt; e.position.z += Math.sin(d) * 1.6 * dt; }
      for(let i = shots.length - 1; i >= 0; i--){ const s = shots[i]; s.position.x += s.userData.d.x * 12 * dt; s.position.z += s.userData.d.z * 12 * dt; let hit = false;
        for(let j = foes.length - 1; j >= 0; j--){ if(foes[j].position.distanceTo(s.position) < 0.8){ env.scene.remove(foes[j]); foes.splice(j, 1); hit = true; break; } }
        if(hit || s.position.length() > 11){ env.scene.remove(s); shots.splice(i, 1); } }
      for(let i = foes.length - 1; i >= 0; i--){ if(foes[i].position.length() < 0.9){ env.scene.remove(foes[i]); foes.splice(i, 1); } }
    };
  });

  // Schießbude — first-person-ish gallery: three targets pop and get shot.
  P.range = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0a141c, 14, 46);
    env.camera.position.set(0, 1.6, 6); env.camera.lookAt(0, 1.5, -6);
    const g = plane(env, 24, 24, 0x0e2230); g.rotation.x = -Math.PI / 2; env.scene.add(g);
    const spots = [-3, 0, 3].map(x => { const tg = emo(env, '🎯', 1.4); tg.position.set(x, 1.8, -6); tg.userData.on = 0; tg.scale.setScalar(0.01); env.scene.add(tg); return tg; });
    const shots = []; let pick = 0, fire = 0;
    return (t, dt) => {
      pick -= dt; if(pick <= 0){ pick = 0.9; spots[Math.floor(rnd(0, 3))].userData.on = 1.2; }
      spots.forEach(s => { s.userData.on = Math.max(0, s.userData.on - dt); const sc = s.userData.on > 0 ? 1.4 : 0.01; s.scale.x += (sc - s.scale.x) * Math.min(1, dt * 12); s.scale.y = s.scale.x; });
      fire -= dt; if(fire <= 0){ fire = 0.5; const live = spots.filter(s => s.userData.on > 0.2); if(live.length){ const tg = live[0]; const b = glow(env, 0xff5a4a, 0.16); b.position.set(0, 1.2, 5); b.userData.tg = tg; shots.push(b); env.scene.add(b); } }
      for(let i = shots.length - 1; i >= 0; i--){ const b = shots[i], tg = b.userData.tg; b.position.lerp(tg.position, Math.min(1, dt * 10)); if(b.position.distanceTo(tg.position) < 0.4){ tg.userData.on = 0; env.scene.remove(b); shots.splice(i, 1); } }
    };
  });

  // Geister-Duell — third-person chase behind the player, trading shots with a rival.
  P.duel = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0a1420, 14, 46);
    env.camera.position.set(0, 3.2, 4.4); env.camera.lookAt(0, 1, -4);
    const g = plane(env, 30, 30, 0x101c26); g.rotation.x = -Math.PI / 2; env.scene.add(g);
    const me = hero(env, 1); me.rotation.y = Math.PI; env.scene.add(me);
    const foe = hero(env, 0); env.scene.add(foe);
    const shots = []; let fire = 0;
    return (t, dt) => {
      me.position.x = Math.sin(t * 1.6) * 1.2;
      foe.position.set(Math.sin(t * 1.2) * 2.6, 0, -6 + Math.sin(t * 0.8) * 1.4); foe.lookAt(me.position.x, 0, me.position.z);
      fire -= dt; if(fire <= 0){ fire = 0.5; const up = Math.random() < 0.5; const s = glow(env, up ? 0x4ad6ff : 0xff5a4a, 0.16);
        const from = up ? me : foe, to = up ? foe : me; s.position.copy(from.position).setY(1); s.userData.to = to; shots.push(s); env.scene.add(s); }
      for(let i = shots.length - 1; i >= 0; i--){ const s = shots[i]; const tp = s.userData.to.position.clone().setY(1); s.position.lerp(tp, Math.min(1, dt * 6)); if(s.position.distanceTo(tp) < 0.5){ env.scene.remove(s); shots.splice(i, 1); } }
    };
  });

  // Seelen-Irrgarten — Ich-Sicht durch einen Stein-Kerker mit Holzdecke auf die Holztür am Ausgang zu,
  // ein roter Teppich führt hin (wie das Spiel seit 2026-10-22).
  P.maze = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0b0906, 2, 15);
    env.camera.position.set(0, 1.3, 0); env.camera.lookAt(0, 1.2, -6);
    env.scene.add(new T.HemisphereLight(0xb09a80, 0x1a120a, 0.5));
    light(env, 0xffc890, 1.0, 7, 0, 1.6, 0.5);
    const floorT = canvasTex(env, 'mzFloor', 128, 128, g => { g.fillStyle = '#2a2622'; g.fillRect(0, 0, 128, 128);
      for(let y = 0; y < 2; y++) for(let x = 0; x < 2; x++){ const v = 70 + Math.random() * 30 | 0; g.fillStyle = `rgb(${v},${v - 6},${v - 14})`; g.fillRect(x * 64 + 3, y * 64 + 3, 58, 58); } }, [2, 30]);
    const wallT = canvasTex(env, 'mzWall', 128, 128, g => { g.fillStyle = '#231d18'; g.fillRect(0, 0, 128, 128);
      for(let y = 0; y < 6; y++) for(let x = -1; x < 3; x++){ const v = 78 + Math.random() * 34 | 0; g.fillStyle = `rgb(${v},${v - 8},${v - 18})`; g.fillRect(x * 52 + (y % 2 ? 26 : 0) + 2, y * 21 + 2, 48, 18); } }, [1, 1]);
    const woodT = canvasTex(env, 'mzWood', 128, 128, g => { for(let i = 0; i < 6; i++){ const v = 60 + Math.random() * 26 | 0; g.fillStyle = `rgb(${v + 30},${v + 8},${v - 20})`; g.fillRect(i * 22, 0, 21, 128); g.fillStyle = 'rgba(10,6,2,.7)'; g.fillRect(i * 22 + 20, 0, 2, 128); } }, [2, 15]);
    const fl = new T.Mesh(new T.PlaneGeometry(2.8, 60), new T.MeshStandardMaterial({ map: floorT, roughness: 1 })); fl.rotation.x = -Math.PI / 2; fl.position.z = -24; env.scene.add(fl);
    const ce = new T.Mesh(new T.PlaneGeometry(2.8, 60), new T.MeshStandardMaterial({ map: woodT, roughness: 1 })); ce.rotation.x = Math.PI / 2; ce.position.set(0, 2.6, -24); env.scene.add(ce);
    const wm = new T.MeshStandardMaterial({ map: wallT, roughness: 1 });
    const segs = [];
    for(let i = 0; i < 7; i++){ const z = 2 - i * 2;
      const L = new T.Mesh(new T.BoxGeometry(0.3, 2.6, 2), wm); L.position.set(-1.4, 1.3, z); env.scene.add(L); segs.push(L);
      const R = new T.Mesh(new T.BoxGeometry(0.3, 2.6, 2), wm); R.position.set(1.4, 1.3, z); env.scene.add(R); segs.push(R); }
    const carpet = plane(env, 1.1, 60, 0x8a1418, 0.9); carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, 0.01, -24); env.scene.add(carpet);
    [-0.6, 0.6].forEach(x => { const tr = plane(env, 0.08, 60, 0xd4a640, 0.5); tr.rotation.x = -Math.PI / 2; tr.position.set(x, 0.012, -24); env.scene.add(tr); });
    // Holztür am Ende: Rahmen, zwei aufgeschwungene Flügel, warmer Schein dahinter.
    const door = new T.Group(); door.position.set(0, 0, -11); env.scene.add(door);
    const wood = new T.MeshStandardMaterial({ map: woodT, color: 0xb08860, roughness: 0.9 }), iron = new T.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.6, metalness: 0.5 });
    [-1.05, 1.05].forEach(x => { const p = new T.Mesh(new T.BoxGeometry(0.22, 2.4, 0.3), wood); p.position.set(x, 1.2, 0); door.add(p); });
    const lintel = new T.Mesh(new T.BoxGeometry(2.4, 0.25, 0.3), wood); lintel.position.set(0, 2.45, 0); door.add(lintel);
    [-1, 1].forEach(sd => { const piv = new T.Group(); piv.position.set(sd * 0.95, 0, 0); piv.rotation.y = sd * 1.1; door.add(piv);
      const leaf = new T.Mesh(new T.BoxGeometry(0.95, 2.2, 0.08), wood); leaf.position.set(-sd * 0.475, 1.1, 0); piv.add(leaf);
      [0.5, 1.7].forEach(y => { const band = new T.Mesh(new T.BoxGeometry(0.9, 0.08, 0.1), iron); band.position.set(-sd * 0.475, y, 0); piv.add(band); }); });
    const glowP = new T.Mesh(new T.PlaneGeometry(1.9, 2.25), new T.MeshBasicMaterial({ color: 0xffb860 })); glowP.position.set(0, 1.12, -0.2); door.add(glowP);
    light(env, 0xffa040, 1.8, 10, 0, 1.4, -9.5);
    return (t, dt) => {
      for(const sg of segs){ sg.position.z += 1.6 * dt; if(sg.position.z > 3) sg.position.z -= 14; }
      glowP.material.color.setHSL(0.08, 1, 0.55 + Math.sin(t * 3) * 0.08);
      env.camera.position.x = Math.sin(t * 0.7) * 0.25;
    };
  });

  // Höllenrennen — chase-cam kart race on a neon track.
  P.race = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x140e22, 26, 85);
    env.camera.position.set(0, 3.2, 7); env.camera.lookAt(0, 0.6, -6);
    const track = plane(env, 40, 40, 0x241826); track.rotation.x = -Math.PI / 2; env.scene.add(track);
    const road = plane(env, 6, 40, 0x120a16); road.rotation.x = -Math.PI / 2; road.position.y = 0.01; env.scene.add(road);
    const karts = [0, 1, 2].map(i => { const k = emo(env, '🏎️', 1.5); k.position.set(-2 + i * 2, 0.7, -2 - i * 1.2); env.scene.add(k); return k; });
    const stripes = []; for(let i = 0; i < 10; i++){ const s = plane(env, 0.3, 1.4, 0xffd24a, 0.6); s.rotation.x = -Math.PI / 2; s.position.set(0, 0.02, -i * 4); env.scene.add(s); stripes.push(s); }
    return (t, dt) => {
      karts.forEach((k, i) => { k.position.x = (-2 + i * 2) + Math.sin(t * 1.5 + i) * 0.6; k.position.y = 0.7 + Math.abs(Math.sin(t * 10 + i)) * 0.05; });
      stripes.forEach(s => { s.position.z += 14 * dt; if(s.position.z > 8) s.position.z -= 40; });
    };
  });

  // Höllenbrücke — von oben: Holzbrücke mit Laternen hoch über einem Waldtal, Studio-Buggys in
  // Spielerfarbe (Leuchtring + Fahrer) fahren drüber (wie das Spiel seit 2026-10-22).
  P.bridge = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0b1014, 12, 40);
    env.camera.position.set(0, 11, 3.5); env.camera.lookAt(0, 0, 0);
    env.scene.add(new T.HemisphereLight(0x8a7ab0, 0x140b08, 0.8));
    const sun = new T.DirectionalLight(0xffe0b0, 0.8); sun.position.set(6, 20, 4); env.scene.add(sun);
    const plankT = canvasTex(env, 'brPlank', 128, 128, g => { for(let i = 0; i < 6; i++){ const v = 50 + Math.random() * 30 | 0; g.fillStyle = `rgb(${v + 40},${v + 18},${v - 6})`; g.fillRect(0, i * 22, 128, 21); g.fillStyle = 'rgba(12,7,3,.75)'; g.fillRect(0, i * 22 + 20, 128, 2); } }, [1, 1]);
    // Waldtal tief unten
    const ground = plane(env, 60, 60, 0x1c2a1a); ground.rotation.x = -Math.PI / 2; ground.position.y = -9; env.scene.add(ground);
    const pine = new T.MeshStandardMaterial({ color: 0x1f4a2a, roughness: 1, flatShading: true }), bark = new T.MeshStandardMaterial({ color: 0x3a2618 });
    for(let i = 0; i < 26; i++){ const x = rnd(-14, 14), z = rnd(-12, 12); if(Math.abs(x - Math.sin(z * 0.27) * 3) < 3) continue;
      const tr = new T.Group(); tr.position.set(x, -9, z); const h = rnd(1.6, 3);
      const c = new T.Mesh(new T.ConeGeometry(h * 0.4, h, 7), pine); c.position.y = h * 0.5 + 0.4; tr.add(c);
      const st = new T.Mesh(new T.CylinderGeometry(0.08, 0.12, 0.5, 5), bark); st.position.y = 0.25; tr.add(st); env.scene.add(tr); }
    const flies = []; for(let i = 0; i < 14; i++){ const f = new T.Mesh(new T.SphereGeometry(0.07, 6, 5), new T.MeshBasicMaterial({ color: 0xd6ff70 })); f.position.set(rnd(-10, 10), rnd(-7, -3), rnd(-10, 10)); f.userData.p = rnd(0, 6); env.scene.add(f); flies.push(f); }
    // Brücke
    const deckM = new T.MeshStandardMaterial({ map: plankT, color: 0x9a8070, roughness: 0.95 }), beam = new T.MeshStandardMaterial({ color: 0x4a3018, roughness: 1 });
    const lampM = new T.MeshBasicMaterial({ color: 0xffa638 }); const cx = z => Math.sin(z * 0.27) * 3;
    for(let i = -6; i <= 6; i++){ const z = i * 1.8, x = cx(z);
      const seg = new T.Mesh(new T.BoxGeometry(4, 0.15, 1.85), deckM); seg.position.set(x, -0.08, z); seg.rotation.y = Math.atan(Math.cos(z * 0.27) * 0.81); env.scene.add(seg);
      [1, -1].forEach(sd => { const ang = Math.atan(Math.cos(z * 0.27) * 0.81), ox = Math.cos(ang) * 2.05 * sd, oz = -Math.sin(ang) * 2.05 * sd; const r = new T.Mesh(new T.BoxGeometry(0.18, 0.2, 1.95), beam); r.position.set(x + ox, 0.05, z + oz); r.rotation.y = ang; env.scene.add(r);
        if(i % 2 === 0){ const lp = new T.Mesh(new T.SphereGeometry(0.13, 8, 6), lampM); lp.position.set(x + ox, 0.45, z + oz); env.scene.add(lp); } }); }
    // Buggys
    const cars = [0, 1, 2].map(i => { const g = new T.Group(); env.scene.add(g);
      const fig = hero(env, i * 3 + 1);
      const ring = new T.Mesh(new T.RingGeometry(0.75, 1.1, 24), new T.MeshBasicMaterial({ color: [0x8ee03a, 0x4ad6ff, 0xff5aa0][i], transparent: true, opacity: 0.6, blending: T.AdditiveBlending, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; g.add(ring);
      fig.scale.multiplyScalar(0.7); fig.position.set(0, 0.6, -0.25); g.add(fig);
      loadGLB(env, '../../modelle/wuesten-buggy.glb', 2.3, (root, mixer) => { const col = new T.Color([0x8ee03a, 0x4ad6ff, 0xff5aa0][i]);
        root.traverse(n => { if(n.isMesh && n.material){ n.material = n.material.clone(); if(n.material.color) n.material.color.lerp(col, 0.42); if(n.material.emissive){ n.material.emissive.copy(col); n.material.emissiveIntensity = 0.4; } } });
        g.add(root); g.userData.mixer = mixer; });
      return g; });
    return (t, dt) => {
      cars.forEach((g, i) => { const z = 11 - ((t * 3.2 + i * 2.6) % 22), x = cx(z) + [-0.9, 0.9, 0][i];
        const nz = z - 0.3, nx = cx(nz) + [-0.9, 0.9, 0][i]; g.position.set(x, 0, z); g.rotation.y = Math.atan2(nx - x, nz - z);
        if(g.userData.mixer) g.userData.mixer.update(dt); });
      flies.forEach(f => { f.position.y += Math.sin(t * 2 + f.userData.p) * dt * 0.4; f.material.color.setHSL(0.22, 1, 0.45 + Math.sin(t * 5 + f.userData.p) * 0.2); });
    };
  });

  // Höllen-Boxen — ring with rope posts; two figures bump, one gets knocked out.
  P.box = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x1a0a12, 16, 52);
    env.camera.position.set(0, 4, 6); env.camera.lookAt(0, 0.6, 0);
    const ring = plane(env, 8, 8, 0x3a1414); ring.rotation.x = -Math.PI / 2; env.scene.add(ring);
    [[0, -4], [0, 4], [-4, 0], [4, 0]].forEach(([x, z]) => { const r = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 8), new T.MeshStandardMaterial({ color: 0xff5a4a, emissive: 0xff3a2a, emissiveIntensity: 0.5 })); r.rotation.z = z === 0 ? 0 : Math.PI / 2; r.rotation.x = z === 0 ? Math.PI / 2 : 0; r.position.set(x, 0.7, z); env.scene.add(r); });
    const a = hero(env, 0), b = hero(env, 3); env.scene.add(a); env.scene.add(b);
    return (t, dt) => {
      const ph = t % 3;
      a.position.set(Math.sin(t * 3) * 1.2 - 0.6, 0, Math.cos(t * 2) * 0.6); a.lookAt(b.position.x, 0, b.position.z);
      if(ph < 2){ b.position.set(Math.sin(t * 3 + 1) * 1.2 + 0.6, 0, -Math.cos(t * 2) * 0.6); b.rotation.z = 0; }
      else { const k = ph - 2; b.position.x += 6 * dt; b.position.y = Math.sin(k * Math.PI) * 1.5; b.rotation.z += dt * 8; }
    };
  });

  // Klingensturm — angled overhead; two figures dash and clash laser blades.
  P.saber = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x080614, 14, 46); orbit(env, 8, 0.9, 0.6);
    const g = plane(env, 18, 18, 0x141028); g.rotation.x = -Math.PI / 2; env.scene.add(g);
    const a = hero(env, 1), b = hero(env, 0); env.scene.add(a); env.scene.add(b);
    const bladeA = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 1.4), new T.MeshStandardMaterial({ color: 0x5ce0ff, emissive: 0x5ce0ff, emissiveIntensity: 1.4 })); a.add(bladeA); bladeA.position.set(0.3, 0.6, 0.4); bladeA.rotation.z = 0.6;
    const bladeB = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 1.4), new T.MeshStandardMaterial({ color: 0xff4a6a, emissive: 0xff4a6a, emissiveIntensity: 1.4 })); b.add(bladeB); bladeB.position.set(0.3, 0.6, 0.4); bladeB.rotation.z = 0.6;
    const spark = glow(env, 0xffffff, 0.3, 2); spark.visible = false; env.scene.add(spark);
    return (t, dt) => {
      const ph = t % 2.4, close = ph < 1.2 ? ph / 1.2 : (2.4 - ph) / 1.2;
      a.position.set(-2 + close * 1.4, 0, Math.sin(t) * 0.4); b.position.set(2 - close * 1.4, 0, -Math.sin(t) * 0.4);
      a.lookAt(b.position.x, 0, b.position.z); b.lookAt(a.position.x, 0, a.position.z);
      spark.visible = close > 0.85; if(spark.visible){ spark.position.set(0, 0.7, 0); spark.scale.setScalar(0.5 + Math.random()); }
    };
  });

  // Lava-Insel — angled view of a shrinking rock island over glowing lava; fireballs fly.
  P.lava = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x200602, 18, 60); orbit(env, 9, 0.7, 0.5);
    const lava = plane(env, 40, 40, 0xff5a10, 0.5); lava.rotation.x = -Math.PI / 2; lava.position.y = -0.4; lava.material.emissive = new T.Color(0xff4a08); lava.material.emissiveIntensity = 0.9; env.scene.add(lava);
    const isle = new T.Mesh(new T.CylinderGeometry(3, 3.4, 0.6, 12), new T.MeshStandardMaterial({ color: 0x5a4a34, roughness: 1 })); env.scene.add(isle);
    // palms on the far rim, like the real island (children of the isle, so they shrink with it)
    const trunkM = new T.MeshStandardMaterial({ color: 0x76502f, roughness: 1 }), leafM = new T.MeshStandardMaterial({ color: 0x4a9a3e, roughness: 0.85 });
    [[-2.3, -1.2], [2.2, -1.5], [0.3, -2.5]].forEach(([x, z]) => { const pg = new T.Group();
      const tr = new T.Mesh(new T.CylinderGeometry(0.06, 0.09, 1.4, 6), trunkM); tr.position.y = 0.7; pg.add(tr);
      for(let i = 0; i < 6; i++){ const lf = new T.Mesh(new T.ConeGeometry(0.16, 0.9, 4), leafM), ry = i / 6 * 6.283;
        lf.rotation.order = 'YXZ'; lf.rotation.y = ry; lf.rotation.x = 1.9; lf.scale.z = 0.3; lf.position.set(Math.sin(ry) * 0.38, 1.33, Math.cos(ry) * 0.38); pg.add(lf); }
      pg.position.set(x, 0.3, z); isle.add(pg); });
    const a = hero(env, 0), b = hero(env, 2); a.position.set(-1.2, 0.3, 0); b.position.set(1.2, 0.3, 0); env.scene.add(a); env.scene.add(b);
    const balls = []; let fire = 0;
    return (t, dt) => {
      a.position.x = -1.2 + Math.sin(t * 1.5) * 0.6; b.position.x = 1.2 + Math.cos(t * 1.3) * 0.6; a.lookAt(b.position.x, 0.3, b.position.z);
      isle.scale.setScalar(Math.max(0.5, 1 - (t % 6) / 12));
      fire -= dt; if(fire <= 0){ fire = 0.8; const s = glow(env, 0xff8a2a, 0.24); s.position.copy(a.position).setY(0.6); s.userData.d = b.position.clone().sub(a.position).normalize(); balls.push(s); env.scene.add(s); }
      for(let i = balls.length - 1; i >= 0; i--){ balls[i].position.addScaledVector(balls[i].userData.d, 7 * dt); if(balls[i].position.length() > 5){ env.scene.remove(balls[i]); balls.splice(i, 1); } }
    };
  });

  // Edelstein-Mine — angled overhead grid of dirt mounds with a purple rim; a miner digs, gems pop.
  P.gem = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0f0a1c, 14, 40); orbit(env, 9, 0.85, 0.3);
    const GN = 7, TS = 1.5, half = GN * TS / 2;
    const fl = plane(env, GN * TS + 2, GN * TS + 2, 0x1a1230); fl.rotation.x = -Math.PI / 2; env.scene.add(fl);
    const rim = new T.Mesh(new T.TorusGeometry(half + 0.8, 0.08, 8, 48), new T.MeshStandardMaterial({ color: 0x8a5cff, emissive: 0x4a2acc, emissiveIntensity: 0.8 })); rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; env.scene.add(rim);
    const moundMat = new T.MeshStandardMaterial({ color: 0x5a3a26, roughness: 1, flatShading: true }); const tiles = [];
    for(let r = 0; r < GN; r++) for(let c = 0; c < GN; c++){ const cx = -half + TS / 2 + c * TS, cz = -half + TS / 2 + r * TS;
      const m = new T.Mesh(new T.ConeGeometry(TS * 0.42, 0.45, 6), moundMat); m.position.set(cx, 0.22, cz); m.rotation.y = Math.random(); env.scene.add(m); tiles.push({ cx, cz, m, dug: false }); }
    const miner = hero(env, 5); miner.scale.setScalar(0.8); env.scene.add(miner);
    const pick = new T.Group(); const ph = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 0.7, 6), new T.MeshStandardMaterial({ color: 0x6a4a2a })); ph.position.y = 0.35;
    const pk = new T.Mesh(new T.BoxGeometry(0.5, 0.1, 0.12), new T.MeshStandardMaterial({ color: 0xbfc7d0, metalness: 0.6, roughness: 0.4 })); pk.position.y = 0.7; pick.add(ph); pick.add(pk); pick.position.set(0.24, 0.6, 0.24); pick.rotation.x = -0.5; miner.add(pick);
    const cols = [0xb060ff, 0x50a0ff, 0x40e08a, 0xffffff, 0xff5aa0]; const gems = []; let dig = 0;
    return (t, dt) => {
      const mx = Math.cos(t * 0.8) * (half - 1), mz = Math.sin(t * 1.1) * (half - 1);
      miner.position.set(mx, 0, mz); miner.rotation.y = -t * 0.9;
      dig -= dt; if(dig <= 0){ dig = 0.4; let best = null, bd = 1e9; for(const ti of tiles){ if(ti.dug) continue; const d = (ti.cx - mx) ** 2 + (ti.cz - mz) ** 2; if(d < bd){ bd = d; best = ti; } }
        if(best && bd < 3){ best.dug = true; best.m.visible = false; const col = cols[Math.floor(rnd(0, cols.length))];
          const gg = new T.Mesh(new T.OctahedronGeometry(0.32), new T.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.4 })); gg.position.set(best.cx, 0.5, best.cz); env.scene.add(gg); gems.push({ mesh: gg, vy: 1.8, life: 0.9 }); } }
      for(let i = gems.length - 1; i >= 0; i--){ const gg = gems[i]; gg.mesh.position.y += gg.vy * dt; gg.vy -= 3 * dt; gg.mesh.rotation.y += dt * 4; gg.life -= dt; if(gg.life <= 0){ env.scene.remove(gg.mesh); gems.splice(i, 1); } }
    };
  });

  // Fang das Gespenst — top-down, a figure flees among pillars while ghosts chase.
  P.tag = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0a0c1e, 16, 50); orbit(env, 9, 0.85, 0);
    const g = plane(env, 24, 24, 0x121a28); g.rotation.x = -Math.PI / 2; env.scene.add(g);
    for(let i = 0; i < 5; i++){ const c = new T.Mesh(new T.CylinderGeometry(0.4, 0.4, 2), new T.MeshStandardMaterial({ color: 0x2a3448 })); c.position.set(rnd(-4, 4), 1, rnd(-4, 4)); env.scene.add(c); }
    const p = hero(env, 1); env.scene.add(p);
    const ghosts = [0, 1, 2].map(() => { const gh = emo(env, '👻', 1.2); env.scene.add(gh); return gh; });
    return (t, dt) => {
      p.position.set(Math.cos(t * 1.2) * 3.2, 0, Math.sin(t * 1.5) * 3.2); p.rotation.y = -t * 1.2;
      ghosts.forEach((gh, i) => { const lag = t - 0.5 - i * 0.35; gh.position.set(Math.cos(lag * 1.2) * 3.2, 0.8, Math.sin(lag * 1.5) * 3.2); });
    };
  });

  // Revierkampf — angled top-down grid floor a figure paints in its colour.
  P.paint = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0a0714, 12, 40);
    const dist = 9; env.camera.position.set(0, dist * 0.9, dist * 0.6); env.camera.lookAt(0, 0, 0);
    const N = 8, cell = 1, base0 = 0x241830, grid = [];
    for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){ const c = plane(env, cell * 0.94, cell * 0.94, base0, 0.9); c.rotation.x = -Math.PI / 2; c.position.set((x - N / 2 + 0.5) * cell, 0, (y - N / 2 + 0.5) * cell); env.scene.add(c); grid.push(c); }
    const p = hero(env, 2); p.scale.setScalar(0.7); env.scene.add(p); const col = new T.Color(0x8ee03a);
    return (t, dt) => {
      const gx = Math.floor((Math.sin(t * 0.8) * 0.5 + 0.5) * N), gy = Math.floor((Math.sin(t * 1.3) * 0.5 + 0.5) * N);
      p.position.set((gx - N / 2 + 0.5) * cell, 0, (gy - N / 2 + 0.5) * cell); p.rotation.y = t;
      const idx = gy * N + gx; if(grid[idx]) grid[idx].material.color.copy(col);
    };
  });

  P.__default = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x140a1e, 10, 30); light(env, 0xff2d4a, 1.4, 14, 0, 3, 3);
    env.camera.position.set(0, 1.6, 5); env.camera.lookAt(0, 0.9, 0);
    const p = hero(env, Math.floor(rnd(0, 6))); env.scene.add(p);
    return (t) => { p.rotation.y = Math.sin(t) * 0.5; };
  });

  // ======================================================================
  //  2D scenes — flat, matching the real DOM/canvas games
  // ======================================================================
  function fillBG(g, W, H, c){ g.fillStyle = c; g.fillRect(0, 0, W, H); }
  function emojiText(g, e, x, y, size){ g.font = size + 'px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, x, y); }

  // Sensenmann-Duell — dark card; the skull flashes "JETZT!" then resets.
  P.draw = ctx => base2D(ctx, () => (g, t, dt, W, H) => {
    const ph = t % 2.6, go = ph > 1.8;
    fillBG(g, W, H, go ? '#5a0f16' : '#180810');
    emojiText(g, go ? '💀' : '🕯️', W / 2, H * 0.42, Math.round(H * 0.36));
    if(go){ g.fillStyle = '#ff6a5a'; g.font = '800 ' + Math.round(H * 0.15) + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('JETZT!', W / 2, H * 0.82); }
  });

  // Seelen-Angeln — horizontal timing track with a green centre zone and a sweeping needle.
  P.fish = ctx => base2D(ctx, () => (g, t, dt, W, H) => {
    fillBG(g, W, H, '#06161e');
    const y = H * 0.52, th = H * 0.2, x0 = W * 0.1, x1 = W * 0.9, ww = x1 - x0;
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x0, y - th / 2, ww, th);
    const zw = ww * 0.16; g.fillStyle = 'rgba(120,255,150,.45)'; g.fillRect(W / 2 - zw / 2, y - th / 2, zw, th);
    const pos = Math.sin(t * 2.2) * 0.5 + 0.5, nx = x0 + pos * ww, near = Math.abs(pos - 0.5) < 0.08;
    g.fillStyle = near ? '#9be86a' : '#ffd24a'; g.fillRect(nx - 2, y - th / 2 - 6, 4, th + 12);
    emojiText(g, '🎣', W / 2, H * 0.2, Math.round(H * 0.18));
  });

  // Fluch-Sequenz — a 3×2 grid of rune cells lighting one at a time.
  P.simon = ctx => base2D(ctx, () => {
    const RUNES = ['🔮', '💀', '🕯️', '🦇', '🕸️', '⚰️'], COLORS = ['#b060ff', '#ff5a6a', '#ffd24a', '#4ad6ff', '#8affc0', '#ff9a3a'];
    return (g, t, dt, W, H) => {
      fillBG(g, W, H, '#0c081c'); const cols = 3, rows = 2, pad = Math.min(W, H) * 0.06;
      const cw = (W - pad * (cols + 1)) / cols, ch = (H - pad * (rows + 1)) / rows, active = Math.floor(t * 1.6) % 6;
      for(let i = 0; i < 6; i++){ const c = i % cols, r = Math.floor(i / cols), x = pad + c * (cw + pad), y = pad + r * (ch + pad), on = i === active;
        g.fillStyle = on ? COLORS[i] : 'rgba(255,255,255,.06)'; g.strokeStyle = COLORS[i]; g.lineWidth = on ? 3 : 1.5;
        roundRectPath(g, x, y, cw, ch, Math.min(cw, ch) * 0.22); g.fill(); g.stroke();
        g.globalAlpha = on ? 1 : 0.75; emojiText(g, RUNES[i], x + cw / 2, y + ch / 2, Math.round(Math.min(cw, ch) * 0.55)); g.globalAlpha = 1; }
    };
  });

  // Kürbis-Bombe — big pumpkin with a shrinking fuse bar and lives; flashes on the boom.
  P.bomb = ctx => base2D(ctx, () => (g, t, dt, W, H) => {
    const ph = t % 2.4, boom = ph > 2.0, fuse = Math.max(0, 1 - ph / 2.0);
    fillBG(g, W, H, boom ? '#3a0f0a' : '#180810');
    g.fillStyle = '#ff5a6a'; g.font = Math.round(H * 0.11) + 'px serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('❤❤❤', W * 0.08, H * 0.08);
    emojiText(g, boom ? '💥' : '🎃', W / 2, H * 0.46, Math.round(H * 0.34));
    const bw = W * 0.6, bx = (W - bw) / 2, by = H * 0.8;
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(bx, by, bw, H * 0.05);
    g.fillStyle = fuse > 0.3 ? '#ffb04a' : '#ff4a3a'; g.fillRect(bx, by, bw * fuse, H * 0.05);
  });

  // Toten-Trommel — three lanes, a purple hit line with targets, skulls falling to it.
  P.drum = ctx => base2D(ctx, () => {
    let notes = [], spawn = 0;
    return (g, t, dt, W, H) => {
      spawn -= dt; if(spawn <= 0){ spawn = 0.5; notes.push({ lane: Math.floor(Math.random() * 3), y: -0.1 }); }
      const hy = H * 0.82, fall = H * 0.9;
      for(const n of notes) n.y += fall * dt / H; notes = notes.filter(n => n.y < 1.15);
      fillBG(g, W, H, '#0c081c');
      for(let i = 0; i < 3; i++){ g.fillStyle = i % 2 ? 'rgba(255,255,255,.03)' : 'rgba(255,255,255,.06)'; g.fillRect(W * i / 3, 0, W / 3, H); }
      g.strokeStyle = '#b090ff'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, hy); g.lineTo(W, hy); g.stroke();
      for(let i = 0; i < 3; i++){ g.globalAlpha = 0.5; g.beginPath(); g.arc(W * (i + 0.5) / 3, hy, Math.min(W / 3, 64) * 0.28, 0, 7); g.strokeStyle = '#c9b0ff'; g.lineWidth = 2.5; g.stroke(); g.globalAlpha = 1; }
      for(const n of notes) emojiText(g, '💀', W * (n.lane + 0.5) / 3, n.y * H, Math.round(Math.min(W / 3, H * 0.16)));
    };
  });

  // Knochenturm — bone slabs stacked upward with one sliding slab that drops.
  P.tower = ctx => base2D(ctx, () => {
    let stack = null, act = null, drop = null, floor = 0;
    return (g, t, dt, W, H) => {
      const BH = Math.max(12, H * 0.09), topY = H * 0.32, sw = W * 0.4;
      if(!stack){ stack = [{ x: W * 0.3, w: sw }]; act = { x: 0, w: sw, dir: 1 }; }
      if(drop){ drop.y += H * 1.6 * dt; if(drop.y >= drop.ty){ stack.push({ x: drop.x, w: drop.w }); floor++; if(stack.length > 8) stack.shift(); drop = null; act = { x: 0, w: sw, dir: 1 }; } }
      else { act.x += act.dir * W * 0.5 * dt; if(act.x <= 0){ act.x = 0; act.dir = 1; } else if(act.x + act.w >= W){ act.x = W - act.w; act.dir = -1; }
        if(Math.abs(act.x - stack[stack.length - 1].x) < W * 0.02 || Math.random() < dt * 0.5){ drop = { x: act.x, w: act.w, y: topY, ty: topY + BH }; } }
      fillBG(g, W, H, '#160f08');
      for(let k = stack.length - 1, row = 1; k >= 0 && row < H / BH + 1; k--, row++) slab(g, stack[k].x, topY + row * BH, stack[k].w, BH);
      if(drop) slab(g, drop.x, drop.y, drop.w, BH); else slab(g, act.x, topY, act.w, BH);
    };
    function slab(g, x, y, w, BH){ g.fillStyle = '#e8e0d0'; g.strokeStyle = '#8a7f66'; g.lineWidth = 2; roundRectPath(g, x, y, w, BH, Math.min(9, BH / 2)); g.fill(); g.stroke(); }
  });

  // Seiltanz — horizon, a juggler on a tilting balance pole, a progress bar up top.
  // Seiltanz — a walker inches along a rope high over the void, pole level, a raven ahead.
  P.rope = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x130a22, 12, 42);
    env.camera.position.set(0, 2.55, 6.3); env.camera.lookAt(0, 0.85, -10);
    env.scene.add(new T.AmbientLight(0x8a7bd6, 0.45));
    light(env, 0xffd9a0, 0.9, 12, 0, 3.2, 2.5);
    // the drop: a floor and gravestones far below, scrolling past
    const fl = plane(env, 60, 260, 0x1a1026); fl.rotation.x = -Math.PI / 2; fl.position.set(0, -13, -90); env.scene.add(fl);
    const gm = new T.MeshStandardMaterial({ color: 0x4a4066, roughness: 1, flatShading: true });
    const gg = new T.BoxGeometry(1.6, 2.4, 0.5), graves = [];
    for(let i = 0; i < 14; i++){ const m = new T.Mesh(gg, gm);
      m.position.set(rnd(-9, 9), -12, -i * 9 - 4); m.rotation.y = Math.random(); env.scene.add(m); graves.push(m); }
    // the rope + the marks that carry the sense of motion
    const rig = new T.Group(); env.scene.add(rig);
    const rope = new T.Mesh(new T.CylinderGeometry(0.055, 0.055, 200, 8), new T.MeshStandardMaterial({ color: 0x8a7a58, roughness: 0.95 }));
    rope.rotation.x = Math.PI / 2; rope.position.set(0, 0, -97); rig.add(rope);
    const MS = 1.6, mg = new T.TorusGeometry(0.1, 0.035, 6, 10);
    const mm = new T.MeshStandardMaterial({ color: 0x8d7a58, roughness: 0.9 }), marks = [];
    for(let i = 0; i < 24; i++){ const m = new T.Mesh(mg, mm); m.rotation.y = Math.PI / 2; rig.add(m); marks.push(m); }
    // the walker, arms out, pole held level
    const walker = new T.Group(); rig.add(walker);
    const f = hero(env, 2); f.rotation.y = Math.PI; walker.add(f);
    try{ f.userData.anim = null;
      if(f.userData.armL) f.userData.armL.rotation.set(0, 0, 1.42);
      if(f.userData.armR) f.userData.armR.rotation.set(0, 0, -1.42); }catch(e){}
    const pole = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 3.6, 6), new T.MeshStandardMaterial({ color: 0x6a5a3a, roughness: 0.9 }));
    pole.rotation.z = Math.PI / 2; pole.position.y = 1.12; walker.add(pole);
    // a raven perched further down the line
    const rv = new T.Group(); const rvm = new T.MeshStandardMaterial({ color: 0x14101c, roughness: 0.9, flatShading: true });
    const rb = new T.Mesh(new T.SphereGeometry(0.2, 10, 8), rvm); rb.scale.set(1, 0.95, 1.3); rb.position.y = 0.22; rv.add(rb);
    const rh = new T.Mesh(new T.SphereGeometry(0.12, 8, 8), rvm); rh.position.set(0, 0.42, 0.14); rv.add(rh);
    [-1, 1].forEach(sx => { const e = new T.Mesh(new T.SphereGeometry(0.035, 6, 6), new T.MeshBasicMaterial({ color: 0xff4a4a }));
      e.position.set(sx * 0.07, 0.46, 0.24); rv.add(e); });
    rig.add(rv);
    let b = 0, bv = 0, d = 0;
    return (t, dt) => {
      bv += Math.sin(t * 1.5) * 0.5 * dt - b * 1.5 * dt; bv *= 0.97; b += bv * dt;
      b = Math.max(-0.7, Math.min(0.7, b));
      d += 3.4 * dt;
      const swayX = Math.sin(t * 1.15) * 0.3; rig.position.x = swayX; rig.rotation.z = -swayX * 0.05;
      walker.rotation.z = b * 0.85;
      pole.rotation.z = Math.PI / 2 - b * 0.85 * 0.78;
      if(f.userData.armL) f.userData.armL.rotation.z = 1.42 - b * 0.3;
      if(f.userData.armR) f.userData.armR.rotation.z = -1.42 - b * 0.3;
      for(let i = 0; i < marks.length; i++) marks[i].position.z = -(i * MS) + (d % MS);
      for(let i = 0; i < graves.length; i++) graves[i].position.z = -(i * 9 + 4) + (d % 9);
      rv.position.z = -(9 - (d % 18)); rv.visible = rv.position.z < 0;
    };
  });

  // Turm-Flucht — scrolling ledges a climber hops up while lava rises from below.
  P.climb = ctx => base2D(ctx, () => {
    let plats = null, py = 0, vy = 0, cam = 0, px = 0, lava = 0;
    return (g, t, dt, W, H) => {
      const PW = W * 0.24, G = H * 1.9, JUMP = H * 0.9;
      if(!plats){ plats = [{ x: W / 2 - PW / 2, y: H * 0.72 }]; py = H * 0.7; px = W / 2; let hy = py; for(let i = 0; i < 16; i++){ hy -= H * 0.14; plats.push({ x: Math.random() * (W - PW), y: hy }); } cam = py - H * 0.55; }
      px += Math.sin(t * 1.3) * W * 0.5 * dt; if(px < 0) px += W; else if(px > W) px -= W;
      vy += G * dt; py += vy * dt;
      if(vy > 0){ for(const pl of plats){ if(py >= pl.y && py <= pl.y + 16 && px > pl.x - 6 && px < pl.x + PW + 6){ py = pl.y; vy = -JUMP; break; } } }
      cam = Math.min(cam, py - H * 0.55);
      let hy = Math.min.apply(null, plats.map(p => p.y)); while(hy > cam - 40){ hy -= H * 0.14; plats.push({ x: Math.random() * (W - PW), y: hy }); }
      plats = plats.filter(p => p.y < cam + H + 60);
      lava += H * 0.03 * dt; const lavaY = Math.max(H * 0.1, H - lava); if(py - cam > lavaY - 2){ lava = 0; py = H * 0.7 + cam; vy = 0; }
      fillBG(g, W, H, '#160604');
      g.fillStyle = '#c9bfa8'; for(const pl of plats){ const sy = pl.y - cam; if(sy < -20 || sy > H + 20) continue; g.fillRect(pl.x, sy, PW, 10); }
      const lg = g.createLinearGradient(0, lavaY, 0, H); lg.addColorStop(0, '#ff8a20'); lg.addColorStop(1, '#a01800'); g.fillStyle = lg; g.fillRect(0, lavaY, W, H - lavaY);
      emojiText(g, '🧗', px, py - cam - H * 0.02, Math.round(H * 0.13));
    };
  });

  // Geister-Zeichnung — a faint dotted sigil traced by a glowing coloured line.
  P.trace = ctx => base2D(ctx, () => {
    const pts = []; for(let i = 0; i <= 5; i++){ const a = -Math.PI / 2 + i * 4 * Math.PI / 5; pts.push([Math.cos(a), Math.sin(a)]); }
    const dense = []; for(let i = 0; i < pts.length - 1; i++){ for(let k = 0; k < 12; k++){ const u = k / 12; dense.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u]); } }
    return (g, t, dt, W, H) => {
      fillBG(g, W, H, '#130a1e'); const R = Math.min(W, H) * 0.36, cx = W / 2, cy = H * 0.52;
      g.fillStyle = 'rgba(150,120,220,.5)'; for(const p of dense){ g.beginPath(); g.arc(cx + p[0] * R, cy + p[1] * R, 2.2, 0, 7); g.fill(); }
      const n = Math.floor((t * 0.35 % 1) * dense.length);
      g.fillStyle = 'rgba(120,255,190,.9)'; for(let i = 0; i < n; i++){ g.beginPath(); g.arc(cx + dense[i][0] * R, cy + dense[i][1] * R, 2.6, 0, 7); g.fill(); }
      if(n > 1){ g.strokeStyle = '#ff4a6a'; g.lineWidth = 4; g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx + dense[0][0] * R, cy + dense[0][1] * R); for(let i = 1; i < n; i++) g.lineTo(cx + dense[i][0] * R, cy + dense[i][1] * R); g.stroke(); }
    };
  });

  // Grusel-Puzzle — a spooky emoji picture sliced into 3×3, tiles swapping into place.
  P.puzzle = ctx => base2D(ctx, () => {
    const src = document.createElement('canvas'); src.width = src.height = 180; const s = src.getContext('2d');
    const gr = s.createLinearGradient(0, 0, 180, 180); gr.addColorStop(0, '#3a1030'); gr.addColorStop(1, '#120616'); s.fillStyle = gr; s.fillRect(0, 0, 180, 180);
    s.textAlign = 'center'; s.textBaseline = 'middle'; s.globalAlpha = 0.5; s.font = '60px serif'; s.fillText('🕸️', 44, 46); s.fillText('🕸️', 140, 134);
    s.globalAlpha = 1; s.font = '110px serif'; s.fillText('🎃', 90, 96);
    let perm = [0, 1, 2, 3, 4, 5, 6, 7, 8], swap = null, tmr = 0;
    for(let i = perm.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    return (g, t, dt, W, H) => {
      fillBG(g, W, H, '#140f08'); const board = Math.min(W, H) * 0.86, bx = (W - board) / 2, by = (H - board) / 2, cell = board / 3;
      tmr -= dt; if(tmr <= 0 && !swap){ tmr = 0.7; // find a wrong tile and swap toward solved
        let wrong = -1; for(let i = 0; i < 9; i++) if(perm[i] !== i){ wrong = i; break; }
        if(wrong >= 0){ const target = perm.indexOf(wrong); swap = { a: wrong, b: target, k: 0 }; } }
      if(swap){ swap.k += dt * 2.5; if(swap.k >= 1){ [perm[swap.a], perm[swap.b]] = [perm[swap.b], perm[swap.a]]; swap = null; } }
      for(let i = 0; i < 9; i++){ const r = Math.floor(i / 3), c = i % 3; let dx = bx + c * cell, dy = by + r * cell;
        const piece = perm[i], pr = Math.floor(piece / 3), pc = piece % 3;
        g.drawImage(src, pc * 60, pr * 60, 60, 60, dx + 1, dy + 1, cell - 2, cell - 2);
        g.strokeStyle = perm[i] === i ? 'rgba(120,255,170,.9)' : 'rgba(0,0,0,.5)'; g.lineWidth = perm[i] === i ? 3 : 1.5; g.strokeRect(dx + 1, dy + 1, cell - 2, cell - 2); }
    };
  });

  // Seelen-Schlange — Motorrad mit Fahrer zieht eine leuchtende Seelenkette über den Grufthof, schräg
  // von hinten-oben wie im Spiel (seit 2026-10-23). Fährt eine Runde mit Ecken und frisst dabei Seelen.
  P.snake = ctx => base(ctx, env => {
    const T = env.T; bg(env, 0x0c0814, 10, 26);
    env.scene.children.forEach(o => { if(o.isAmbientLight) o.intensity = 0.25; });
    env.scene.add(new T.HemisphereLight(0x8a78c0, 0x120a08, 0.55));
    const fill = new T.DirectionalLight(0xffe2c0, 0.6); fill.position.set(4, 10, 14); env.scene.add(fill);
    const floorT = canvasTex(env, 'snFloor', 128, 128, g => { g.fillStyle = '#0e0a14'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#1e1828'; g.fillRect(4, 4, 120, 120);
      g.strokeStyle = 'rgba(140,110,200,0.12)'; g.lineWidth = 2; g.strokeRect(5, 5, 118, 118); }, [9, 9]);
    const fl = new T.Mesh(new T.PlaneGeometry(18, 18), new T.MeshStandardMaterial({ map: floorT, roughness: 1 })); fl.rotation.x = -Math.PI / 2; env.scene.add(fl);
    const stone = new T.MeshStandardMaterial({ color: 0x3a3048, roughness: 1 });
    for(let i = -4; i <= 4; i++){ [[i * 2, -9], [i * 2, 9], [-9, i * 2], [9, i * 2]].forEach(([x, z]) => { const b = new T.Mesh(new T.BoxGeometry(1.9, 1.2, 1.9), stone); b.position.set(x, 0.6, z); env.scene.add(b); }); }
    // Rundkurs: Rechteck mit Ecken, wie ein Rasterweg
    const PTS = [[-4, 4], [-4, -4], [4, -4], [4, 2], [0, 2], [0, 4]], seg = [], LEN = (() => { let L = 0; for(let i = 0; i < PTS.length; i++){ const a = PTS[i], b = PTS[(i + 1) % PTS.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); seg.push([a, b, L, l]); L += l; } return L; })();
    function at(d){ d = ((d % LEN) + LEN) % LEN; for(const [a, b, s0, l] of seg){ if(d <= s0 + l){ const f = (d - s0) / l; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[0] - a[0], b[1] - a[1])]; } } return [PTS[0][0], PTS[0][1], 0]; }
    // Motorrad (fahrerlos) + Spielfigur drauf
    const bike = new T.Group(), lean = new T.Group(); bike.add(lean); env.scene.add(bike);
    const ring = new T.Mesh(new T.RingGeometry(1.0, 1.4, 24), new T.MeshBasicMaterial({ color: 0xef8a3c, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; bike.add(ring);
    let rider = null, rAnim = null, bones = null, mixer = null;
    const SIT = [['legUpL', 'Oberschenkel_L', -1.35], ['legUpR', 'Oberschenkel_R', -1.35], ['legLoL', 'Unterschenkel_L', 1.25], ['legLoR', 'Unterschenkel_R', 1.25], ['armUpL', 'Oberarm_L', -1.05], ['armUpR', 'Oberarm_R', -1.05]];
    loadGLB(env, '../../modelle/streetfighter.glb', 2.6, (root, mx, box, s) => { lean.add(root); mixer = mx;
      try{ rider = env.ctx.sampleFig(11); }catch(_){ rider = null; }
      if(rider){ rider.scale.setScalar(0.95); rider.position.set(0, (box.max.y - box.min.y) * s * 0.74 - 0.62, (box.min.z + (box.max.z - box.min.z) * 0.4) * s); lean.add(rider); } });
    // Seelenkette + Seele
    const segM = new T.MeshStandardMaterial({ color: 0xef8a3c, emissive: 0xef6a1c, emissiveIntensity: 0.6, transparent: true, opacity: 0.88 });
    const linkM = new T.MeshBasicMaterial({ color: 0xffc890, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false });
    const balls = [], links = []; for(let i = 0; i < 9; i++){ const b = new T.Mesh(new T.SphereGeometry(0.45, 12, 10), segM); env.scene.add(b); balls.push(b);
      const l = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 1, 5), linkM); env.scene.add(l); links.push(l); }
    const ghost = new T.Group(); env.scene.add(ghost);
    const gm = new T.MeshStandardMaterial({ color: 0xe6fbff, emissive: 0x6ad8ff, emissiveIntensity: 0.7 });
    const gb = new T.Mesh(new T.SphereGeometry(0.45, 14, 10), gm); gb.scale.y = 1.15; ghost.add(gb);
    const gt = new T.Mesh(new T.ConeGeometry(0.38, 0.6, 10), gm); gt.rotation.x = Math.PI; gt.position.y = -0.5; ghost.add(gt);
    [-0.14, 0.14].forEach(x => { const e = new T.Mesh(new T.SphereGeometry(0.07, 6, 5), new T.MeshBasicMaterial({ color: 0x101018 })); e.position.set(x, 0.1, 0.4); ghost.add(e); });
    light(env, 0x6ad8ff, 1.0, 6, 0, 1.5, 0);
    let len = 3, foodD = 9, yaw = 0, ly = 0, lz = 0; const SP = 4.2, GAP = 1.25;
    return (t, dt) => {
      const d = t * SP, h = at(d);
      let dy = h[2] - yaw; while(dy > Math.PI) dy -= 2 * Math.PI; while(dy < -Math.PI) dy += 2 * Math.PI;
      yaw += dy * Math.min(1, dt * 12); const rate = dt > 0 ? (yaw - ly) / dt : 0; ly = yaw;
      lz += (Math.max(-0.45, Math.min(0.45, -rate * 0.09)) - lz) * Math.min(1, dt * 8);
      bike.position.set(h[0], 0, h[1]); bike.rotation.y = yaw; lean.rotation.z = lz;
      if(d >= foodD){ len = len >= 9 ? 3 : len + 1; foodD = d + 7 + Math.random() * 6; }
      const f = at(foodD); ghost.position.set(f[0], 1.0 + Math.sin(t * 3) * 0.15, f[1]); ghost.rotation.y = Math.sin(t) * 0.8;
      let px = h[0] - Math.sin(yaw) * 1.1, pz = h[1] - Math.cos(yaw) * 1.1, py = 0.55;
      balls.forEach((b, i) => { const on = i < len; b.visible = on; links[i].visible = on; if(!on) return;
        const p = at(d - GAP * (i + 1)), y = 0.75 + Math.sin(t * 4 - i * 0.7) * 0.1; b.position.set(p[0], y, p[1]); b.scale.setScalar(Math.max(0.6, 1 - i * 0.04));
        const l = links[i], dx = p[0] - px, dyy = y - py, dz = p[1] - pz, ll = Math.hypot(dx, dyy, dz) || 0.01;
        l.position.set((px + p[0]) / 2, (py + y) / 2, (pz + p[1]) / 2); l.scale.set(1, ll, 1);
        l.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / ll, dyy / ll, dz / ll)); px = p[0]; py = y; pz = p[1]; });
      if(mixer) mixer.update(dt * 1.4);
      if(rider){ const ud = rider.userData || {}; if(ud.anim){ rAnim = ud.anim; ud.anim = null; bones = null; }
        if(rAnim && rAnim.mixer) rAnim.mixer.update(dt);
        if(!bones){ const fnd = []; SIT.forEach(([a, b, x]) => { const o = rider.getObjectByName(a) || rider.getObjectByName(b); if(o) fnd.push([o, x]); }); if(fnd.length) bones = fnd; }
        if(bones) bones.forEach(([o, x]) => { o.rotation.set(x, 0, 0); }); }
      env.camera.position.set(h[0] * 0.6, 7, 6.5 + h[1] * 0.6); env.camera.lookAt(h[0] * 0.6, 0, h[1] * 0.6 - 0.5);
    };
  });

  function roundRectPath(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
})();
