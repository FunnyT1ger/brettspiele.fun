// Geister-Duell (3D, third-person free-for-all shotgun brawl) — every player is a fighter:
// you steer YOUR figure, the rest (players + CPUs) are AI. Each has a SHOTGUN with a single
// shot: a close-range cone blast you must time. After firing you're empty and must grab a
// fresh shotgun pickup. Last one standing wins. Clear hit feedback (flash, sparks, knockback).
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).duel = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('shoot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="hpMe">Du ❤❤❤</span><span id="hpAlive">4 übrig</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl">
          <div class="rbtns"><button class="jumpbtn" id="jumpBtn">SPRUNG ⤴</button><button class="firebtn" id="fireBtn">FEUER 💥</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), hpMe=$('#hpMe'), hpAlive=$('#hpAlive'), fireBtn=$('#fireBtn'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 K.O.'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0a1420); scene.fog=new T.Fog(0x0a1420, 14, 46);
      // Karte aus dem Arena-Editor (arenas/*.json): Feldgröße, Podeste mit Rampe, Säulen, Spielzeit.
      const AM=cc.arenaFor?cc.arenaFor('duel','field'):null;
      const RAD=AM?AM.radius:10, PLR=0.42;
      // ---- multi-level arena: a raised central dais + two side platforms with ramps ----
      const plats=AM ? AM.items.filter(i=>i.t==='plat').map(i=>({cx:i.x, cz:i.z, r:i.r||1.9, ramp:i.ramp||1.2, h:i.h||1}))
        : [ {cx:0,cz:0, r:2.9, ramp:1.3, h:1.5}, {cx:0,cz:0, r:1.2, ramp:0.8, h:2.5},   // central dais + upper core
        {cx:7,cz:0, r:1.9, ramp:1.2, h:0.9}, {cx:-7,cz:0, r:1.9, ramp:1.2, h:1.2},
        {cx:0,cz:7, r:1.9, ramp:1.2, h:1.35}, {cx:0,cz:-7, r:1.9, ramp:1.2, h:0.7} ];
      function terrainH(x,z){ let m=0; for(const q of plats){ const d=Math.hypot(x-q.cx,z-q.cz); let h=0;
        if(d<=q.r) h=q.h; else if(d<=q.r+q.ramp) h=q.h*(1-(d-q.r)/q.ramp); if(h>m) m=h; } return m; }
      const floor=new T.Mesh(new T.CircleGeometry(RAD,48), new T.MeshStandardMaterial({color:0x121e2a, roughness:1}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      const ring=new T.Mesh(new T.TorusGeometry(RAD,0.22,8,56), new T.MeshStandardMaterial({color:0x3a5a70, emissive:0x1a3f52, emissiveIntensity:0.7}));
      ring.rotation.x=Math.PI/2; scene.add(ring);
      const stoneMat=new T.MeshStandardMaterial({color:0x263640, roughness:0.9, flatShading:true});
      const edgeMat=new T.MeshStandardMaterial({color:0x4ad6ff, emissive:0x2a90b0, emissiveIntensity:0.9});
      plats.forEach(q=>{ const frus=new T.Mesh(new T.CylinderGeometry(q.r, q.r+q.ramp, q.h, 34), stoneMat); frus.position.set(q.cx, q.h/2, q.cz); scene.add(frus);
        const top=new T.Mesh(new T.CircleGeometry(q.r,32), new T.MeshStandardMaterial({color:0x2e4250, roughness:0.85})); top.rotation.x=-Math.PI/2; top.position.set(q.cx,q.h+0.001,q.cz); scene.add(top);
        const edge=new T.Mesh(new T.TorusGeometry(q.r,0.07,6,28), edgeMat); edge.rotation.x=Math.PI/2; edge.position.set(q.cx,q.h,q.cz); scene.add(edge); });
      // ---- pillars: cover with collision ----
      const solids=[];
      const pillarMat=new T.MeshStandardMaterial({color:0x1e2a33, roughness:0.85, metalness:0.2, flatShading:true});
      const capMat=new T.MeshStandardMaterial({color:0x35505f, emissive:0x123040, emissiveIntensity:0.5, flatShading:true});
      (AM?AM.items.filter(i=>i.t==='pillar').map(i=>[i.x,i.z,i.r||0.7]):[[4.4,4.4],[-4.4,4.4],[4.4,-4.4],[-4.4,-4.4]].map(q=>[q[0],q[1],0.7])).forEach(([x,z,r])=>{ const k=r/0.7, y0=terrainH(x,z);
        const col=new T.Mesh(new T.CylinderGeometry(0.55*k,0.62*k,2.8,12), pillarMat); col.position.set(x,y0+1.4,z); scene.add(col);
        const cap=new T.Mesh(new T.CylinderGeometry(0.75*k,0.6*k,0.35,12), capMat); cap.position.set(x,y0+2.85,z); scene.add(cap); solids.push({x,z,r}); });
      function collideSolids(f){ for(const s of solids){ const dx=f.x-s.x, dz=f.z-s.z, d=Math.hypot(dx,dz), rr=s.r+PLR; if(d<rr && d>1e-4){ const pp=(rr-d)/d; f.x+=dx*pp; f.z+=dz*pp; } } }
      const rim=new T.PointLight(0x4ad6ff, 0.8, 70); rim.position.set(0,15,0); scene.add(rim);
      const glowC=new T.PointLight(0x8a5cff, 0.7, 26); glowC.position.set(0,2.6,0); scene.add(glowC);
      const l2=new T.PointLight(0xff5a7a, 0.5, 30); l2.position.set(7,4,-7); scene.add(l2);
      const l3=new T.PointLight(0x4affc0, 0.5, 30); l3.position.set(-7,4,7); scene.add(l3);

      function figFor(spec, fallbackColor){ let f=null; try{ if(makeFigure) f=makeFigure(spec); }catch(e){ f=null; }
        if(!f){ f=new T.Group(); f.add(new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:fallbackColor}))); } return f; }
      const gunMat=new T.MeshStandardMaterial({color:0x101418, roughness:0.5, metalness:0.4});
      function makeGun(){ const g=new T.Group(); const barrel=new T.Mesh(new T.BoxGeometry(0.12,0.12,0.7), gunMat); barrel.position.set(0,0,0.35);
        const stock=new T.Mesh(new T.BoxGeometry(0.12,0.18,0.28), gunMat); stock.position.set(0,-0.05,-0.05); g.add(barrel); g.add(stock); g.position.set(0.22,0.9,0.15); return g; }

      let list=(roster && roster()) || []; if(!list.length) list=[p]; list=list.slice(0,6);
      if(list.length<2) list=list.concat([{hex:0x9a2230, accent:0xff6a6a, key:'__foe__', id:-1, name:'Schemen'}]);
      const fighters=list.map((pl,i)=>{ const ang=i/list.length*Math.PI*2, fx=Math.cos(ang)*(RAD-2.6), fz=Math.sin(ang)*(RAD-2.6);
        const grp=new T.Group(); grp.add(figFor(pl,(pl.hex!=null?pl.hex:0xcccccc))); const gun=makeGun(); grp.add(gun); grp.position.set(fx,terrainH(fx,fz),fz); scene.add(grp);
        return { pl, grp, gun, x:fx, z:fz, y:terrainH(fx,fz), vy:0, grounded:true, jumpReq:false, yaw:Math.atan2(-fx,-fz), fx:0, fz:1, hp:3, alive:true, armed:true, kills:0, hitT:0, aim:0 }; });
      let meF=fighters.find(f=>f.pl.id===p.id) || fighters[0]; meF.isHuman=true;
      const meLight=new T.PointLight(0x88ffcc,0.6,6); scene.add(meLight);

      // shotgun pickups scattered around
      const pickMat=new T.MeshStandardMaterial({color:0x2a2f36, roughness:0.5, metalness:0.4});
      const glowMat=new T.MeshStandardMaterial({color:0xffd24a, emissive:0xffb020, emissiveIntensity:1.2, transparent:true, opacity:0.9});
      function randPos(){ const a=Math.random()*Math.PI*2, r=2+Math.random()*(RAD-3.5); return [Math.cos(a)*r, Math.sin(a)*r]; }
      const NP=Math.max(2, Math.ceil(fighters.length/2)); const pickups=[];
      for(let i=0;i<NP;i++){ const g=new T.Group(); const b=new T.Mesh(new T.BoxGeometry(0.14,0.14,0.8), pickMat); b.rotation.z=0.3;
        const halo=new T.Mesh(new T.TorusGeometry(0.5,0.06,6,20), glowMat); halo.rotation.x=Math.PI/2; g.add(b); g.add(halo);
        const [x,z]=randPos(); g.position.set(x,terrainH(x,z)+0.7,z); scene.add(g); pickups.push({grp:g, x, z, active:true, respawn:0}); }

      const fx=[];   // transient effects
      function addFx(x,y,z,base,grow,life,color,emis){ const m=new T.Mesh(new T.SphereGeometry(0.5,10,10), new T.MeshStandardMaterial({color, emissive:emis||color, emissiveIntensity:1.6, transparent:true, opacity:0.9}));
        m.position.set(x,y,z); m.scale.setScalar(base); scene.add(m); fx.push({mesh:m, life, maxlife:life, base, grow}); }

      let done=false, raf=0, last=performance.now(), t=0, hurtFlash=0, hitFlash=0;
      let pOut=false, banner=null, spec=null;   // shot down but still watching the arena run out
      const SPEED=4.8, TURN=3.7, CAP=(AM&&AM.opts.time)||40, RANGE=5.5, CONE=Math.cos(0.5), KNOCK=1.4, JUMP=6.6, GRAV=17;
      function stepJump(f, dt, wantJump){ const g=terrainH(f.x,f.z);
        if(f.grounded){ f.y=g; if(wantJump){ f.vy=JUMP; f.grounded=false; } }
        if(!f.grounded){ f.vy-=GRAV*dt; f.y+=f.vy*dt; if(f.y<=g){ f.y=g; f.vy=0; f.grounded=true; } } }
      camera.position.set(meF.x, 3.2, meF.z+4.4); let lookX=meF.x, lookZ=meF.z-3;
      let holdF=false,holdB=false,holdL=false,holdR=false,fireHeld=false, padF=false,padB=false,padL=false,padR=false,padFire=false, firePrev=false, jumpReq=false;

      function setGun(f,on){ if(f.gun) f.gun.visible=on; }
      function knock(g,ux,uz){ g.x+=ux*KNOCK; g.z+=uz*KNOCK; clampArena(g); }
      function blast(sh){ if(!sh.armed) return; sh.armed=false; setGun(sh,false); sfx.hop();
        addFx(sh.x+sh.fx*0.8, 1.1, sh.z+sh.fz*0.8, 0.5, 3, 0.14, 0xffe066, 0xffaa20);   // muzzle flash
        let anyHit=false;
        for(const g of fighters){ if(!g.alive||g===sh) continue; const dx=g.x-sh.x, dz=g.z-sh.z, d=Math.hypot(dx,dz)||0.001;
          if(d>RANGE) continue; if((dx/d)*sh.fx+(dz/d)*sh.fz < CONE) continue;
          const dmg=d<2.6?2:1; g.hp-=dmg; g.hitT=0.25; knock(g,dx/d,dz/d); addFx(g.x,1.1,g.z,0.4,4,0.35,0xff5a3a,0xff3a20); anyHit=true;
          if(g===meF){ hurtFlash=0.35; sfx.bad(); }
          if(g.hp<=0){ g.alive=false; g.grp.visible=false; sh.kills++; addFx(g.x,1.0,g.z,0.6,5,0.5,0xffffff,0xffd0d0); if(sh===meF) sfx.crystal();
            if(g!==meF) noteDown(); } }
        if(sh===meF && anyHit){ hitFlash=0.3; sfx.coin(); } }
      function fire(){ if(!done && meF.alive && meF.armed) blast(meF); }

      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'){e.preventDefault();holdF=true;} else if(k==='ArrowDown'){e.preventDefault();holdB=true;}
        else if(k==='ArrowLeft'){e.preventDefault();holdL=true;} else if(k==='ArrowRight'){e.preventDefault();holdR=true;}
        else if(k===' '||k==='Spacebar'){e.preventDefault(); if(!e.repeat) jumpReq=true;}
        else if(k==='f'||k==='F'||k==='Enter'){e.preventDefault();fireHeld=true;} };
      const ku=e=>{ const k=e.key;
        if(k==='ArrowUp')holdF=false; else if(k==='ArrowDown')holdB=false; else if(k==='ArrowLeft')holdL=false;
        else if(k==='ArrowRight')holdR=false; else if(k==='f'||k==='F'||k==='Enter')fireHeld=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      function hpr(id,on){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();on(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>on(false))); }
      const joy=cc.makeJoystick((x,y)=>{ const dz=0.4; holdL=x<-dz; holdR=x>dz; holdF=y<-dz; holdB=y>dz; });
      hpr('#fireBtn',v=>fireHeld=v); cv.addEventListener('pointerdown',e=>{e.preventDefault();fire();});
      $('#jumpBtn').addEventListener('pointerdown',e=>{e.preventDefault(); jumpReq=true;});
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true, act:()=>padFire=true };
      function aliveCount(){ let n=0; for(const f of fighters) if(f.alive) n++; return n; }
      function clampArena(f){ const d=Math.hypot(f.x,f.z); if(d>RAD-0.7){ const s=(RAD-0.7)/d; f.x*=s; f.z*=s; } }
      function updHUD(){ hpMe.textContent='Du '+'❤'.repeat(Math.max(0,meF.hp)); hpAlive.textContent=aliveCount()+' übrig';
        const empty=!meF.armed; fireBtn.textContent=empty?'LEER – Waffe holen':'FEUER 💥'; fireBtn.style.opacity=empty?'0.5':'1'; }
      updHUD();
      // ---- shot down, but the arena fights on ----
      // Your K.O. count is banked the moment you fall; staying to watch never changes it.
      function foes(){ return fighters.filter(f=>f!==meF); }
      function liveList(){ return foes().map(f=>({name:(f.pl.cpu?'🤖 ':'')+(f.pl.name||'Schemen'), color:f.pl.color, out:!f.alive})); }
      function foesLeft(){ let n=0; for(const f of foes()) if(f.alive) n++; return n; }
      function specTarget(){ if(spec && spec.alive) return spec;
        let best=null; for(const f of foes()) if(f.alive && (!best||f.kills>best.kills)) best=f; spec=best; return spec; }
      function defeatMe(){ if(pOut) return; pOut=true;
        if(!foesLeft()){ endMatch(); return; }
        if(cc.defeat) banner=cc.defeat({ sub:'Noch im Kampf: '+foesLeft(), live:liveList(), skipAfter:1800, onSkip:endMatch });
      }
      function noteDown(){ if(!pOut||!banner) return;
        banner.setLive(liveList()); banner.setSub(foesLeft()>1?('Noch im Kampf: '+foesLeft()):'Der Letzte steht'); }

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }
      function endMatch(){ if(done) return; const al=aliveCount(); const alive=meF.alive;
        const won=alive && al===1; const left=Math.max(0,CAP-t);
        const score=meF.kills*15 + (alive?30:0) + (won?40+Math.floor(left):0);
        const r={score, scoreText: won?'👑 Sieger!':(alive?(meF.kills+' K.O. · überlebt'):(meF.kills+' K.O.'))};
        done=true; cancelAnimationFrame(raf);
        if(alive){ cleanup(); sfx.win(); resolve(r); return; }
        if(banner){ cleanup(); resolve(r); return; }
        sfx.bad(); cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:meF.kills+' K.O. geschlagen'}); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(hurtFlash>0)hurtFlash-=dt; if(hitFlash>0)hitFlash-=dt;
        if(t>=CAP){ endMatch(); return; }
        // human
        if(meF.alive){ const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB,FIRE=fireHeld||padFire;
          meF.yaw+=((R?1:0)-(L?1:0))*TURN*dt; meF.fx=Math.sin(meF.yaw); meF.fz=-Math.cos(meF.yaw); const md=(F?1:0)-(B?1:0);
          if(md!==0){ meF.x+=meF.fx*SPEED*dt*md; meF.z+=meF.fz*SPEED*dt*md; clampArena(meF); collideSolids(meF); }
          if(FIRE && !firePrev) fire(); firePrev=FIRE;
          stepJump(meF, dt, jumpReq); jumpReq=false;
          meLight.position.set(meF.x, meF.y+1.4, meF.z); }
        padF=padB=padL=padR=padFire=false;
        // AI
        for(const f of fighters){ if(!f.alive||f===meF) continue;
          if(!f.armed){ let pu=null,pd=1e18; for(const q of pickups){ if(!q.active) continue; const dd=(q.x-f.x)**2+(q.z-f.z)**2; if(dd<pd){pd=dd;pu=q;} }
            if(pu){ const dx=pu.x-f.x, dz=pu.z-f.z, d=Math.hypot(dx,dz)||0.001; f.fx=dx/d; f.fz=dz/d; f.x+=f.fx*3.9*dt; f.z+=f.fz*3.9*dt; clampArena(f); } }
          else { let tgt=null,td=1e18; for(const g of fighters){ if(g===f||!g.alive) continue; const dd=(g.x-f.x)**2+(g.z-f.z)**2; if(dd<td){td=dd;tgt=g;} }
            if(tgt){ const dx=tgt.x-f.x, dz=tgt.z-f.z, d=Math.hypot(dx,dz)||0.001, ux=dx/d, uz=dz/d; f.fx=ux; f.fz=uz;
              const desired=d<3.2?-1:(d>4.4?1:0), strafe=Math.sin(t*1.2+f.pl.id*1.7)*0.6;
              f.x+=(ux*desired+(-uz)*strafe)*3.7*dt; f.z+=(uz*desired+ux*strafe)*3.7*dt; clampArena(f);
              f.aim = (d<RANGE-0.5 && (ux*f.fx+uz*f.fz)>CONE) ? f.aim+dt : 0;
              if(f.aim>0.35) blast(f); } }
          collideSolids(f); if(f.grounded && Math.random()<dt*0.4) f.jumpReq=true; stepJump(f, dt, f.jumpReq); f.jumpReq=false;
          f.grp.position.set(f.x, f.y, f.z); f.grp.rotation.y=Math.atan2(f.fx,f.fz); }
        // human figure transform + hit pulse
        meF.grp.position.set(meF.x, meF.y, meF.z); meF.grp.rotation.y=Math.atan2(meF.fx,meF.fz);
        for(const f of fighters){ if(f.hitT>0){ f.hitT-=dt; const s=1+Math.max(0,f.hitT)*0.7; f.grp.scale.setScalar(s); } else f.grp.scale.setScalar(1); }
        // pickups
        for(const q of pickups){ if(q.active){ q.grp.rotation.y+=dt*2; q.grp.position.y=terrainH(q.x,q.z)+0.7+Math.sin(t*3+q.x)*0.12;
            for(const f of fighters){ if(!f.alive||f.armed) continue; if(Math.hypot(f.x-q.x,f.z-q.z)<1.1){ f.armed=true; setGun(f,true); if(f===meF) sfx.coin();
              q.active=false; q.grp.visible=false; q.respawn=3+Math.random()*2.5; break; } } }
          else { q.respawn-=dt; if(q.respawn<=0){ const [nx,nz]=randPos(); q.x=nx; q.z=nz; q.grp.position.set(nx,terrainH(nx,nz)+0.7,nz); q.active=true; q.grp.visible=true; } } }
        // effects
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.maxlife; e.mesh.scale.setScalar(e.base*(1+pr*e.grow));
          if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.maxlife); if(e.life<=0){ scene.remove(e.mesh); fx.splice(i,1); } }
        updHUD();
        if(aliveCount()<=1){ endMatch(); return; }
        if(!meF.alive && !pOut) defeatMe();   // you're down — the arena fights on, you watch
        // camera: behind you — or, once you are down, behind whoever is leading the fight
        const k=Math.min(1,dt*7);
        const cam=(pOut?(specTarget()||meF):meF), tH=cam.y;
        camera.position.x+=((cam.x-cam.fx*4.4)-camera.position.x)*k; camera.position.z+=((cam.z-cam.fz*4.4)-camera.position.z)*k; camera.position.y+=((tH+3.2)-camera.position.y)*k;
        lookX+=((cam.x+cam.fx*4)-lookX)*k; lookZ+=((cam.z+cam.fz*4)-lookZ)*k; camera.lookAt(lookX,tH+1.0,lookZ);
        if(rim.color && rim.color.setHex) rim.color.setHex(hurtFlash>0?0xff3030:(hitFlash>0?0x40ff70:0x4ad6ff));
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
