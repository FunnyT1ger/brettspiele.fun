// Höllen-Boxen (3D, third-person ring-out brawl) — every player is a boxer in a raised
// ring: you steer YOUR figure, the rest (players + CPUs) are AI. PUNCH shoves nearby
// foes away with heavy knockback. The four SIDE ropes ("Banden") fling fighters back
// into the ring — but the four CORNERS have no rope, so a fighter knocked toward a
// corner sails off the edge and plummets out.
// It is a timed brawl, not last-man-standing: whoever goes over the edge drops back into the
// ring a moment later, until the clock (DUR) runs out. Most K.O.s wins.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).box = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('flee');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="hpMe">Du 🥊</span><span id="hpAlive">⏱ 1:30</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl">
          <div class="rbtns"><button class="firebtn" id="fireBtn">SCHLAG 👊</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), hpMe=$('#hpMe'), hpAlive=$('#hpAlive'), fireBtn=$('#fireBtn'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 K.O.'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x1a0a12); scene.fog=new T.Fog(0x1a0a12, 16, 52);

      const RING=6, CORNER=1.7, PLR=0.42;   // half-extent, corner-gap band, fighter radius

      // ---- the raised ring: a square block over a void, glowing top border ----
      const block=new T.Mesh(new T.BoxGeometry(2*RING+0.8, 2.4, 2*RING+0.8),
        new T.MeshStandardMaterial({color:0x2a1420, roughness:0.95, flatShading:true}));
      block.position.y=-1.2; scene.add(block);
      const canvasTop=new T.Mesh(new T.PlaneGeometry(2*RING, 2*RING),
        new T.MeshStandardMaterial({color:0x3a1c26, roughness:0.9}));
      canvasTop.rotation.x=-Math.PI/2; canvasTop.position.y=0.001; scene.add(canvasTop);
      // faint centre logo ring
      const mid=new T.Mesh(new T.TorusGeometry(1.7,0.06,8,40),
        new T.MeshStandardMaterial({color:0xff6a4a, emissive:0xff3a20, emissiveIntensity:0.6}));
      mid.rotation.x=Math.PI/2; mid.position.y=0.02; scene.add(mid);
      // glowing top edge
      const edgeMat=new T.MeshStandardMaterial({color:0xff5a4a, emissive:0xff3010, emissiveIntensity:0.8});
      [[0,RING],[0,-RING]].forEach(([_,z])=>{ const e=new T.Mesh(new T.BoxGeometry(2*RING+0.8,0.12,0.14), edgeMat); e.position.set(0,0.03,z); scene.add(e); });
      [[RING,0],[-RING,0]].forEach(([x,_])=>{ const e=new T.Mesh(new T.BoxGeometry(0.14,0.12,2*RING+0.8), edgeMat); e.position.set(x,0.03,0); scene.add(e); });

      // ---- corner posts (open corners: no rope between the post pairs) ----
      const postMat=new T.MeshStandardMaterial({color:0x201018, roughness:0.7, metalness:0.3, flatShading:true});
      const knobMat=new T.MeshStandardMaterial({color:0xffd24a, emissive:0xffa020, emissiveIntensity:0.9});
      [[RING,RING],[-RING,RING],[RING,-RING],[-RING,-RING]].forEach(([x,z])=>{
        const post=new T.Mesh(new T.CylinderGeometry(0.16,0.18,1.7,10), postMat); post.position.set(x,0.85,z); scene.add(post);
        const knob=new T.Mesh(new T.SphereGeometry(0.22,12,10), knobMat); knob.position.set(x,1.75,z); scene.add(knob); });

      // ---- side ropes ("Banden"): two strands per side, leaving a gap at each corner ----
      const ropes=[];   // {mesh} — brighten briefly on a bounce
      const ropeMat=()=>new T.MeshStandardMaterial({color:0xff4a4a, emissive:0x6a0e0e, emissiveIntensity:0.5});
      const span=2*(RING-CORNER);
      [0.6,1.15].forEach(y=>{
        [[0,RING],[0,-RING]].forEach(([_,z])=>{ const m=ropeMat(); const r=new T.Mesh(new T.BoxGeometry(span,0.07,0.07), m); r.position.set(0,y,z); scene.add(r); ropes.push(r); });
        [[RING,0],[-RING,0]].forEach(([x,_])=>{ const m=ropeMat(); const r=new T.Mesh(new T.BoxGeometry(0.07,0.07,span), m); r.position.set(x,y,0); scene.add(r); ropes.push(r); });
      });
      let ropeGlow=0;

      const rim=new T.PointLight(0xff8a5a, 0.9, 80); rim.position.set(0,16,0); scene.add(rim);
      const l2=new T.PointLight(0xff4a6a,0.6,34); l2.position.set(8,5,-8); scene.add(l2);
      const l3=new T.PointLight(0x5a7aff,0.5,34); l3.position.set(-8,5,8); scene.add(l3);

      function figFor(spec, fallbackColor){ let f=null; try{ if(makeFigure) f=makeFigure(spec); }catch(e){ f=null; }
        if(!f){ f=new T.Group(); f.add(new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:fallbackColor}))); } return f; }
      const gloveMat=new T.MeshStandardMaterial({color:0xd42030, emissive:0x400008, emissiveIntensity:0.4, roughness:0.6});
      function makeGlove(){ const g=new T.Mesh(new T.SphereGeometry(0.16,12,10), gloveMat); g.position.set(0.16,0.92,0.42); return g; }

      let list=(roster && roster()) || []; if(!list.length) list=[p]; list=list.slice(0,6);
      if(list.length<2) list=list.concat([{hex:0x9a2230, accent:0xff6a6a, key:'__foe__', id:-1, name:'Schemen'}]);
      const fighters=list.map((pl,i)=>{ const ang=i/list.length*Math.PI*2, r=RING-2.2, fx0=Math.cos(ang)*r, fz0=Math.sin(ang)*r;
        const grp=new T.Group(); grp.add(figFor(pl,(pl.hex!=null?pl.hex:0xcccccc))); const glove=makeGlove(); grp.add(glove);
        grp.position.set(fx0,0,fz0); scene.add(grp);
        return { pl, grp, glove, x:fx0, z:fz0, y:0, vx:0, vz:0, vy:0, yaw:Math.atan2(-fx0,fz0), fx:0, fz:1,
                 alive:true, out:false, grounded:true, kills:0, deaths:0, respT:0, inv:0, punchT:0, cd:0, hitT:0, lastHitBy:null, lastHitT:0, spin:0 }; });
      let meF=fighters.find(f=>f.pl.id===p.id) || fighters[0]; meF.isHuman=true;
      const meLight=new T.PointLight(0x88ffcc,0.6,6); scene.add(meLight);

      const fx=[];   // transient effects
      function addFx(x,y,z,base,grow,life,color,emis){ const m=new T.Mesh(new T.SphereGeometry(0.5,10,10),
        new T.MeshStandardMaterial({color, emissive:emis||color, emissiveIntensity:1.6, transparent:true, opacity:0.9}));
        m.position.set(x,y,z); m.scale.setScalar(base); scene.add(m); fx.push({mesh:m, life, maxlife:life, base, grow}); }

      let done=false, raf=0, last=performance.now(), t=0, hurtFlash=0, hitFlash=0;
      const SPEED=5.0, TURN=3.4, DUR=90, PUNCH_CD=0.42, PUNCH_RANGE=1.75, PUNCH_CONE=Math.cos(0.72),
            PUNCH_FORCE=11, RECOIL=2.2, FRICT=4.2, BOUNCE=0.62, BOUNCE_BOOST=3.6, GRAV=24, FALLOUT=-4,
            RESPAWN=1.2, INV=1.5;   // seconds out of the ring / seconds untouchable after dropping back in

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


      function punch(sh){ if(sh.cd>0 || sh.hitT>0.12 || sh.out || !sh.alive) return; sh.cd=PUNCH_CD; sh.punchT=0.2; sh.inv=0; sfx.hop();   // swinging ends your own protection
        addFx(sh.x+sh.fx*0.7, 1.0, sh.z+sh.fz*0.7, 0.3, 2.2, 0.12, 0xffe066, 0xffaa20);
        let anyHit=false;
        for(const g of fighters){ if(!g.alive||g.out||g===sh||g.inv>0) continue; const dx=g.x-sh.x, dz=g.z-sh.z, d=Math.hypot(dx,dz)||0.001;
          if(d>PUNCH_RANGE) continue; if((dx/d)*sh.fx+(dz/d)*sh.fz < PUNCH_CONE) continue;
          g.vx+=(dx/d)*PUNCH_FORCE; g.vz+=(dz/d)*PUNCH_FORCE; g.hitT=0.3; g.lastHitBy=sh; g.lastHitT=t;
          sh.vx-=(dx/d)*RECOIL; sh.vz-=(dz/d)*RECOIL;
          addFx(g.x, 1.05, g.z, 0.35, 3, 0.3, 0xff5a3a, 0xff3a20); anyHit=true;
          if(g===meF){ hurtFlash=0.35; sfx.bad(); } }
        if(sh===meF && anyHit){ hitFlash=0.28; sfx.coin(); } }
      function fireMe(){ if(!done && meF.alive && !meF.out) punch(meF); }

      // ---- ring boundary: side ropes bounce inward, open corners let you fall out ----
      function edges(f){ if(f.out) return; const ax=Math.abs(f.x), az=Math.abs(f.z);
        const overX=ax>RING, overZ=az>RING; if(!overX && !overZ) return;
        const cornerOut = (overX && overZ) || (overX && az>RING-CORNER) || (overZ && ax>RING-CORNER);
        if(cornerOut){ f.out=true; f.grounded=false; f.spin=(Math.random()*2-1)*6;
          if(f===meF) sfx.bad(); addFx(f.x,0.6,f.z,0.5,4,0.5,0xffffff,0xffd0d0); return; }
        if(overX){ const s=Math.sign(f.x)||1; f.x=s*(RING-PLR*0.4); f.vx=(-s)*(Math.abs(f.vx)*BOUNCE+BOUNCE_BOOST); }
        if(overZ){ const s=Math.sign(f.z)||1; f.z=s*(RING-PLR*0.4); f.vz=(-s)*(Math.abs(f.vz)*BOUNCE+BOUNCE_BOOST); }
        ropeGlow=0.3; if(f===meF) sfx.hop(); }

      camera.position.set(meF.x, 3.4, meF.z+4.6); let lookX=meF.x, lookZ=meF.z-3;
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

      function updHUD(){ hpMe.textContent = ((meF.alive&&!meF.out)?'Du 🥊 ':'Du 💀 ')+meF.kills+' K.O.';
        hpAlive.textContent=clock(); updRivals();
        const cool=meF.cd>0; fireBtn.textContent=cool?'…':'SCHLAG 👊'; fireBtn.style.opacity=cool?'0.55':'1'; }
      updHUD();

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null;
        if(rvEl&&rvPrev){ rvEl.innerHTML=rvPrev.html; rvEl.classList.toggle('on',rvPrev.on); } dispose(); }
      function endMatch(){ if(done) return; const {top,r}=result();
        cleanup(); if(top) sfx.win(); else sfx.go(); resolve(r); }

      // Over the edge: the K.O. goes to whoever hit you last (if recent), you sit out RESPAWN
      // seconds and then drop back in.
      function knockOut(f){ f.alive=false; f.grp.visible=false; f.deaths++; f.respT=RESPAWN; rvDirty=true;
        if(f.lastHitBy && f.lastHitBy!==f && (t-f.lastHitT)<3.5){ f.lastHitBy.kills++;
          if(f.lastHitBy===meF){ sfx.crystal(); hitFlash=0.3; } } }
      function respawn(f){ const [x,z]=spawnSpot(f, RING-2.4);
        f.x=x; f.z=z; f.y=2.6; f.vx=f.vz=f.vy=0; f.out=false; f.alive=true; f.grounded=true; f.spin=0;
        f.hitT=0; f.cd=0; f.punchT=0; f.lastHitBy=null; f.inv=INV;
        f.yaw=Math.atan2(-x,z); f.fx=Math.sin(f.yaw); f.fz=-Math.cos(f.yaw);          // facing the centre
        f.grp.rotation.set(0,Math.atan2(f.fx,f.fz),0); f.grp.scale.setScalar(1); f.grp.position.set(x,f.y,z); f.grp.visible=true;
        if(f===meF) sfx.go(); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(!(dt>0))dt=0; else if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(hurtFlash>0)hurtFlash-=dt; if(hitFlash>0)hitFlash-=dt; if(ropeGlow>0)ropeGlow-=dt;
        if(t>=DUR){ endMatch(); return; }
        for(const f of fighters){ if(f.inv>0) f.inv-=dt; if(!f.alive){ f.respT-=dt; if(f.respT<=0) respawn(f); } }

        // human control
        if(meF.alive && !meF.out){ const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB,FIRE=fireHeld||padFire;
          meF.yaw+=((R?1:0)-(L?1:0))*TURN*dt; meF.fx=Math.sin(meF.yaw); meF.fz=-Math.cos(meF.yaw);
          const md=(F?1:0)-(B?1:0);
          if(md!==0 && meF.hitT<=0){ meF.x+=meF.fx*SPEED*dt*md; meF.z+=meF.fz*SPEED*dt*md; }
          if(FIRE && !firePrev) fireMe(); firePrev=FIRE;
          meLight.position.set(meF.x, meF.y+1.4, meF.z); }
        padF=padB=padL=padR=padFire=false;

        // AI boxers
        for(const f of fighters){ if(!f.alive||f===meF||f.out) continue;
          let tgt=null,td=1e18; for(const g of fighters){ if(g===f||!g.alive||g.out||g.inv>0) continue; const dd=(g.x-f.x)**2+(g.z-f.z)**2; if(dd<td){td=dd;tgt=g;} }
          if(tgt && f.hitT<=0){ const dx=tgt.x-f.x, dz=tgt.z-f.z, d=Math.hypot(dx,dz)||0.001; let ux=dx/d, uz=dz/d;
            // steer away from the open corners so bots don't march off on their own
            if(Math.abs(f.x)>RING-CORNER-0.6 && Math.abs(f.z)>RING-CORNER-0.6){ ux-=Math.sign(f.x)*0.9; uz-=Math.sign(f.z)*0.9; const n=Math.hypot(ux,uz)||1; ux/=n; uz/=n; }
            f.fx=ux; f.fz=uz; const strafe=Math.sin(t*1.3+(f.pl.id||0)*1.7)*0.5;
            f.x+=(ux+(-uz)*strafe)*SPEED*0.82*dt; f.z+=(uz+ux*strafe)*SPEED*0.82*dt;
            if(d<PUNCH_RANGE-0.15 && (ux*f.fx+uz*f.fz)>PUNCH_CONE) punch(f); } }

        // integrate knockback velocity + friction, resolve ring boundary, gravity for the fallen
        for(const f of fighters){ if(!f.alive) continue;
          f.x+=f.vx*dt; f.z+=f.vz*dt; const fr=Math.max(0,1-FRICT*dt); f.vx*=fr; f.vz*=fr;
          if(f.cd>0) f.cd-=dt; if(f.punchT>0) f.punchT-=dt; if(f.hitT>0) f.hitT-=dt;
          if(!f.out){ edges(f); f.y+=(0-f.y)*Math.min(1,dt*12); }
          else { f.vy-=GRAV*dt; f.y+=f.vy*dt; f.grp.rotation.z+=f.spin*dt; if(f.y<FALLOUT){ knockOut(f); continue; } }
          f.grp.position.set(f.x,f.y,f.z); if(!f.out) f.grp.rotation.y=Math.atan2(f.fx,f.fz);
          const gz=f.punchT>0 ? 0.42+ (0.2-f.punchT)/0.2*0.55 : 0.42; if(f.glove) f.glove.position.z=Math.max(0.42,gz);
          const s=f.hitT>0?1+f.hitT*0.6:1; if(!f.out) f.grp.scale.setScalar(s);
          f.grp.visible = !(f.inv>0) || (Math.floor(t*14)%2===0); }   // blinking = just dropped in, can't be hit yet

        // fx
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.maxlife; e.mesh.scale.setScalar(e.base*(1+pr*e.grow));
          if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.maxlife); if(e.life<=0){ scene.remove(e.mesh); fx.splice(i,1); } }
        const rg=0.5+(ropeGlow>0?ropeGlow*3:0); ropes.forEach(r=>{ if(r.material) r.material.emissiveIntensity=rg; });
        updHUD();

        // camera: third-person behind the human; while you are out it simply holds where you fell
        const k=Math.min(1,dt*7);
        if(meF.alive){ const tH=Math.max(-2,Math.min(0.6,meF.y));
          camera.position.x+=((meF.x-meF.fx*4.6)-camera.position.x)*k;
          camera.position.z+=((meF.z-meF.fz*4.6)-camera.position.z)*k;
          camera.position.y+=((tH+3.4)-camera.position.y)*k;
          lookX+=((meF.x+meF.fx*4)-lookX)*k; lookZ+=((meF.z+meF.fz*4)-lookZ)*k; camera.lookAt(lookX,tH+1.0,lookZ); }
        if(rim.color && rim.color.setHex) rim.color.setHex(hurtFlash>0?0xff3030:(hitFlash>0?0x40ff70:0xff8a5a));
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
