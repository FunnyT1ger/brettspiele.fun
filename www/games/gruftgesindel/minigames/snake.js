// Seelen-Schlange (snake, 3D) — du fährst ein Motorrad aus der Studio-Sammlung durch die Gruft und
// ziehst eine Kette gefangener Seelen hinter dir her. Jede gefressene Seele hängt sich hinten an
// und macht dich schneller. Fährst du in eine Mauer oder in deine eigene Seelenkette, stürzt du.
// Punkte = gefressene Seelen. Die Logik bleibt ein Raster (Arena-Editor-Karten passen weiter),
// gezeichnet wird weich interpoliert in 3D; die Kamera schaut schräg von hinten-oben und dreht
// NICHT mit, damit Wischen/Pfeiltasten absolut bleiben (oben = nach vorn ins Bild).
(function(){
  // Motorrad je Charakter: Roster-Figuren fahren ihr eigenes (finn-fuchs → tarn-enduro), alle anderen
  // das `streetfighter`. Seit 2026-11-27 sind ALLE Motorräder fahrerlose Nachbauten → die eigene
  // Spielfigur (makeFigure) sitzt immer drauf. Pfade stehen ausgeschrieben, damit der Deploy sie findet.
  const BIKES={
    bao:'../../modelle/minz-roller.glb', bruno:'../../modelle/kirsch-chopper.glb', falko:'../../modelle/wildleder-cruiser.glb',
    finn:'../../modelle/tarn-enduro.glb', grimm:'../../modelle/flammen-chopper.glb', krag:'../../modelle/safari-enduro.glb',
    lina:'../../modelle/werkstatt-bike.glb', mei:'../../modelle/reise-tourer.glb', nova:'../../modelle/goldkapsel.glb',
    sora:'../../modelle/blauer-sturmvogel.glb', vega:'../../modelle/tuerkis-scrambler.glb', zed:'../../modelle/robo-trike.glb' };
  const EMPTY_BIKE='../../modelle/streetfighter.glb';
  function ownBike(p){ return BIKES[(p.model||'').split('-')[0]]||null; }

  (window.GruftMinigames = window.GruftMinigames || {}).snake = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, mini3D, miniSize, makeFigure } = cc;
    return new Promise(resolve=>{
      setMiniTheme('flee');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="snTime">⏱ 60s</span><span id="snScore">👻 0</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="swipehint" id="snHint">🏍️ Lädt …</div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), timeEl=$('#snTime'), scoreEl=$('#snScore'), hintEl=$('#snHint');
      const {W,H}=miniSize(); cv.style.touchAction='none';
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 👻'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);

      // ---- Karte (Arena-Editor): Raster mit Mauern (#) und Startzelle (S), Spielzeit ----
      const AM=cc.arenaFor?cc.arenaFor('snake','grid'):null;
      const COLS=AM?AM.cols:16, ROWS=AM?AM.rows:24;
      const wallAt=(c,r)=>!!AM && AM.cells[r][c]==='#';
      const CS=2;                                            // Weltgröße einer Rasterzelle
      const wx=c=>(c-(COLS-1)/2)*CS, wz=r=>(r-(ROWS-1)/2)*CS;

      let snake=[{c:8,r:16},{c:8,r:17},{c:8,r:18}];
      if(AM){ let sc=COLS>>1, sr=ROWS>>1; AM.cells.forEach((row,r)=>{ const c=row.indexOf('S'); if(c>=0){ sc=c; sr=r; } });
        snake=[{c:sc,r:sr}]; for(let k=1;k<3 && sr+k<ROWS && !wallAt(sc,sr+k);k++) snake.push({c:sc,r:sr+k}); }
      let prev=snake.map(s=>({c:s.c,r:s.r}));
      let dc=0, dr=-1, want={dc:0,dr:-1};
      let eaten=0, done=false, started=false, crashed=false, left=(AM&&AM.opts.time)||60;
      let raf=0, last=0, acc=0, step=0.22, t=0;
      function occupied(c,r){ return wallAt(c,r) || snake.some(s=>s.c===c&&s.r===r); }
      function spawnFood(){ let c,r,tries=0; do{ c=Math.floor(Math.random()*COLS); r=Math.floor(Math.random()*ROWS); tries++; }while(occupied(c,r)&&tries<400); return {c,r}; }
      let food=spawnFood();

      // ---- Szene ----
      scene.background=new T.Color(0x0c0814); scene.fog=new T.Fog(0x0c0814, 22, 60);
      scene.add(T.HemisphereLight?new T.HemisphereLight(0x8a78c0,0x120a08,0.75):new T.AmbientLight(0x8a78c0,0.75));
      const moon=new T.DirectionalLight(0xc8c0ff,0.75); moon.position.set(-6,18,8); scene.add(moon);
      const fill=new T.DirectionalLight(0xffe2c0,0.55); fill.position.set(4,10,14); scene.add(fill);   // von der Kameraseite, damit das Motorrad nicht schwarz wirkt
      function canvasTex(w,h,draw,rep){ const c=document.createElement('canvas'); c.width=w; c.height=h; draw(c.getContext('2d'));
        const tx=new T.CanvasTexture(c); tx.wrapS=tx.wrapT=T.RepeatWrapping; if(rep) tx.repeat.set(rep[0],rep[1]);
        if(T.sRGBEncoding!=null) tx.encoding=T.sRGBEncoding; return tx; }
      // Grufthof-Boden: eine Steinplatte je Rasterzelle, damit man die Felder lesen kann.
      const floorTex=canvasTex(128,128,g=>{ g.fillStyle='#1a1424'; g.fillRect(0,0,128,128);
        g.fillStyle='#2a2236'; g.fillRect(4,4,120,120);
        for(let i=0;i<260;i++){ const v=30+Math.random()*28|0; g.fillStyle=`rgba(${v},${v-6},${v+12},0.35)`; g.fillRect(4+Math.random()*118,4+Math.random()*118,2,2); }
        g.strokeStyle='rgba(10,6,16,0.6)'; g.lineWidth=1.5; g.beginPath(); g.moveTo(20,30); g.lineTo(46,58); g.lineTo(40,90); g.stroke();
        g.strokeStyle='rgba(140,110,200,0.10)'; g.lineWidth=2; g.strokeRect(5,5,118,118); },[COLS,ROWS]);
      const floor=new T.Mesh(new T.PlaneGeometry(COLS*CS,ROWS*CS), new T.MeshLambertMaterial({map:floorTex}));
      floor.rotation.x=-Math.PI/2; scene.add(floor);
      const outer=new T.Mesh(new T.PlaneGeometry(220,220), new T.MeshLambertMaterial({color:0x0e0a12}));
      outer.rotation.x=-Math.PI/2; outer.position.y=-0.02; scene.add(outer);

      // Mauern: Rand + Kartenmauern als Steinblöcke (ein InstancedMesh, wenn vorhanden).
      const stoneTex=canvasTex(128,128,g=>{ g.fillStyle='#3a3048'; g.fillRect(0,0,128,128);
        for(let y=0;y<4;y++) for(let x=0;x<3;x++){ const v=48+Math.random()*26|0; g.fillStyle=`rgb(${v},${v-8},${v+14})`;
          g.fillRect(x*44+(y%2?22:0)-22+2,y*32+2,40,28); }
        g.fillStyle='rgba(80,140,70,0.25)'; for(let i=0;i<30;i++) g.fillRect(Math.random()*128,Math.random()*20,3,2); });
      const stoneMat=new T.MeshLambertMaterial({map:stoneTex});
      const blocks=[];
      for(let c=-1;c<=COLS;c++){ blocks.push([c,-1,1.2]); blocks.push([c,ROWS,1.2]); }
      for(let r=0;r<ROWS;r++){ blocks.push([-1,r,1.2]); blocks.push([COLS,r,1.2]); }
      if(AM) for(let r=0;r<ROWS;r++) for(let c=0;c<COLS;c++) if(wallAt(c,r)) blocks.push([c,r,1.6]);
      const boxGeo=new T.BoxGeometry(CS*0.96,1,CS*0.96);
      if(T.InstancedMesh){ const im=new T.InstancedMesh(boxGeo,stoneMat,blocks.length), m=new T.Matrix4(), q=new T.Quaternion(), sc=new T.Vector3();
        blocks.forEach((b,i)=>{ const h=b[2]*(0.85+Math.random()*0.3); sc.set(1,h,1); m.compose(new T.Vector3(wx(b[0]),h/2,wz(b[1])),q,sc); im.setMatrixAt(i,m); });
        scene.add(im); }
      else blocks.forEach(b=>{ const ms=new T.Mesh(boxGeo,stoneMat); ms.scale.y=b[2]; ms.position.set(wx(b[0]),b[2]/2,wz(b[1])); scene.add(ms); });
      // Grablichter auf den Ecken des Hofs.
      const flameMat=new T.MeshBasicMaterial({color:0xffa040}); const flames=[];
      [[-1,-1],[COLS,-1],[-1,ROWS],[COLS,ROWS]].forEach(([c,r])=>{ const f=new T.Mesh(new T.SphereGeometry(0.28,10,8),flameMat);
        f.position.set(wx(c),1.6,wz(r)); scene.add(f); flames.push(f); });
      // Kulisse außen: Grabsteine und tote Bäume (fester Zufall).
      let seed=7; const srnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
      const graveMat=new T.MeshLambertMaterial({color:0x4a4458}), barkMat=new T.MeshLambertMaterial({color:0x2a1e18});
      for(let i=0;i<46;i++){ const side=srnd()*4|0, u=srnd();
        const hw=COLS*CS/2+2+srnd()*9, hd=ROWS*CS/2+2+srnd()*9;
        let x,z; if(side===0){ x=-hw; z=(u-0.5)*hd*2; } else if(side===1){ x=hw; z=(u-0.5)*hd*2; } else if(side===2){ z=-hd; x=(u-0.5)*hw*2; } else { z=hd; x=(u-0.5)*hw*2; }
        if(srnd()<0.7){ const g=new T.Mesh(new T.BoxGeometry(0.9,1.3+srnd()*0.6,0.25),graveMat); g.position.set(x,0.65,z); g.rotation.set((srnd()-0.5)*0.2,srnd()*0.6-0.3,(srnd()-0.5)*0.2); scene.add(g); }
        else { const tr=new T.Group(); const trunk=new T.Mesh(new T.CylinderGeometry(0.12,0.24,3,6),barkMat); trunk.position.y=1.5; tr.add(trunk);
          for(let k=0;k<3;k++){ const br=new T.Mesh(new T.CylinderGeometry(0.04,0.1,1.4,5),barkMat); br.position.set(0,2+k*0.35,0); br.rotation.set(0,k*2.1,0.9+srnd()*0.4); br.translateY(0.6); tr.add(br); }
          tr.position.set(x,0,z); scene.add(tr); } }

      // ---- Seele (Futter): schwebender Geist mit Schein ----
      const soulCol=new T.Color(0xbff6ff);
      const foodG=new T.Group(); scene.add(foodG);
      const ghostMat=new T.MeshLambertMaterial({color:0xe6fbff, emissive:0x6ad8ff, emissiveIntensity:0.6, transparent:true, opacity:0.92});
      const gBody=new T.Mesh(new T.SphereGeometry(0.5,16,12),ghostMat); gBody.scale.set(1,1.15,1); foodG.add(gBody);
      const gTail=new T.Mesh(new T.ConeGeometry(0.42,0.7,12),ghostMat); gTail.rotation.x=Math.PI; gTail.position.y=-0.55; foodG.add(gTail);
      const eyeMat=new T.MeshBasicMaterial({color:0x101018});
      [-0.16,0.16].forEach(x=>{ const e=new T.Mesh(new T.SphereGeometry(0.08,8,6),eyeMat); e.position.set(x,0.1,0.44); foodG.add(e); });
      const haloMat=new T.MeshBasicMaterial({color:0x6ad8ff, transparent:true, opacity:0.35, blending:T.AdditiveBlending, depthWrite:false});
      const foodRing=new T.Mesh(new T.RingGeometry(0.6,0.95,28),haloMat); foodRing.rotation.x=-Math.PI/2; foodRing.position.y=0.03; scene.add(foodRing);
      const foodLight=new T.PointLight(0x6ad8ff,1.1,7); scene.add(foodLight);
      function placeFood(){ foodG.position.set(wx(food.c),1.1,wz(food.r)); foodRing.position.x=wx(food.c); foodRing.position.z=wz(food.r);
        foodLight.position.set(wx(food.c),1.6,wz(food.r)); }
      placeFood();

      // ---- Die Seelenkette, die man hinter sich herzieht ----
      const pcol=new T.Color(p.hex!=null?p.hex:0x8affc0);
      const segMat=new T.MeshLambertMaterial({color:pcol.clone().lerp(soulCol,0.2), emissive:pcol, emissiveIntensity:0.7, transparent:true, opacity:0.85});
      const linkMat=new T.MeshBasicMaterial({color:pcol.clone().lerp(soulCol,0.3), transparent:true, opacity:0.75, blending:T.AdditiveBlending, depthWrite:false});
      const segGeo=new T.SphereGeometry(0.5,14,10), linkGeo=new T.CylinderGeometry(0.07,0.07,1,6); linkGeo.translate(0,0.5,0); linkGeo.rotateX(Math.PI/2);
      const segs=[], links=[];
      function segMesh(i){ while(segs.length<=i){ const g=new T.Group(); const b=new T.Mesh(segGeo,segMat); g.add(b);
          [-0.13,0.13].forEach(x=>{ const e=new T.Mesh(new T.SphereGeometry(0.06,6,5),eyeMat); e.position.set(x,0.1,0.38); g.add(e); });
          scene.add(g); segs.push(g); } return segs[i]; }
      function linkMesh(i){ while(links.length<=i){ const l=new T.Mesh(linkGeo,linkMat); scene.add(l); links.push(l); } return links[i]; }

      // ---- Motorrad ----
      const bike=new T.Group(); scene.add(bike);        // Position + Blickrichtung
      const lean=new T.Group(); bike.add(lean);          // Schräglage in Kurven
      const ring=new T.Mesh(new T.RingGeometry(1.0,1.45,28), new T.MeshBasicMaterial({color:pcol, transparent:true, opacity:0.55, blending:T.AdditiveBlending, depthWrite:false}));
      ring.rotation.x=-Math.PI/2; ring.position.y=0.04; bike.add(ring);
      const headLight=new T.SpotLight?new T.SpotLight(0xfff0c0,1.4,14,0.5,0.6):null;
      if(headLight){ headLight.position.set(0,1.1,0.6); headLight.target.position.set(0,0,6); bike.add(headLight); bike.add(headLight.target); }
      let mixer=null, actions={}, steerBone=null, BIKE_LEN=2.3, rearOff=0.85;
      function boxBike(){ const body=new T.Mesh(new T.BoxGeometry(0.5,0.6,1.6),new T.MeshLambertMaterial({color:pcol})); body.position.y=0.6; lean.add(body);
        [0.6,-0.6].forEach(z=>{ const w=new T.Mesh(new T.TorusGeometry(0.3,0.1,8,16),new T.MeshLambertMaterial({color:0x111111})); w.rotation.y=Math.PI/2; w.position.set(0,0.35,z); lean.add(w); }); }
      function bikeReady(){ if(started||done) return; started=true; hintEl.textContent='👆 Wische, um zu lenken'; last=0; }
      // Fahrer für das fahrerlose Motorrad: eigene Spielfigur in Sitzhaltung. Den zentralen
      // Figuren-Ticker nehmen wir ihr ab (userData.anim=null) und takten ihren Mixer selbst,
      // damit die Sitzpose nach dem Idle-Clip gesetzt wird und nicht überschrieben.
      const BIKE_URL=ownBike(p)||EMPTY_BIKE;
      let rider=null, riderAnim=null, riderBones=null;
      const SIT_BONES=[ // [prozedural, Studio-Figur, Drehung x]
        ['legUpL','Oberschenkel_L',-1.35],['legUpR','Oberschenkel_R',-1.35],['legLoL','Unterschenkel_L',1.25],['legLoR','Unterschenkel_R',1.25],
        ['armUpL','Oberarm_L',-1.05],['armUpR','Oberarm_R',-1.05],['armLoL','Unterarm_L',-0.35],['armLoR','Unterarm_R',-0.35]];
      function seatRider(seatY,seatZ){ if(!makeFigure) return; try{ rider=makeFigure(p); }catch(e){ rider=null; } if(!rider) return;
        rider.scale.setScalar(0.95); rider.position.set(0,seatY-0.62,seatZ); lean.add(rider); }
      function poseRider(dt){ if(!rider) return; const ud=rider.userData||{};
        if(ud.anim){ riderAnim=ud.anim; ud.anim=null; riderBones=null; }
        if(riderAnim&&riderAnim.mixer) riderAnim.mixer.update(dt);
        if(!riderBones){ const found=[]; SIT_BONES.forEach(([a,b,x])=>{ const o=rider.getObjectByName(a)||rider.getObjectByName(b); if(o) found.push([o,x]); });
          if(found.length) riderBones=found; }
        if(riderBones) riderBones.forEach(([o,x])=>{ o.rotation.x=x; o.rotation.y=0; o.rotation.z=0; });
        if(crashed && riderBones) riderBones.forEach(([o],i)=>{ if(i>=4) o.rotation.x=-2.6; }); }   // Arme hoch beim Sturz
      if(typeof T.GLTFLoader==='function'){
        try{ new T.GLTFLoader().load(BIKE_URL, gltf=>{ if(done) return;
            const root=gltf.scene; const box=new T.Box3().setFromObject(root);
            const len=(box.max.z-box.min.z)||1.9, s=BIKE_LEN/len; root.scale.setScalar(s); root.position.y=-box.min.y*s;
            rearOff=-box.min.z*s;
            root.traverse(n=>{ if(n.isMesh) n.frustumCulled=false; });
            lean.add(root);
            mixer=new T.AnimationMixer(root);
            (gltf.animations||[]).forEach(c=>{ actions[c.name]=mixer.clipAction(c); });
            if(actions['Fahren']) actions['Fahren'].play();
            steerBone=root.getObjectByName('Lenker');
            seatRider((box.max.y-box.min.y)*s*0.74, (box.min.z+(box.max.z-box.min.z)*0.40)*s);
            bikeReady();
          }, undefined, ()=>{ if(done) return; boxBike(); seatRider(0.95,-0.1); bikeReady(); }); }
        catch(e){ boxBike(); seatRider(0.95,-0.1); }
      } else { boxBike(); seatRider(0.95,-0.1); }
      setTimeout(()=>{ if(!started && !done){ if(!lean.children.length){ boxBike(); seatRider(0.95,-0.1); } bikeReady(); } }, 8000);

      // ---- Steuerung (absolut: oben = ins Bild hinein) ----
      function setDir(ndc,ndr){ if(ndc===-dc&&ndr===-dr) return; want={dc:ndc,dr:ndr}; }
      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'||k==='w'){e.preventDefault();setDir(0,-1);} else if(k==='ArrowDown'||k==='s'){e.preventDefault();setDir(0,1);}
        else if(k==='ArrowLeft'||k==='a'){e.preventDefault();setDir(-1,0);} else if(k==='ArrowRight'||k==='d'){e.preventDefault();setDir(1,0);} };
      window.addEventListener('keydown',kd);
      let sx=0, sy=0, swiping=false; const TH=22;
      cv.addEventListener('pointerdown',e=>{ e.preventDefault(); sx=e.clientX; sy=e.clientY; swiping=true; try{cv.setPointerCapture(e.pointerId);}catch(_){} });
      cv.addEventListener('pointermove',e=>{ if(!swiping)return; const dx=e.clientX-sx, dy=e.clientY-sy;
        if(Math.max(Math.abs(dx),Math.abs(dy))<TH) return;
        if(Math.abs(dx)>Math.abs(dy)) setDir(dx>0?1:-1,0); else setDir(0,dy>0?1:-1);
        sx=e.clientX; sy=e.clientY; });
      const endSwipe=()=>{ swiping=false; }; cv.addEventListener('pointerup',endSwipe); cv.addEventListener('pointercancel',endSwipe);
      miniEl.__pad={ up:()=>setDir(0,-1), down:()=>setDir(0,1), left:()=>setDir(-1,0), right:()=>setDir(1,0) };

      function tick(){
        dc=want.dc; dr=want.dr;
        const head=snake[0]; const nc=head.c+dc, nr=head.r+dr;
        if(nc<0||nc>=COLS||nr<0||nr>=ROWS||wallAt(nc,nr)){ crash(); return; }
        for(let i=0;i<snake.length-1;i++){ if(snake[i].c===nc&&snake[i].r===nr){ crash(); return; } }
        prev=snake.map(s=>({c:s.c,r:s.r}));
        snake.unshift({c:nc,r:nr});
        if(nc===food.c&&nr===food.r){ eaten++; scoreEl.textContent='👻 '+eaten; sfx.coin(); if(eaten%5===0)sfx.crystal();
          step=Math.max(0.09, step*0.94); food=spawnFood(); placeFood(); foodG.scale.setScalar(0.01); }
        else snake.pop();
      }

      // ---- Kamera: schräg von hinten-oben, folgt weich, dreht nicht mit ----
      const aspect=W/H, camH=aspect<0.8?10:8, camBack=aspect<0.8?9:8;
      camera.fov=aspect<0.8?62:55; camera.updateProjectionMatrix();
      const camPos=new T.Vector3(), camLook=new T.Vector3(); let camInit=false;
      let yaw=Math.PI, lastYaw=Math.PI, leanZ=0, steerY=0;
      const segPos=[];

      function lerpCell(a,b,f){ return [wx(a.c)+(wx(b.c)-wx(a.c))*f, wz(a.r)+(wz(b.r)-wz(a.r))*f]; }
      function render(dt){
        const f=crashed?1:Math.min(1,acc/step);
        // Kopf
        const hp=lerpCell(prev[0]||snake[0], snake[0], f);
        bike.position.set(hp[0],0,hp[1]);
        const tgt=Math.atan2(dc,dr);                       // Modellfront = +z
        let d=tgt-yaw; while(d>Math.PI)d-=2*Math.PI; while(d<-Math.PI)d+=2*Math.PI;
        yaw+=d*Math.min(1,dt*14); bike.rotation.y=yaw;
        const turnRate=dt>0?(yaw-lastYaw)/dt:0; lastYaw=yaw;
        leanZ+=(Math.max(-0.45,Math.min(0.45,-turnRate*0.09))-leanZ)*Math.min(1,dt*8); if(!crashed) lean.rotation.z=leanZ;
        steerY+=(Math.max(-0.5,Math.min(0.5,d*0.8))-steerY)*Math.min(1,dt*10); if(steerBone) steerBone.rotation.y=steerY;
        // Kette: Segment i gleitet von prev[i] nach snake[i]; Segment 0 ist das Motorrad selbst.
        const n=snake.length; segPos.length=0;
        const rear=[hp[0]-Math.sin(yaw)*rearOff, hp[1]-Math.cos(yaw)*rearOff];
        segPos.push(rear);
        for(let i=1;i<n;i++){ const sp=lerpCell(prev[i]||snake[i], snake[i], f); segPos.push(sp);
          const m=segMesh(i-1); m.visible=true; const sz=Math.max(0.55, 1-(i-1)*0.025);
          m.scale.setScalar(sz); m.position.set(sp[0], 0.75+Math.sin(t*4-i*0.7)*0.12, sp[1]);
          const a=segPos[i-1]; m.rotation.y=Math.atan2(a[0]-sp[0], a[1]-sp[1]); }
        for(let i=n-1;i<segs.length;i++) segs[i].visible=false;
        // Glieder: vom Heck zur ersten Seele, dann Seele zu Seele.
        for(let i=1;i<segPos.length;i++){ const a=segPos[i-1], b=segPos[i], l=linkMesh(i-1); l.visible=true;
          const ya=i===1?0.55:segs[i-2].position.y, yb=segs[i-1].position.y;
          l.position.set(a[0],ya,a[1]); const dx=b[0]-a[0], dy=yb-ya, dz=b[1]-a[1], len=Math.hypot(dx,dy,dz)||0.001;
          l.scale.set(1,1,len); l.lookAt(b[0],yb,b[1]); }
        for(let i=segPos.length-1;i<links.length;i++) links[i].visible=false;
        // Seele
        foodG.position.y=1.1+Math.sin(t*3)*0.18; foodG.rotation.y=t*1.2;
        const fs=foodG.scale.x; if(fs<1) foodG.scale.setScalar(Math.min(1,fs+dt*3));
        foodRing.scale.setScalar(1+Math.sin(t*4)*0.12); haloMat.opacity=0.25+Math.sin(t*4)*0.1;
        flames.forEach((fl,i)=>fl.scale.setScalar(0.85+Math.sin(t*9+i*2)*0.15));
        ring.material.opacity=0.4+Math.sin(t*5)*0.15;
        // Kamera
        const camWant=new T.Vector3(hp[0], camH, hp[1]+camBack);
        if(!camInit){ camPos.copy(camWant); camLook.set(hp[0],0,hp[1]-1.5); camInit=true; }
        camPos.lerp(camWant, Math.min(1,dt*3)); camLook.lerp(new T.Vector3(hp[0],0,hp[1]-1.5), Math.min(1,dt*4));
        camera.position.copy(camPos); camera.lookAt(camLook);
        if(mixer){ const a=actions['Fahren']; if(a && !crashed) a.timeScale=(started?0.6+0.22/step*0.5:0.2); mixer.update(dt); }
        poseRider(dt);
        renderer.render(scene,camera);
      }

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); miniEl.__pad=null; dispose(); }
      function crash(){ if(crashed) return; crashed=true; sfx.bad();
        const st=actions['Sturz'];
        if(st && mixer){ mixer.stopAllAction(); st.reset(); st.setLoop(T.LoopOnce,1); st.clampWhenFinished=true; st.play(); }
        else { lean.rotation.z=1.2; }
        const r={score:eaten, scoreText:eaten+' 👻'};
        cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:eaten+' Seelen gefressen', hold:1800}); }
      function timeUp(){ done=true; sfx.win(); const r={score:eaten, scoreText:eaten+' 👻'};
        const j=actions['Jubeln']; if(j && mixer){ mixer.stopAllAction(); j.reset().play(); }
        const t0=performance.now(); (function hold(now){ const dt=0.016; t+=dt; render(dt);
          if(now-t0<1200) raf=requestAnimationFrame(hold); else { cleanup(); resolve(r); } })(t0); }

      function frame(now){ if(done) return; if(!last) last=now; let dt=(now-last)/1000; if(dt<0)dt=0; if(dt>0.05)dt=0.05; last=now; t+=dt;
        if(started && !crashed){ left-=dt; acc+=dt;
          while(acc>=step && !crashed){ acc-=step; tick(); }
          timeEl.textContent='⏱ '+Math.ceil(Math.max(0,left))+'s';
          if(left<=0){ render(dt); timeUp(); return; } }
        render(dt);
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
