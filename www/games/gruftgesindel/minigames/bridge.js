// Höllenbrücke (3D top-down) — a RANDOM suspended bridge circuit every time, seen from
// straight above through a FIXED camera: it is framed once so the whole loop stays on
// screen the entire time and never moves. Exactly the same free-drive kart physics as the
// Höllenrennen (you steer the
// car yourself, ▲ gas / ▼ brake / ◀▶ steer), but the track is a narrow ribbon over the
// abyss: drive off the edge and you plunge into the void, then get reset back onto the
// bridge with a time loss. Rivals (players + CPUs) race the same loop. 3 laps — best
// placement wins.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).bridge = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('fly');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">Rd 1/3</div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl"><div class="rbtns"><button class="firebtn" id="gasBtn">GAS 🔥</button><button class="firebtn" id="brakeBtn" style="background:#3a2350">BREMSE</button></div></div></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'P1'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0b1014);
      scene.add(T.HemisphereLight?new T.HemisphereLight(0x8a7ab0,0x140b08,0.9):new T.AmbientLight(0x8a7ab0,0.9));
      const sun=new T.DirectionalLight(0xffe0b0,0.9); sun.position.set(6,20,4); scene.add(sun);
      const moonFill=new T.DirectionalLight(0x6a78c8,0.35); moonFill.position.set(-8,14,-6); scene.add(moonFill);

      // ---- shared canvas textures for the wooden look ----
      function makeCanvasTex(w,h,draw,rep){ const cvs=document.createElement('canvas'); cvs.width=w; cvs.height=h;
        draw(cvs.getContext('2d')); const tx=new T.CanvasTexture(cvs); tx.wrapS=tx.wrapT=T.RepeatWrapping;
        if(rep) tx.repeat.set(rep[0],rep[1]); if(T.sRGBEncoding!=null) tx.encoding=T.sRGBEncoding; return tx; }
      // Weathered planks running across the deck (U = across width) with grain, seams & nails.
      const woodTex=makeCanvasTex(256,256,g=>{
        g.fillStyle='#4a331d'; g.fillRect(0,0,256,256);
        for(let p=0;p<6;p++){ const y=p*42+2, h=40; const base=24+Math.floor(Math.random()*18);
          g.fillStyle='rgb('+(66+base)+','+(44+base*0.7|0)+','+(24+base*0.4|0)+')'; g.fillRect(0,y,256,h);
          // grain streaks
          for(let s=0;s<16;s++){ g.strokeStyle='rgba(30,18,8,'+(0.08+Math.random()*0.14).toFixed(2)+')'; g.lineWidth=1;
            g.beginPath(); const yy=y+2+Math.random()*(h-4); g.moveTo(0,yy); g.bezierCurveTo(85,yy+(Math.random()*4-2),170,yy+(Math.random()*4-2),256,yy); g.stroke(); }
          // seam shadow between planks
          g.fillStyle='rgba(12,7,3,0.75)'; g.fillRect(0,y-1,256,2);
          // nails
          [18,238].forEach(nx=>{ g.fillStyle='rgba(20,14,8,0.9)'; g.beginPath(); g.arc(nx,y+h/2,2.4,0,7); g.fill();
            g.fillStyle='rgba(150,130,100,0.5)'; g.beginPath(); g.arc(nx-0.6,y+h/2-0.6,1,0,7); g.fill(); }); }
      },[2,1]);
      // Soft mist blob for the abyss layers.
      const mistTex=makeCanvasTex(128,128,g=>{ const gr=g.createRadialGradient(64,64,4,64,64,64);
        gr.addColorStop(0,'rgba(150,140,180,0.55)'); gr.addColorStop(0.5,'rgba(90,80,120,0.22)'); gr.addColorStop(1,'rgba(20,16,34,0)');
        g.fillStyle=gr; g.fillRect(0,0,128,128); });

      // ---- random closed bridge via a Catmull-Rom loop through jittered ring points ----
      const HALFW=3.2;
      // Radial ring points (fixed angles + random radius) can only ever wobble in and out —
      // they stay in angular order around the centre, so the loop is always a rounded star/blob.
      // Instead build the shape the classic procedural-track way: scatter random points, take
      // their CONVEX HULL for an irregular polygon (triangle-ish to many-sided, squat to
      // elongated), then push each edge's midpoint in OR out for genuine bays and headlands.
      // Catmull-Rom through those control points → an organic closed loop, different every run.
      // A crossing test alone is not enough: two strands can run near-PARALLEL without crossing,
      // and since each deck is HALFW*2 (6.4) wide they then merge into one blob where the car is
      // >HALFW from ITS OWN centreline → it falls though there is visibly deck under it. So the
      // real rule is self-CLEARANCE: no two points that are far apart ALONG the loop may come
      // within MINCLEAR of each other in space. That forbids overlaps AND crossings (a crossing
      // has ~0 clearance) while leaving normal sharp corners alone. Box taller than wide → portrait.
      const rnd=(a,b)=>a+Math.random()*(b-a);
      const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
      function cr(p0,p1,p2,p3,t){ const t2=t*t,t3=t2*t; return 0.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3); }
      const WIN=15, MINCLEAR=7.5;   // WIN = arc gap (world units) beyond which points count as a
      // different strand; MINCLEAR > deck width (6.4) so strands keep a visible gap and never merge.
      function loopOK(cp){ const n=cp.length, P=[], SG=12;
        for(let i=0;i<n;i++){ const a=cp[(i-1+n)%n], b=cp[i], c=cp[(i+1)%n], d=cp[(i+2)%n];
          for(let s=0;s<SG;s++){ const t=s/SG; P.push([cr(a[0],b[0],c[0],d[0],t), cr(a[1],b[1],c[1],d[1],t)]); } }
        const m=P.length, arc=[0]; let tot=0;
        for(let i=0;i<m;i++){ const b=P[(i+1)%m]; tot+=Math.hypot(b[0]-P[i][0], b[1]-P[i][1]); arc.push(tot); }
        const MC2=MINCLEAR*MINCLEAR;
        for(let i=0;i<m;i++){ for(let j=i+1;j<m;j++){
            const d=arc[j]-arc[i]; if(Math.min(d, tot-d)<=WIN) continue;   // same strand — skip
            const dx=P[j][0]-P[i][0], dy=P[j][1]-P[i][1];
            if(dx*dx+dy*dy < MC2) return false;   // two strands run too close → decks would overlap
        } }
        return true; }
      // Strecke aus dem Arena-Editor (arenas/*.json): Wegpunkte in Fahrtrichtung, sonst ausgewürfelt.
      const AM=cc.arenaFor?cc.arenaFor('bridge','track'):null;
      let pts=AM?AM.points.map(q=>[q[0],q[1]]):null;
      for(let attempt=0; attempt<80 && !pts; attempt++){
        const NP=11+Math.floor(Math.random()*7), raw=[];
        for(let i=0;i<NP;i++) raw.push([rnd(-13,13), rnd(-19,19)]);
        raw.sort((a,b)=> a[0]-b[0] || a[1]-b[1]);
        // Andrew's monotone-chain convex hull
        const lo=[]; for(const q of raw){ while(lo.length>=2 && cross(lo[lo.length-2],lo[lo.length-1],q)<=0) lo.pop(); lo.push(q); }
        const up=[]; for(let i=raw.length-1;i>=0;i--){ const q=raw[i]; while(up.length>=2 && cross(up[up.length-2],up[up.length-1],q)<=0) up.pop(); up.push(q); }
        let hull=lo.slice(0,-1).concat(up.slice(0,-1));
        // drop hull vertices bunched too close together (keeps control points well spaced)
        const H=[]; for(const q of hull){ if(!H.length || Math.hypot(q[0]-H[H.length-1][0], q[1]-H[H.length-1][1])>=4) H.push(q); }
        if(H.length>2 && Math.hypot(H[0][0]-H[H.length-1][0], H[0][1]-H[H.length-1][1])<4) H.pop();
        if(H.length<5) continue;   // too plain a polygon — reshuffle and try again
        // midpoint displacement: insert a perpendicular-offset midpoint on every edge. Kept
        // moderate so folds stay gentle and loopOK accepts most candidates on the first try.
        const cp=[];
        for(let i=0;i<H.length;i++){ const a=H[i], b=H[(i+1)%H.length]; cp.push(a);
          const ex=b[0]-a[0], ey=b[1]-a[1], eL=Math.hypot(ex,ey)||1; const nx=-ey/eL, ny=ex/eL;
          const disp=rnd(-1,1)*Math.min(2.5, eL*0.22);
          cp.push([(a[0]+b[0])/2+nx*disp, (a[1]+b[1])/2+ny*disp]); }
        if(loopOK(cp)) pts=cp;   // keep only self-intersection-free loops
      }
      if(!pts){ pts=[]; const NC0=10; for(let i=0;i<NC0;i++){ const a=(i/NC0)*Math.PI*2; pts.push([Math.sin(a)*12, Math.cos(a)*16]); } }
      const NC=pts.length;
      const SUB=16, CL=[];
      for(let i=0;i<NC;i++){ const a=pts[(i-1+NC)%NC], b=pts[i], c=pts[(i+1)%NC], d=pts[(i+2)%NC];
        for(let s=0;s<SUB;s++){ const t=s/SUB; CL.push({x:cr(a[0],b[0],c[0],d[0],t), z:cr(a[1],b[1],c[1],d[1],t)}); } }
      const M=CL.length;
      for(let i=0;i<M;i++){ const n=CL[(i+1)%M], pv=CL[(i-1+M)%M]; let tx=n.x-pv.x, tz=n.z-pv.z; const L=Math.hypot(tx,tz)||1; CL[i].dx=tx/L; CL[i].dz=tz/L; CL[i].nx=tz/L; CL[i].nz=-tx/L; }

      // ---- FIXED camera: framed once so the WHOLE loop stays on screen the entire time,
      //      straight overhead, never moving. Fit the track's bounding box into the view;
      //      put the wider axis along the roomier (vertical) screen dimension.
      let minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9;
      for(const s of CL){ if(s.x<minX)minX=s.x; if(s.x>maxX)maxX=s.x; if(s.z<minZ)minZ=s.z; if(s.z>maxZ)maxZ=s.z; }
      const CTRX=(minX+maxX)/2, CTRZ=(minZ+maxZ)/2;
      const MARGIN=HALFW+3.5, halfX=(maxX-minX)/2+MARGIN, halfZ=(maxZ-minZ)/2+MARGIN;
      const aspect=W/H, FOV=56*Math.PI/180, tanV=Math.tan(FOV/2);
      // FIXED north-up orientation: screen-up = world −z, screen-right = world +x. Height fits
      // both axes. Keeping the orientation constant (never wideX-swapped) is what makes the
      // steering behave the same on every random track.
      const CAMH=Math.max(halfZ/tanV, halfX/(tanV*aspect))*1.03;
      camera.fov=56; camera.aspect=aspect; camera.far=CAMH*2.6+80; camera.up.set(0,0,-1);
      if(camera.updateProjectionMatrix) camera.updateProjectionMatrix();
      camera.position.set(CTRX,CAMH,CTRZ); camera.lookAt(CTRX,0,CTRZ);
      scene.fog=new T.Fog(0x0b1014, CAMH*1.5, CAMH*3.6);

      // ---- environment: a spooky forest valley far BELOW the bridge (the deck spans it) ----
      const envTick=[];
      { let seed=1337>>>0; const srnd=()=>{ seed=(seed*1664525+1013904223)>>>0; return seed/4294967296; };
        const GY=-13;   // ground level: trees top out well under the deck (y=0)
        const halfMax=Math.max(halfX,halfZ);
        // dark mossy terrain texture (grass, dirt clearings, a pale winding path)
        const terrainTex=makeCanvasTex(512,512,g=>{ g.fillStyle='#1c2a18'; g.fillRect(0,0,512,512);
          for(let i=0;i<520;i++){ const x=srnd()*512,y=srnd()*512,r=6+srnd()*26, s=srnd();
            g.fillStyle=s<0.5?'rgba(40,58,32,0.5)':s<0.8?'rgba(26,36,22,0.6)':'rgba(58,70,40,0.4)';
            g.beginPath(); g.arc(x,y,r,0,7); g.fill(); }
          g.strokeStyle='rgba(70,60,44,0.45)'; g.lineWidth=14; g.beginPath(); g.moveTo(40,470);
          g.bezierCurveTo(180,360,120,200,300,150); g.bezierCurveTo(430,110,380,40,500,30); g.stroke();
          for(let i=0;i<60;i++){ g.fillStyle='rgba(12,18,10,0.5)'; g.beginPath(); g.arc(srnd()*512,srnd()*512,1+srnd()*2.5,0,7); g.fill(); }
        },[3,3]);
        const ground=new T.Mesh(new T.PlaneGeometry(halfMax*8,halfMax*8), new T.MeshStandardMaterial({map:terrainTex, color:0x9aa07a, roughness:1}));
        ground.rotation.x=-Math.PI/2; ground.position.set(CTRX,GY,CTRZ); scene.add(ground);
        // low rolling hills so the ground isn't dead flat from above
        const hillMat=new T.MeshStandardMaterial({color:0x24331c, roughness:1, flatShading:true});
        for(let i=0;i<7;i++){ const h=new T.Mesh(new T.SphereGeometry(5+srnd()*7,8,5), hillMat);
          h.position.set(CTRX+(srnd()*2-1)*halfX*1.5, GY-2+srnd()*1.5, CTRZ+(srnd()*2-1)*halfZ*1.5); h.scale.y=0.35; scene.add(h); }
        // scenery builders — placed on the ground, always topping out below the deck
        const trunkMat=new T.MeshStandardMaterial({color:0x2a1d12, roughness:1});
        const pineMat=new T.MeshStandardMaterial({color:0x1f3a22, roughness:1, flatShading:true});
        const deadMat=new T.MeshStandardMaterial({color:0x3a2f24, roughness:1, flatShading:true});
        const tombMat=new T.MeshStandardMaterial({color:0x6b6b74, roughness:0.9});
        const boulderMat=new T.MeshStandardMaterial({color:0x33313a, roughness:1, flatShading:true});
        function place(mk,n,spread){ for(let i=0;i<n;i++){ const o=mk();
          o.position.set(CTRX+(srnd()*2-1)*halfX*spread, GY, CTRZ+(srnd()*2-1)*halfZ*spread); o.rotation.y=srnd()*6.28; scene.add(o); } }
        place(()=>{ const g=new T.Group(); const H=3.5+srnd()*2.5;
          const tr=new T.Mesh(new T.CylinderGeometry(0.16,0.24,H*0.4,6),trunkMat); tr.position.y=H*0.2; g.add(tr);
          for(let k=0;k<3;k++){ const c=new T.Mesh(new T.ConeGeometry(1.5-k*0.35,H*0.5,7),pineMat); c.position.y=H*0.35+k*H*0.26; g.add(c); } return g; }, 22, 1.45);
        place(()=>{ const g=new T.Group(); const H=3+srnd()*2;
          const tr=new T.Mesh(new T.CylinderGeometry(0.12,0.3,H,5),deadMat); tr.position.y=H/2; g.add(tr);
          for(let k=0;k<4;k++){ const b=new T.Mesh(new T.CylinderGeometry(0.05,0.1,1+srnd(),4),deadMat); b.position.set(0,H*(0.5+srnd()*0.4),0); b.rotation.set(srnd()*1.2-0.6,srnd()*6,srnd()*1.2-0.6); g.add(b); } return g; }, 7, 1.5);
        place(()=>{ const g=new T.Group(); const slab=new T.Mesh(new T.BoxGeometry(0.7,1.0,0.22),tombMat); slab.position.y=0.5; g.add(slab);
          const top=new T.Mesh(new T.CylinderGeometry(0.35,0.35,0.22,10,1,false,0,Math.PI),tombMat); top.rotation.z=-Math.PI/2; top.rotation.x=Math.PI/2; top.position.y=1.0; g.add(top);
          g.rotation.x=(srnd()*0.3-0.15); return g; }, 10, 1.3);
        place(()=>new T.Mesh(new T.IcosahedronGeometry(0.5+srnd()*0.9,0),boulderMat), 11, 1.5);
        // thin ground mist drifting over the valley floor
        const mistMat=new T.MeshBasicMaterial({map:mistTex, transparent:true, opacity:0.5, depthWrite:false, blending:T.AdditiveBlending, fog:true});
        [[GY+2,1.0,0.05],[GY+4,1.4,-0.035]].forEach(([yy,sc,dr])=>{ const m=new T.Mesh(new T.PlaneGeometry(halfMax*3*sc,halfMax*3*sc), mistMat.clone());
          m.rotation.x=-Math.PI/2; m.position.set(CTRX,yy,CTRZ); scene.add(m); envTick.push(dt=>{ m.rotation.z+=dr*dt; }); });
        // fireflies drifting up through the gorge
        const N=55, pg=new T.BufferGeometry(), pp=new Float32Array(N*3), pv=new Float32Array(N);
        for(let i=0;i<N;i++){ pp[i*3]=CTRX+(srnd()*2-1)*halfX; pp[i*3+1]=GY+srnd()*18; pp[i*3+2]=CTRZ+(srnd()*2-1)*halfZ; pv[i]=0.8+srnd()*2; }
        pg.setAttribute('position',new T.BufferAttribute(pp,3));
        const emb=new T.Points(pg,new T.PointsMaterial({color:0xcde87a, size:1.1, transparent:true, opacity:0.8, depthWrite:false, blending:T.AdditiveBlending, fog:false}));
        scene.add(emb);
        envTick.push(dt=>{ const a=pg.attributes.position.array; for(let i=0;i<N;i++){ a[i*3+1]+=pv[i]*dt; if(a[i*3+1]>5){ a[i*3+1]=GY; a[i*3]=CTRX+(srnd()*2-1)*halfX; a[i*3+2]=CTRZ+(srnd()*2-1)*halfZ; } } pg.attributes.position.needsUpdate=true; });
      }

      // ---- build the WOODEN bridge deck (planks, rope rails, timber trestles) ----
      const deckMat=new T.MeshStandardMaterial({map:woodTex, color:0xffffff, roughness:0.95, metalness:0});
      const beamMat=new T.MeshStandardMaterial({color:0x3a2814, roughness:0.9});
      const railMat=new T.MeshStandardMaterial({color:0x4a3418, roughness:0.85, emissive:0x1a0f06, emissiveIntensity:0.5});
      const lanternMat=new T.MeshBasicMaterial({color:0xffa638, fog:false});
      const pillarMat=new T.MeshStandardMaterial({color:0x2c1d10, roughness:1, flatShading:true});
      for(let i=0;i<M;i++){ const a=CL[i], b=CL[(i+1)%M]; const dx=b.x-a.x, dz=b.z-a.z; const len=Math.hypot(dx,dz)*1.25||0.5; const ang=Math.atan2(dx,dz);
        const seg=new T.Mesh(new T.BoxGeometry(HALFW*2,0.3,len), deckMat); seg.position.set(a.x,-0.15,a.z); seg.rotation.y=ang; scene.add(seg);
        // timber side beams along both edges (visual only — they do NOT block you)
        [1,-1].forEach(s=>{ const k=new T.Mesh(new T.BoxGeometry(0.26,0.3,len), beamMat); k.position.set(a.x+a.nx*(HALFW-0.08)*s,0.02,a.z+a.nz*(HALFW-0.08)*s); k.rotation.y=ang; scene.add(k); });
        // rope-height top rail so both borders read clearly from straight above
        [1,-1].forEach(s=>{ const k=new T.Mesh(new T.BoxGeometry(0.1,0.1,len), railMat); k.position.set(a.x+a.nx*(HALFW-0.08)*s,0.42,a.z+a.nz*(HALFW-0.08)*s); k.rotation.y=ang; scene.add(k); });
        // rail posts + warm hanging lanterns every few segments
        if(i%5===0){ [1,-1].forEach(s=>{ const px=a.x+a.nx*(HALFW-0.08)*s, pz=a.z+a.nz*(HALFW-0.08)*s;
          const post=new T.Mesh(new T.CylinderGeometry(0.07,0.09,0.9,6), beamMat); post.position.set(px,0.3,pz); scene.add(post);
          const lant=new T.Mesh(new T.SphereGeometry(0.17,8,6), lanternMat); lant.position.set(px,0.74,pz); scene.add(lant); }); }
        // timber trestles plunging into the abyss give the bridge its height
        if(i%6===0){ [1,-1].forEach(s=>{ const post=new T.Mesh(new T.CylinderGeometry(0.26,0.4,26,6), pillarMat); post.position.set(a.x+a.nx*(HALFW-0.4)*s,-13,a.z+a.nz*(HALFW-0.4)*s); post.rotation.x=(Math.random()*0.1-0.05)*s; scene.add(post); });
          const beam=new T.Mesh(new T.BoxGeometry(HALFW*2+1,0.26,0.26), beamMat); beam.position.set(a.x,-1.6,a.z); beam.rotation.y=ang+Math.PI/2; scene.add(beam); } }
      // start/finish gate — wooden posts + a pale banner across
      { const a=CL[0], ang=Math.atan2(a.dx,a.dz); const band=new T.Mesh(new T.BoxGeometry(HALFW*2,0.06,0.5), new T.MeshStandardMaterial({color:0xe9ddc0, emissive:0x4a4030, emissiveIntensity:0.5})); band.position.set(a.x,0.05,a.z); band.rotation.y=ang; scene.add(band);
        [1,-1].forEach(s=>{ const gp=new T.Mesh(new T.CylinderGeometry(0.11,0.13,2.2,6), beamMat); gp.position.set(a.x+a.nx*(HALFW+0.1)*s,1.0,a.z+a.nz*(HALFW+0.1)*s); scene.add(gp); }); }

      // seat the player's figure as the driver (open buggy → head/shoulders read from above)
      function addDriver(g,pl,sc){ let f=null; try{ if(makeFigure) f=makeFigure(pl); }catch(e){ f=null; }
        if(f){ f.scale.setScalar(sc); f.position.set(0,0.5,-0.2); g.add(f); } }
      // paint every buggy in its driver's base colour so the karts are told apart from above:
      // tint the textured body toward the hue + an emissive glow, plus a colour halo on the deck.
      function tintKart(root,hex){ const col=new T.Color(hex!=null?hex:0x88ffdd);
        root.traverse(o=>{ if(o.isMesh && o.material){ (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{
          if(m.color) m.color.lerp(col,0.42); if(m.emissive){ m.emissive.copy(col); m.emissiveIntensity=0.5; } }); } }); }
      function addGlow(g,hex,rs){ rs=rs||1; const ring=new T.Mesh(new T.RingGeometry(1.5/rs,2.3/rs,24),
          new T.MeshBasicMaterial({color:(hex!=null?hex:0x88ffdd), transparent:true, opacity:0.6, blending:T.AdditiveBlending, depthWrite:false, fog:false, side:T.DoubleSide}));
        ring.rotation.x=-Math.PI/2; ring.position.y=0.07; g.add(ring); }
      // fallback box kart if the studio buggy can't be loaded
      function makeBoxKart(g,pl,wheels){ const col=(pl.hex!=null?pl.hex:0x88ffdd);
        const bodyMat=new T.MeshStandardMaterial({color:col, roughness:0.45, metalness:0.35, emissive:col, emissiveIntensity:0.1});
        const dark=new T.MeshStandardMaterial({color:0x14121a, roughness:0.5, metalness:0.3});
        const body=new T.Mesh(new T.BoxGeometry(1.05,0.34,1.9), bodyMat); body.position.set(0,0.36,0); g.add(body);
        const nose=new T.Mesh(new T.BoxGeometry(0.8,0.22,0.6), bodyMat); nose.position.set(0,0.32,1.05); g.add(nose);
        const spoil=new T.Mesh(new T.BoxGeometry(1.0,0.06,0.3), dark); spoil.position.set(0,0.62,-0.95); g.add(spoil);
        [[-0.56,-0.7,0],[0.56,-0.7,0],[-0.56,0.7,1],[0.56,0.7,1]].forEach(([x,z,fr])=>{ const w=new T.Mesh(new T.CylinderGeometry(0.3,0.3,0.24,12), dark); w.rotation.z=Math.PI/2; w.position.set(x,0.3,z); g.add(w); wheels.push({w,steer:fr?w:null}); });
        addDriver(g,pl,0.5); addGlow(g,pl.hex,1.9); g.scale.setScalar(1.9); }
      // the studio buggy (Sammlung ../../modelle/wuesten-buggy.glb) — driverless, rigged (Rad_* spin about
      // local X, Lenkung_V* steer about Y). One shared fetch (T.Cache), an own skeleton per car.
      const BSC=1.85;   // model ~1.9 long → fills a lane in the wide overhead shot
      function makeKart(pl){ const g=new T.Group(); scene.add(g); const wheels=[];
        if(T.Cache) T.Cache.enabled=true;
        if(window.THREE && typeof T.GLTFLoader==='function'){
          let ok=false;
          try{ new T.GLTFLoader().load('../../modelle/wuesten-buggy.glb', (gltf)=>{ if(done) return; ok=true;
              const root=gltf.scene; root.scale.setScalar(BSC); tintKart(root,pl.hex); g.add(root); addGlow(g,pl.hex);
              const pick=n=>root.getObjectByName(n);
              [['Rad_VL','Lenkung_VL'],['Rad_VR','Lenkung_VR'],['Rad_HL',null],['Rad_HR',null]]
                .forEach(([rn,sn])=>{ const w=pick(rn); if(w) wheels.push({w, steer: sn?pick(sn):null}); });
              addDriver(g,pl,0.6);
            }, undefined, ()=>{ if(!ok&&!done){ g.clear&&g.clear(); wheels.length=0; makeBoxKart(g,pl,wheels); } });
          }catch(e){ makeBoxKart(g,pl,wheels); }
        } else makeBoxKart(g,pl,wheels);
        return { g, wheels }; }

      let rl=(roster && roster()) || []; if(!rl.length) rl=[p]; rl=rl.slice(0,5);
      if(rl.length<2) rl=rl.concat([{hex:0x9a2230,accent:0xff6a6a,key:'__rival__',id:-1,name:'Wicht'}]);
      const startYaw=Math.atan2(CL[0].dx, CL[0].dz);
      const cars=rl.map((pl,i)=>{ const k=makeKart(pl); const lane=((i%2)?1:-1)*(0.6+((i>>1)*0.9))*0.6;
        const back=1.6*i; const bx=CL[0].x - CL[0].dx*back + CL[0].nx*lane, bz=CL[0].z - CL[0].dz*back + CL[0].nz*lane;
        return { pl, mesh:k.g, wheels:k.wheels, x:bx, z:bz, y:0, vy:0, falling:false, yaw:startYaw, speed:0, laps:0, idx:0, falls:0,
          isHuman:pl.id===p.id, cruise:12+((i*37)%5)*0.8, wp:2, lg:{x:bx,z:bz,yaw:startYaw} }; });
      const me=cars.find(c=>c.isHuman) || cars[0];
      const LAPS=(AM&&AM.opts.laps)||3, CAP=(AM&&AM.opts.time)||80, MAXSPD=17, REVMAX=6, TURN=2.5, ACCEL=13, BRAKE=22, FRIC=6, GRAV=34, PIT=-8;

      let holdL=false,holdR=false,holdA=false,holdB=false, padL=false,padR=false,padA=false,padB=false;
      let done=false, raf=0, last=performance.now(), t=0;
      const kd=e=>{ const k=e.code;
        if(k==='ArrowLeft'){e.preventDefault();holdL=true;} else if(k==='ArrowRight'){e.preventDefault();holdR=true;}
        else if(k==='ArrowUp'||k==='Space'){e.preventDefault();holdA=true;} else if(k==='ArrowDown'){e.preventDefault();holdB=true;} };
      const ku=e=>{ const k=e.code;
        if(k==='ArrowLeft')holdL=false; else if(k==='ArrowRight')holdR=false; else if(k==='ArrowUp'||k==='Space')holdA=false; else if(k==='ArrowDown')holdB=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      function hpr(id,on){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();on(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>on(false))); }
      hpr('#gasBtn',v=>holdA=v); hpr('#brakeBtn',v=>holdB=v);
      const joy=cc.makeJoystick((x)=>{ const dz=0.4; holdL=x<-dz; holdR=x>dz; });
      miniEl.__pad={ left:()=>padL=true, right:()=>padR=true, up:()=>padA=true, down:()=>padB=true, act:()=>padA=true };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }

      // nearest centreline index (+ dist) searched in a window around the car's last index
      function near(c){ let best=c.idx, bd=1e18; for(let k=-5;k<=12;k++){ const idx=((c.idx+k)%M+M)%M; const s=CL[idx]; const dd=(s.x-c.x)**2+(s.z-c.z)**2; if(dd<bd){bd=dd;best=idx;} } return {idx:best, dist:Math.sqrt(bd)}; }
      const prog=c=>c.laps + c.idx/M;
      function rankOf(c){ let r=1; for(const o of cars) if(o!==c && prog(o)>prog(c)) r++; return r; }
      function finish(){ if(done) return; cleanup(); const rank=rankOf(me), nC=cars.length, fin=me.laps>=LAPS;
        (rank===1)?sfx.win():sfx.bad();
        const score=Math.max(20,(nC-rank+1)*100 + Math.floor(prog(me)*18) + (fin?40:0) - me.falls*14);
        resolve({ score, scoreText:'P'+rank+'/'+nC+' · '+Math.min(LAPS,me.laps)+' Rd. · ⤵'+me.falls }); }
      function angWrap(a){ while(a>Math.PI)a-=2*Math.PI; while(a<-Math.PI)a+=2*Math.PI; return a; }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        const L=holdL||padL,R=holdR||padR,A=holdA||padA,B=holdB||padB; padL=padR=padA=padB=false;
        if(t>=CAP){ finish(); return; }
        for(const c of cars){
          const fx=Math.sin(c.yaw), fz=Math.cos(c.yaw);
          if(c.falling){
            // plunging into the abyss — keep the last momentum, no steering, then respawn
            c.vy-=GRAV*dt; c.y+=c.vy*dt; c.x+=fx*c.speed*dt; c.z+=fz*c.speed*dt; c.speed*=0.98;
            if(c.y<PIT){ c.x=c.lg.x; c.z=c.lg.z; c.yaw=c.lg.yaw; c.y=0; c.vy=0; c.speed=0; c.falling=false; c.idx=near(c).idx; }
            c.mesh.position.set(c.x,c.y,c.z); c.mesh.rotation.set((t*6)%(Math.PI*2), c.yaw, (t*4)%(Math.PI*2));
            continue;
          }
          if(c.isHuman){ const nr=near(c);
            if(nr.dist>HALFW){ // drove off the deck → start falling
              c.falling=true; c.vy=0; sfx.bad(); c.falls++;
              c.mesh.position.set(c.x,c.y,c.z); continue; }
            // ▲ gas, ▼ brakes then reverses; coasting rolls back toward a stop from either side
            if(A) c.speed+=ACCEL*dt; else if(B) c.speed-=BRAKE*dt;
            else c.speed-=Math.sign(c.speed)*Math.min(Math.abs(c.speed),FRIC*dt);
            c.speed=Math.max(-REVMAX,Math.min(MAXSPD,c.speed));
            // top-down steering: ◀ / ▶ turn the kart toward its OWN left / right, on every track
            const si=((L?1:0)-(R?1:0));
            c.yaw+=si*TURN*dt*Math.min(1,Math.abs(c.speed)/3);
            c.steer=si;
            // remember the last spot safely on the deck to respawn onto
            if(nr.dist<HALFW-0.6){ c.lg.x=c.x; c.lg.z=c.z; c.lg.yaw=c.yaw; }
          } else {
            // aim a little way AHEAD of the nearest point on the track — this can never get
            // stuck the way a fixed capture-radius waypoint does, and ease off the gas through
            // tight bends so the turn radius actually fits the corner.
            const nr=near(c); const look=CL[(nr.idx+7)%M];
            const want=Math.atan2(look.x-c.x, look.z-c.z); const dy=angWrap(want-c.yaw);
            c.yaw+=Math.max(-TURN*dt, Math.min(TURN*dt, dy*2.5));
            const tf=1-Math.min(0.55,Math.abs(dy)*0.7);
            c.speed+=((c.cruise*tf)-c.speed)*Math.min(1,dt*2);
            c.steer=Math.max(-1,Math.min(1,dy*2));
          }
          c.x+=fx*c.speed*dt; c.z+=fz*c.speed*dt;
          // progress / laps
          const nr2=near(c); if(c.idx>M*0.7 && nr2.idx<M*0.3) c.laps++; c.idx=nr2.idx;
          // place mesh
          c.mesh.position.set(c.x,0,c.z); c.mesh.rotation.set(0,c.yaw,-(c.steer||0)*0.12);
          for(const wo of c.wheels){ wo.w.rotation.x-=c.speed*dt*1.3; if(wo.steer) wo.steer.rotation.y=(c.steer||0)*0.5; }
        }
        for(const fn of envTick) fn(dt);
        if(me.laps>=LAPS){ finish(); return; }
        // camera never moves — the whole loop is framed statically from directly above
        scoreEl.textContent='Rd '+Math.min(LAPS,me.laps+1)+'/'+LAPS+' · P'+rankOf(me)+(me.falls?' · ⤵'+me.falls:'');
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
