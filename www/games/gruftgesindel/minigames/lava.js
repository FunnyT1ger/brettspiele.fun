// Lava-Insel (3D, top-down shrinking-island battle-royale) — every player fights on a rock
// island ringed by lava. You SHOOT fireballs; a hit knocks a foe backwards, and a foe shoved
// off the rock plunges into the lava and is out. After a short grace the island keeps
// SHRINKING, herding everyone together. Last fighter on the rock wins.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).lava = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('flee');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="hpMe">Du 🔫</span><span id="hpAlive">4 auf der Insel</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl">
          <div class="rbtns"><button class="firebtn" id="fireBtn">SCHUSS 🔥</button></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), hpMe=$('#hpMe'), hpAlive=$('#hpAlive'), fireBtn=$('#fireBtn'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0 K.O.'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x200602); scene.fog=new T.Fog(0x200602, 18, 60);

      const RAD0=8, RMIN=2.6, GRACE=6, SHRINK_END=38, PLR=0.42;
      let islandR=RAD0;
      function radiusAt(tt){ if(tt<=GRACE) return RAD0; const k=Math.min(1,(tt-GRACE)/(SHRINK_END-GRACE)); return RAD0-(RAD0-RMIN)*k; }

      // ---- scenery: everything below is LOOK only — the playable rock is still the plain circle
      //      of radius islandR, nothing here collides. Fixed seed, so the island looks the same
      //      every round. ----
      let seed=20261002; function rnd(){ seed=(seed*16807)%2147483647; return (seed-1)/2147483646; }
      const texList=[];
      function canvasTex(size, draw){ const c=document.createElement('canvas'); c.width=c.height=size; draw(c.getContext('2d'), size);
        const tx=new T.CanvasTexture(c); texList.push(tx); return tx; }

      // lava sea: dark crust plates drifting on glowing magma, two layers sliding against each other
      const lavaTex=canvasTex(512,(g,S)=>{
        g.fillStyle='#f0641a'; g.fillRect(0,0,S,S);
        function blobs(n,r0,r1,inner,outer){ for(let i=0;i<n;i++){ const x=rnd()*S, y=rnd()*S, r=r0+rnd()*(r1-r0);
          for(let ox=-S;ox<=S;ox+=S) for(let oy=-S;oy<=S;oy+=S){ const X=x+ox, Y=y+oy;    // wrap, so the tile has no seams
            if(X<-r||Y<-r||X>S+r||Y>S+r) continue;
            const b=g.createRadialGradient(X,Y,0,X,Y,r); b.addColorStop(0,inner); b.addColorStop(0.72,inner); b.addColorStop(1,outer);
            g.fillStyle=b; g.fillRect(X-r,Y-r,r*2,r*2); } } }
        blobs(46,22,60,'rgba(255,214,110,.42)','rgba(255,214,110,0)');   // hot veins
        blobs(30,18,64,'rgba(70,14,4,.74)','rgba(140,30,6,0)');          // cooled crust
        blobs(40,5,13,'rgba(255,236,160,.5)','rgba(255,236,160,0)');     // sparks in the cracks
      });
      lavaTex.wrapS=lavaTex.wrapT=T.RepeatWrapping; lavaTex.repeat.set(10,10);
      const lavaMat=new T.MeshBasicMaterial({map:lavaTex});
      const lava=new T.Mesh(new T.PlaneGeometry(160,160), lavaMat); lava.rotation.x=-Math.PI/2; lava.position.y=-0.45; scene.add(lava);
      const lavaTex2=lavaTex.clone(); lavaTex2.needsUpdate=true; texList.push(lavaTex2); lavaTex2.repeat.set(6,6);
      const lavaMat2=new T.MeshBasicMaterial({map:lavaTex2, transparent:true, opacity:0.28, blending:T.AdditiveBlending, depthWrite:false});
      const lava2=new T.Mesh(new T.PlaneGeometry(160,160), lavaMat2); lava2.rotation.x=-Math.PI/2; lava2.position.y=-0.43; scene.add(lava2);

      // a cliff ring: top edge exact (that IS the rim), the rows below it broken up
      function cliffGeo(rTop,rBot,h,seg,rows,amp){ const g=new T.CylinderGeometry(rTop,rBot,h,seg,rows,true), pa=g.attributes.position, noise=[];
        for(let row=1;row<=rows;row++) for(let col=0;col<=seg;col++){ const i=row*(seg+1)+col, k=row*seg+(col%seg);
          if(noise[k]==null) noise[k]=1+(rnd()-0.5)*amp*(0.4+row/rows);
          pa.setX(i,pa.getX(i)*noise[k]); pa.setZ(i,pa.getZ(i)*noise[k]); }
        g.computeVertexNormals(); return g; }
      const cliffMat=new T.MeshStandardMaterial({color:0x3a2822, roughness:1, flatShading:true});
      const rockSide=new T.Mesh(cliffGeo(1,1.1,1.8,44,3,0.14), cliffMat); rockSide.position.y=-0.9; scene.add(rockSide);

      // the ground: mossy heart, a sand belt, cracked basalt towards the rim. The texture stays
      // put in WORLD space while the disc shrinks (repeat/offset in setIsland) — the island gets
      // eaten from the outside instead of squashing its pattern.
      const groundTex=canvasTex(1024,(g,S)=>{ const c=S/2;
        const gr=g.createRadialGradient(c,c,0,c,c,c);
        gr.addColorStop(0,'#55683a'); gr.addColorStop(0.30,'#5f6b3d'); gr.addColorStop(0.46,'#8d7a52'); gr.addColorStop(0.62,'#77603f');
        gr.addColorStop(0.80,'#4a3a30'); gr.addColorStop(1,'#2a1f1c');
        g.fillStyle=gr; g.fillRect(0,0,S,S);
        for(let i=0;i<280;i++){ const a=rnd()*6.283, rr=Math.sqrt(rnd())*c, x=c+Math.cos(a)*rr, y=c+Math.sin(a)*rr, k=rr/c, r0=14+rnd()*46;   // blotches break up the rings
          const col = k<0.42 ? (rnd()<0.6?'62,112,52':'40,78,40') : k<0.66 ? (rnd()<0.5?'176,154,104':'112,92,62') : (rnd()<0.5?'30,22,20':'84,66,56');
          const b=g.createRadialGradient(x,y,0,x,y,r0); b.addColorStop(0,'rgba('+col+',.4)'); b.addColorStop(1,'rgba('+col+',0)'); g.fillStyle=b; g.fillRect(x-r0,y-r0,r0*2,r0*2); }
        g.lineCap='round'; g.lineJoin='round';
        for(let i=0;i<90;i++){ const a=rnd()*6.283, rr=(0.22+0.78*Math.sqrt(rnd()))*c; let x=c+Math.cos(a)*rr, y=c+Math.sin(a)*rr, dir=rnd()*6.283;   // cracks
          g.beginPath(); g.moveTo(x,y); const n=4+Math.floor(rnd()*6);
          for(let j=0;j<n;j++){ dir+=(rnd()-0.5)*1.5; const L=10+rnd()*26; x+=Math.cos(dir)*L; y+=Math.sin(dir)*L; g.lineTo(x,y); }
          g.strokeStyle='rgba(18,10,8,.62)'; g.lineWidth=2+rnd()*3; g.stroke();
          if(rr/c>0.76){ g.strokeStyle='rgba(255,120,30,.6)'; g.lineWidth=1.3; g.stroke(); } }   // near the rim the cracks glow
        for(let i=0;i<460;i++){ const x=rnd()*S, y=rnd()*S, r=1.6+rnd()*4.4;                                     // pebbles
          g.fillStyle='rgba(20,12,10,.45)'; g.beginPath(); g.ellipse(x+1.2,y+1.6,r,r*0.75,0,0,6.283); g.fill();
          g.fillStyle=rnd()<0.5?'rgba(165,150,128,.7)':'rgba(120,104,90,.7)'; g.beginPath(); g.ellipse(x,y,r,r*0.75,rnd()*3,0,6.283); g.fill(); }
        g.lineWidth=1.6;
        for(let i=0;i<620;i++){ const a=rnd()*6.283, rr=Math.sqrt(rnd())*c*0.47, x=c+Math.cos(a)*rr, y=c+Math.sin(a)*rr;   // grass tufts
          g.strokeStyle=rnd()<0.5?'rgba(128,196,92,.55)':'rgba(70,130,62,.6)';
          for(let j=-1;j<=1;j++){ g.beginPath(); g.moveTo(x,y); g.lineTo(x+j*3+(rnd()-0.5)*2,y-5-rnd()*5); g.stroke(); } }
        for(let i=0;i<7000;i++){ g.fillStyle=rnd()<0.5?'rgba(255,240,210,.07)':'rgba(0,0,0,.11)'; g.fillRect(rnd()*S,rnd()*S,2,2); }   // grain
        g.strokeStyle='rgba(238,218,172,.24)'; g.lineWidth=5; g.setLineDash([26,14]); g.beginPath(); g.arc(c,c,c*0.2,0,6.283); g.stroke(); g.setLineDash([]);
      });
      try{ groundTex.anisotropy=Math.min(4, renderer.capabilities.getMaxAnisotropy()); }catch(e){}
      const rockTop=new T.Mesh(new T.CircleGeometry(1,56), new T.MeshStandardMaterial({color:0xffffff, map:groundTex, roughness:0.95}));
      rockTop.rotation.x=-Math.PI/2; rockTop.position.y=0.001; scene.add(rockTop);
      // scorched band just inside the rim: charred, then glowing where the lava eats the rock
      const scorchTex=canvasTex(256,(g,S)=>{ const c=S/2, b=g.createRadialGradient(c,c,c*0.80,c,c,c);
        b.addColorStop(0,'rgba(12,5,3,0)'); b.addColorStop(0.55,'rgba(12,5,3,.72)'); b.addColorStop(0.86,'rgba(150,40,6,.85)'); b.addColorStop(1,'rgba(255,150,40,.95)');
        g.fillStyle=b; g.fillRect(0,0,S,S); });
      const scorch=new T.Mesh(new T.RingGeometry(0.80,1,56,1), new T.MeshBasicMaterial({map:scorchTex, transparent:true, depthWrite:false}));
      scorch.rotation.x=-Math.PI/2; scorch.position.y=0.008; scene.add(scorch);
      const shore=new T.Mesh(new T.TorusGeometry(1,0.012,6,64), new T.MeshStandardMaterial({color:0xff9a3a, emissive:0xff6a10, emissiveIntensity:1.1}));
      shore.rotation.x=Math.PI/2; shore.position.y=0.02; scene.add(shore);
      function setIsland(r){ rockTop.scale.set(r,r,1); shore.scale.set(r,r,1); rockSide.scale.set(r,1,r); scorch.scale.set(r,r,1);   // shore: torus lies in local XY
        const k=r/RAD0; groundTex.repeat.set(k,k); groundTex.offset.set((1-k)/2,(1-k)/2); }
      setIsland(islandR);

      // ---- plants and stones. Several shapes are baked into ONE geometry each (a whole palm
      //      crown, a whole canopy), so a palm costs three draw calls instead of a dozen. ----
      function bake(parts){ const pos=[];
        for(const [g,m] of parts){ const n=g.index?g.toNonIndexed():g.clone(); n.applyMatrix4(m); const a=n.attributes.position.array;
          for(let i=0;i<a.length;i++) pos.push(a[i]); n.dispose(); g.dispose(); }
        const out=new T.BufferGeometry(); out.setAttribute('position', new T.Float32BufferAttribute(pos,3)); out.computeVertexNormals(); return out; }
      function M(px,py,pz,ry,rz,sx,sy,sz){ const o=new T.Object3D(); o.position.set(px,py,pz); o.rotation.set(0,ry||0,rz||0);
        o.scale.set(sx||1, sy||sx||1, sz||sx||1); o.updateMatrix(); return o.matrix.clone(); }
      // one frond: runs along +x, tapers to the tip, folded along the rib, drooping at the end
      function frond(len){ const g=new T.PlaneGeometry(len,0.5,7,2), pa=g.attributes.position;
        for(let i=0;i<pa.count;i++){ const u=Math.max(0,Math.min(1,(pa.getX(i)+len/2)/len)), w=pa.getY(i);
          const taper=Math.pow(1-u,0.6)*(0.3+0.7*Math.min(1,u*5));
          pa.setXYZ(i, u*len, 0.42*u-1.0*u*u-Math.abs(w)*0.55*taper, w*taper); }
        return g; }
      const crownGeo=(function(){ const parts=[];
        for(let i=0;i<7;i++) parts.push([frond(1.45), M(0,0,0, i/7*6.283+rnd()*0.3, 0.30+rnd()*0.2)]);          // upper fan
        for(let i=0;i<6;i++) parts.push([frond(1.25), M(0,-0.06,0, (i+0.5)/6*6.283+rnd()*0.3, -0.25-rnd()*0.2)]); // tired lower leaves
        return bake(parts); })();
      const nutGeo=bake([[new T.SphereGeometry(0.11,6,5),M(0.13,0,0.04)],[new T.SphereGeometry(0.11,6,5),M(-0.08,-0.03,0.12)],[new T.SphereGeometry(0.1,6,5),M(-0.05,0.01,-0.13)]]);
      const canopyGeo=bake([[new T.IcosahedronGeometry(0.62,0),M(0,1.55,0)],[new T.IcosahedronGeometry(0.62,0),M(0.44,1.22,0.2,1,0,0.75)],
        [new T.IcosahedronGeometry(0.62,0),M(-0.4,1.28,-0.24,2,0,0.8)],[new T.IcosahedronGeometry(0.62,0),M(0.04,1.16,-0.45,3,0,0.7)]]);
      const stoneGeo=new T.DodecahedronGeometry(0.36,0);
      const stemGeo=new T.CylinderGeometry(0.1,0.17,1.2,6);
      const snagGeo=bake([[new T.CylinderGeometry(0.05,0.13,1.7,5),M(0,0.85,0)],[new T.CylinderGeometry(0.025,0.05,0.8,4),M(0.22,1.25,0,0,-0.9)],
        [new T.CylinderGeometry(0.025,0.05,0.7,4),M(-0.2,1.0,0.05,0.6,0.8)],[new T.CylinderGeometry(0.02,0.04,0.5,4),M(0.05,1.75,-0.12,2,-0.5)]]);
      const trunkMat=new T.MeshStandardMaterial({color:0x76502f, roughness:1, flatShading:true});
      const frondMat=new T.MeshStandardMaterial({color:0x4a9a3e, roughness:0.85, side:T.DoubleSide, flatShading:true});
      const leafMat=new T.MeshStandardMaterial({color:0x2f6e36, roughness:0.9, flatShading:true});
      const nutMat=new T.MeshStandardMaterial({color:0x3a2616, roughness:0.8});
      const stoneMat=new T.MeshStandardMaterial({color:0x62524a, roughness:1, flatShading:true});
      const snagMat=new T.MeshStandardMaterial({color:0x1c1210, roughness:1, flatShading:true});
      const isleTopMat=new T.MeshStandardMaterial({color:0x56452f, roughness:1});

      // dir = the way it leans (radians, 0 = +x); on the island that is always outwards, away from the fight
      function palm(h, lean, dir){ const g=new T.Group();
        const curve=new T.CatmullRomCurve3([new T.Vector3(0,-0.25,0), new T.Vector3(lean*0.18,h*0.38,0), new T.Vector3(lean*0.6,h*0.75,0), new T.Vector3(lean,h,0)]);
        g.add(new T.Mesh(new T.TubeGeometry(curve,7,0.115,6,false), trunkMat));
        const crown=new T.Mesh(crownGeo, frondMat); crown.position.set(lean,h,0); crown.rotation.set(0,rnd()*6.283,-lean*0.2); g.add(crown);
        const nuts=new T.Mesh(nutGeo, nutMat); nuts.position.set(lean,h-0.14,0); g.add(nuts);
        g.rotation.y=-dir; return g; }
      function tree(s){ const g=new T.Group(); const st=new T.Mesh(stemGeo,trunkMat); st.position.y=0.55; g.add(st);
        g.add(new T.Mesh(canopyGeo,leafMat)); g.scale.setScalar(s); g.rotation.y=rnd()*6.283; return g; }
      function bush(s){ const m=new T.Mesh(canopyGeo,leafMat); m.scale.set(s,s*0.8,s); m.position.y=-0.86*s; m.rotation.y=rnd()*6.283; const g=new T.Group(); g.add(m); return g; }
      function fern(s){ const m=new T.Mesh(crownGeo,frondMat); m.scale.setScalar(s); m.position.y=0.42*s; m.rotation.y=rnd()*6.283; const g=new T.Group(); g.add(m); return g; }
      function stone(s){ const m=new T.Mesh(stoneGeo,stoneMat); m.scale.set(s*(0.8+rnd()*0.6), s*(0.5+rnd()*0.4), s*(0.8+rnd()*0.6));
        m.rotation.set(rnd()*3,rnd()*3,rnd()*3); m.position.y=0.08*s; const g=new T.Group(); g.add(m); return g; }
      function snag(s){ const m=new T.Mesh(snagGeo,snagMat); m.scale.setScalar(s); m.rotation.y=rnd()*6.283; m.rotation.z=(rnd()-0.5)*0.3; const g=new T.Group(); g.add(m); return g; }

      // Everything standing on the island goes down with it: once the rim reaches its foot it
      // tips outwards and sinks into the lava.
      const decor=[];
      function plant(obj, deg, r){ const a=deg*Math.PI/180, x=Math.cos(a)*r, z=Math.sin(a)*r; obj.position.x=x; obj.position.z=z; scene.add(obj);
        decor.push({obj, x, z, r, t:-1, axis:new T.Vector3(z,0,-x).normalize()}); }
      // Tall things stand on the FAR half and the flanks only (z<0 is up-screen): seen from this
      // camera a crown on the near rim would hang over the fighters behind it.
      [[188,7.3],[214,7.0],[243,7.35],[268,6.95],[296,7.3],[325,7.0],[352,7.3]].forEach(([deg,r])=>
        plant(palm(2.5+rnd()*0.8, 0.5+rnd()*0.5, deg*Math.PI/180), deg, r));
      [[229,6.5],[281,6.3],[311,6.6]].forEach(([deg,r])=>plant(tree(0.95+rnd()*0.25), deg, r));
      // a few further in, so the island is not bald after the first ten seconds of shrinking
      [[205,5.4],[258,4.9],[318,5.5],[277,3.4]].forEach(([deg,r])=>plant(palm(2.1+rnd()*0.6, 0.3+rnd()*0.4, deg*Math.PI/180), deg, r));
      for(let i=0;i<10;i++) plant(fern(0.34+rnd()*0.16), rnd()*360, 3.0+rnd()*4.5);      // low stuff may stand anywhere
      for(let i=0;i<7;i++)  plant(bush(0.42+rnd()*0.2), rnd()*360, 4.6+rnd()*2.9);
      for(let i=0;i<13;i++) plant(stone(0.6+rnd()*0.7), rnd()*360, 2.9+rnd()*4.8);

      // rocks and islets out in the lava (they stay), and a volcano on the horizon
      const isleCliff=cliffGeo(1,1.25,1.6,14,2,0.3), isleTop=new T.CircleGeometry(1,14);
      [[-7.5,-13.5,2.6],[6.8,-15,3.1],[-14.5,-4.5,2.4],[14.5,-6,2.6],[13,7.5,2.0],[-13,8.5,2.2],[0.5,-22,3.6],[-6,13.5,2.2],[7,14,2.4]].forEach(([x,z,r],i)=>{
        const g=new T.Group(); g.position.set(x,-0.1,z); g.rotation.y=rnd()*6.283;
        const side=new T.Mesh(isleCliff,cliffMat); side.scale.set(r,1,r); side.position.y=-0.8; g.add(side);
        const top=new T.Mesh(isleTop,isleTopMat); top.rotation.x=-Math.PI/2; top.scale.set(r,r,1); top.position.y=0.001; g.add(top);
        const tall=(i%3===2)?snag(1.2+rnd()*0.5):palm(2.3+rnd()*0.9, 0.4+rnd()*0.6, rnd()*6.283); tall.position.x=(rnd()-0.5)*r*0.6; tall.position.z=(rnd()-0.5)*r*0.6; g.add(tall);
        const f=fern(0.4+rnd()*0.15); f.position.set(r*0.5,0,-r*0.3); g.add(f);
        const st=stone(0.9+rnd()*0.8); st.position.set(-r*0.5,0,r*0.35); g.add(st);
        scene.add(g); });
      for(let i=0;i<16;i++){ const a=rnd()*6.283, d=10.5+rnd()*16; const st=stone(1.4+rnd()*2.4);    // loose crags
        st.position.set(Math.cos(a)*d,-0.45,Math.sin(a)*d); scene.add(st); }
      const volcano=new T.Group(); volcano.position.set(0,-0.5,-36);
      volcano.add((function(){ const m=new T.Mesh(cliffGeo(2.4,12,11,14,4,0.12), new T.MeshStandardMaterial({color:0x2a1814, roughness:1, flatShading:true})); m.position.y=5.5; return m; })());
      const glowMat=new T.MeshBasicMaterial({color:0xffa030});
      const crater=new T.Mesh(new T.CircleGeometry(2.3,14), glowMat); crater.rotation.x=-Math.PI/2; crater.position.y=10.9; volcano.add(crater);
      const tongueGeo=new T.PlaneGeometry(1,14,1,10);   // a lava run that wanders and widens on its way down
      (function(){ const pa=tongueGeo.attributes.position; for(let i=0;i<pa.count;i++){ const v=(pa.getY(i)+7)/14, w=0.35+(1-v)*1.1;
        pa.setX(i, pa.getX(i)*w+Math.sin(v*9)*0.7*(1-v)); } })();
      const tongue=new T.Mesh(tongueGeo, glowMat); tongue.rotation.x=-0.717; tongue.position.set(0.6,5.9,7.7); volcano.add(tongue);
      scene.add(volcano);

      // embers drifting up off the lava
      const EMB=70, embPos=new Float32Array(EMB*3), embV=new Float32Array(EMB);
      function embReset(i,y){ const a=Math.random()*6.283, d=9+Math.random()*16; embPos[i*3]=Math.cos(a)*d; embPos[i*3+1]=y; embPos[i*3+2]=Math.sin(a)*d; embV[i]=0.8+Math.random()*1.6; }
      for(let i=0;i<EMB;i++) embReset(i, Math.random()*7);
      const embGeo=new T.BufferGeometry(); embGeo.setAttribute('position', new T.BufferAttribute(embPos,3));
      const embers=new T.Points(embGeo, new T.PointsMaterial({color:0xffb040, size:0.2, transparent:true, opacity:0.85, depthWrite:false, blending:T.AdditiveBlending}));
      scene.add(embers);

      scene.traverse(n=>{ if(n.isAmbientLight){ n.color.setHex(0xc8b89a); n.intensity=0.7; } });   // shared ambient is purple — it turned sand and rock pink
      const rim=new T.PointLight(0xff8a4a, 1.0, 90); rim.position.set(0,16,0); scene.add(rim);
      const lavaLight=new T.PointLight(0xff5a10, 0.9, 40); lavaLight.position.set(0,-1,0); scene.add(lavaLight);

      function figFor(spec, fallbackColor){ let f=null; try{ if(makeFigure) f=makeFigure(spec); }catch(e){ f=null; }
        if(!f){ f=new T.Group(); f.add(new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:fallbackColor}))); } return f; }
      const gunMat=new T.MeshStandardMaterial({color:0x141014, roughness:0.5, metalness:0.4});
      function makeGun(){ const g=new T.Mesh(new T.BoxGeometry(0.12,0.12,0.6), gunMat); g.position.set(0.2,0.9,0.28); return g; }

      let list=(roster && roster()) || []; if(!list.length) list=[p]; list=list.slice(0,6);
      if(list.length<2) list=list.concat([{hex:0x9a2230, accent:0xff6a6a, key:'__foe__', id:-1, name:'Schemen'}]);
      const fighters=list.map((pl,i)=>{ const ang=i/list.length*Math.PI*2, r=RAD0-2.4, fx0=Math.cos(ang)*r, fz0=Math.sin(ang)*r;
        const shotCol=(pl.accent!=null?pl.accent:0xffb020);
        const grp=new T.Group(); grp.add(figFor(pl,(pl.hex!=null?pl.hex:0xcccccc))); grp.add(makeGun());
        grp.position.set(fx0,0,fz0); scene.add(grp);
        return { pl, grp, shotCol, x:fx0, z:fz0, y:0, vx:0, vz:0, vy:0, fx:-Math.cos(ang), fz:-Math.sin(ang),
                 alive:true, out:false, grounded:true, kills:0, cd:0, hitT:0, spin:0, lastHitBy:null, lastHitT:0 }; });
      let meF=fighters.find(f=>f.pl.id===p.id) || fighters[0]; meF.isHuman=true;
      const meLight=new T.PointLight(0x88ffcc,0.6,6); scene.add(meLight);

      const shots=[];   // {mesh,x,z,vx,vz,life,owner}
      const fx=[];      // transient effects
      function addFx(x,y,z,base,grow,life,color){ const m=new T.Mesh(new T.SphereGeometry(0.5,10,10),
        new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:1.7, transparent:true, opacity:0.95}));
        m.position.set(x,y,z); m.scale.setScalar(base); scene.add(m); fx.push({mesh:m, life, maxlife:life, base, grow}); }

      let done=false, raf=0, last=performance.now(), t=0, hurtFlash=0, hitFlash=0, lavaPulse=0;
      let pOut=false, banner=null;   // knocked out but still watching the island run out
      const SPEED=5.6, CAP=45, SHOOT_CD=0.5, PROJ_SPEED=14, PROJ_LIFE=1.5, PROJ_R=0.32, KNOCK=9.0, FRICT=4.4, GRAV=15, FALLOUT=-6;

      function aliveCount(){ let n=0; for(const f of fighters) if(f.alive && !f.out) n++; return n; }
      function stageCount(){ let n=0; for(const f of fighters) if(f.alive) n++; return n; }

      function shoot(a){ if(a.cd>0 || a.hitT>0.1 || a.out || !a.alive) return; a.cd=SHOOT_CD; sfx.hop();
        const m=new T.Mesh(new T.SphereGeometry(PROJ_R,10,10), new T.MeshStandardMaterial({color:0xffd24a, emissive:a.shotCol, emissiveIntensity:1.9}));
        const sx=a.x+a.fx*0.7, sz=a.z+a.fz*0.7; m.position.set(sx,0.9,sz); scene.add(m);
        shots.push({mesh:m, x:sx, z:sz, vx:a.fx*PROJ_SPEED, vz:a.fz*PROJ_SPEED, life:PROJ_LIFE, owner:a}); }
      function fireMe(){ if(!done && meF.alive && !meF.out) shoot(meF); }

      function knockOut(f){ f.alive=false; f.grp.visible=false; addFx(f.x,-0.3,f.z,0.7,5,0.6,0xff7a20);
        if(f.lastHitBy && f.lastHitBy!==f && f.lastHitBy.alive && (t-f.lastHitT)<3.5){ f.lastHitBy.kills++;
          if(f.lastHitBy===meF){ sfx.crystal(); hitFlash=0.3; } }
        if(f!==meF) noteDown(); }

      // Fixed isometric camera — angled from above, framed to the FULL island so you watch it
      // shrink. Derived once from the viewport aspect (portrait + landscape), then locked.
      (function fitCam(){ const ty=0.4, R=RAD0+1.1, aspect=W/H, vfov=camera.fov*Math.PI/180, elev=56*Math.PI/180;
        const dist=(R*1.12)/(Math.tan(vfov/2)*Math.min(aspect,1));
        camera.position.set(0, ty+dist*Math.sin(elev), dist*Math.cos(elev)); camera.lookAt(0,ty,0);
        // fog measured from the camera: in portrait it stands ~40 away, a fixed 18..60 fog washed
        // the whole island out. Now the island is clear and only the horizon sinks into the haze.
        scene.fog.near=dist*0.9; scene.fog.far=dist*2.3; })();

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

      function updHUD(){ hpMe.textContent = (meF.alive&&!meF.out)?'Du 🔫':'Du 💀';
        hpAlive.textContent=aliveCount()+' auf der Insel';
        const cool=meF.cd>0; fireBtn.textContent=cool?'…':'SCHUSS 🔥'; fireBtn.style.opacity=cool?'0.55':'1'; }
      updHUD();

      // ---- knocked out, but the fight goes on ----
      // Your K.O. count is banked the moment you go down; staying to watch never changes it.
      function foes(){ return fighters.filter(f=>f!==meF); }
      function stillIn(f){ return f.alive && !f.out; }
      function liveList(){ return foes().map(f=>({name:(f.pl.cpu?'🤖 ':'')+(f.pl.name||'Schemen'), color:f.pl.color, out:!stillIn(f)})); }
      function foesLeft(){ let n=0; for(const f of foes()) if(stillIn(f)) n++; return n; }
      function defeatMe(){ if(pOut) return; pOut=true;
        if(!foesLeft()){ endMatch(); return; }
        if(cc.defeat) banner=cc.defeat({ sub:'Noch auf der Insel: '+foesLeft(), live:liveList(), skipAfter:1800, onSkip:endMatch });
      }
      function noteDown(){ if(!pOut||!banner) return;
        banner.setLive(liveList()); banner.setSub(foesLeft()>1?('Noch auf der Insel: '+foesLeft()):'Der Letzte steht'); }

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null;
        texList.forEach(x=>{ try{ x.dispose(); }catch(_){} }); dispose(); }
      function endMatch(){ if(done) return; const inR=aliveCount(); const alive=meF.alive && !meF.out;
        const won=alive && inR===1; const left=Math.max(0,CAP-t);
        const score=meF.kills*18 + (alive?35:0) + (won?45+Math.floor(left):0);
        const r={score, scoreText: won?'👑 Sieger!':(alive?(meF.kills+' K.O. · überlebt'):(meF.kills+' K.O.'))};
        done=true; cancelAnimationFrame(raf);
        if(alive){ cleanup(); sfx.win(); resolve(r); return; }
        if(banner){ cleanup(); resolve(r); return; }
        sfx.bad(); cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:meF.kills+' K.O. geschlagen'}); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(!(dt>0))dt=0; else if(dt>0.05)dt=0.05; last=now; t+=dt; lavaPulse+=dt;
        if(hurtFlash>0)hurtFlash-=dt; if(hitFlash>0)hitFlash-=dt;
        if(t>=CAP){ endMatch(); return; }
        islandR=radiusAt(t); setIsland(islandR);
        lavaMat.color.setScalar(0.9+Math.sin(lavaPulse*2.4)*0.1);
        lavaTex.offset.set(lavaPulse*0.012, lavaPulse*0.007); lavaTex2.offset.set(-lavaPulse*0.02, lavaPulse*0.016);
        // whatever the rim has reached tips outwards and sinks
        for(const d of decor){ if(d.t<0){ if(islandR<d.r+0.3){ d.t=0; addFx(d.x,0.2,d.z,0.4,3,0.5,0xff8a20); } continue; }
          if(!d.obj.visible) continue; d.t+=dt;
          d.obj.rotateOnWorldAxis(d.axis, dt*0.55); d.obj.position.y-=dt*(0.5+d.t*1.8);
          d.obj.position.x+=d.axis.z*-1*dt*0.5; d.obj.position.z+=d.axis.x*dt*0.5;
          if(d.obj.position.y<-4.5) d.obj.visible=false; }
        for(let i=0;i<EMB;i++){ embPos[i*3+1]+=embV[i]*dt; embPos[i*3]+=Math.sin(lavaPulse*1.3+i)*dt*0.3; if(embPos[i*3+1]>7.5) embReset(i,-0.4); }
        embGeo.attributes.position.needsUpdate=true;

        for(const f of fighters){ if(f.cd>0)f.cd-=dt; if(f.hitT>0)f.hitT-=dt; }

        // human — absolute movement relative to the fixed camera (up = into the screen)
        if(meF.alive && !meF.out){ const L=holdL||padL,R=holdR||padR,F=holdF||padF,B=holdB||padB,FIRE=fireHeld||padFire;
          let dx=(R?1:0)-(L?1:0), dz=(B?1:0)-(F?1:0);
          if(dx||dz){ const n=Math.hypot(dx,dz); dx/=n; dz/=n; if(meF.hitT<=0){ meF.fx=dx; meF.fz=dz; } }
          if(meF.hitT<=0){ meF.x+=dx*SPEED*dt; meF.z+=dz*SPEED*dt; }
          if(FIRE && !firePrev) fireMe(); firePrev=FIRE;
          meLight.position.set(meF.x,1.2,meF.z); }
        padF=padB=padL=padR=padFire=false;

        // AI shooters
        for(const f of fighters){ if(!f.alive||f===meF||f.out) continue;
          let tgt=null,td=1e18; for(const g of fighters){ if(g===f||!g.alive||g.out) continue; const dd=(g.x-f.x)**2+(g.z-f.z)**2; if(dd<td){td=dd;tgt=g;} }
          if(tgt && f.hitT<=0){ const dx=tgt.x-f.x, dz=tgt.z-f.z, d=Math.hypot(dx,dz)||0.001; let ax=dx/d, az=dz/d;
            f.fx=ax; f.fz=az;
            // keep off the lava: pull toward the centre near the shrinking rim
            const dc=Math.hypot(f.x,f.z); let ux=ax, uz=az; const desired = d>5?1:(d<3?-0.4:0.25);
            ux*=desired; uz*=desired;
            if(dc>islandR-1.2){ ux-=f.x/dc*1.2; uz-=f.z/dc*1.2; }
            const strafe=Math.sin(t*1.6+(f.pl.id||0)*1.7)*0.5; ux+=-az*strafe; uz+=ax*strafe;
            const n=Math.hypot(ux,uz)||1; f.x+=(ux/n)*SPEED*0.82*dt; f.z+=(uz/n)*SPEED*0.82*dt;
            if(d<10 && Math.random()<dt*1.6) shoot(f); } }

        // integrate knockback + friction; edge/lava + gravity for the fallen
        for(const f of fighters){ if(!f.alive) continue;
          f.x+=f.vx*dt; f.z+=f.vz*dt; const fr=Math.max(0,1-FRICT*dt); f.vx*=fr; f.vz*=fr;
          if(!f.out){ const dc=Math.hypot(f.x,f.z);
            if(dc>islandR-PLR*0.3){ f.out=true; f.grounded=false; f.spin=(Math.random()*2-1)*5; if(f===meF) sfx.bad(); }
            else f.y+=(0-f.y)*Math.min(1,dt*12); }
          if(f.out){ f.vy-=GRAV*dt; f.y+=f.vy*dt; f.grp.rotation.z+=f.spin*dt;
            if(f.y<=-0.4 && f.y>-0.5) addFx(f.x,-0.35,f.z,0.5,3,0.4,0xff8a20);   // lava splash
            if(f.y<FALLOUT){ knockOut(f); continue; } }
          f.grp.position.set(f.x,f.y,f.z); if(!f.out) f.grp.rotation.y=Math.atan2(f.fx,f.fz);
          const s=f.hitT>0?1+f.hitT*0.6:1; if(!f.out) f.grp.scale.setScalar(s); }

        // projectiles
        for(let i=shots.length-1;i>=0;i--){ const s=shots[i]; s.x+=s.vx*dt; s.z+=s.vz*dt; s.life-=dt;
          s.mesh.position.set(s.x,0.9,s.z);
          let gone=s.life<=0;
          if(!gone){ for(const g of fighters){ if(!g.alive||g.out||g===s.owner) continue;
            if(Math.hypot(g.x-s.x,g.z-s.z) < PROJ_R+PLR){ const iv=Math.hypot(s.vx,s.vz)||1;
              g.vx+=(s.vx/iv)*KNOCK; g.vz+=(s.vz/iv)*KNOCK; g.hitT=0.3; g.lastHitBy=s.owner; g.lastHitT=t;
              addFx(g.x,1.0,g.z,0.35,3,0.3,s.owner.shotCol);
              if(g===meF){ hurtFlash=0.35; sfx.bad(); } else if(s.owner===meF){ hitFlash=0.25; sfx.coin(); }
              gone=true; break; } } }
          if(gone){ scene.remove(s.mesh); if(s.mesh.material) s.mesh.material.dispose(); if(s.mesh.geometry) s.mesh.geometry.dispose(); shots.splice(i,1); } }

        // fx
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.maxlife; e.mesh.scale.setScalar(e.base*(1+pr*e.grow));
          if(e.mesh.material) e.mesh.material.opacity=Math.max(0,e.life/e.maxlife); if(e.life<=0){ scene.remove(e.mesh); fx.splice(i,1); } }
        updHUD();

        if(aliveCount()<=1 && stageCount()<=1){ endMatch(); return; }
        if(aliveCount()<=1){ let settling=false; for(const f of fighters) if(f.out && f.alive) settling=true; if(!settling){ endMatch(); return; } }
        if(!meF.alive && !pOut) defeatMe();   // you're out — the island fight runs on, you watch

        if(rim.color && rim.color.setHex) rim.color.setHex(hurtFlash>0?0xff3030:(hitFlash>0?0x40ff70:0xff8a4a));
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
