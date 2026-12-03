// Grufthorde (wave survival) — hold your ground in the graveyard as zombies shamble in from
// every side. Aim with your movement and blast fireballs to drop them. Let three reach you and
// it's over. Score is your kill count. 3D, fixed top-down camera.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).horde = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('loot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="hLives">❤❤❤</span><span id="hKills">🧟 0</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl">
          <div class="rbtns"><button class="firebtn" id="fireBtn">FEUER 🔥</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), livesEl=$('#hLives'), killsEl=$('#hKills'), fireBtn=$('#fireBtn'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0🧟'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0c1408); scene.fog=new T.Fog(0x0c1408, 16, 50);
      // Karte aus dem Arena-Editor (arenas/*.json): Feldgröße, Grabsteine als Deckung, Startpunkt, Spielzeit.
      const AM=cc.arenaFor?cc.arenaFor('horde','field'):null;
      const RAD=AM?AM.radius:8, PLR=0.5, ZR=0.45;
      const floor=new T.Mesh(new T.CircleGeometry(RAD,52), new T.MeshStandardMaterial({color:0x16210f, roughness:1}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      const ring=new T.Mesh(new T.TorusGeometry(RAD,0.12,8,64), new T.MeshStandardMaterial({color:0x6ab04a, emissive:0x2f7a1e, emissiveIntensity:0.7}));
      ring.rotation.x=Math.PI/2; scene.add(ring);
      const rim=new T.PointLight(0xbfe08a,0.8,80); rim.position.set(0,15,0); scene.add(rim);
      scene.add(new T.AmbientLight(0x88a060,0.5));
      const solids=[]; const stoneMat=new T.MeshStandardMaterial({color:0x4a5540, roughness:0.95, flatShading:true});
      (AM?AM.items.filter(i=>i.t==='stone'):[]).forEach(i=>{ const r=i.r||0.7; const m=new T.Mesh(new T.CylinderGeometry(r*0.8,r,1.5,7), stoneMat); m.position.set(i.x,0.75,i.z); scene.add(m); solids.push({x:i.x,z:i.z,r}); });
      function collide(o,rr){ for(const s of solids){ const dx=o.x-s.x, dz=o.z-s.z, d=Math.hypot(dx,dz), m=s.r+rr; if(d<m && d>1e-4){ const pp=(m-d)/d; o.x+=dx*pp; o.z+=dz*pp; } } }
      const START=AM&&AM.items.find(i=>i.t==='start');

      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      const hero=new T.Group(); if(fig) hero.add(fig); else hero.add(new T.Mesh(new T.SphereGeometry(0.42,14,12), new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xcccccc)})));
      scene.add(hero); const heroLight=new T.PointLight(0x9affd0,0.6,7); scene.add(heroLight);
      const zMat=new T.MeshStandardMaterial({color:0x5a8a3a, roughness:0.9, flatShading:true});
      const zHeadMat=new T.MeshStandardMaterial({color:0x3f6a28, roughness:0.9});
      function makeZombie(){ const g=new T.Group(); const body=new T.Mesh(new T.CylinderGeometry(0.28,0.34,0.9,8), zMat); body.position.y=0.55;
        const head=new T.Mesh(new T.SphereGeometry(0.26,10,8), zHeadMat); head.position.y=1.15; g.add(body); g.add(head); return g; }

      const shots=[], zombies=[], fx=[];
      function addFx(x,y,z,base,grow,life,color){ const m=new T.Mesh(new T.SphereGeometry(0.5,8,8), new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:1.6, transparent:true, opacity:0.9}));
        m.position.set(x,y,z); m.scale.setScalar(base); scene.add(m); fx.push({mesh:m, life, maxlife:life, base, grow}); }

      let px=START?START.x:0, pz=START?START.z:0, fx0=0, fz0=-1, lives=3, kills=0, done=false, raf=0, last=performance.now(), t=0, spawnT=0.6, cd=0, hurt=0, firePrev=false;
      const SPEED=5.6, CAP=(AM&&AM.opts.time)||55, SHOOT_CD=0.34, PROJ_SPEED=17, PROJ_R=0.34;

      (function fitCam(){ const ty=0.4, R=RAD+1.1, aspect=W/H, vfov=camera.fov*Math.PI/180, elev=58*Math.PI/180;
        const dist=(R*1.12)/(Math.tan(vfov/2)*Math.min(aspect,1));
        camera.position.set(0, ty+dist*Math.sin(elev), dist*Math.cos(elev)); camera.lookAt(0,ty,0); })();

      let holdF=false,holdB=false,holdL=false,holdR=false,padF=false,padB=false,padL=false,padR=false,padFire=false,fireHeld=false;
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
      hpr('#fireBtn',v=>fireHeld=v); cv.addEventListener('pointerdown',e=>{e.preventDefault();fire();});
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true, act:()=>padFire=true };

      function fire(){ if(done||cd>0) return; cd=SHOOT_CD; sfx.hop();
        const m=new T.Mesh(new T.SphereGeometry(PROJ_R,10,10), new T.MeshStandardMaterial({color:0xffd24a, emissive:0xff8020, emissiveIntensity:1.9}));
        m.position.set(px+fx0*0.7,0.9,pz+fz0*0.7); scene.add(m); shots.push({mesh:m,x:px+fx0*0.7,z:pz+fz0*0.7,vx:fx0*PROJ_SPEED,vz:fz0*PROJ_SPEED,life:1.6}); }
      function updHUD(){ livesEl.textContent='❤'.repeat(Math.max(0,lives))||'💀'; killsEl.textContent='🧟 '+kills;
        fireBtn.style.opacity=cd>0?'0.55':'1'; }
      updHUD();
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }
      function endGame(){ if(done) return; const r={score:kills, scoreText:kills+'🧟'};
        if(lives>0){ cleanup(); sfx.win(); resolve(r); return; }
        done=true; cancelAnimationFrame(raf); sfx.bad();     // freeze, keep the GL context under the banner
        cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:'Überrannt · '+kills+' erledigt'}); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(cd>0)cd-=dt; if(hurt>0)hurt-=dt;
        if(t>=CAP){ endGame(); return; }
        // movement (absolute)
        const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB,FIRE=fireHeld||padFire;
        let dx=(R?1:0)-(L?1:0), dz=(B?1:0)-(F?1:0);
        if(dx||dz){ const n=Math.hypot(dx,dz); dx/=n; dz/=n; fx0=dx; fz0=dz; px+=dx*SPEED*dt; pz+=dz*SPEED*dt;
          if(solids.length){ const o={x:px,z:pz}; collide(o,PLR); px=o.x; pz=o.z; }
          const d=Math.hypot(px,pz); if(d>RAD-0.6){ const s=(RAD-0.6)/d; px*=s; pz*=s; } }
        if(FIRE && !firePrev) fire(); firePrev=FIRE;
        padF=padB=padL=padR=padFire=false;
        hero.position.set(px,0,pz); hero.rotation.y=Math.atan2(fx0,fz0); heroLight.position.set(px,1.4,pz);
        // spawn zombies
        spawnT-=dt; if(spawnT<=0){ spawnT=Math.max(0.42,1.3-t*0.016); const a=Math.random()*Math.PI*2, r=RAD-0.4;
          const g=makeZombie(); g.position.set(Math.cos(a)*r,0,Math.sin(a)*r); scene.add(g); zombies.push({grp:g,x:Math.cos(a)*r,z:Math.sin(a)*r}); }
        const zsp=Math.min(4.2,1.5+t*0.03);
        for(let i=zombies.length-1;i>=0;i--){ const z=zombies[i]; const dxx=px-z.x, dzz=pz-z.z, d=Math.hypot(dxx,dzz)||0.001;
          z.x+=dxx/d*zsp*dt; z.z+=dzz/d*zsp*dt; collide(z,ZR); z.grp.position.set(z.x,0,z.z); z.grp.rotation.y=Math.atan2(dxx,dzz);
          z.grp.position.y=Math.abs(Math.sin(t*6+i))*0.06;
          if(d<PLR+ZR){ lives--; hurt=0.4; sfx.bad(); addFx(px,1,pz,0.5,3,0.3,0xff4a4a); scene.remove(z.grp); zombies.splice(i,1);
            if(lives<=0){ updHUD(); endGame(); return; } } }
        // projectiles
        for(let i=shots.length-1;i>=0;i--){ const s=shots[i]; s.x+=s.vx*dt; s.z+=s.vz*dt; s.life-=dt; s.mesh.position.set(s.x,0.9,s.z);
          let gone=s.life<=0 || Math.hypot(s.x,s.z)>RAD+1 || solids.some(o=>Math.hypot(o.x-s.x,o.z-s.z)<o.r);
          if(!gone){ for(let j=zombies.length-1;j>=0;j--){ const z=zombies[j]; if(Math.hypot(z.x-s.x,z.z-s.z)<ZR+PROJ_R){
            kills++; addFx(z.x,1,z.z,0.4,3.5,0.34,0x8aff5a); scene.remove(z.grp); zombies.splice(j,1); sfx.coin(); gone=true; break; } } }
          if(gone){ scene.remove(s.mesh); if(s.mesh.material)s.mesh.material.dispose(); if(s.mesh.geometry)s.mesh.geometry.dispose(); shots.splice(i,1); } }
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.maxlife; e.mesh.scale.setScalar(e.base*(1+pr*e.grow));
          if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.maxlife); if(e.life<=0){ scene.remove(e.mesh); fx.splice(i,1); } }
        updHUD();
        if(rim.color&&rim.color.setHex) rim.color.setHex(hurt>0?0xff4040:0xbfe08a);
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
