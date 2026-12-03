// Seiltanz über dem Abgrund (3D) — a rope strung between two church towers, high over a
// fogged-in graveyard. You walk it yourself.
//
// The old version was a flat 2D emoji on a line: invisible random gusts shoved a number, you
// held ◀/▶ against them, and you advanced automatically whenever you happened to be steady.
// Nothing to read, nothing to decide. Three things changed:
//   * GUSTS ARE ANNOUNCED. Every gust telegraphs for ~1s (streaks blowing across, an arrow in
//     the HUD) before it lands, so countering it is a read, not a dice roll.
//   * YOU CHOOSE THE PACE. Holding GEHEN is what moves you, and every footfall rocks the rope
//     harder the faster you go. Standing still steadies you fast — but the clock is running.
//   * THE ROPE HAS A SHAPE. It swings most in the middle (that stretch is genuinely the
//     scariest), and it carries obstacles you can see coming: knots that jolt you in
//     proportion to your speed, and ravens that kick off and buck the line.
// Score = metres crossed; reaching the far tower pays the remaining seconds as a bonus.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).rope = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('fly');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap">
          <div class="scorebig cvscore" id="cvscore">0 m</div>
          <div class="balbar" id="balbar"><i id="balfill"></i><b id="balpin"></b></div>
          <div class="gustwarn" id="gustwarn"></div>
          <canvas id="mcv" class="minicv"></canvas>
          <div class="shootctl"><button class="lanebtn" id="lbL">◀</button>
            <button class="firebtn" id="walkBtn">GEHEN 🚶</button>
            <button class="lanebtn" id="lbR">▶</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'), balPin=$('#balpin'), warnEl=$('#gustwarn');
      const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0m'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);

      const GOAL=100, DUR=45, ROPE_Y=0;
      scene.background=new T.Color(0x130a22); scene.fog=new T.Fog(0x130a22, 12, 42);
      scene.add(new T.AmbientLight(0x8a7bd6, 0.45));
      const moon=new T.DirectionalLight(0xdcd0ff, 0.55); moon.position.set(-3,7,3); scene.add(moon);
      const lamp=new T.PointLight(0xffd9a0, 0.9, 12); lamp.position.set(0,3.2,2.5); scene.add(lamp);

      // ---------------------------------------------------------------- the void below
      // Nothing sells height like things being very far down: a floor at -26 plus gravestones
      // that scroll past give the drop a scale and the walk a sense of speed.
      const voidFloor=new T.Mesh(new T.PlaneGeometry(90,300), new T.MeshStandardMaterial({color:0x1a1026, roughness:1}));
      voidFloor.rotation.x=-Math.PI/2; voidFloor.position.set(0,-13,-100); scene.add(voidFloor);
      const graveMat=new T.MeshStandardMaterial({color:0x4a4066, roughness:1, flatShading:true});
      const graveGeo=new T.BoxGeometry(1.6,2.4,0.5);
      const farGraves=[]; for(let i=0;i<26;i++){ const m=new T.Mesh(graveGeo, graveMat);
        m.position.set((Math.random()*2-1)*9, -12, -i*9-4); m.rotation.y=Math.random(); scene.add(m); farGraves.push(m); }

      // ---------------------------------------------------------------- rope rig
      // Everything that belongs to the rope lives in here; the rig itself swings sideways, so
      // the walker (a child) is carried with it and the fixed camera sees the drift.
      const ropeRig=new T.Group(); scene.add(ropeRig);
      const ropeMat=new T.MeshStandardMaterial({color:0x8a7a58, roughness:0.95});
      const rope=new T.Mesh(new T.CylinderGeometry(0.055,0.055,240,8), ropeMat);
      rope.rotation.x=Math.PI/2; rope.position.set(0,ROPE_Y,-117); ropeRig.add(rope);   // spans z=+3 … -237: never through the camera
      // A bare cylinder down the z axis gives NO sense of motion — the whipped marks do.
      const MARK_SP=1.6, markGeo=new T.TorusGeometry(0.1,0.035,6,10);
      const markMat=new T.MeshStandardMaterial({color:0x8d7a58, roughness:0.9});
      const marks=[]; for(let i=0;i<30;i++){ const m=new T.Mesh(markGeo, markMat);
        m.rotation.y=Math.PI/2; m.position.set(0,ROPE_Y,-i*MARK_SP); ropeRig.add(m); marks.push(m); }

      const towerMat=new T.MeshStandardMaterial({color:0x4a4260, roughness:0.95, flatShading:true});
      function makeTower(){ const g=new T.Group();
        const body=new T.Mesh(new T.BoxGeometry(3.4,16,3.4), towerMat); body.position.y=-8; g.add(body);
        const roof=new T.Mesh(new T.ConeGeometry(2.8,3.2,4), towerMat); roof.rotation.y=Math.PI/4; roof.position.y=1.8; g.add(roof);
        return g; }
      const towerStart=makeTower(), towerGoal=makeTower(); ropeRig.add(towerStart); ropeRig.add(towerGoal);
      const goalGlow=new T.Mesh(new T.PlaneGeometry(2.4,2.4), new T.MeshBasicMaterial({color:0x7ad6a0, transparent:true, opacity:0.5}));
      goalGlow.position.set(0,0.4,0.1); towerGoal.add(goalGlow);

      // ---------------------------------------------------------------- the walker
      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      const walker=new T.Group(); walker.position.set(0,ROPE_Y,0); ropeRig.add(walker);
      if(fig){ fig.rotation.y=Math.PI; walker.add(fig);
        // hand-posed: the auto idle mixer would fight us for the same bones every frame
        fig.userData.anim=null;
        const u=fig.userData;
        if(u.armL) { u.armL.rotation.set(0,0, 1.42); } if(u.armR){ u.armR.rotation.set(0,0,-1.42); } }
      else { const b0=new T.Mesh(new T.CylinderGeometry(0.22,0.22,1.1,10),
              new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xcccccc)})); b0.position.y=0.55; walker.add(b0); }
      // a balance pole makes the tilt legible at a glance
      const pole=new T.Mesh(new T.CylinderGeometry(0.035,0.035,3.6,6), new T.MeshStandardMaterial({color:0x6a5a3a, roughness:0.9}));
      pole.rotation.z=Math.PI/2; pole.position.y=1.12; walker.add(pole);

      // ---------------------------------------------------------------- hazards on the line
      // Placed once, at known distances, and visible long before you reach them — that is what
      // turns "hold the button" into "slow down before the knot".
      const hazards=[];
      const knotMat=new T.MeshStandardMaterial({color:0xa08a60, roughness:0.9, flatShading:true});
      const knotGeo=new T.SphereGeometry(0.22,10,8);
      const ravenMat=new T.MeshStandardMaterial({color:0x14101c, roughness:0.9, flatShading:true});
      const beakMat=new T.MeshStandardMaterial({color:0xffb020, roughness:0.6});
      function makeRaven(){ const g=new T.Group();
        const b=new T.Mesh(new T.SphereGeometry(0.2,10,8), ravenMat); b.scale.set(1,0.95,1.3); b.position.y=0.22; g.add(b);
        const h=new T.Mesh(new T.SphereGeometry(0.12,8,8), ravenMat); h.position.set(0,0.42,0.14); g.add(h);
        const bk=new T.Mesh(new T.ConeGeometry(0.05,0.16,6), beakMat); bk.rotation.x=Math.PI/2; bk.position.set(0,0.42,0.3); g.add(bk);
        [-1,1].forEach(sx=>{ const e=new T.Mesh(new T.SphereGeometry(0.035,6,6), new T.MeshBasicMaterial({color:0xff4a4a}));
          e.position.set(sx*0.07,0.46,0.24); g.add(e); });
        const wing=new T.Mesh(new T.BoxGeometry(0.42,0.04,0.3), ravenMat);
        wing.position.set(0,0.3,0); g.add(wing); g.userData.wing=wing;
        return g; }
      (function layHazards(){
        for(let d=12; d<GOAL-6; d+=6+Math.random()*7){
          const kind = Math.random()<0.55 ? 'knot' : 'raven';
          const o={kind, d, fired:false};
          if(kind==='knot'){ o.obj=new T.Mesh(knotGeo, knotMat); o.obj.scale.set(1,1,1.5); }
          else { o.obj=makeRaven(); o.obj.rotation.y=Math.random()<0.5?0:Math.PI; }
          o.obj.position.set(0,ROPE_Y,0); ropeRig.add(o.obj); hazards.push(o);
        } })();

      // ---------------------------------------------------------------- gust telegraph
      const streakMat=new T.MeshBasicMaterial({color:0xcfc0ff, transparent:true, opacity:0.5});
      const streakGeo=new T.BoxGeometry(1.5,0.03,0.03);
      const streaks=[]; for(let i=0;i<14;i++){ const m=new T.Mesh(streakGeo, streakMat);
        m.visible=false; scene.add(m); streaks.push({m, x:0, y:0, z:0, sp:0}); }
      let gust={state:'idle', tmr:2.2, dir:1, power:0};

      // ---------------------------------------------------------------- camera
      camera.position.set(0, 2.55, 6.3); camera.lookAt(0, 0.85, -10);

      // ---------------------------------------------------------------- input
      let holdL=false,holdR=false,holdW=false,padL=false,padR=false,padW=false;
      const onKey=e=>{ const c=e.code;
        if(c==='ArrowLeft'){e.preventDefault();holdL=true;} else if(c==='ArrowRight'){e.preventDefault();holdR=true;}
        else if(c==='ArrowUp'||c==='Space'||c==='Enter'){e.preventDefault();holdW=true;} };
      const onKeyU=e=>{ const c=e.code;
        if(c==='ArrowLeft')holdL=false; else if(c==='ArrowRight')holdR=false;
        else if(c==='ArrowUp'||c==='Space'||c==='Enter')holdW=false; };
      window.addEventListener('keydown',onKey); window.addEventListener('keyup',onKeyU);
      function hpr(id,set){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();set(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>set(false))); }
      hpr('#lbL',v=>padL=v); hpr('#lbR',v=>padR=v); hpr('#walkBtn',v=>padW=v);
      miniEl.__pad={ left:()=>padL=true, right:()=>padR=true, act:()=>padW=true };

      // ---------------------------------------------------------------- state
      let b=0, bVel=0, dist=0, spd=0, step=0, done=false, raf=0,
          last=performance.now(), t=0, timeLeft=DUR, fall=0, finished=false;

      function setWarn(text,color){ warnEl.textContent=text; warnEl.style.color=color||'#ffd24a';
        warnEl.classList.toggle('on', !!text); }
      function updHUD(){ scoreEl.textContent=Math.floor(dist)+' m';
        balPin.style.left=(50+b*46)+'%';
        balPin.style.background = Math.abs(b)>0.72 ? '#ff5a4a' : Math.abs(b)>0.45 ? '#ffd24a' : '#7ad6a0'; }
      updHUD();

      function cleanup(){ done=true; cancelAnimationFrame(raf);
        window.removeEventListener('keydown',onKey); window.removeEventListener('keyup',onKeyU);
        miniEl.__pad=null; dispose(); }

      function frame(now){ if(done) return;
        let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;

        const padLn=padL, padRn=padR, padWn=padW; padL=padR=padW=false;
        if(fall>0){                                   // toppling off the line
          fall-=dt; if(warnEl.classList.contains('on')) setWarn('');
          walker.rotation.z = Math.sign(b)*(0.85+(1-Math.max(0,fall)/1.1)*1.5);
          walker.position.y = ROPE_Y-(1-Math.max(0,fall)/1.1)*9;
          walker.position.x = Math.sign(b)*(1-Math.max(0,fall)/1.1)*2.2;
          if(fall<=0){ const sc=Math.floor(dist); cleanup(); sfx.bad();
            cc.defeatThen(()=>resolve({score:sc, scoreText:sc+'m'}), {sub:'Abgestürzt · '+sc+'m'}); return; }
        } else if(!finished){
          timeLeft-=dt;
          // ---- the rope's own swing: worst in the middle of the span, calm at the anchors
          const envel=Math.sin(Math.min(1,dist/GOAL)*Math.PI);
          const swayAmp=0.25+envel*0.85;
          bVel += Math.sin(t*1.45)*0.55*swayAmp*dt + Math.sin(t*2.7+1.1)*0.22*swayAmp*dt;

          // ---- gusts, always announced before they land
          gust.tmr-=dt;
          if(gust.state==='idle' && gust.tmr<=0){
            gust.state='warn'; gust.tmr=1.0; gust.dir=Math.random()<0.5?-1:1;
            gust.power=0.9+envel*1.3+dist*0.004;
            const arrow=gust.dir<0?'◀◀◀':'▶▶▶';
            setWarn(arrow+'  BÖ!  '+arrow, gust.power>1.7?'#ff6a4a':'#ffd24a');
            for(const s of streaks){ s.m.visible=true;
              s.x=gust.dir<0? 7+Math.random()*4 : -7-Math.random()*4;
              s.y=0.3+Math.random()*3.2; s.z=2-Math.random()*22; s.sp=(9+Math.random()*7)*-gust.dir; }
            sfx.hop();
          } else if(gust.state==='warn' && gust.tmr<=0){
            gust.state='blow'; gust.tmr=0.75; setWarn('');
          } else if(gust.state==='blow'){
            bVel += gust.dir*gust.power*dt*2.2;
            if(gust.tmr<=0){ gust.state='idle'; gust.tmr=1.7+Math.random()*2.0;
              for(const s of streaks) s.m.visible=false; }
          }

          // ---- pace is the player's call; speed is what makes the rope buck
          const wantWalk=(holdW||padWn);
          const target=wantWalk?7.0:0;
          spd += (target-spd)*Math.min(1, dt*(wantWalk?3.0:6.0));
          if(spd>0.05){ step+=dt*spd*1.5;
            bVel += Math.sin(step*Math.PI)*0.9*(spd/7)*dt*2.4;    // footfalls rock the line
          }

          // ---- counter-steer: far more authority when you stop and set yourself
          const inp=((holdR||padRn)?1:0)-((holdL||padLn)?1:0);
          const ctrl = 2.5 + (spd<0.6?1.6:0);
          bVel += inp*ctrl*dt;
          bVel *= (spd<0.6 ? 0.945 : 0.984);                       // standing still = damping
          if(spd<0.6) bVel -= b*1.5*dt;                            // ...and a gentle self-righting
          b += bVel*dt;

          dist += spd*dt;

          // ---- hazards: seen from far off, felt when you cross them
          for(const o of hazards){ if(o.fired) continue;
            const rel=o.d-dist;
            if(o.kind==='raven' && rel<2.6 && rel>-1){          // kicks off the line as you near it
              o.fired=true; o.flyT=0; bVel += (Math.random()<0.5?-1:1)*(1.1+spd*0.11); sfx.hop(); }
            else if(o.kind==='knot' && rel<=0){                  // the jolt scales with your speed
              o.fired=true; bVel += (Math.random()<0.5?-1:1)*(0.45+spd*0.22); sfx.hop(); }
          }
          if(Math.abs(b)>=1){ b=Math.sign(b); bVel=0; fall=1.1; sfx.hop(); }

          if(dist>=GOAL){ dist=GOAL; finished=true;
            const bonus=Math.max(0,Math.floor(timeLeft)), sc=100+bonus;
            cleanup(); sfx.win();
            resolve({score:sc, scoreText:'🏁 100m'+(bonus?' +'+bonus+'s':'')}); return; }
          if(timeLeft<=0){ const sc=Math.floor(dist); cleanup(); sfx.win();
            resolve({score:sc, scoreText:sc+'m'}); return; }
        }

        // ---- presentation -------------------------------------------------
        const envel=Math.sin(Math.min(1,dist/GOAL)*Math.PI);
        const swayX=Math.sin(t*1.15)*(0.15+envel*0.42);
        ropeRig.position.x=swayX; ropeRig.rotation.z=-swayX*0.05;

        if(fall<=0){ walker.rotation.z=b*0.85;
          walker.position.y=ROPE_Y+(spd>0.05?Math.abs(Math.sin(step*Math.PI))*0.055:0);
          walker.position.x=0; }
        pole.rotation.z=Math.PI/2 - b*0.85*0.78;                  // counters the body tilt: the pole stays near level
        if(fig){ const u=fig.userData;
          if(u.armL) u.armL.rotation.z= 1.42 - b*0.30;
          if(u.armR) u.armR.rotation.z=-1.42 - b*0.30;
          if(u.legL) u.legL.rotation.x= spd>0.05? Math.sin(step*Math.PI)*0.5 : 0;
          if(u.legR) u.legR.rotation.x= spd>0.05? -Math.sin(step*Math.PI)*0.5 : 0;
          if(u.head) u.head.rotation.z=-b*0.25; }

        for(let i=0;i<marks.length;i++){ const m=marks[i];
          let z=-(i*MARK_SP) + (dist%MARK_SP); m.position.z=z; }
        towerStart.position.z=dist+10.5;     // must stay BEHIND the camera (z=6.3), never between it and the walker
        towerGoal.position.z=-(GOAL-dist)-1.5;
        goalGlow.material.opacity=0.35+Math.sin(t*3)*0.18;
        for(let i=0;i<farGraves.length;i++){ const g=farGraves[i];
          let z=-(i*9+4)+(dist%9); g.position.z=z; }

        for(const o of hazards){ const rel=o.d-dist; o.obj.position.z=-rel;
          o.obj.visible = rel>-3 && rel<44;
          if(o.kind==='raven'){
            if(o.fired){ o.flyT+=dt; o.obj.position.y=ROPE_Y+o.flyT*3.4; o.obj.position.x=Math.sin(o.flyT*2)*o.flyT*1.6;
              if(o.obj.userData.wing) o.obj.userData.wing.rotation.z=Math.sin(o.flyT*26)*0.9;
              if(o.flyT>2.4) o.obj.visible=false; }
            else if(o.obj.userData.wing) o.obj.userData.wing.rotation.z=Math.sin(t*3+o.d)*0.12; }
        }

        for(const s of streaks){ if(!s.m.visible) continue;
          s.x+=s.sp*dt; s.m.position.set(s.x,s.y,s.z); s.m.rotation.y=0;
          if(Math.abs(s.x)>13){ s.x=gust.dir<0? 9+Math.random()*3 : -9-Math.random()*3; } }

        lamp.position.set(swayX,3.2,2.5);
        updHUD();
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
