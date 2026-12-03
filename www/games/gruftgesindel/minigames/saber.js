// Klingensturm (3D, third-person lightsaber duel) — every player is a blade-fighter who
// blinks around the arena at breakneck speed. Your ATTACK is a lightning-fast lunge-slash
// that covers ground in a blink; land it in the front arc to strike a foe. Two blades meeting
// at once CLASH (a parry: sparks, both flung back, no damage). Two hits and a fighter is
// down — and back a moment later: it is a timed melee (DUR), most K.O.s wins. Neon trails
// sell the speed.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).saber = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="hpMe">Du ❤❤</span><span id="hpAlive">⏱ 1:30</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl">
          <div class="rbtns"><button class="firebtn" id="fireBtn">SCHLAG ⚡</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), hpMe=$('#hpMe'), hpAlive=$('#hpAlive'), fireBtn=$('#fireBtn'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 K.O.'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x080614); scene.fog=new T.Fog(0x080614, 14, 46);

      const RAD=7, PLR=0.42;
      // ---- arena floor: dark disc with a neon grid + glowing rim ----
      const floor=new T.Mesh(new T.CircleGeometry(RAD,56), new T.MeshStandardMaterial({color:0x0e0b22, roughness:1}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      const gridMat=new T.LineBasicMaterial({color:0x2a2f66, transparent:true, opacity:0.6});
      const gpts=[]; for(let i=-RAD;i<=RAD;i+=1.5){ gpts.push(new T.Vector3(i,0.02,-RAD),new T.Vector3(i,0.02,RAD),
        new T.Vector3(-RAD,0.02,i),new T.Vector3(RAD,0.02,i)); }
      const grid=new T.LineSegments(new T.BufferGeometry().setFromPoints(gpts), gridMat); scene.add(grid);
      const rimMat=new T.MeshStandardMaterial({color:0x5ce0ff, emissive:0x2a90ff, emissiveIntensity:1.0});
      const rimRing=new T.Mesh(new T.TorusGeometry(RAD,0.14,10,64), rimMat); rimRing.rotation.x=Math.PI/2; scene.add(rimRing);
      const rim=new T.PointLight(0x7aa0ff, 0.8, 80); rim.position.set(0,15,0); scene.add(rim);
      const glow=new T.PointLight(0x8a5cff, 0.5, 30); glow.position.set(0,4,0); scene.add(glow);

      function figFor(spec, fallbackColor){ let f=null; try{ if(makeFigure) f=makeFigure(spec); }catch(e){ f=null; }
        if(!f){ f=new T.Group(); f.add(new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:fallbackColor}))); } return f; }
      const hiltMat=new T.MeshStandardMaterial({color:0x202028, roughness:0.5, metalness:0.6});
      function makeBlade(color){ const g=new T.Group();
        const hilt=new T.Mesh(new T.CylinderGeometry(0.05,0.05,0.32,8), hiltMat); hilt.position.y=-0.9;
        const blade=new T.Mesh(new T.CylinderGeometry(0.05,0.045,1.7,8),
          new T.MeshStandardMaterial({color:0xffffff, emissive:color, emissiveIntensity:1.8})); blade.position.y=0.05;
        g.add(hilt); g.add(blade); g.position.set(0.3,0.95,0.12); g.rotation.x=-0.35; return g; }

      let list=(roster && roster()) || []; if(!list.length) list=[p]; list=list.slice(0,6);
      if(list.length<2) list=list.concat([{hex:0x9a2230, accent:0xff6a6a, key:'__foe__', id:-1, name:'Schemen'}]);
      const fighters=list.map((pl,i)=>{ const ang=i/list.length*Math.PI*2, r=RAD-2.4, fx0=Math.cos(ang)*r, fz0=Math.sin(ang)*r;
        const bladeCol = (pl.accent!=null?pl.accent:(pl.hex!=null?pl.hex:0x5ce0ff));
        const grp=new T.Group(); grp.add(figFor(pl,(pl.hex!=null?pl.hex:0xcccccc))); const blade=makeBlade(bladeCol); grp.add(blade);
        grp.position.set(fx0,0,fz0); scene.add(grp);
        return { pl, grp, blade, bladeCol, x:fx0, z:fz0, yaw:Math.atan2(-fx0,-fz0), fx:0, fz:1, vx:0, vz:0,
                 hp:2, alive:true, kills:0, deaths:0, respT:0, inv:0, atkT:0, cd:0, lungeT:0, hitT:0, streakT:0, lastHitBy:null, lastHitT:0 }; });
      let meF=fighters.find(f=>f.pl.id===p.id) || fighters[0]; meF.isHuman=true;
      const meLight=new T.PointLight(meF.bladeCol,0.7,7); scene.add(meLight);

      const fx=[];   // transient effects + speed streaks
      function addFx(x,y,z,base,grow,life,color){ const m=new T.Mesh(new T.SphereGeometry(0.5,10,10),
        new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:1.8, transparent:true, opacity:0.95}));
        m.position.set(x,y,z); m.scale.setScalar(base); scene.add(m); fx.push({mesh:m, life, maxlife:life, base, grow}); }
      function addStreak(f){ const m=new T.Mesh(new T.CylinderGeometry(0.04,0.03,1.5,6),
        new T.MeshBasicMaterial({color:f.bladeCol, transparent:true, opacity:0.5}));
        m.position.set(f.x, 1.0, f.z); m.rotation.set(-0.35,Math.atan2(f.fx,f.fz),0); scene.add(m);
        fx.push({mesh:m, life:0.18, maxlife:0.18, base:1, grow:0}); }

      let done=false, raf=0, last=performance.now(), t=0, hurtFlash=0, hitFlash=0;
      const SPEED=8.6, DUR=90, HP=2, LUNGE_SPEED=19, STRIKE_RANGE=2.5, STRIKE_ARC=Math.cos(0.85),
            ATK_CD=0.34, KNOCK=3.0, STREAK_DT=0.045,
            RESPAWN=1.1, INV=1.4;   // seconds gone / seconds untouchable after coming back

      // live standings in the shared rivals panel (it otherwise shows the bots' pre-rolled
      // numbers, which mean nothing here — the bots fight for real). Put back as found on exit.
      const rvEl=$('#mgRivals'), rvPrev=rvEl?{html:rvEl.innerHTML, on:rvEl.classList.contains('on')}:null; let rvDirty=true;
      function pts(f){ return f.kills*10-f.deaths; }   // K.O.s decide; going down less often breaks ties
      function updRivals(){ if(!rvEl||!rvDirty) return; rvDirty=false;
        rvEl.innerHTML='<div class="rv-hdr">Gegner</div>'+fighters.filter(f=>f!==meF).sort((a,b)=>pts(b)-pts(a)).map(f=>
          `<div class="mg-rival">${blobHTML(f.pl.color||'#9a2230')}<span class="rv-nm">${escapeHTML(f.pl.name||'Schemen')}${f.pl.cpu?' 🤖':''}</span><span class="rv-sc">${f.kills}&nbsp;K.O.</span></div>`).join('');
        rvEl.classList.add('on'); }
      function clock(){ const s=Math.max(0,Math.ceil(DUR-t)); return '⏱ '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); }
      // where to come back in: the candidate spot furthest from everybody still standing
      function spawnSpot(f, r){ let best=null, bd=-1;
        for(let i=0;i<10;i++){ const a=i/10*Math.PI*2+t, x=Math.cos(a)*r, z=Math.sin(a)*r; let md=1e9;
          for(const g of fighters){ if(g===f||!g.alive) continue; md=Math.min(md,Math.hypot(g.x-x,g.z-z)); }
          if(md>bd){ bd=md; best=[x,z]; } }
        return best; }
      function result(){ const top=fighters.every(f=>f===meF||pts(f)<=pts(meF)) && meF.kills>0;
        const txt=f=>f.kills+' K.O.'+(f.deaths?' · '+f.deaths+'× raus':'');
        const rivals={}; for(const f of fighters){ if(f!==meF && f.pl.cpu) rivals[f.pl.id]={score:Math.max(0,pts(f)), scoreText:txt(f)}; }
        return {top, r:{score:Math.max(0,pts(meF)), scoreText:(top?'👑 ':'')+txt(meF), rivals}}; }
      function respawn(f){ const [x,z]=spawnSpot(f, RAD-2.2);
        f.x=x; f.z=z; f.vx=f.vz=0; f.hp=HP; f.alive=true; f.hitT=0; f.cd=0; f.atkT=0; f.lungeT=0; f.inv=INV;
        const d=Math.hypot(x,z)||1; f.fx=-x/d; f.fz=-z/d; f.grp.scale.setScalar(1); f.grp.position.set(x,0,z); f.grp.visible=true;
        addFx(x,1.0,z,0.5,4,0.35,f.bladeCol); if(f===meF) sfx.go(); }
      function clampArena(f){ const d=Math.hypot(f.x,f.z); if(d>RAD-0.6){ const s=(RAD-0.6)/d; f.x*=s; f.z*=s; } }

      function strike(a){ if(a.cd>0 || a.hitT>0.1 || !a.alive) return; a.cd=ATK_CD; a.atkT=0.2; a.lungeT=0.16; a.inv=0; sfx.hop();   // attacking ends your own protection
        addFx(a.x+a.fx*0.9, 1.0, a.z+a.fz*0.9, 0.3, 2, 0.1, a.bladeCol);
        let anyHit=false;
        for(const g of fighters){ if(!g.alive||g===a||g.inv>0) continue; const dx=g.x-a.x, dz=g.z-a.z, d=Math.hypot(dx,dz)||0.001;
          if(d>STRIKE_RANGE) continue; if((dx/d)*a.fx+(dz/d)*a.fz < STRIKE_ARC) continue;
          const facing = (-dx/d)*g.fx + (-dz/d)*g.fz;   // is the target's blade turned toward us?
          if(g.atkT>0 && facing>0.2){   // both blades meet → CLASH / parry (no damage)
            a.vx-=(dx/d)*KNOCK; a.vz-=(dz/d)*KNOCK; g.vx+=(dx/d)*KNOCK; g.vz+=(dz/d)*KNOCK;
            addFx((a.x+g.x)/2, 1.05, (a.z+g.z)/2, 0.4, 4, 0.28, 0xffffff);
            if(a===meF||g===meF){ hitFlash=0.2; sfx.coin(); } anyHit=true; continue; }
          g.hp-=1; g.hitT=0.32; g.vx+=(dx/d)*KNOCK; g.vz+=(dz/d)*KNOCK; g.lastHitBy=a; g.lastHitT=t;
          addFx(g.x, 1.05, g.z, 0.35, 3.2, 0.32, a.bladeCol); anyHit=true;
          if(g===meF){ hurtFlash=0.35; sfx.bad(); }
          if(g.hp<=0){ g.alive=false; g.grp.visible=false; g.deaths++; g.respT=RESPAWN; rvDirty=true; addFx(g.x,1.0,g.z,0.6,5,0.5,0xffffff);
            if(a!==g){ a.kills++; if(a===meF){ sfx.crystal(); hitFlash=0.3; } } } }
        if(a===meF && anyHit && hitFlash<=0) hitFlash=0.22; }
      function fireMe(){ if(!done && meF.alive) strike(meF); }

      // Fixed isometric camera — angled from above, looking down at the whole arena. It
      // never moves or rotates, so movement stays absolute: ▲▼◀▶ = up/down/left/right on screen.
      // Distance is derived once from the viewport aspect so the full disc fits in portrait
      // AND landscape; after that the camera is locked for the whole duel.
      (function fitCam(){ const ty=0.6, R=RAD+0.9, aspect=W/H, vfov=camera.fov*Math.PI/180, elev=56*Math.PI/180;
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
      hpr('#fireBtn',v=>fireHeld=v); cv.addEventListener('pointerdown',e=>{e.preventDefault();fireMe();});
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true, act:()=>padFire=true };

      function updHUD(){ hpMe.textContent='Du '+(meF.alive?'❤'.repeat(Math.max(0,meF.hp)):'💀')+' · '+meF.kills+' K.O.';
        hpAlive.textContent=clock(); updRivals();
        const cool=meF.cd>0; fireBtn.textContent=cool?'…':'SCHLAG ⚡'; fireBtn.style.opacity=cool?'0.55':'1'; }
      updHUD();

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null;
        if(rvEl&&rvPrev){ rvEl.innerHTML=rvPrev.html; rvEl.classList.toggle('on',rvPrev.on); } dispose(); }
      function endMatch(){ if(done) return; const {top,r}=result();
        cleanup(); if(top) sfx.win(); else sfx.go(); resolve(r); }

      function moveFighter(f, ux, uz, dt){ // shared: lunge overrides, then apply speed + knockback + friction
        if(f.lungeT>0){ f.x+=f.fx*LUNGE_SPEED*dt; f.z+=f.fz*LUNGE_SPEED*dt; }
        else if(ux||uz){ f.x+=ux*SPEED*dt; f.z+=uz*SPEED*dt; }
        f.x+=f.vx*dt; f.z+=f.vz*dt; const fr=Math.max(0,1-6*dt); f.vx*=fr; f.vz*=fr;
        clampArena(f);
        f.streakT-=dt; const moving=f.lungeT>0 || ux||uz || Math.hypot(f.vx,f.vz)>2;
        if(moving && f.streakT<=0){ f.streakT=STREAK_DT; addStreak(f); } }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(!(dt>0))dt=0; else if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(hurtFlash>0)hurtFlash-=dt; if(hitFlash>0)hitFlash-=dt;
        if(t>=DUR){ endMatch(); return; }
        for(const f of fighters){ if(f.inv>0) f.inv-=dt; if(!f.alive){ f.respT-=dt; if(f.respT<=0) respawn(f); } }

        // timers
        for(const f of fighters){ if(f.cd>0)f.cd-=dt; if(f.atkT>0)f.atkT-=dt; if(f.lungeT>0)f.lungeT-=dt; if(f.hitT>0)f.hitT-=dt; }

        // human — absolute movement relative to the fixed camera (up = into the screen)
        if(meF.alive){ const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB,FIRE=fireHeld||padFire;
          let dx=(R?1:0)-(L?1:0), dz=(B?1:0)-(F?1:0);
          if(dx||dz){ const n=Math.hypot(dx,dz); dx/=n; dz/=n; if(meF.lungeT<=0 && meF.hitT<=0){ meF.fx=dx; meF.fz=dz; } }
          const mv=meF.hitT>0?0:1;
          if(FIRE && !firePrev) fireMe(); firePrev=FIRE;
          moveFighter(meF, dx*mv, dz*mv, dt);
          meLight.position.set(meF.x, 1.2, meF.z); }
        padF=padB=padL=padR=padFire=false;

        // AI blades
        for(const f of fighters){ if(!f.alive||f===meF) continue;
          let tgt=null,td=1e18; for(const g of fighters){ if(g===f||!g.alive||g.inv>0) continue; const dd=(g.x-f.x)**2+(g.z-f.z)**2; if(dd<td){td=dd;tgt=g;} }
          let ux=0,uz=0;
          if(tgt && f.lungeT<=0 && f.hitT<=0){ const dx=tgt.x-f.x, dz=tgt.z-f.z, d=Math.hypot(dx,dz)||0.001, ax=dx/d, az=dz/d;
            f.fx=ax; f.fz=az; const strafe=Math.sin(t*2.2+(f.pl.id||0)*1.7)*0.7;
            const approach = d>STRIKE_RANGE-0.4 ? 1 : -0.3;   // close in, then jockey
            ux=ax*approach+(-az)*strafe; uz=az*approach+ax*strafe; const n=Math.hypot(ux,uz)||1; ux/=n; uz/=n;
            if(d<STRIKE_RANGE-0.2 && (ax*f.fx+az*f.fz)>STRIKE_ARC && Math.random()<dt*4.0) strike(f); }
          moveFighter(f, ux, uz, dt); }

        // transforms + blade slash animation
        for(const f of fighters){ if(!f.alive) continue;
          f.grp.position.set(f.x, 0, f.z); f.grp.rotation.y=Math.atan2(f.fx,f.fz);
          if(f.blade){ const sw=f.atkT>0 ? Math.sin((0.2-f.atkT)/0.2*Math.PI)*1.3 : 0; f.blade.rotation.z=-sw; f.blade.rotation.x=-0.35-sw*0.3; }
          const s=f.hitT>0?1+f.hitT*0.6:1; f.grp.scale.setScalar(s);
          f.grp.visible = !(f.inv>0) || (Math.floor(t*14)%2===0); }   // blinking = just back, can't be hit yet

        // fx / streaks
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.maxlife; e.mesh.scale.setScalar(e.base*(1+pr*e.grow));
          if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.maxlife); if(e.life<=0){ scene.remove(e.mesh); fx.splice(i,1); } }
        updHUD();


        // fixed camera — no follow; only the rim reacts to hits
        if(rim.color && rim.color.setHex) rim.color.setHex(hurtFlash>0?0xff3030:(hitFlash>0?0x8affff:0x7aa0ff));
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
