// Tandem-Flug (3D, co-op) — two figures share one broom through a canyon. Player A taps
// SCHUB in rhythm to keep the engine alive (thrust decays; empty too long = stall & crash);
// Player B steers up/down through the rock gaps. Shared distance = score.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).tandem = function(a, b, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, REDUCE, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('tandem');
      miniEl.innerHTML=`<div class="coop-hud">
          <span class="coop-side">${blobHTML(a.color)} <b>${escapeHTML(a.name)}</b> · Schub</span>
          <span class="coop-side">${blobHTML(b.color)} <b>${escapeHTML(b.name)}</b> · Steuer</span></div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">0 m</div>
        <div class="thrustbar"><i id="thf"></i></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="coopctl">
          <button class="gasbtn" id="gasBtn">SCHUB 🔥<small>${escapeHTML(a.name)}</small></button>
          <div class="swipehint" style="position:static;transform:none;bottom:auto">🕹️ ${escapeHTML(b.name)}: Joystick zum Lenken</div>
        </div></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'), thf=$('#thf'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 m',crashed:false}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x08181f); scene.fog=new T.Fog(0x08181f, 10, 32);
      camera.position.set(0, 0.7, 6.6); camera.lookAt(0, 0, -6);
      const glow=new T.PointLight(0x5ce0c0, 1.3, 14); scene.add(glow);

      const FLOOR=-3.8, CEIL=3.8;
      const trackMat=new T.MeshStandardMaterial({color:0x123028, roughness:1});
      const floor=new T.Mesh(new T.PlaneGeometry(26,160), trackMat); floor.rotation.x=-Math.PI/2; floor.position.set(0,FLOOR,-52); scene.add(floor);
      const ceil=new T.Mesh(new T.PlaneGeometry(26,160), trackMat); ceil.rotation.x=Math.PI/2; ceil.position.set(0,CEIL,-52); scene.add(ceil);

      // shared broom with both riders
      const craft=new T.Group();
      const handleMat=new T.MeshStandardMaterial({color:0x5a3a1e, roughness:0.7});
      const handle=new T.Mesh(new T.CylinderGeometry(0.06,0.06,2.6,10), handleMat); handle.rotation.x=Math.PI/2; handle.position.set(0,0.28,0.1); craft.add(handle);
      const brush=new T.Mesh(new T.ConeGeometry(0.3,0.85,10), new T.MeshStandardMaterial({color:0xcaa24a, roughness:0.95, flatShading:true})); brush.rotation.x=-Math.PI/2; brush.position.set(0,0.28,1.65); craft.add(brush);
      function rider(pl,x){ let f=null; try{ if(makeFigure) f=makeFigure(pl); }catch(e){ f=null; }
        if(f){ f.rotation.y=Math.PI; f.scale.setScalar(0.8); f.position.set(x,-0.15,0); craft.add(f); }
        else { const m=new T.Mesh(new T.SphereGeometry(0.34,14,12), new T.MeshStandardMaterial({color:(pl.hex!=null?pl.hex:0x9a7bd6)})); m.position.set(x,0.25,0); craft.add(m); } }
      rider(a,-0.42); rider(b,0.42);
      const trailMat=new T.MeshStandardMaterial({color:0x5ce0c0, emissive:0x5ce0c0, emissiveIntensity:1.3, transparent:true, opacity:0.7});
      const trail=new T.Mesh(new T.SphereGeometry(0.2,10,10), trailMat); trail.position.set(0,0.28,2.1); craft.add(trail);
      scene.add(craft);

      const rockMat=new T.MeshStandardMaterial({color:0x2a3a4a, roughness:0.95, flatShading:true});
      const pillars=[];
      function spawnPillar(z){ const gapH=Math.max(3.4-Math.floor(dist)*0.03, 2.3);
        const gapY=(FLOOR+gapH/2+0.3)+Math.random()*((CEIL-gapH/2-0.3)-(FLOOR+gapH/2+0.3));
        const topH=CEIL-(gapY+gapH/2), botH=(gapY-gapH/2)-FLOOR; const grp=new T.Group();
        const top=new T.Mesh(new T.BoxGeometry(1.7,topH,1.5), rockMat); top.position.y=CEIL-topH/2; grp.add(top);
        const bot=new T.Mesh(new T.BoxGeometry(1.7,botH,1.5), rockMat); bot.position.y=FLOOR+botH/2; grp.add(bot);
        grp.position.z=z; scene.add(grp); pillars.push({group:grp, gapY, gapH, scored:false, hit:false}); }

      let by=0, vy=0, dir=0, thrust=1, stall=0, done=false, raf=0, last=performance.now(), dist=0, nextSpawnZ=-12;
      function gas(){ if(done) return; thrust=Math.min(1,thrust+0.2); sfx.hop(); }
      function setDir(d){ dir=d; }
      const onKey=e=>{ if(e.code==='Space'){ e.preventDefault(); gas(); }
        else if(e.code==='ArrowUp'){ e.preventDefault(); setDir(1); } else if(e.code==='ArrowDown'){ e.preventDefault(); setDir(-1); } };
      const onKeyUp=e=>{ if((e.code==='ArrowUp'&&dir>0)||(e.code==='ArrowDown'&&dir<0)) setDir(0); };
      window.addEventListener('keydown',onKey); window.addEventListener('keyup',onKeyUp);
      $('#gasBtn').addEventListener('pointerdown',e=>{e.preventDefault();gas();});
      const joy=cc.makeJoystick((x,y)=>{ const dz=0.4; setDir(y<-dz?1:y>dz?-1:0); });
      miniEl.__pad={ up:()=>setDir(1), down:()=>setDir(-1), act:gas };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); window.removeEventListener('keyup',onKeyUp); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }
      function finish(cr){ if(done) return; cleanup(); if(cr) sfx.bad(); else sfx.win(); const m=Math.floor(dist); resolve({score:m, scoreText:m+' m', crashed:cr}); }
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now;
        thrust-=0.22*dt; if(thrust<=0){ thrust=0; stall+=dt; } else stall=0;
        if(stall>1.3){ finish(true); return; }
        const speedFac=0.45+Math.max(0,thrust)*0.95, worldSpeed=7*speedFac;
        dist+=worldSpeed*dt*0.16;
        by+=dir*3.2*dt; if(stall>0){ vy-=6*dt; by+=vy*dt; } else vy=0;
        by=Math.max(FLOOR+0.4,Math.min(CEIL-0.4,by)); craft.position.y=by;
        craft.rotation.z=Math.max(-0.4,Math.min(0.4,dir*0.25)); craft.rotation.x=Math.max(-0.3,Math.min(0.3,-vy*0.05));
        nextSpawnZ+=worldSpeed*dt; if(nextSpawnZ>=0){ spawnPillar(-30); nextSpawnZ=-Math.max(8,26-Math.floor(dist)*0.05); }
        for(const pp of pillars){ pp.group.position.z+=worldSpeed*dt;
          if(!pp.scored && pp.group.position.z>0.2){ pp.scored=true; sfx.coin(); }
          if(!pp.hit && pp.group.position.z>-0.9 && pp.group.position.z<0.9){ if(by>pp.gapY+pp.gapH/2-0.3 || by<pp.gapY-pp.gapH/2+0.3){ pp.hit=true; finish(true); return; } } }
        for(let i=pillars.length-1;i>=0;i--){ if(pillars[i].group.position.z>8){ scene.remove(pillars[i].group); pillars.splice(i,1); } }
        trailMat.opacity=0.35+0.4*Math.abs(Math.sin(now/110)); trail.scale.setScalar(0.7+0.4*Math.sin(now/85));
        glow.position.set(0, by+0.5, 1.6);
        camera.position.y=0.7+by*0.32; camera.lookAt(0, by*0.5, -6);
        thf.style.width=(Math.max(0,thrust)*100)+'%';
        thf.style.background=thrust<0.25?'linear-gradient(90deg,#ff5a4a,#ff8a3a)':'linear-gradient(90deg,#4ad6ff,#49c26a)';
        scoreEl.textContent=Math.floor(dist)+' m';
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
