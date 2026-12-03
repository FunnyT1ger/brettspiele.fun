// Revierkampf (3D territory paint on a HEX board) — glide across a raised crypt floor of
// hexagonal tiles, claiming each you roll onto in your colour. Rival spirits paint too; a
// tile already held by someone else is SOLID — you can't roll onto it. Scattered 💎 gems are
// power-ups: grab one and it splashes your colour onto that hex AND all six neighbours,
// even overtaking enemy tiles. Most tiles when the clock runs out wins. Full 3D via mini3D.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).paint = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="paTime">⏱ 30s</span><span id="paScore">🎨 0</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="swipehint">👆 Wischen / Joystick zum Lenken · 💎 sammeln = Farbklecks</div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), timeEl=$('#paTime'), scoreEl=$('#paScore'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 Felder'}),400); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0a0714);

      // ---- hex maths (flat-top axial: neighbours along ±x are the q-axis) ----
      const N=8, S=1.0;                                   // board radius (in hexes), hex size
      const DIRS=[[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
      const SQ3=Math.sqrt(3);
      const wx=(q,r)=>S*1.5*q;
      const wz=(q,r)=>S*SQ3*(r+q/2);
      const hexDist=(q,r)=>(Math.abs(q)+Math.abs(r)+Math.abs(q+r))/2;
      const kkey=(q,r)=>q+','+r;
      // constant world unit-vector for each of the 6 step directions (regular lattice)
      const DIRVEC=DIRS.map(([dq,dr])=>{ const x=S*1.5*dq, z=S*SQ3*(dr+dq/2); const L=Math.hypot(x,z)||1; return {x:x/L,z:z/L}; });

      // ---- lights ----
      scene.add(T.HemisphereLight?new T.HemisphereLight(0x8a6aff,0x0a0512,0.95):new T.AmbientLight(0x8a6aff,0.9));
      const dl=new T.DirectionalLight(0xffffff,0.55); dl.position.set(6,16,5); scene.add(dl);
      const glow=new T.PointLight(0xb14dff,0.6,60); glow.position.set(0,10,0); scene.add(glow);

      // ---- build the hex floor ----
      const tiles={}, cells=[];
      const tileGeo=new T.CylinderGeometry(S*0.93, S*0.9, 0.5, 6);   // flat-top hexagon prism
      for(let q=-N;q<=N;q++) for(let r=-N;r<=N;r++){ if(hexDist(q,r)>N) continue;
        const mat=new T.MeshStandardMaterial({color:0x1c1436, roughness:0.92, metalness:0.05, emissive:0x0c0720, emissiveIntensity:0.45});
        const m=new T.Mesh(tileGeo, mat); m.position.set(wx(q,r), 0, wz(q,r)); scene.add(m);
        const cell={q,r,mesh:m,mat,owner:-1,item:null,baseY:0,y:0}; tiles[kkey(q,r)]=cell; cells.push(cell); }

      const onBoard=(q,r)=>!!tiles[kkey(q,r)];
      const free=(q,r,mi)=>{ const c=tiles[kkey(q,r)]; return !!c && (c.owner===-1||c.owner===mi); };

      // ---- movers (player + rival spirits) ----
      const RIVAL_HEX=[0xff5a6a,0x4ad6ff,0x8affc0,0xffd24a,0xb060ff,0xff8a3a];
      function toHex(c){ if(typeof c==='number') return c;
        if(typeof c==='string'){ let s=c.replace('#',''); if(s.length===3) s=s.split('').map(x=>x+x).join('');
          const n=parseInt(s,16); return isNaN(n)?0xffffff:n; } return 0xffffff; }
      const movers=[];
      function addMover(spec,isPlayer,fallbackHex){ const hex=(spec&&spec.hex!=null)?spec.hex:(spec&&spec.color?toHex(spec.color):fallbackHex);
        const col=new T.Color(hex);
        const g=new T.Group();
        const orb=new T.Mesh(new T.SphereGeometry(S*(isPlayer?0.46:0.4),18,14),
          new T.MeshStandardMaterial({color:hex, emissive:hex, emissiveIntensity:0.85, roughness:0.3, metalness:0.2}));
        g.add(orb);
        if(isPlayer){ const ring=new T.Mesh(new T.TorusGeometry(S*0.6,0.06,8,24),
            new T.MeshStandardMaterial({color:0xffffff, emissive:0xffffff, emissiveIntensity:0.7})); ring.rotation.x=Math.PI/2; g.add(ring); }
        let fig=null; try{ if(makeFigure && spec && spec.id!=null) fig=makeFigure(spec); }catch(e){ fig=null; }
        if(fig){ fig.scale.setScalar(0.34); fig.position.set(0,S*0.4,0); g.add(fig); }
        scene.add(g);
        movers.push({hex,col,isPlayer,spec, q:0,r:0, dir:0, alive:true, mesh:g, orb});
        return movers.length-1; }

      addMover(p,true,toHex(p.color)||0xffffff);
      let others=(roster?roster():[]).filter(q=>q!==p && q.id!==p.id).slice(0,5);
      const wantMovers=Math.max(3, Math.min(6, 1+ (others.length||3)));
      for(let i=0; movers.length<wantMovers; i++){
        const spec=others[i] || {hex:RIVAL_HEX[i%RIVAL_HEX.length]};
        addMover(spec,false,RIVAL_HEX[i%RIVAL_HEX.length]); }

      // spread starts around the ring, claim each start tile
      const R1=N-1;
      const starts=[[0,-R1],[R1,-R1],[R1,0],[0,R1],[-R1,R1],[-R1,0]];
      movers.forEach((m,i)=>{ const s=starts[i%starts.length]; m.q=s[0]; m.r=s[1];
        m.mesh.position.set(wx(m.q,m.r), 0.55, wz(m.q,m.r)); claim(tiles[kkey(m.q,m.r)], i); });

      function claim(cell, mi){ if(!cell || cell.owner===mi) return; cell.owner=mi; const m=movers[mi];
        cell.mat.color.copy(m.col); cell.mat.emissive.copy(m.col).multiplyScalar(0.4); cell.mat.emissiveIntensity=0.7;
        cell.baseY=0.16; cell.pop=1; }

      // ---- gems (power-ups) ----
      const items=[];
      function makeGem(){ const g=new T.Group();
        g.add(new T.Mesh(new T.OctahedronGeometry(S*0.34,0),
          new T.MeshStandardMaterial({color:0x9be8ff, emissive:0x3aa0ff, emissiveIntensity:1.0, roughness:0.15, metalness:0.5})));
        const ring=new T.Mesh(new T.TorusGeometry(S*0.5,0.05,8,22),
          new T.MeshStandardMaterial({color:0xffffff, emissive:0x88ccff, emissiveIntensity:0.9})); ring.rotation.x=Math.PI/2; g.add(ring);
        return g; }
      function spawnGem(){ const open=cells.filter(c=>c.owner<0 && !c.item); if(!open.length) return;
        const c=open[(Math.random()*open.length)|0]; const mesh=makeGem();
        mesh.position.set(wx(c.q,c.r), 0.75, wz(c.q,c.r)); scene.add(mesh); c.item={mesh}; items.push(c); }
      for(let i=0;i<5;i++) spawnGem();

      const fx=[];
      function burst(x,z,hex){ const m=new T.Mesh(new T.TorusGeometry(S*0.5,0.09,8,26),
          new T.MeshStandardMaterial({color:hex, emissive:hex, emissiveIntensity:1.4, transparent:true, opacity:0.95}));
        m.rotation.x=Math.PI/2; m.position.set(x,0.5,z); scene.add(m); fx.push({mesh:m,life:0.5,max:0.5}); }
      function collectGem(cell, mi){ const it=cell.item; if(!it) return; cell.item=null;
        const idx=items.indexOf(cell); if(idx>=0) items.splice(idx,1); scene.remove(it.mesh);
        claim(cell, mi); for(let d=0;d<6;d++){ const c=tiles[kkey(cell.q+DIRS[d][0], cell.r+DIRS[d][1])]; if(c) claim(c, mi); }
        burst(wx(cell.q,cell.r), wz(cell.q,cell.r), movers[mi].hex);
        if(mi===0) sfx.coin(); else sfx.hop();
        setTimeout(spawnGem, 1100); }

      // ---- camera: fixed 3/4 overhead, frames the whole board ----
      let minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9;
      cells.forEach(c=>{ const x=wx(c.q,c.r), z=wz(c.q,c.r); if(x<minX)minX=x; if(x>maxX)maxX=x; if(z<minZ)minZ=z; if(z>maxZ)maxZ=z; });
      const ctrX=(minX+maxX)/2, ctrZ=(minZ+maxZ)/2, span=Math.max(maxX-minX,maxZ-minZ)+S*2.4;
      const aspect=W/H, FOV=52; camera.fov=FOV; camera.aspect=aspect;
      const fitDist=(span/2)/Math.tan(FOV*Math.PI/360)/Math.min(1,aspect*1.15);
      const dist=fitDist*1.08; camera.far=dist*3+60;
      if(camera.updateProjectionMatrix) camera.updateProjectionMatrix();
      camera.position.set(ctrX, dist*0.9, ctrZ + dist*0.6); camera.lookAt(ctrX,0,ctrZ);
      scene.fog=new T.Fog(0x0a0714, dist*0.7, dist*2.2);

      // ---- input: screen-up = world −z (north), screen-right = world +x ----
      // The player only rolls while it is actively being steered — hold / swipe to move,
      // release to stop. It never drifts off on its own.
      let heading={x:0,z:-1}, moving=false;
      function setHeading(x,z){ const L=Math.hypot(x,z); if(L<0.02) return; heading={x:x/L,z:z/L}; }
      const ARROWS={ArrowUp:1,ArrowDown:1,ArrowLeft:1,ArrowRight:1};
      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'){e.preventDefault();setHeading(0,-1);moving=true;} else if(k==='ArrowDown'){e.preventDefault();setHeading(0,1);moving=true;}
        else if(k==='ArrowLeft'){e.preventDefault();setHeading(-1,0);moving=true;} else if(k==='ArrowRight'){e.preventDefault();setHeading(1,0);moving=true;} };
      const ku=e=>{ if(ARROWS[e.key]) moving=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      let sx=0,sy=0,sw=false; const TH=16;
      cv.addEventListener('pointerdown',e=>{ e.preventDefault(); sx=e.clientX; sy=e.clientY; sw=true; moving=true; try{cv.setPointerCapture(e.pointerId);}catch(_){} });
      cv.addEventListener('pointermove',e=>{ if(!sw)return; const dx=e.clientX-sx, dy=e.clientY-sy;
        if(Math.max(Math.abs(dx),Math.abs(dy))<TH) return; setHeading(dx,dy); moving=true; sx=e.clientX; sy=e.clientY; });
      const endSw=()=>{ sw=false; moving=false; }; cv.addEventListener('pointerup',endSw); cv.addEventListener('pointercancel',endSw);
      const joy=cc.makeJoystick((x,y)=>{ if(Math.hypot(x,y)>0.2){ setHeading(x,y); moving=true; } else moving=false; });
      miniEl.__pad={ up:()=>{setHeading(0,-1);moving=true;}, down:()=>{setHeading(0,1);moving=true;}, left:()=>{setHeading(-1,0);moving=true;}, right:()=>{setHeading(1,0);moving=true;} };

      function bestFreeDir(m,mi,head){ let best=-1,bd=-2;
        for(let d=0;d<6;d++){ if(!free(m.q+DIRS[d][0], m.r+DIRS[d][1], mi)) continue;
          const dot=DIRVEC[d].x*head.x+DIRVEC[d].z*head.z; if(dot>bd){bd=dot;best=d;} } return best; }
      function botDir(m,mi){ const opts=[]; for(let d=0;d<6;d++){ if(free(m.q+DIRS[d][0], m.r+DIRS[d][1], mi)) opts.push(d); }
        if(!opts.length) return -1;
        const fresh=opts.filter(d=>tiles[kkey(m.q+DIRS[d][0], m.r+DIRS[d][1])].owner===-1);
        // head for the nearest gem now and then, otherwise mostly keep rolling straight
        if(items.length && Math.random()<0.5){ let bg=null,bdd=1e9; items.forEach(c=>{ const dd=hexDist(c.q-m.q,c.r-m.r); if(dd<bdd){bdd=dd;bg=c;} });
          if(bg){ let bh=-1,bv=-2; for(const d of opts){ const nq=m.q+DIRS[d][0], nr=m.r+DIRS[d][1];
            const v=-hexDist(bg.q-nq,bg.r-nr); if(v>bv){bv=v;bh=d;} } if(bh>=0){ m.dir=bh; return bh; } } }
        if(opts.includes(m.dir) && Math.random()>0.25 && (!fresh.length || fresh.includes(m.dir))) return m.dir;
        const pool=fresh.length?fresh:opts; const d=pool[(Math.random()*pool.length)|0]; m.dir=d; return d; }

      let done=false, left=30, raf=0, last=performance.now(), acc=0, t=0; const STEP=0.13;
      function step(){ for(let mi=0;mi<movers.length;mi++){ const m=movers[mi]; if(!m.alive) continue;
          if(mi===0 && !moving) continue;   // player stays put unless actively steered
          const d=(mi===0)?bestFreeDir(m,mi,heading):botDir(m,mi); if(d<0) continue; if(mi===0) m.dir=d;
          const nq=m.q+DIRS[d][0], nr=m.r+DIRS[d][1];
          if(free(nq,nr,mi)){ m.q=nq; m.r=nr; const cell=tiles[kkey(nq,nr)]; if(cell.item) collectGem(cell,mi); else claim(cell,mi); } }
        let mine=0; for(const c of cells) if(c.owner===0) mine++; scoreEl.textContent='🎨 '+mine; }

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd);
        joy&&joy.destroy(); miniEl.__pad=null; dispose(); }
      function finish(){ if(done)return; let mine=0; for(const c of cells) if(c.owner===0) mine++; cleanup();
        sfx.win(); resolve({score:mine, scoreText:mine+' Felder'}); }

      function frame(now){ if(done)return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt; left-=dt; acc+=dt;
        while(acc>=STEP){ acc-=STEP; step(); }
        // claimed tiles rise + settle
        for(const c of cells){ if(c.pop){ c.pop-=dt*3; if(c.pop<0) c.pop=0; }
          const ty=c.baseY + (c.pop?c.pop*0.25:0); c.mesh.position.y += (ty-c.mesh.position.y)*Math.min(1,dt*10); }
        // movers glide toward their hex + bob
        movers.forEach((m,mi)=>{ const tx=wx(m.q,m.r), tz=wz(m.q,m.r), k=Math.min(1,dt*13);
          m.mesh.position.x+=(tx-m.mesh.position.x)*k; m.mesh.position.z+=(tz-m.mesh.position.z)*k;
          m.mesh.position.y=0.5+Math.sin(t*4+mi)*0.07; m.orb.rotation.y+=dt*1.5; });
        // gems spin + hover
        items.forEach(c=>{ if(c.item){ c.item.mesh.rotation.y+=dt*2.2; c.item.mesh.position.y=0.75+Math.sin(t*3+c.q)*0.12; } });
        // bursts
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.max;
          e.mesh.scale.setScalar(1+pr*3); if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.max);
          if(e.life<=0){ scene.remove(e.mesh); fx.splice(i,1); } }
        glow.position.set(ctrX, 9+Math.sin(t)*1.5, ctrZ);
        timeEl.textContent='⏱ '+Math.ceil(Math.max(0,left))+'s';
        renderer.render(scene,camera);
        if(left<=0){ finish(); return; }
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
