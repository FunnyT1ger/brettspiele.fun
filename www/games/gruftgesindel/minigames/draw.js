// Sensenmann-Duell (3D quick-draw showdown) — you and the Reaper face off in the crypt.
// Tension builds (heartbeat pulse, both duelists trembling in a ready crouch); the moment the
// skull flashes "JETZT!", draw and fire a soul-bolt. Whoever is faster strikes first and the
// loser is visibly knocked to the ground. Draw too early and you stumble — round void.
// Five rounds; faster reactions score more. Falls back to a flat DOM version without WebGL.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).draw = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, REDUCE, makeFigure, mini3D, miniSize } = cc;
    const ROUNDS=5;

    // ---------- flat fallback (no WebGL / reduced motion) ----------
    function flatVersion(resolve){
      let round=0, score=0, phase='idle', goAt=0, timer=0, done=false;
      function render(main, sub, cls){
        miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
          <div id="drawStage" class="draw-stage ${cls||''}" style="cursor:pointer">
            <div class="draw-big">${main}</div><div class="draw-sub">${sub||''}</div>
            <div class="draw-score">💀 Runde ${Math.min(round+1,ROUNDS)}/${ROUNDS} · ${score} Pkt</div>
          </div>`;
        miniEl.classList.add('on');
        $('#drawStage').addEventListener('pointerdown',e=>{e.preventDefault();tap();});
      }
      function clearT(){ if(timer){ clearTimeout(timer); timer=0; } }
      function nextRound(){ if(done) return; if(round>=ROUNDS){ finish(); return; }
        phase='wait'; render('🕯️','Warte auf das Zeichen…','wait');
        clearT(); timer=setTimeout(()=>{ if(done) return; phase='go'; goAt=performance.now();
          render('💀 JETZT!','so schnell du kannst!','go'); sfx.go(); }, 1000+Math.random()*2200);
      }
      function tap(){ if(done) return;
        if(phase==='wait'){ clearT(); phase='void'; sfx.bad();
          render('🐔 Zu früh!','Fehlstart – 0 Punkte','bad');
          clearT(); timer=setTimeout(()=>{ round++; nextRound(); }, 900); return; }
        if(phase==='go'){ const ms=performance.now()-goAt; phase='shown';
          const pts= ms<250?3 : ms<400?2 : ms<600?1 : 0; score+=pts; if(pts>=2) sfx.coin(); else if(pts===0) sfx.bad();
          render((pts>=1?'🎯 '+Math.round(ms)+' ms':'🐌 '+Math.round(ms)+' ms'), '+'+pts+' Punkte', pts>=2?'good':'');
          clearT(); timer=setTimeout(()=>{ round++; nextRound(); }, 950); return; } }
      function finish(){ if(done) return; done=true; window.removeEventListener('keydown',onKey); miniEl.__pad=null;
        const r={score, scoreText:score+' Pkt'};
        if(score>=6){ sfx.win(); resolve(r); return; }
        sfx.bad(); cc.defeatThen(()=>resolve(r), {sub:'Der Schnitter war schneller · '+score+' Pkt'}); }
      const onKey=e=>{ if(e.code==='Space'||e.key===' '||e.key==='Enter'){ e.preventDefault(); tap(); } };
      window.addEventListener('keydown',onKey);
      miniEl.__pad={ act:()=>tap() };
      render('☠️ Sensenmann-Duell','Tippen, sobald der Schädel aufleuchtet!','');
      clearT(); timer=setTimeout(()=>{ round=0; nextRound(); }, 1100);
    }

    return new Promise(resolve=>{
      setMiniTheme('flee');
      if(REDUCE || !window.THREE){ flatVersion(resolve); return; }

      // ---------- 3D showdown ----------
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap">
          <div class="scorebig cvscore" id="cvscore">💀 1/${ROUNDS} · 0 Pkt</div>
          <canvas id="mcv" class="minicv"></canvas>
          <div id="duelBanner" style="position:absolute; left:50%; top:44%; transform:translate(-50%,-50%);
            z-index:3; pointer-events:none; text-align:center; width:90%;
            font-family:var(--disp,sans-serif); font-weight:800; color:#fff; text-shadow:0 3px 18px rgba(0,0,0,.8)">
            <div id="duelBig" style="font-size:min(11vw,54px); line-height:1.05"></div>
            <div id="duelSub" style="font-size:min(4.4vw,20px); font-weight:700; opacity:.9; margin-top:6px"></div>
          </div>
          <div id="duelFlash" style="position:absolute; inset:0; z-index:2; pointer-events:none; opacity:0;
            background:radial-gradient(circle at 50% 46%, rgba(255,240,220,.95), rgba(255,120,60,.4) 45%, transparent 72%)"></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'), bigEl=$('#duelBig'), subEl=$('#duelSub'), flashEl=$('#duelFlash');
      const {W,H}=miniSize();
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      let disposed=false;

      scene.background=new T.Color(0x0c0710); scene.fog=new T.Fog(0x0c0710, 8, 26);
      camera.position.set(0, 2.35, 7.2); camera.lookAt(0, 1.15, 0);

      // lighting: dim ambient already added by mini3D; add a cold moon key + a red "heartbeat" pulse
      const moon=new T.DirectionalLight(0xbcd0ff, 0.5); moon.position.set(-3,6,2); scene.add(moon);
      const pulse=new T.PointLight(0xff2438, 0.0, 22); pulse.position.set(0,1.6,1.2); scene.add(pulse);
      const rim=new T.PointLight(0xff7a2a, 0.5, 20); rim.position.set(0,3,-6); scene.add(rim);

      // ---- arena ----
      const floor=new T.Mesh(new T.PlaneGeometry(40,40),
        new T.MeshStandardMaterial({color:0x1c1420, roughness:1}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      // duel circle
      const ring=new T.Mesh(new T.RingGeometry(3.1,3.35,48),
        new T.MeshStandardMaterial({color:0x5a2030, emissive:0x5a1020, emissiveIntensity:0.5, side:T.DoubleSide}));
      ring.rotation.x=-Math.PI/2; ring.position.y=0.02; scene.add(ring);
      // moon disc behind
      const moonDisc=new T.Mesh(new T.CircleGeometry(2.2,32),
        new T.MeshBasicMaterial({color:0xd7d0e6})); moonDisc.position.set(-3,4.4,-11); scene.add(moonDisc);
      // tombstones
      const stoneMat=new T.MeshStandardMaterial({color:0x2a2434, roughness:1});
      [[-4.5,-7,1.1],[4.6,-7.5,1.2],[-6,-9,1.5],[5.8,-9,1.4],[-1.5,-10,1.3],[2.2,-10.5,1.35]].forEach(([x,z,h])=>{
        const s=new T.Mesh(new T.BoxGeometry(0.9,h,0.28,), stoneMat); s.position.set(x,h/2,z);
        s.rotation.y=(Math.random()-0.5)*0.5; s.rotation.z=(Math.random()-0.5)*0.12; scene.add(s);
        const top=new T.Mesh(new T.CylinderGeometry(0.45,0.45,0.28,10,1,false,0,Math.PI), stoneMat);
        top.rotation.z=Math.PI/2; top.position.set(x,h,z); top.rotation.y=0; scene.add(top);
      });

      // ---- duelists ----
      // A duelist wraps a makeFigure in a world-aligned rig so we can lean / shove / drop it in
      // WORLD space, while facing (yaw) lives on the figure and arm gestures live in bone space —
      // no Euler coupling. `faces`: +1 looks toward +X, -1 toward -X. toward-opponent === faces.
      function makeDuelist(fig, baseX, faces){
        const rig=new T.Group(); rig.position.set(baseX,0,0); rig.add(fig); scene.add(rig);
        fig.rotation.y = faces>0 ? Math.PI/2 : -Math.PI/2;
        fig.userData.anim=null;                         // stop the auto idle mixer — we pose by hand
        const ud=fig.userData;
        // zero the bones we drive so we start from a clean rest pose
        [ud.armL,ud.armR,ud.legL,ud.legR,ud.head].forEach(b=>{ if(b) b.rotation.set(0,0,0); });
        const cur={leanZ:0,posX:0,posY:0,armR:0,armL:0,headX:0,spread:0};
        const tgt=Object.assign({},cur);
        return {fig,rig,baseX,faces,cur,tgt,ud};
      }
      // pose presets, applied relative to the duelist's facing
      const POSE={
        stand:  {leanZ:0,    posX:0,    posY:0,     armR:0,     armL:0,     headX:0,    spread:0.05},
        ready:  {leanZ:-0.06, posX:0,    posY:-0.09, armR:-0.35, armL:-0.28, headX:0.12, spread:0.14},
        fire:   {leanZ:-0.30, posX:0.16, posY:-0.02, armR:-1.55, armL:-0.55, headX:0.04, spread:0.16},
        hit:    {leanZ:0.50,  posX:-0.24,posY:-0.05, armR:0.90,  armL:0.95,  headX:-0.4, spread:0.05},
        ko:     {leanZ:1.15,  posX:-0.46,posY:-0.52, armR:0.60,  armL:1.05,  headX:-0.6, spread:0.42},
        fstart: {leanZ:-0.46, posX:0.36, posY:-0.02, armR:-1.2,  armL:-0.9,  headX:0.5,  spread:0.2},
        mock:   {leanZ:-0.10, posX:0,    posY:0,     armR:-0.95, armL:-0.95, headX:-0.1, spread:0.1},
        win:    {leanZ:-0.05, posX:0,    posY:0,     armR:-1.05, armL:-1.05, headX:-0.12,spread:0.1},
      };
      // leanZ / posX are stored for a +X-facing fighter; mirror them for the -X-facing one.
      function setPose(d, name){ const s=POSE[name]||POSE.stand;
        d.tgt.leanZ = s.leanZ * d.faces;
        d.tgt.posX  = s.posX  * d.faces;
        d.tgt.posY  = s.posY;
        d.tgt.armR  = s.armR; d.tgt.armL=s.armL; d.tgt.headX=s.headX; d.tgt.spread=s.spread;
      }
      function applyDuelist(d, dt, tremble){
        const k=Math.min(1, dt*11);
        for(const key in d.tgt) d.cur[key]+=(d.tgt[key]-d.cur[key])*k;
        const tt=performance.now()/1000;
        const tr = tremble ? (Math.sin(tt*41)+Math.sin(tt*67)*0.6)*tremble : 0;
        d.rig.rotation.z = d.cur.leanZ + tr*0.02;
        d.rig.position.x = d.baseX + d.cur.posX;
        d.rig.position.y = d.cur.posY;
        const ud=d.ud;
        if(ud.armR) ud.armR.rotation.x = d.cur.armR + tr*0.06;
        if(ud.armL) ud.armL.rotation.x = d.cur.armL - tr*0.05;
        if(ud.head) ud.head.rotation.x = d.cur.headX;
        if(ud.legR) ud.legR.rotation.z = d.cur.spread;
        if(ud.legL) ud.legL.rotation.z = -d.cur.spread;
      }

      let hero=null, reaper=null;
      try{
        const hf=makeFigure(p); hf.scale.setScalar(1.05);
        hero=makeDuelist(hf, -1.9, +1);
      }catch(e){ hero=null; }
      try{
        const rf=makeFigure({key:'reaper', name:'Schnitter', color:'#4a4660', hex:0x2b2838, accent:0xff3030});
        rf.scale.setScalar(1.12);
        reaper=makeDuelist(rf, 1.9, -1);
      }catch(e){ reaper=null; }
      if(hero) setPose(hero,'stand'); if(reaper) setPose(reaper,'stand');

      // ---- soul-bolts ----
      const bolts=[];   // {mesh, from:Vector3, to:Vector3, t, dur, onHit}
      function fireBolt(shooter, target, color, onHit){
        const geo=new T.SphereGeometry(0.22,12,12);
        const m=new T.Mesh(geo, new T.MeshBasicMaterial({color}));
        const glow=new T.PointLight(color, 1.4, 6); m.add(glow);
        scene.add(m);
        const from=new T.Vector3(shooter.baseX + shooter.faces*0.55, 1.35, 0.35);
        const to=new T.Vector3(target.baseX, 1.25, 0.0);
        m.position.copy(from);
        bolts.push({mesh:m, from, to, t:0, dur:0.16, onHit});
      }

      // ---- game state ----
      let round=0, score=0, done=false, raf=0, last=performance.now();
      let phase='intro';           // intro | ready | go | resolve
      let goAt=0, waitStart=0, waitDur=0, reaperMs=400, resolved=false;
      let sigT=0, resolveT=0, koT=0, introT=0;
      function clearTimers(){ [sigT,resolveT,koT,introT].forEach(t=>{ if(t) clearTimeout(t); }); sigT=resolveT=koT=introT=0; }

      function banner(big, sub){ bigEl.textContent=big||''; subEl.textContent=sub||''; }
      function updScore(){ scoreEl.textContent=`💀 ${Math.min(round+1,ROUNDS)}/${ROUNDS} · ${score} Pkt`; }
      function flash(strength){ flashEl.style.transition='none'; flashEl.style.opacity=strength;
        // fade handled in frame loop via _flashFade
        _flashFade = strength; }
      let _flashFade=0;

      function nextRound(){ if(done) return;
        if(round>=ROUNDS){ finish(); return; }
        phase='ready'; resolved=false; updScore();
        if(hero) setPose(hero,'ready'); if(reaper) setPose(reaper,'ready');
        banner('', 'Warte auf das Zeichen…');
        waitStart=performance.now(); waitDur=1000+Math.random()*2400;
        reaperMs = 250 + Math.random()*230 - round*10;      // the Reaper's own draw time, a touch faster each round
        sigT=setTimeout(signal, waitDur);
      }
      function signal(){ if(done||phase!=='ready') return;
        phase='go'; goAt=performance.now();
        banner('💀 JETZT!','ZIEH!'); sfx.go(); flash(0.9);
        pulse.intensity=2.2;
        resolveT=setTimeout(reaperStrike, Math.max(60,reaperMs));   // if the player dithers, the Reaper draws first
      }
      function tap(){ if(done) return;
        if(phase==='ready'){                      // drew too early
          phase='resolve'; resolved=true; clearTimers(); sfx.bad();
          if(hero) setPose(hero,'fstart'); if(reaper) setPose(reaper,'mock');
          banner('🐔 Zu früh!','Fehlstart · 0 Punkte');
          resolveT=setTimeout(()=>{ round++; nextRound(); }, 1300); return;
        }
        if(phase==='go' && !resolved){ playerStrike(performance.now()-goAt); return; }
      }
      function playerStrike(ms){ resolved=true; phase='resolve'; clearTimers();
        const pts= ms<250?3 : ms<400?2 : ms<600?1 : 0; score+=pts;
        if(hero) setPose(hero,'fire');
        const heroHex = (p.hex!=null? p.hex : 0x8ff2ea);
        if(hero&&reaper) fireBolt(hero, reaper, heroHex, ()=>{
          if(reaper) setPose(reaper,'hit'); flash(0.7); sfx.hop();
          koT=setTimeout(()=>{ if(reaper) setPose(reaper,'ko'); }, 300);
        });
        if(pts>=2) sfx.coin(); else if(pts>=1) sfx.hop();
        banner('🎯 '+Math.round(ms)+' ms','+'+pts+' Punkte');
        updScore();
        resolveT=setTimeout(()=>{ round++; nextRound(); }, 1500);
      }
      function reaperStrike(){ if(done||resolved) return; resolved=true; phase='resolve'; clearTimers();
        if(reaper) setPose(reaper,'fire');
        if(reaper&&hero) fireBolt(reaper, hero, 0x59d94a, ()=>{
          if(hero) setPose(hero,'hit'); flash(0.7); sfx.bad();
          koT=setTimeout(()=>{ if(hero) setPose(hero,'ko'); }, 300);
        });
        banner('☠️ Zu langsam!','Der Schnitter zieht zuerst · 0 Punkte');
        updScore();
        resolveT=setTimeout(()=>{ round++; nextRound(); }, 1600);
      }
      function finish(){ if(done) return; done=true;
        const won=score>=6; banner(won?'🏆 Überlebt!':'☠️ Duell vorbei', score+' Punkte');
        const r={score, scoreText:score+' Pkt'};
        // cleanup() releases the canvas, so on a loss it waits until the slam has had its beat
        if(won){ sfx.win(); cleanup(); resolve(r); return; }
        sfx.bad(); cancelAnimationFrame(raf); clearTimers();
        cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:'Der Schnitter war schneller · '+score+' Pkt'});
      }
      function cleanup(){ if(disposed) return; disposed=true; cancelAnimationFrame(raf); clearTimers();
        window.removeEventListener('keydown',onKey); miniEl.__pad=null;
        try{ dispose(); }catch(_){}   // frees geometries/materials/renderer AND unregisters figs from the mini ticker
      }

      // input
      const onKey=e=>{ if(e.code==='Space'||e.key===' '||e.key==='Enter'){ e.preventDefault(); tap(); } };
      window.addEventListener('keydown',onKey);
      cv.addEventListener('pointerdown',e=>{ e.preventDefault(); tap(); });
      $('#duelBanner').addEventListener('pointerdown',e=>{ e.preventDefault(); tap(); });
      miniEl.__pad={ act:()=>tap() };

      // frame loop
      function frame(now){ if(disposed) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now;
        // tension: heartbeat pulse ramps as the wait drags on
        let tension=0;
        if(phase==='ready'){ tension=Math.min(1,(now-waitStart)/Math.max(1,waitDur)); }
        const beat=Math.max(0, Math.sin(now/1000 * (5+tension*7)));
        pulse.intensity += (( (phase==='ready'? 0.3+tension*1.6*beat : phase==='go'? 2.0 : 0.15) ) - pulse.intensity)*Math.min(1,dt*8);
        // flash fade
        if(_flashFade>0){ _flashFade=Math.max(0,_flashFade-dt*2.6); flashEl.style.opacity=_flashFade; }
        // pose the fighters (tremble only while tense)
        const trem = phase==='ready'? tension*0.9 : (phase==='go'? 0.15 : 0);
        if(hero) applyDuelist(hero, dt, trem);
        if(reaper) applyDuelist(reaper, dt, phase==='ready'? tension*0.6 : 0);
        // camera slow push-in during the tense wait
        const camZ = 7.2 - (phase==='ready'? tension*0.7 : 0);
        camera.position.z += (camZ-camera.position.z)*Math.min(1,dt*3);
        camera.lookAt(0,1.15,0);
        // bolts
        for(let i=bolts.length-1;i>=0;i--){ const b=bolts[i]; b.t+=dt;
          const k=Math.min(1,b.t/b.dur); b.mesh.position.lerpVectors(b.from,b.to,k);
          b.mesh.scale.setScalar(1+k*0.6);
          if(k>=1){ scene.remove(b.mesh); const oh=b.onHit; bolts.splice(i,1); if(oh) oh(); } }
        renderer.render(scene,camera);
        raf=requestAnimationFrame(frame);
      }
      raf=requestAnimationFrame(frame);

      // intro beat, then the first round
      banner('☠️ Sensenmann-Duell','Zieh schneller als der Schnitter!');
      if(hero) setPose(hero,'stand'); if(reaper) setPose(reaper,'stand');
      introT=setTimeout(()=>{ round=0; nextRound(); }, 1500);
    });
  };
})();
