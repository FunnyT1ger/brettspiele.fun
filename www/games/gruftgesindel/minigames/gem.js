// Edelstein-Mine (3D, top-down dig-for-gems) — you are a miner roaming a field of earth
// tiles. DIG the tile you stand on to unearth what's buried: gems of rising value (purple <
// blue < green < diamond < geode), plain rock, or the odd gas pocket that stuns you. Chain
// gems without hitting rock to build a combo multiplier. Grab as much as you can before the
// timer runs out — best haul wins. Single-player-per-turn, score-based.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).gem = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="tLeft">⏱ 35s</span><span id="gCount">💎 0</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl">
          <div class="rbtns"><button class="firebtn" id="fireBtn">GRABEN ⛏️</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), tLeft=$('#tLeft'), gCount=$('#gCount'), fireBtn=$('#fireBtn'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0💎'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0f0a1c); scene.fog=new T.Fog(0x0f0a1c, 14, 40);

      // Field scales with the current player count — bigger rounds get a bigger mine.
      const players=(roster && roster().length) || 1;
      const GN=Math.max(7, Math.min(11, 6+players)), TS=1.5, gridSpan=GN*TS, gridHalf=gridSpan/2, DUR=35;
      // floor of the mine
      const floor=new T.Mesh(new T.PlaneGeometry(gridSpan+2,gridSpan+2), new T.MeshStandardMaterial({color:0x1a1230, roughness:1}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      const rimRing=new T.Mesh(new T.TorusGeometry(gridHalf+0.8,0.08,8,64), new T.MeshStandardMaterial({color:0x8a5cff, emissive:0x4a2acc, emissiveIntensity:0.8}));
      rimRing.rotation.x=Math.PI/2; rimRing.position.y=0.02; scene.add(rimRing);
      scene.add(new T.AmbientLight(0x8a7bd6,0.5));
      const key=new T.DirectionalLight(0xffffff,0.5); key.position.set(3,6,4); scene.add(key);
      const rim=new T.PointLight(0xb090ff,0.7,60); rim.position.set(0,14,0); scene.add(rim);

      function rollContent(){ const r=Math.random();
        if(r<0.07) return {type:'bomb'};
        if(r<0.32) return {type:'rock'};
        if(r<0.60) return {type:'gem', v:1, color:0xb060ff};
        if(r<0.80) return {type:'gem', v:2, color:0x50a0ff};
        if(r<0.93) return {type:'gem', v:3, color:0x40e08a};
        if(r<0.985) return {type:'gem', v:5, color:0xffffff};
        return {type:'gem', v:8, color:0xff5aa0}; }

      const moundMat=new T.MeshStandardMaterial({color:0x5a3a26, roughness:1, flatShading:true});
      const holeMat=new T.MeshStandardMaterial({color:0x0a0712, roughness:1});
      const tiles=[];
      for(let r=0;r<GN;r++) for(let c=0;c<GN;c++){ const cx=-gridHalf+TS/2+c*TS, cz=-gridHalf+TS/2+r*TS;
        const mound=new T.Mesh(new T.ConeGeometry(TS*0.42,0.45,6), moundMat); mound.position.set(cx,0.22,cz); mound.rotation.y=Math.random()*1; scene.add(mound);
        const hole=new T.Mesh(new T.CircleGeometry(TS*0.42,18), holeMat); hole.rotation.x=-Math.PI/2; hole.position.set(cx,0.015,cz); hole.visible=false; scene.add(hole);
        tiles.push({cx, cz, mound, hole, dug:false, content:rollContent()}); }

      // the miner
      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      const miner=new T.Group(); if(fig) miner.add(fig); else miner.add(new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xcccccc)})));
      const pick=new T.Group(); const handle=new T.Mesh(new T.CylinderGeometry(0.04,0.04,0.7,6), new T.MeshStandardMaterial({color:0x6a4a2a}));
      handle.position.y=0.35; const head=new T.Mesh(new T.BoxGeometry(0.5,0.1,0.12), new T.MeshStandardMaterial({color:0xbfc7d0, metalness:0.6, roughness:0.4})); head.position.y=0.7;
      pick.add(handle); pick.add(head); pick.position.set(0.24,0.6,0.24); pick.rotation.x=-0.5; miner.add(pick);
      scene.add(miner);
      const mLight=new T.PointLight(0x9affd0,0.6,6); scene.add(mLight);

      const flyers=[];   // popped gems / bursts
      function popGem(cx,cz,color,big){ const g=new T.Mesh(new T.OctahedronGeometry(big?0.42:0.28,0),
        new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:1.6, transparent:true, opacity:1}));
        g.position.set(cx,0.5,cz); scene.add(g); flyers.push({mesh:g, life:0.7, maxlife:0.7, vy:1.6, spin:5}); }
      function burst(cx,cz,color){ const m=new T.Mesh(new T.SphereGeometry(0.5,8,8), new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:1.5, transparent:true, opacity:0.9}));
        m.position.set(cx,0.4,cz); m.scale.setScalar(0.3); scene.add(m); flyers.push({mesh:m, life:0.3, maxlife:0.3, vy:0, spin:0, grow:3}); }

      let mx=0, mz=gridHalf-TS/2, fx=0, fz=-1;   // miner position + facing
      let score=0, combo=0, mult=1, done=false, raf=0, last=performance.now(), t=0, timeLeft=DUR;
      let digCd=0, swingT=0, stun=0, flash=0;
      const SPEED=4.4+(GN-7)*0.16;   // a touch faster on larger fields so they stay coverable

      function idx(v){ return Math.max(0,Math.min(GN-1, Math.round((v+gridHalf-TS/2)/TS))); }
      function tileAt(){ return tiles[idx(mz)*GN + idx(mx)]; }
      function digTile(){ if(done||digCd>0||stun>0) return; digCd=0.3; swingT=0.28;
        const ti=tileAt(); if(!ti || ti.dug){ sfx.hop(); return; }
        ti.dug=true; ti.mound.visible=false; ti.hole.visible=true; const c=ti.content;
        if(c.type==='gem'){ combo++; mult=Math.min(5,1+Math.floor(combo/2)); score+=c.v*mult;
          popGem(ti.cx,ti.cz,c.color,c.v>=5); sfx.coin(); if(c.v>=5){ sfx.crystal(); flash=0.3; } }
        else if(c.type==='rock'){ combo=0; mult=1; sfx.hop(); burst(ti.cx,ti.cz,0x9a8a7a); }
        else { combo=0; mult=1; stun=0.65; sfx.bad(); flash=0.35; burst(ti.cx,ti.cz,0xff6a3a); } }

      // fixed schräg-oben camera framed to the whole field, then locked
      (function fitCam(){ const ty=0.3, R=gridHalf+1.0, aspect=W/H, vfov=camera.fov*Math.PI/180, elev=57*Math.PI/180;
        const dist=(R*1.12)/(Math.tan(vfov/2)*Math.min(aspect,1));
        camera.position.set(0, ty+dist*Math.sin(elev), dist*Math.cos(elev)); camera.lookAt(0,ty,0); })();

      let holdF=false,holdB=false,holdL=false,holdR=false,firePrev=false,
          padF=false,padB=false,padL=false,padR=false,padFire=false, fireHeld=false;
      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'){e.preventDefault();holdF=true;} else if(k==='ArrowDown'){e.preventDefault();holdB=true;}
        else if(k==='ArrowLeft'){e.preventDefault();holdL=true;} else if(k==='ArrowRight'){e.preventDefault();holdR=true;}
        else if(k===' '||k==='Spacebar'||k==='f'||k==='F'||k==='Enter'){e.preventDefault();fireHeld=true;} };
      const ku=e=>{ const k=e.key;
        if(k==='ArrowUp')holdF=false; else if(k==='ArrowDown')holdB=false; else if(k==='ArrowLeft')holdL=false;
        else if(k==='ArrowRight')holdR=false; else if(k===' '||k==='Spacebar'||k==='f'||k==='F'||k==='Enter')fireHeld=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      function hpr(id,on){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();on(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>on(false))); }
      const joy=cc.makeJoystick((x,y)=>{ const dz=0.4; holdL=x<-dz; holdR=x>dz; holdF=y<-dz; holdB=y>dz; });
      hpr('#fireBtn',v=>fireHeld=v); cv.addEventListener('pointerdown',e=>{e.preventDefault();digTile();});
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true, act:()=>padFire=true };

      function updHUD(){ tLeft.textContent='⏱ '+Math.ceil(Math.max(0,timeLeft))+'s';
        gCount.textContent='💎 '+score+(mult>1?'  ×'+mult:''); }
      updHUD();

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt; timeLeft-=dt;
        if(digCd>0)digCd-=dt; if(swingT>0)swingT-=dt; if(stun>0)stun-=dt; if(flash>0)flash-=dt;
        if(timeLeft<=0){ cleanup(); sfx.win(); resolve({score, scoreText:score+'💎'}); return; }

        // movement (absolute, fixed camera) + dig
        const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB,FIRE=fireHeld||padFire;
        let dx=(R?1:0)-(L?1:0), dz=(B?1:0)-(F?1:0);
        if((dx||dz) && stun<=0){ const n=Math.hypot(dx,dz); dx/=n; dz/=n; fx=dx; fz=dz;
          mx+=dx*SPEED*dt; mz+=dz*SPEED*dt;
          const lim=gridHalf-0.4; mx=Math.max(-lim,Math.min(lim,mx)); mz=Math.max(-lim,Math.min(lim,mz)); }
        if(FIRE && !firePrev) digTile(); firePrev=FIRE;
        padF=padB=padL=padR=padFire=false;

        miner.position.set(mx,0,mz); miner.rotation.y=Math.atan2(fx,fz);
        if(stun>0) miner.rotation.z=Math.sin(t*40)*0.12; else miner.rotation.z=0;
        pick.rotation.x = swingT>0 ? -0.5 - Math.sin((0.28-swingT)/0.28*Math.PI)*1.4 : -0.5;
        mLight.position.set(mx,1.4,mz);

        // highlight the tile under the miner
        const cur=tileAt();
        for(const ti of tiles){ if(!ti.dug){ ti.mound.scale.y = (ti===cur) ? 1.15 : 1; } }

        // flyers
        for(let i=flyers.length-1;i>=0;i--){ const e=flyers[i]; e.life-=dt; const pr=1-e.life/e.maxlife;
          if(e.grow) e.mesh.scale.setScalar(0.3*(1+pr*e.grow)); e.mesh.position.y+=e.vy*dt; e.mesh.rotation.y+=e.spin*dt;
          if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.maxlife); if(e.life<=0){ scene.remove(e.mesh); flyers.splice(i,1); } }
        updHUD();
        if(rim.color && rim.color.setHex) rim.color.setHex(flash>0?0xfff0a0:0xb090ff);
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
