// Schießbude (3D) — a row of shooters (all players, seen from behind) at their stands,
// EACH with their own three targets downrange. You shoot YOUR three; the others blast
// their own for flavour. Targets pop in random order — explosive ones (or a miss) stun
// you briefly. Score = your hits in the time.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).range = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, mini3D, miniSize, makeFigure, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('shoot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">🎯 0</div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="lanebtns"><button class="lanebtn" id="l0">◀</button><button class="lanebtn" id="l1">▲</button><button class="lanebtn" id="l2">▶</button></div></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore');
      const {W,H}=miniSize();   // full window; wide lens so the neighbours are in frame
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0🎯'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      camera.fov=76; camera.aspect=W/H; if(camera.updateProjectionMatrix) camera.updateProjectionMatrix();
      scene.background=new T.Color(0x0a141c); scene.fog=new T.Fog(0x0a141c, 14, 46);
      const kl=new T.PointLight(0x9fd0ff,0.9,60); kl.position.set(0,8,4); scene.add(kl);
      const floor=new T.Mesh(new T.PlaneGeometry(40,30), new T.MeshStandardMaterial({color:0x12202a, roughness:1})); floor.rotation.x=-Math.PI/2; scene.add(floor);
      const backWall=new T.Mesh(new T.PlaneGeometry(40,10), new T.MeshStandardMaterial({color:0x0e1a24, roughness:1})); backWall.position.set(0,5,-6); scene.add(backWall);

      const TZ=-4, SZ=-2.5, HID=0.35, UP=1.6, OFF=[-0.85,0,0.85];
      const white=new T.MeshStandardMaterial({color:0xf2f2f0, roughness:0.6});
      const red=new T.MeshStandardMaterial({color:0xe23a3a, roughness:0.5, emissive:0x400808, emissiveIntensity:0.3});
      const bombMat=new T.MeshStandardMaterial({color:0x15181c, roughness:0.5, metalness:0.35, flatShading:true});
      const bombGlow=new T.MeshStandardMaterial({color:0xff5a2a, emissive:0xff3a10, emissiveIntensity:1.4});
      const gunMat=new T.MeshStandardMaterial({color:0x101418, roughness:0.5, metalness:0.4});
      const standMat=new T.MeshStandardMaterial({color:0x223039, roughness:0.9, flatShading:true});
      const counterMat=new T.MeshStandardMaterial({color:0x1c2831, roughness:0.9, flatShading:true});
      const trimMat=new T.MeshStandardMaterial({color:0x4ad6ff, emissive:0x2a90b0, emissiveIntensity:0.7});

      function makeTarget(worldX){ const g=new T.Group(); g.position.set(worldX, HID, TZ);
        const disc=new T.Group();
        const base=new T.Mesh(new T.CylinderGeometry(0.5,0.5,0.09,26), white); base.rotation.x=Math.PI/2; disc.add(base);
        const r1=new T.Mesh(new T.TorusGeometry(0.34,0.08,8,26), red); r1.position.z=0.06; disc.add(r1);
        const r2=new T.Mesh(new T.TorusGeometry(0.17,0.07,8,24), white); r2.position.z=0.07; disc.add(r2);
        const c0=new T.Mesh(new T.CylinderGeometry(0.07,0.07,0.14,16), red); c0.rotation.x=Math.PI/2; c0.position.z=0.08; disc.add(c0);
        const bomb=new T.Group();
        const bcore=new T.Mesh(new T.SphereGeometry(0.42,16,12), bombMat); bomb.add(bcore);
        const bring=new T.Mesh(new T.TorusGeometry(0.44,0.06,6,20), bombGlow); bring.rotation.set(0.5,0.3,0); bomb.add(bring);
        const fuse=new T.Mesh(new T.ConeGeometry(0.07,0.28,8), bombMat); fuse.position.y=0.52; bomb.add(fuse);
        const spark=new T.Mesh(new T.SphereGeometry(0.07,8,8), bombGlow); spark.position.y=0.68; bomb.add(spark);
        disc.visible=false; bomb.visible=false; g.add(disc); g.add(bomb); scene.add(g);
        return { base, bcore, g, disc, bomb, active:false, kind:'normal', life:0, y:HID }; }
      function makeGun(){ const g=new T.Group(); const barrel=new T.Mesh(new T.BoxGeometry(0.1,0.1,0.7), gunMat); barrel.position.z=-0.35; g.add(barrel);
        const stock=new T.Mesh(new T.BoxGeometry(0.1,0.16,0.26), gunMat); stock.position.z=0.03; g.add(stock); return g; }

      // roster, human centred
      let rl=(roster && roster()) || []; if(!rl.length) rl=[p]; rl=rl.slice(0,5);
      const meRoster=rl.find(q=>q.id===p.id)||rl[0]; const others=rl.filter(q=>q!==meRoster);
      const SPACING=2.5;
      const arranged=[{pl:meRoster, x:0}];                       // you dead centre
      others.forEach((q,k)=>{ const side=k%2===0?1:-1, rank=Math.floor(k/2)+1; arranged.push({pl:q, x:side*rank*SPACING}); });
      const fx=[];
      function burst(x,y,z,color,base,life){ const m=new T.Mesh(new T.SphereGeometry(0.4,10,10), new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:1.6, transparent:true, opacity:0.9})); m.position.set(x,y,z); m.scale.setScalar(base); scene.add(m); fx.push({m,life:life||0.3,max:life||0.3,base}); }
      const hitMeshes=[];
      const shooters=arranged.map(({pl,x})=>{
        const grp=new T.Group(); grp.position.set(x,0,SZ);
        let f=null; try{ if(makeFigure) f=makeFigure(pl); }catch(e){ f=null; }
        if(f){ f.rotation.y=Math.PI; f.scale.setScalar(0.9); grp.add(f); }
        else { const m=new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:(pl.hex!=null?pl.hex:0xcccccc)})); m.position.y=0.6; grp.add(m); }
        const gun=makeGun(); gun.position.set(0.24,0.92,-0.5); grp.add(gun); scene.add(grp);
        const stand=new T.Mesh(new T.BoxGeometry(1.5,0.55,0.75), standMat); stand.position.set(x,0.28,SZ+0.2); scene.add(stand);
        const counter=new T.Mesh(new T.BoxGeometry(1.7,1.0,0.4), counterMat); counter.position.set(x,0.5,-3.35); scene.add(counter);
        const trim=new T.Mesh(new T.BoxGeometry(1.7,0.1,0.5), trimMat); trim.position.set(x,1.02,-3.35); scene.add(trim);
        const isPlayer = pl.id===p.id;
        const lanes=OFF.map(o=>{ const tg=makeTarget(x+o); if(isPlayer){ tg.base.userData={t:tg}; tg.bcore.userData={t:tg}; hitMeshes.push(tg.base, tg.bcore); } return tg; });
        return { pl, grp, gun, gunZ:-0.5, recoil:0, fireCd:0.5+Math.random()*1.4, aiCd:0.4, isPlayer, lanes, spawnT:0.4+Math.random()*0.6 }; });
      const mePlayer=shooters.find(s=>s.isPlayer) || shooters[0];
      const camBaseY=3.0, camX=0;                               // centred, pulled back so all lanes show
      camera.position.set(camX, camBaseY, SZ+5.2); camera.lookAt(camX, 1.15, TZ);
      function muzzle(sh){ burst(sh.grp.position.x+0.24, 0.95, sh.grp.position.z-0.95, 0xffe08a, 0.22, 0.12); }
      function recoilShot(sh){ sh.recoil=0.16; muzzle(sh); }

      let done=false, raf=0, last=performance.now(), t=0, hits=0, stun=0, stunMsg=''; const CAP=30;
      function spawnFor(sh){ const free=sh.lanes.map((l,i)=>i).filter(i=>!sh.lanes[i].active);
        if(!free.length) return; const ln=sh.lanes[free[Math.floor(Math.random()*free.length)]];
        ln.active=true; ln.kind=Math.random()<0.24?'bomb':'normal'; ln.life=Math.max(0.75, 1.6 - t*0.02);
        ln.disc.visible=ln.kind==='normal'; ln.bomb.visible=ln.kind==='bomb'; }
      function miss(){ if(done||stun>0) return; stun=0.8; stunMsg='✖ DANEBEN!'; sfx.bad(); burst(camX,1.4,TZ+2,0xff3030,0.5,0.3); }
      function shootLane(ln){ if(done||stun>0) return; recoilShot(mePlayer);
        if(!ln||!ln.active){ miss(); return; }
        if(ln.kind==='bomb'){ stun=1.25; stunMsg='💥 BETÄUBT!'; sfx.bad(); if(navigator.vibrate){ try{ navigator.vibrate(120); }catch(e){} } burst(ln.g.position.x, ln.y, TZ, 0xff5a2a, 0.9, 0.35); }
        else { hits++; sfx.coin(); burst(ln.g.position.x, ln.y, TZ, 0xffe066, 0.4, 0.3); scoreEl.textContent='🎯 '+hits; }
        ln.active=false; ln.life=0; }
      function shootHuman(i){ shootLane(mePlayer.lanes[i]); }

      const ray=new T.Raycaster(), ndc=new T.Vector2();
      cv.addEventListener('pointerdown',e=>{ e.preventDefault(); if(stun>0) return; const r=cv.getBoundingClientRect();
        ndc.x=((e.clientX-r.left)/r.width)*2-1; ndc.y=-((e.clientY-r.top)/r.height)*2+1; ray.setFromCamera(ndc,camera);
        const hs=ray.intersectObjects(hitMeshes,false); if(hs.length && hs[0].object.userData && hs[0].object.userData.t) shootLane(hs[0].object.userData.t); else { recoilShot(mePlayer); miss(); } });
      $('#l0').addEventListener('pointerdown',e=>{e.preventDefault();shootHuman(0);});
      $('#l1').addEventListener('pointerdown',e=>{e.preventDefault();shootHuman(1);});
      $('#l2').addEventListener('pointerdown',e=>{e.preventDefault();shootHuman(2);});
      const onKey=e=>{ if(e.key==='1'||e.code==='ArrowLeft'){e.preventDefault();shootHuman(0);} else if(e.key==='2'||e.code==='ArrowUp'||e.code==='Space'){e.preventDefault();shootHuman(1);} else if(e.key==='3'||e.code==='ArrowRight'){e.preventDefault();shootHuman(2);} };
      window.addEventListener('keydown',onKey);
      miniEl.__pad={ left:()=>shootHuman(0), up:()=>shootHuman(1), act:()=>shootHuman(1), right:()=>shootHuman(2) };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); miniEl.__pad=null; dispose(); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(stun>0) stun-=dt;
        if(t>=CAP){ cleanup(); sfx.win(); scoreEl.textContent='🎯 '+hits; resolve({score:hits, scoreText:hits+'🎯'}); return; }
        for(const sh of shooters){
          sh.spawnT-=dt; if(sh.spawnT<=0){ spawnFor(sh); sh.spawnT=Math.max(0.5, 1.1 - t*0.016)*(0.7+Math.random()*0.6); }
          for(const ln of sh.lanes){ if(ln.active){ ln.life-=dt; if(ln.life<=0) ln.active=false; }
            const target=ln.active?UP:HID; ln.y+=(target-ln.y)*Math.min(1,dt*12); ln.g.position.y=ln.y;
            if(!ln.active && ln.y<HID+0.05){ ln.disc.visible=false; ln.bomb.visible=false; }
            ln.disc.rotation.z+=dt*0.6; ln.bomb.rotation.y+=dt*1.5; }
          // AI shooters blast their own targets for flavour
          if(!sh.isPlayer){ sh.aiCd-=dt; if(sh.aiCd<=0){ const act=sh.lanes.find(l=>l.active && l.y>UP*0.7);
            if(act){ recoilShot(sh); act.active=false; act.life=0; sh.aiCd=0.35+Math.random()*0.5; } else sh.aiCd=0.12; } }
          if(sh.recoil>0){ sh.recoil-=dt; sh.gun.position.z=sh.gunZ+Math.min(0.12,sh.recoil*0.8); } else sh.gun.position.z=sh.gunZ;
        }
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.max; e.m.scale.setScalar(e.base*(1+pr*4)); if(e.m.material) e.m.material.opacity=Math.max(0,e.life/e.max); if(e.life<=0){ scene.remove(e.m); fx.splice(i,1); } }
        if(stun>0){ camera.position.x=camX+Math.sin(now/25)*0.12; camera.position.y=camBaseY+Math.cos(now/22)*0.1; scoreEl.textContent=stunMsg; }
        else { camera.position.x=camX; camera.position.y=camBaseY; const s=String(scoreEl.textContent); if(s.indexOf('BETÄUBT')>=0||s.indexOf('DANEBEN')>=0) scoreEl.textContent='🎯 '+hits; }
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
