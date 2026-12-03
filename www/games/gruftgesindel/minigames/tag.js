// Fang das Gespenst (chase / evade) — you're the hunted soul. Ghost hunters close in from the
// crypt; juke around the pillars and stay alive as long as you can. More hunters join over time
// and they speed up. Your survival time is your score. 3D, fixed top-down camera.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).tag = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('fly');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="tTime">⏱ 0s</span><span id="tHunt">👻 1 Jäger</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="swipehint">👆 Wische, um zu laufen</div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), timeEl=$('#tTime'), huntEl=$('#tHunt'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0s'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0a0c1e); scene.fog=new T.Fog(0x0a0c1e, 16, 50);
      // Karte aus dem Arena-Editor (arenas/*.json): Feldgröße, Säulen, Startpunkt, Spielzeit.
      const AM=cc.arenaFor?cc.arenaFor('tag','field'):null;
      const RAD=AM?AM.radius:8, PLR=0.45, HR=0.5;
      const floor=new T.Mesh(new T.CircleGeometry(RAD,52), new T.MeshStandardMaterial({color:0x12142c, roughness:1}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      const ring=new T.Mesh(new T.TorusGeometry(RAD,0.12,8,64), new T.MeshStandardMaterial({color:0x6a9aff, emissive:0x2a4acc, emissiveIntensity:0.7}));
      ring.rotation.x=Math.PI/2; scene.add(ring);
      scene.add(new T.AmbientLight(0x8090c0,0.6)); const rim=new T.PointLight(0x9ab0ff,0.7,80); rim.position.set(0,15,0); scene.add(rim);
      const solids=[]; const pMat=new T.MeshStandardMaterial({color:0x2a2f52, roughness:0.9, flatShading:true});
      const PILLARS=AM?AM.items.filter(i=>i.t==='pillar').map(i=>[i.x,i.z,i.r||0.75]):[[3.2,3.2],[-3.2,3.2],[3.2,-3.2],[-3.2,-3.2],[0,0]].map(q=>[q[0],q[1],0.75]);
      PILLARS.forEach(([x,z,r])=>{ const k=r/0.75; const c=new T.Mesh(new T.CylinderGeometry(0.6*k,0.7*k,2.4,10), pMat); c.position.set(x,1.2,z); scene.add(c); solids.push({x,z,r}); });
      function collide(o,rr){ for(const s of solids){ const dx=o.x-s.x, dz=o.z-s.z, d=Math.hypot(dx,dz), m=s.r+rr; if(d<m && d>1e-4){ const pp=(m-d)/d; o.x+=dx*pp; o.z+=dz*pp; } } }

      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      const hero=new T.Group(); if(fig) hero.add(fig); else hero.add(new T.Mesh(new T.SphereGeometry(0.42,14,12), new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xcccccc)})));
      scene.add(hero); const heroLight=new T.PointLight(0x9affd0,0.6,7); scene.add(heroLight);
      const ghMat=new T.MeshStandardMaterial({color:0xd0e0ff, emissive:0x5a7acc, emissiveIntensity:0.6, transparent:true, opacity:0.85, roughness:0.4});
      function makeGhost(){ const g=new T.Group(); const body=new T.Mesh(new T.SphereGeometry(0.42,14,12), ghMat); body.position.y=0.7; body.scale.y=1.3;
        const e1=new T.Mesh(new T.SphereGeometry(0.07,8,8), new T.MeshStandardMaterial({color:0x101018})); e1.position.set(-0.15,0.8,0.36);
        const e2=e1.clone(); e2.position.x=0.15; g.add(body); g.add(e1); g.add(e2); return g; }
      const hunters=[];
      function addHunter(){ let a=Math.random()*Math.PI*2; const r=RAD-0.5;
        for(let n=0;n<12 && Math.hypot(Math.cos(a)*r-px,Math.sin(a)*r-pz)<RAD*0.6;n++) a=Math.random()*Math.PI*2; const g=makeGhost(); g.position.set(Math.cos(a)*r,0,Math.sin(a)*r);
        scene.add(g); hunters.push({grp:g,x:Math.cos(a)*r,z:Math.sin(a)*r}); }

      const START=AM&&AM.items.find(i=>i.t==='start');
      let px=START?START.x:0, pz=START?START.z:0, fxp=0, fzp=-1, t=0, done=false, raf=0, last=performance.now(), nextHunter=12;
      const SPEED=6.1, CAP=(AM&&AM.opts.time)||45;
      addHunter();
      (function fitCam(){ const ty=0.4, R=RAD+1.1, aspect=W/H, vfov=camera.fov*Math.PI/180, elev=58*Math.PI/180;
        const dist=(R*1.12)/(Math.tan(vfov/2)*Math.min(aspect,1));
        camera.position.set(0, ty+dist*Math.sin(elev), dist*Math.cos(elev)); camera.lookAt(0,ty,0); })();

      let holdF=false,holdB=false,holdL=false,holdR=false,padF=false,padB=false,padL=false,padR=false;
      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'){e.preventDefault();holdF=true;} else if(k==='ArrowDown'){e.preventDefault();holdB=true;}
        else if(k==='ArrowLeft'){e.preventDefault();holdL=true;} else if(k==='ArrowRight'){e.preventDefault();holdR=true;} };
      const ku=e=>{ const k=e.key;
        if(k==='ArrowUp')holdF=false; else if(k==='ArrowDown')holdB=false; else if(k==='ArrowLeft')holdL=false; else if(k==='ArrowRight')holdR=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      function hpr(id,on){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();on(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>on(false))); }
      // Swipe steering: drag on the arena to run; direction holds until the next swipe.
      cv.style.touchAction='none';
      let sx=0, sy=0, sw=false; const TH=18;
      cv.addEventListener('pointerdown',e=>{ e.preventDefault(); sx=e.clientX; sy=e.clientY; sw=true; try{cv.setPointerCapture(e.pointerId);}catch(_){} });
      cv.addEventListener('pointermove',e=>{ if(!sw)return; const dx=e.clientX-sx, dy=e.clientY-sy;
        const ax=Math.abs(dx), ay=Math.abs(dy), m=Math.max(ax,ay); if(m<TH) return;
        holdR=dx>0&&ax>m*0.4; holdL=dx<0&&ax>m*0.4; holdB=dy>0&&ay>m*0.4; holdF=dy<0&&ay>m*0.4;
        sx=e.clientX; sy=e.clientY; });
      const endSw=()=>{ sw=false; }; cv.addEventListener('pointerup',endSw); cv.addEventListener('pointercancel',endSw);
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true };

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); miniEl.__pad=null; dispose(); }
      function endGame(win){ if(done) return; const s=Math.floor(Math.min(CAP,t)); const r={score:s, scoreText:s+'s'};
        if(win){ cleanup(); sfx.win(); resolve(r); return; }
        done=true; cancelAnimationFrame(raf); sfx.bad();     // freeze, keep the GL context under the banner
        cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:'Erwischt · '+s+'s durchgehalten'}); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(t>=CAP){ endGame(true); return; }
        const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB;
        let dx=(R?1:0)-(L?1:0), dz=(B?1:0)-(F?1:0);
        if(dx||dz){ const n=Math.hypot(dx,dz); dx/=n; dz/=n; fxp=dx; fzp=dz; px+=dx*SPEED*dt; pz+=dz*SPEED*dt; }
        collide({get x(){return px;},set x(v){px=v;},get z(){return pz;},set z(v){pz=v;}}, PLR);
        const d0=Math.hypot(px,pz); if(d0>RAD-0.5){ const s=(RAD-0.5)/d0; px*=s; pz*=s; }
        padF=padB=padL=padR=false;
        hero.position.set(px,0,pz); hero.rotation.y=Math.atan2(fxp,fzp); heroLight.position.set(px,1.4,pz);
        if(t>=nextHunter && hunters.length<4){ nextHunter+=12; addHunter(); sfx.hop(); }
        const hsp=Math.min(SPEED-0.4, 3.4+t*0.045);
        for(const h of hunters){ const dxx=px-h.x, dzz=pz-h.z, d=Math.hypot(dxx,dzz)||0.001;
          h.x+=dxx/d*hsp*dt; h.z+=dzz/d*hsp*dt; collide(h,HR);
          const dr=Math.hypot(h.x,h.z); if(dr>RAD-0.4){ const s=(RAD-0.4)/dr; h.x*=s; h.z*=s; }
          h.grp.position.set(h.x, 0.05+Math.sin(t*4+h.x)*0.06, h.z); h.grp.rotation.y=Math.atan2(dxx,dzz);
          if(Math.hypot(px-h.x,pz-h.z) < PLR+HR){ endGame(false); return; } }
        timeEl.textContent='⏱ '+Math.floor(t)+'s'; huntEl.textContent='👻 '+hunters.length+' Jäger';
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
