// Höllenflug (3D) — a coin dash over the night graveyard! Fly your monster and grab the gold coins
// tucked in the gaps: dip low between the big gravestones, thread the tight cemetery gates and swing
// past the churches. Crashing ends your run — most coins collected wins. It starts slow and creeps
// ever faster; the whole pack (other players & bots) flies alongside, grabbing coins too. Real THREE.js.
(function(){
  // ---- the cemetery gate is a real model (../../modelle/friedhofstor.glb): a wide stone gate with
  // FOUR doorways — left arch · the two wings of the big centre gate · right arch. The frame is
  // one static mesh, each leaf its own mesh already sitting on its hinge (node translation), so
  // swinging a door is just a rotation.y on its pivot. Loaded once and shared by every gate on
  // screen (geometry is cloned by reference, never disposed per obstacle).
  let GATE=null, gateReq=null;
  function loadGate(THREE){
    if(GATE) return Promise.resolve(GATE);
    if(gateReq) return gateReq;
    if(!THREE || typeof THREE.GLTFLoader!=='function') return Promise.resolve(null);
    gateReq=new Promise(res=>{
      let done=false; const ok=v=>{ if(!done){ done=true; res(v); } };
      try{
        new THREE.GLTFLoader().load('../../modelle/friedhofstor.glb', g=>{
          const parts={};
          g.scene.traverse(n=>{ if(n.isMesh && n.geometry){
            n.geometry.computeVertexNormals();          // normals are not shipped — saves ~40% of the file
            parts[n.name]={geo:n.geometry, hinge:n.position.clone()}; } });
          GATE = parts.frame ? parts : null; ok(GATE);
        }, undefined, ()=>ok(null));
      }catch(e){ ok(null); }
      setTimeout(()=>ok(null), 12000);                   // never let a stalled request hold up a gate
    });
    return gateReq;
  }
  // model-space geometry of the four doorways (x range · clear height · leaf · swing sign so the
  // door always opens AWAY from the flyer). Measured off the mesh, see CLAUDE.md.
  const GATE_PASS=[
    {x0:-0.749, x1:-0.519, top:0.520, leaf:'leafL',  dir: 1},
    {x0:-0.355, x1: 0.000, top:0.490, leaf:'leafCL', dir: 1},
    {x0: 0.000, x1: 0.345, top:0.490, leaf:'leafCR', dir:-1},
    {x0: 0.512, x1: 0.768, top:0.520, leaf:'leafR',  dir:-1}
  ];
  const GATE_MW=1.904, GATE_MH=1.030;   // model width/height
  const GATE_SWING=1.85;                // rad a leaf swings when it opens (~106°)

  (window.GruftMinigames = window.GruftMinigames || {}).fly = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, REDUCE, makeFigure, makeJoystick } = cc;
    const THREE = window.THREE;
    return new Promise(resolve=>{
      setMiniTheme('fly');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">0 🪙</div>
        <canvas id="mcv" class="minicv"></canvas></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore');
      const dpr=Math.min(2,window.devicePixelRatio||1);
      // Render at full window resolution — the .minicv CSS stretches the canvas to fullscreen,
      // so a small buffer would look upscaled / pixelated.
      const W=Math.max(1,Math.round(innerWidth)), H=Math.max(1,Math.round(innerHeight));
      cv.style.width=W+'px'; cv.style.height=H+'px';

      if(!THREE || !THREE.WebGLRenderer){
        scoreEl.textContent='3D nicht verfügbar';
        setTimeout(()=>resolve({score:0, scoreText:'0'}), 600); return;
      }

      const renderer=new THREE.WebGLRenderer({canvas:cv, antialias:true, alpha:false});
      renderer.setPixelRatio(dpr); renderer.setSize(W,H,false);
      const scene=new THREE.Scene();
      scene.background=new THREE.Color(0x0c0a1a);
      scene.fog=new THREE.Fog(0x0c0a1a, 14, 44);
      const camera=new THREE.PerspectiveCamera(62, W/H, 0.1, 160);

      scene.add(new THREE.AmbientLight(0x8a7bc6, 0.7));
      const key=new THREE.DirectionalLight(0xbfc4ff, 0.55); key.position.set(-3,7,2); scene.add(key);
      const glow=new THREE.PointLight(0xb48aff, 1.3, 14); scene.add(glow);

      const XW=4.6, SKY=7.2, LO=0.7, HI=6.2;   // half-width · sky height · player altitude range
      const FLYZ=-3.8;   // the flyer sits this far ahead of the camera (further away = smaller)
      // graveyard ground
      const ground=new THREE.Mesh(new THREE.PlaneGeometry(2*XW+6, 240), new THREE.MeshStandardMaterial({color:0x141a12, roughness:1}));
      ground.rotation.x=-Math.PI/2; ground.position.set(0,0,-80); scene.add(ground);
      // a low path down the middle
      const path=new THREE.Mesh(new THREE.PlaneGeometry(3.2, 240), new THREE.MeshStandardMaterial({color:0x1c2016, roughness:1}));
      path.rotation.x=-Math.PI/2; path.position.set(0,0.01,-80); scene.add(path);
      // the moon: the way out, brighter the further you fly
      const moonMat=new THREE.MeshStandardMaterial({color:0xf0f4d0, emissive:0xdfe6b0, emissiveIntensity:1.2});
      const moon=new THREE.Mesh(new THREE.SphereGeometry(3.2,20,16), moonMat); moon.position.set(6,11,-55); scene.add(moon);
      const moonLight=new THREE.PointLight(0xdfe6c0, 0.5, 120); moonLight.position.set(6,11,-50); scene.add(moonLight);

      // ---- materials ----
      const stoneMat=new THREE.MeshStandardMaterial({color:0x8790a0, roughness:0.95, flatShading:true});
      const darkStone=new THREE.MeshStandardMaterial({color:0x5a6270, roughness:0.95, flatShading:true});
      const wallMat=new THREE.MeshStandardMaterial({color:0x2a2436, roughness:1, flatShading:true});
      const roofMat=new THREE.MeshStandardMaterial({color:0x3a1a24, roughness:1, flatShading:true});
      const winMat=new THREE.MeshStandardMaterial({color:0xffd27a, emissive:0xffb24a, emissiveIntensity:1.2, roughness:0.5});
      const ironMat=new THREE.MeshStandardMaterial({color:0x20242e, roughness:0.7, metalness:0.3, flatShading:true});
      const fenceFillMat=new THREE.MeshStandardMaterial({color:0x14121e, roughness:1, transparent:true, opacity:0.5, side:THREE.DoubleSide});

      function box(w,h,d,mat,x,y,z){ const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); m.position.set(x,y,z); return m; }
      // many little boxes baked into ONE mesh — the gate's bar fence is ~50 bars/rails, and a mesh
      // each would be ~50 draw calls per gate with several gates on screen at once.
      const BOXF=[[[0,0,1],[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]], [[0,0,-1],[[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]]],
                  [[1,0,0],[[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1]]], [[-1,0,0],[[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1]]],
                  [[0,1,0],[[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]]], [[0,-1,0],[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]]]];
      function mergedBoxes(list, mat){
        const pos=new Float32Array(list.length*108), nor=new Float32Array(list.length*108); let o=0;
        for(const b of list){ const hx=b.w/2, hy=b.h/2, hz=b.d/2;
          for(let fi=0;fi<6;fi++){ const nv=BOXF[fi][0], cs=BOXF[fi][1]; const q=[cs[0],cs[1],cs[2],cs[0],cs[2],cs[3]];
            for(const c of q){ pos[o]=b.x+c[0]*hx; pos[o+1]=b.y+c[1]*hy; pos[o+2]=b.z+c[2]*hz;
              nor[o]=nv[0]; nor[o+1]=nv[1]; nor[o+2]=nv[2]; o+=3; } } }
        const g=new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos,3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor,3));
        return new THREE.Mesh(g, mat); }
      function cross(mat,s,x,y,z){ const g=new THREE.Group(); g.add(box(s*0.24,s,s*0.24,mat,0,0,0)); g.add(box(s*0.7,s*0.22,s*0.24,mat,0,s*0.24,0)); g.position.set(x,y,z); return g; }

      // ---- collectible coins: shared geo/mat, spun for shimmer. Each rides the scroll like an obstacle.
      // The face is a minted Gruftgesindel skull — a canvas texture used as BOTH the colour map and the
      // emissive map, so the engraving still reads (gold glows, the skull stays dark) in the night scene.
      const coinGeo=new THREE.CylinderGeometry(0.3,0.3,0.055,18);
      function coinFaceTexture(){
        const c=document.createElement('canvas'); c.width=c.height=128; const g=c.getContext('2d');
        const gold='#ffce3e', goldHi='#ffef9c', goldLo='#c9820f', engrave='#7a4a08';
        const grd=g.createRadialGradient(56,50,8,64,64,66); grd.addColorStop(0,goldHi); grd.addColorStop(0.55,gold); grd.addColorStop(1,goldLo);
        g.fillStyle=grd; g.beginPath(); g.arc(64,64,63,0,7); g.fill();
        g.lineWidth=7; g.strokeStyle='rgba(122,74,8,.75)'; g.beginPath(); g.arc(64,64,57,0,7); g.stroke();   // raised rim
        g.lineWidth=2; g.strokeStyle='rgba(255,239,156,.5)'; g.beginPath(); g.arc(64,64,52,0,7); g.stroke();  // inner highlight ring
        // engraved skull (drawn dark, with a faint gold highlight below for a struck/embossed look)
        function skull(cx,cy,s,col){ g.fillStyle=col;
          g.beginPath();                                   // cranium + cheeks + jaw
          g.moveTo(cx-0.50*s, cy-0.06*s);
          g.bezierCurveTo(cx-0.56*s,cy-0.66*s, cx+0.56*s,cy-0.66*s, cx+0.50*s,cy-0.06*s);
          g.lineTo(cx+0.40*s, cy+0.14*s); g.lineTo(cx+0.27*s, cy+0.19*s); g.lineTo(cx+0.22*s, cy+0.44*s);
          g.lineTo(cx-0.22*s, cy+0.44*s); g.lineTo(cx-0.27*s, cy+0.19*s); g.lineTo(cx-0.40*s, cy+0.14*s);
          g.closePath(); g.fill();
          g.fillStyle=goldLo;                              // punch the sockets/nose back to gold
          g.beginPath(); g.ellipse(cx-0.20*s,cy-0.10*s,0.14*s,0.16*s, 0.35,0,7); g.fill();
          g.beginPath(); g.ellipse(cx+0.20*s,cy-0.10*s,0.14*s,0.16*s,-0.35,0,7); g.fill();
          g.beginPath(); g.moveTo(cx,cy-0.01*s); g.lineTo(cx-0.07*s,cy+0.13*s); g.lineTo(cx+0.07*s,cy+0.13*s); g.closePath(); g.fill();
          g.lineWidth=2.5; g.strokeStyle=goldLo;           // teeth
          for(let k=-2;k<=2;k++){ const tx=cx+k*0.09*s; g.beginPath(); g.moveTo(tx,cy+0.22*s); g.lineTo(tx,cy+0.44*s); g.stroke(); }
          g.beginPath(); g.moveTo(cx-0.20*s,cy+0.28*s); g.lineTo(cx+0.20*s,cy+0.28*s); g.stroke(); }
        skull(64,60,58,'rgba(255,240,170,.35)');           // highlight, nudged down
        skull(64,58,58,engrave);                            // dark engrave on top
        const tx=new THREE.CanvasTexture(c); tx.anisotropy=4; return tx; }
      const coinTex=coinFaceTexture();
      const coinMat=new THREE.MeshStandardMaterial({color:0xffffff, map:coinTex, emissive:0xffffff, emissiveMap:coinTex, emissiveIntensity:0.6, metalness:0.6, roughness:0.35});
      // ---- pickup volume. Deliberately MUCH larger than the 0.6-wide coin mesh: you are steering a
      // flyer through a scrolling 3D scene, so "I clearly went through that gap" has to count. The
      // test is a BOX, not the old inscribed ellipse — the ellipse quietly shrank the tolerance as
      // soon as you were off-centre in both axes at once, which is exactly the normal case.
      //   rx  stays under the 1.31 lane spacing of a gravestone row, so a coin can never be vacuumed
      //       out of a lane you did not fly through (and the two open gaps of a row are ≥2.6 apart).
      //   ru  (above the coin) is the one value NOT made lavish, and the gravestone rows tighten it
      //       further (see addObstacle): if it matched rd you could farm those coins while cruising
      //       over the stones, and dipping down among them is the whole point of that obstacle.
      //   rd  (below) is the roomiest — diving a shade too deep is the common honest miss.
      const CRX=1.12, CRU=1.0, CRD=1.2, CZA=0.95, CZB=1.05;
      const coins=[];   // {grp, cx, cy, rx, ru, rd, takP, takG}
      function addCoin(cx,cy,z,o){ cy=Math.max(LO+0.2,Math.min(HI-0.2,cy)); const m=new THREE.Mesh(coinGeo,coinMat); m.rotation.x=Math.PI/2;
        const grp=new THREE.Group(); grp.add(m); grp.position.set(cx,cy,z); scene.add(grp);
        const c={grp, cx, cy, rx:(o&&o.rx)||CRX, ru:(o&&o.ru)||CRU, rd:(o&&o.rd)||CRD, takP:false, takG:{}};
        coins.push(c); return c; }
      // true while a flier at (ax,ay) is inside coin c's pickup box (z is checked by the caller's sweep)
      function onCoin(c, ax, ay){ const dy=ay-c.cy;
        return Math.abs(ax-c.cx)<c.rx && dy<c.ru && dy>-c.rd; }

      // ---- pickup burst: when YOU grab a coin, it pops (scale-up, spin, fade) with a flash ring,
      //      so grabbing a coin looks clearly different from one merely scrolling past. Its own
      //      cloned material/geometry so it fades independently of the shared coin assets.
      const ringGeo=new THREE.RingGeometry(0.32,0.5,20);
      const fx=[];
      function popCoin(cx,cy,z){
        const m=new THREE.Mesh(coinGeo, coinMat.clone()); m.rotation.x=Math.PI/2; m.material.transparent=true;
        const grp=new THREE.Group(); grp.add(m); grp.position.set(cx,cy,z); scene.add(grp);
        const ringMat=new THREE.MeshBasicMaterial({color:0xffe27a, transparent:true, opacity:0.9, side:THREE.DoubleSide});
        const ring=new THREE.Mesh(ringGeo, ringMat); ring.position.set(cx,cy,z+0.05); scene.add(ring);
        fx.push({grp, mat:m.material, ring, ringMat, life:0, dur:0.45}); }

      // ---- the real cemetery gate (../../modelle/friedhofstor.glb) ----------------------------------
      // Scaled so the stone spans the whole lane. Its four doorways take turns: exactly one stands
      // open, and the open one marches along the gate while you close in — so threading it is a
      // question of timing, not just steering. The coin drifts into whichever door is open, which
      // is both the tell for the player and what the bots steer at.
      loadGate(THREE);                                  // kick the download off right away
      // The two SIDE arches are much narrower than the two centre wings in the model (0.23/0.26 vs
      // 0.35 model units). Scaled to exactly fill the lane that left the arches ~1.11 world units
      // wide — barely 0.79 of play once the flyer's 0.56 diameter is subtracted, i.e. effectively
      // unflyable at speed. Two changes fix that without redrawing the model:
      //   1. GOV — the whole gate is scaled 12% past the lane width. The stone simply overhangs the
      //      playable edges (there is nothing to see out there), every doorway grows by 12%, and the
      //      doorway lintels rise with it, so the vertical squeeze eases too. Uniform, so no stretch.
      //      The outermost doorway edge lands at 4.16 < the player's ±4.3 limit — still reachable.
      //   2. per-doorway collision padding instead of one flat PADX: each doorway is padded up to a
      //      common effective width, so an arch plays like a centre wing instead of a needle. Capped,
      //      so the flyer can only ever graze a pillar edge, never sail visibly through stone.
      const GOV=1.12;                                   // gate oversize past the lane (see above)
      const GSC=(2*XW)/GATE_MW*GOV, GZS=0.5;            // ...flatten the depth to keep the obstacle a thin plane
      const PASS_W=1.9, PASS_PAD=[0.14, 0.30];          // target clear width · [min,max] padding
      const PW=GATE_PASS.map(q=>{ const x0=q.x0*GSC, x1=q.x1*GSC;
        return {x0, x1, top:q.top*GSC, cx:(x0+x1)/2,
                pad:Math.min(PASS_PAD[1], Math.max(PASS_PAD[0], (PASS_W-(x1-x0))/2))}; });
      const gateMat=new THREE.MeshStandardMaterial({vertexColors:true, color:0xccd6f5, roughness:0.92, metalness:0.05});   // tint cools the model's warm sandstone down to graveyard grey
      const lampMat=new THREE.MeshStandardMaterial({color:0xffd694, emissive:0xffb347, emissiveIntensity:1.7, roughness:0.4});
      const lampGeo=new THREE.SphereGeometry(0.13,8,6);

      function buildModelGate(group, solids, z){
        const frame=new THREE.Mesh(GATE.frame.geo, gateMat);
        frame.scale.set(GSC,GSC,GSC*GZS); frame.userData.shared=true; group.add(frame);
        [-0.450, 0.436].forEach(lx=>{ const l=new THREE.Mesh(lampGeo, lampMat);       // the two pillar lanterns burn
          l.position.set(lx*GSC, 0.622*GSC, 0.115*GSC*GZS); l.userData.shared=true; group.add(l); });
        // iron bars fill every strip of sky the stone does not cover — over the wall, in the
        // spandrels and above each doorway — so a doorway really is the only way through.
        const bars=[], back=[];
        // BZ: far enough behind the stone that an open leaf never spears the bars. The leaf pivots are
        // scaled uniformly by GSC (not flattened by GZS), so its swing reaches ~1.9 back at GOV=1.12.
        const BZ=-2.45;
        function barField(x0,x1,y0){ if(x1-x0<0.12) return; const h=SKY-y0, mid=(x0+x1)/2;
          back.push({x:mid, y:y0+h/2, z:BZ-0.05, w:x1-x0, h:h, d:0.02});
          const n=Math.max(1,Math.round((x1-x0)/0.42));
          for(let k=0;k<=n;k++) bars.push({x:x0+(k/n)*(x1-x0), y:y0+h/2, z:BZ, w:0.06, h:h, d:0.06});
          bars.push({x:mid, y:SKY-0.3, z:BZ, w:x1-x0, h:0.11, d:0.13});
          if(y0>0.3) bars.push({x:mid, y:y0+0.07, z:BZ, w:x1-x0, h:0.11, d:0.13}); }
        let cur=-XW;
        for(const q of PW){ barField(cur, q.x0, 0); barField(q.x0, q.x1, q.top); cur=q.x1; }
        barField(cur, XW, 0);
        group.add(mergedBoxes(bars, ironMat)); group.add(mergedBoxes(back, fenceFillMat));
        // one pivot per leaf — the GLB already puts each leaf's origin on its hinge
        const pivots=GATE_PASS.map(q=>{ const part=GATE[q.leaf]; if(!part) return null;
          const pv=new THREE.Group(); pv.position.set(part.hinge.x*GSC, part.hinge.y*GSC, part.hinge.z*GSC*GZS);
          pv.scale.setScalar(GSC);
          const m=new THREE.Mesh(part.geo, gateMat); m.userData.shared=true; pv.add(m); group.add(pv); return pv; });

        const st={ i:Math.floor(Math.random()*4), step:(Math.random()<0.5?1:3), t:0,
                   period:1.25+Math.random()*0.55, f:[0,0,0,0], prev:-1, hold:0 };
        st.f[st.i]=1; st.coinX=PW[st.i].cx;
        const coin=addCoin(st.coinX, 1.5, z); coin.follow=()=>st.coinX;   // the coin rides the open door

        // The open doorways are the only holes; everything else is one solid wall up to the sky.
        // Each doorway rect is wider/taller than its stone (q.pad, see PW above) — the side arches
        // get the most, so all four play alike and brushing a pillar edge is never instant death.
        const PADY=0.08;
        function refreshSolids(){ solids.length=0;
          let open=[]; for(let k=0;k<4;k++) if(st.f[k]>=0.45) open.push(k);
          if(!open.length){ let b=0; for(let k=1;k<4;k++) if(st.f[k]>st.f[b]) b=k; open=[b]; }
          let c=-XW-2;
          for(const k of open){ const q=PW[k], a=q.x0-q.pad, b2=q.x1+q.pad;
            if(a>c) solids.push({x0:c, x1:a, y0:0, y1:SKY});
            solids.push({x0:a, x1:b2, y0:q.top+PADY, y1:SKY});
            c=Math.max(c, b2); }
          solids.push({x0:c, x1:XW+2, y0:0, y1:SKY}); }
        refreshSolids();

        return function(dt){
          st.t+=dt;
          if(st.t>=st.period){ st.t-=st.period; st.prev=st.i; st.i=(st.i+st.step)&3; st.hold=0.28; }
          if(st.hold>0) st.hold=Math.max(0, st.hold-dt);
          const r=dt/0.5;
          for(let k=0;k<4;k++){ const want=(k===st.i)?1:0;
            if(want===0 && k===st.prev && st.hold>0) continue;      // the old wing waits a beat, so a door is always open
            if(st.f[k]<want) st.f[k]=Math.min(want, st.f[k]+r); else if(st.f[k]>want) st.f[k]=Math.max(want, st.f[k]-r); }
          for(let k=0;k<4;k++){ const pv=pivots[k]; if(!pv) continue;
            const e=st.f[k]*st.f[k]*(3-2*st.f[k]);                  // ease so the swing settles instead of snapping
            pv.rotation.y=GATE_PASS[k].dir*GATE_SWING*e; }
          st.coinX+=(PW[st.i].cx-st.coinX)*Math.min(1, dt*6);
          refreshSolids(); };
      }

      // ---- obstacles: each is {group, solids:[{x0,x1,y0,y1}]} in world x/y, placed at a z ----
      // Passing = keeping the flyer's (px,py) out of every solid box while it crosses z≈0.
      const R=0.28;   // flyer collision radius (forgiving, but hugging the visible mesh)
      const obs=[];  // {group, solids, z}
      function addObstacle(type, z){
        const group=new THREE.Group(); group.position.z=z; const solids=[]; let update=null;
        if(type==='graves' || type==='fence'){
          // a row of gravestones (or an iron fence). The centre lane (matching the middle path)
          // is ALWAYS open, plus one more random gap — so flying straight is never a blind death.
          const slots=7, center=3, gap2=(center+2+Math.floor(Math.random()*3))%slots;
          for(let i=0;i<slots;i++){ if(i===center||i===gap2) continue; const gx=-XW+ (i+0.5)*(2*XW/slots);
            if(type==='fence'){ const h=1.6; group.add(box(2*XW/slots*0.92,h,0.12,ironMat,gx,h/2,0));
              for(let k=0;k<3;k++) group.add(box(0.08,h+0.25,0.12,ironMat,gx-0.5+k*0.5,(h+0.25)/2,0));
              solids.push({x0:gx-2*XW/slots/2, x1:gx+2*XW/slots/2, y0:0, y1:h}); }
            else { const h=1.25+Math.random()*1.1, w=0.78; const kind=Math.random();   // taller & wider — they matter at normal flight height
              if(kind<0.5){ const s=box(w,h,0.34,stoneMat,gx,h/2,0); group.add(s); group.add(box(w*1.1,0.2,0.38,stoneMat,gx,h,0)); }
              else if(kind<0.8){ group.add(cross(stoneMat,h*1.05,gx,h*0.55,0)); }
              else { const s=box(w,h,0.34,darkStone,gx,h/2,0); s.rotation.z=(Math.random()*0.3-0.15); group.add(s); }
              solids.push({x0:gx-w*0.52, x1:gx+w*0.52, y0:0, y1:h+0.05}); } }
          // ONE coin per open gap, low down — you must dip among the tall stones to grab it.
          // Tighter ceiling / roomier floor than the default box: you can't skim the coins from
          // above the row, but going a little too deep into the gap still counts.
          [center, gap2].forEach(gi=>{ const gcx=-XW+(gi+0.5)*(2*XW/slots); addCoin(gcx, 1.1+Math.random()*0.7, z, {ru:0.85, rd:1.45}); });
        } else if(type==='gate' && GATE){
          update=buildModelGate(group, solids, z);
        } else if(type==='gate'){
          // fallback while the gate model is still downloading (or if it failed): the old built-from-
          // boxes arch — a tall cemetery gate with a TIGHT opening, ALWAYS pushed well to one side,
          // so you must actively steer across and thread the gap.
          const ow=1.1+Math.random()*0.3, ox=(Math.random()<0.5?-1:1)*(1.4+Math.random()*1.1), oyTop=4.2+Math.random()*0.7;
          const pw=0.5, ph=oyTop+1.2;
          group.add(box(pw,ph,pw,stoneMat, ox-ow, ph/2, 0)); group.add(box(pw,ph,pw,stoneMat, ox+ow, ph/2, 0));
          group.add(box(2*ow+pw, 0.7, pw, stoneMat, ox, oyTop+0.35, 0));            // lintel
          group.add(cross(stoneMat, 0.9, ox, oyTop+1.15, 0));                        // cross on top
          // tall wrought-iron fences fill the whole width either side of the arch, so there is no
          // flying around or over it — you MUST steer through the opening. (Matches the solids below.)
          function gateFence(x0f,x1f){ if(x1f-x0f<0.15) return; const fh=ph;
            group.add(box(x1f-x0f,fh,0.02,fenceFillMat,(x0f+x1f)/2,fh/2,-0.03));      // faint filled backing → reads as a solid barrier
            group.add(box(x1f-x0f,0.1,0.12,ironMat,(x0f+x1f)/2,fh-0.25,0));           // top rail
            group.add(box(x1f-x0f,0.08,0.12,ironMat,(x0f+x1f)/2,fh*0.5,0));           // mid rail
            group.add(box(x1f-x0f,0.1,0.12,ironMat,(x0f+x1f)/2,0.7,0));               // low rail
            const n=Math.max(1,Math.round((x1f-x0f)/0.3));
            for(let k=0;k<=n;k++){ const bx=x0f+(k/n)*(x1f-x0f);
              group.add(box(0.06,fh,0.06,ironMat,bx,fh/2,0));
              const tip=new THREE.Mesh(new THREE.ConeGeometry(0.055,0.22,4),ironMat); tip.position.set(bx,fh+0.11,0); group.add(tip); } }
          gateFence(-XW, ox-ow-pw/2);                                                 // left of left pillar to edge
          gateFence(ox+ow+pw/2, XW);                                                  // right of right pillar to edge
          solids.push({x0:-XW-2, x1:ox-ow+pw/2, y0:0, y1:SKY});                       // left pillar+fence (fly right of it)
          solids.push({x0:ox+ow-pw/2, x1:XW+2, y0:0, y1:SKY});                        // right pillar+fence (fly left of it)
          // (no lintel collision — the arch opening is passable at any altitude)
          addCoin(ox, 1.9+Math.random()*1.4, z);                                       // one coin in the gap — thread the arch to grab it
        } else if(type==='church'){
          // a church/chapel well off to one side; swing around it
          const side=Math.random()<0.5?-1:1, bw=3.0, bh=3.2, cx=side*(XW-bw/2+1.0);
          group.add(box(bw,bh,3,wallMat,cx,bh/2,0));
          const roof=new THREE.Mesh(new THREE.ConeGeometry(bw*0.72,1.5,4), roofMat); roof.rotation.y=Math.PI/4; roof.position.set(cx,bh+0.75,0); group.add(roof);
          group.add(box(0.7,2.2,0.7,wallMat,cx,bh+1.1,0));                            // spire base
          const steeple=new THREE.Mesh(new THREE.ConeGeometry(0.6,1.4,4), roofMat); steeple.rotation.y=Math.PI/4; steeple.position.set(cx,bh+2.9,0); group.add(steeple);
          group.add(cross(stoneMat,0.8,cx,bh+3.9,0));
          group.add(box(0.5,0.9,0.1,winMat,cx-0.9,1.5,1.55)); group.add(box(0.5,0.9,0.1,winMat,cx+0.9,1.5,1.55));
          solids.push({x0:cx-bw/2, x1:cx+bw/2, y0:0, y1:bh});                          // building block
          addCoin(-side*2.2, 1.6+Math.random()*1.6, z);                                // one coin on the open side
        }
        scene.add(group); obs.push({group, solids, z, update});
      }

      // ---- how a bot "reads" an obstacle ------------------------------------------------------
      // A bot never gets privileged information: it only scans the same solid rectangles the player
      // collides with, looking for the holes, exactly as a human reads the silhouette coming at them.
      const XLIM=XW-0.3;                                  // the lane a flier can actually occupy
      function clearAt(o,x,y,pad){ const m=R+(pad||0);
        for(const s of o.solids){ if(x+m>s.x0 && x-m<s.x1 && y+m>s.y0 && y-m<s.y1) return false; }
        return true; }
      // The open runs along x at altitude y, as [{a,b}] in world units. a/b are SAMPLE positions, so
      // the midpoint carries up to half a step of bias — which is fine, even welcome: it is one more
      // small imprecision in the bots' aim rather than a frame-perfect machine line.
      function gapsAt(o,y){ const runs=[]; let cur=null;
        for(let sx=-XLIM; sx<=XLIM+1e-6; sx+=0.16){
          if(clearAt(o,sx,y,0.05)){ if(cur) cur.b=sx; else cur={a:sx,b:sx}; }
          else if(cur){ runs.push(cur); cur=null; } }
        if(cur) runs.push(cur);
        return runs; }
      // Pick the hole to fly through. Candidate altitudes are the bot's wish height, its current
      // height and a coarse ladder — so "climb over the gravestones" and "drop into the open gate
      // wing" both fall out of the same search instead of needing separate special cases. The cost
      // balances what the bot WANTS (the coin) against what it can realistically reach from where
      // it is; a weaker bot weighs the effort higher, so it gives up on far-off coins sooner.
      const SCAN_Y=[1.35, 2.2, 3.1, 4.2, 5.4];
      function planRoute(o, bx, by, wx, wy, skill){
        let best=null, bc=1e9;
        const ys=[Math.max(LO,Math.min(HI,wy)), Math.max(LO,Math.min(HI,by))].concat(SCAN_Y);
        for(let i=0;i<ys.length;i++){ const y=ys[i];
          for(const r of gapsAt(o,y)){ const w=r.b-r.a; if(w<R*1.5) continue;
            const mid=(r.a+r.b)/2, margin=Math.max(0, w/2-R-0.2);
            const x=Math.max(mid-margin, Math.min(mid+margin, wx));      // hug the wish, but keep off the edges
            const want=Math.abs(x-wx)*0.9+Math.abs(y-wy)*0.8;
            const effort=Math.abs(x-bx)+Math.abs(y-by)*0.8;
            const c=want+effort*(1.4-0.5*skill)-Math.min(2.2,w)*0.5;     // wide holes are worth a detour
            if(c<bc){ bc=c; best={x,y}; } } }
        return best; }

      // ---- input: held keys + on-screen joystick + gamepad stick -> a -1..1 vector ----
      let px=0, py=2.6, vx=0, vy=0, dist=0, pcoins=0, done=false, raf=0, last=performance.now(), lastSpawnDist=-6;
      let pDead=false, pvy=0, pspin=0, spectT=0, banner=null;   // crashed-but-still-watching state
      const held={u:false,d:false,l:false,r:false}, imp={x:0,y:0};
      const onKey=e=>{ const c=e.code;
        if(c==='ArrowUp'||c==='KeyW'){e.preventDefault();held.u=true;} else if(c==='ArrowDown'||c==='KeyS'){e.preventDefault();held.d=true;}
        else if(c==='ArrowLeft'||c==='KeyA'){e.preventDefault();held.l=true;} else if(c==='ArrowRight'||c==='KeyD'){e.preventDefault();held.r=true;} };
      const onKeyU=e=>{ const c=e.code;
        if(c==='ArrowUp'||c==='KeyW')held.u=false; else if(c==='ArrowDown'||c==='KeyS')held.d=false;
        else if(c==='ArrowLeft'||c==='KeyA')held.l=false; else if(c==='ArrowRight'||c==='KeyD')held.r=false; };
      window.addEventListener('keydown',onKey); window.addEventListener('keyup',onKeyU);
      let jx=0, jy=0; const joy=makeJoystick ? makeJoystick((x,y)=>{ jx=x; jy=y; }) : null;   // y down positive
      miniEl.__pad={ up:()=>{imp.y=1;}, down:()=>{imp.y=-1;}, left:()=>{imp.x=-1;}, right:()=>{imp.x=1;} };
      function padStick(){ try{ const gs=navigator.getGamepads?navigator.getGamepads():[];
        for(const g of gs){ if(g&&g.connected&&g.axes&&g.axes.length>=2) return {x:g.axes[0], y:g.axes[1]}; } }catch(_){} return null; }

      // ---- the rider on a broom ----
      const bat=new THREE.Group();
      let figure=null; try{ if(makeFigure) figure=makeFigure(p); }catch(e){ figure=null; }
      if(figure){ figure.rotation.y=Math.PI; figure.scale.setScalar(0.9); figure.position.set(0,-0.15,0); bat.add(figure); }
      else { bat.add(new THREE.Mesh(new THREE.SphereGeometry(0.4,16,14), new THREE.MeshStandardMaterial({color:(p.hex!=null?p.hex:0x9a7bd6), emissive:0x40206a, emissiveIntensity:0.5}))); }
      const handleMat=new THREE.MeshStandardMaterial({color:0x5a3a1e, roughness:0.7});
      const handle=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,2.2,10), handleMat); handle.rotation.x=Math.PI/2; handle.position.set(0,0.28,0.1); bat.add(handle);
      const brush=new THREE.Mesh(new THREE.ConeGeometry(0.26,0.75,10), new THREE.MeshStandardMaterial({color:0xcaa24a, roughness:0.95, flatShading:true})); brush.rotation.x=-Math.PI/2; brush.position.set(0,0.28,1.45); bat.add(brush);
      const trailMat=new THREE.MeshStandardMaterial({color:0xb48aff, emissive:0xb48aff, emissiveIntensity:1.3, transparent:true, opacity:0.7});
      const trail=new THREE.Mesh(new THREE.SphereGeometry(0.17,10,10), trailMat); trail.position.set(0,0.28,1.9); bat.add(trail);
      scene.add(bat);

      // ---- fellow fliers: the other players AND bots share the screen as ghostly opponents,
      //      flown by a dodging AI so it feels like the whole pack is escaping together ----
      // Each bot gets a PERSONALITY rolled from the difficulty's flySkill (see DIFFS in play.html).
      // Everything that makes a bot look human is derived from that one number rather than hand-set:
      //   think   how long between route decisions — a reaction time, not a per-frame twitch
      //   horizon how many SECONDS ahead it plans (time, not distance, so it stays sane as speed climbs)
      //   aimErr  how far off the ideal line it puts itself, re-rolled with every decision
      //   greed   how often it bothers chasing a coin at all
      //   vmax    top steering speed (the player's is 5.4) — a weak bot is physically slower too
      function persona(skill){ const s=Math.max(0.15, Math.min(1, skill));
        return { skill:s, think:0.30-0.19*s, horizon:0.55+0.85*s, greed:0.55+0.42*s,
                 vmax:3.6+1.7*s, aimErr:(1-s)*0.7 }; }
      const others = (cc.roster ? cc.roster() : []).filter(q=>q && q.id!==p.id);
      const ghostTex=[];
      function nameTag(q){ const c=document.createElement('canvas'); c.width=256; c.height=64; const gg=c.getContext('2d');
        const tx=new THREE.CanvasTexture(c); ghostTex.push(tx);
        const s=new THREE.Sprite(new THREE.SpriteMaterial({map:tx, transparent:true, depthTest:false})); s.scale.set(2.0,0.5,1); s.position.set(0,1.4,0);
        function draw(coins){ gg.clearRect(0,0,256,64); const label=(q.cpu?'🤖 ':'')+(q.name||'')+'  '+(coins||0)+'🪙';
          gg.font='700 30px system-ui,sans-serif'; gg.textAlign='center'; gg.textBaseline='middle';
          gg.lineWidth=6; gg.strokeStyle='rgba(0,0,0,.7)'; gg.strokeText(label,128,34); gg.fillStyle=q.color||'#e8e0ff'; gg.fillText(label,128,32); tx.needsUpdate=true; }
        draw(0); return {sprite:s, draw}; }
      const ghosts = others.map((q,i)=>{ const grp=new THREE.Group();
        let f=null; try{ if(makeFigure) f=makeFigure(q); }catch(e){ f=null; }
        if(f){ f.rotation.y=Math.PI; f.scale.setScalar(0.8); f.position.set(0,-0.15,0);
          f.traverse(n=>{ if(n.material){ (Array.isArray(n.material)?n.material:[n.material]).forEach(m=>{ m.transparent=true; m.opacity=0.5; }); } }); grp.add(f); }
        else grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.35,12,10), new THREE.MeshStandardMaterial({color:(q.hex!=null?q.hex:0x9a7bd6), transparent:true, opacity:0.5})));
        const gh=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,1.9,8), handleMat); gh.rotation.x=Math.PI/2; gh.position.set(0,0.24,0.1); grp.add(gh);
        const nt=nameTag(q); grp.add(nt.sprite);
        const zb=-5.5 - i*2.4 - Math.random()*2, gx=(Math.random()*2-1)*(XW-1.2), gy=2.2+Math.random()*1.6;
        grp.position.set(gx,gy,zb); scene.add(grp);
        // every ghost tires eventually — a ghost standing in for another human has no rolled
        // target, and without one it would stay up forever and strand the spectating view.
        const tgt = (cc.botTargets && cc.botTargets[q.id]!=null) ? cc.botTargets[q.id] : (45+Math.random()*90);
        const skl = (cc.botSkill && cc.botSkill[q.id]!=null) ? cc.botSkill[q.id] : 0.66;
        return Object.assign({grp, id:q.id, name:q.name, color:q.color, cpu:!!q.cpu, target:tgt, zBase:zb, px:gx, py:gy, vx:0, vy:0, phase:Math.random()*6,
                crashed:false, tired:false, spin:0, coins:0, nt,
                plan:null, planFor:null, plT:0, panic:0}, persona(skl)); });
      // each bot flies for real up to its target distance, collecting coins from the gaps it threads,
      // then bows out with a genuine crash — so the final board is the coin tally you saw on the tags.
      const rivalRec={};   // id -> {score} coins banked by bots that have already crashed (persists after removal)
      const downed={};     // id -> true, kept after the wreck is cleared away so the spectator list stays complete
      function killGhost(gS){ if(gS.crashed) return; gS.crashed=true; gS.vy=0.6; gS.spin=(Math.random()<0.5?-1:1)*(4+Math.random()*3);
        if(gS.cpu) rivalRec[gS.id]={score:gS.coins};
        downed[gS.id]=true; noteGhostDown();          // banner (if any) redraws its list
        gS.grp.traverse(n=>{ if(n.material){ (Array.isArray(n.material)?n.material:[n.material]).forEach(m=>{ m.transparent=true; }); } }); }
      function removeGhost(gS){ scene.remove(gS.grp); disposeObj(gS.grp); const idx=ghosts.indexOf(gS); if(idx>=0) ghosts.splice(idx,1); }
      function buildRivals(){ const out={};
        for(const id in rivalRec){ out[id]={score:rivalRec[id].score, scoreText:rivalRec[id].score+' 🪙'}; }
        for(const g of ghosts){ if(!g.cpu || (g.id in out)) continue;   // still airborne at the end -> its live tally stands
          out[g.id]={score:g.coins, scoreText:g.coins+' 🪙'}; }
        return out; }

      // NB: meshes flagged userData.shared hold the gate model's geometry, which every gate on
      // screen shares — freeing it when one gate scrolls away would blank out all the others.
      function disposeObj(o){ o.traverse(n=>{ if(n.geometry && !(n.userData&&n.userData.shared)) n.geometry.dispose(); }); }
      function stopLoop(){ done=true; cancelAnimationFrame(raf);
        window.removeEventListener('keydown',onKey); window.removeEventListener('keyup',onKeyU);
        if(joy&&joy.destroy) joy.destroy(); miniEl.__pad=null; }
      function disposeGL(){ try{ scene.traverse(n=>{ if(n.userData&&n.userData.shared) return;   // gate model: kept for the next round
          if(n.geometry) n.geometry.dispose(); if(n.material){ (Array.isArray(n.material)?n.material:[n.material]).forEach(m=>m.dispose()); } });
        ghostTex.forEach(t=>{ try{ t.dispose(); }catch(_){} });
        try{ ringGeo.dispose(); coinTex.dispose(); lampGeo.dispose(); gateMat.dispose(); lampMat.dispose(); }catch(_){}
        renderer.dispose(); if(renderer.forceContextLoss) renderer.forceContextLoss(); }catch(e){} }
      function finish(caught){ if(done) return; stopLoop(); const m=pcoins; const rivals=buildRivals();
        if(caught){ scoreEl.textContent='💥 '+m+' 🪙'; disposeGL(); resolve({score:m, scoreText:m+' 🪙', rivals}); }
        else { sfx.win(); scoreEl.textContent='🏁 '+m+' 🪙'; disposeGL(); resolve({score:m, scoreText:m+' 🪙', rivals}); } }
      // You went down — but the round does NOT stop. The broom tumbles out of the sky, DEFEATED
      // slams over the screen and the pack flies on until the last rival is down (or the spectate
      // cap runs out). Your coins are banked the moment you crash; watching never changes them.
      const SPECT_CAP=16;               // seconds of spectating before we call it, however lucky the last ghost is
      function liveList(){ return others.map(q=>({name:(q.cpu?'🤖 ':'')+(q.name||''), color:q.color, out:!!downed[q.id]})); }
      function aliveGhosts(){ let n=0; for(const g of ghosts) if(!g.crashed) n++; return n; }
      function crashPlayer(){
        if(pDead) return; pDead=true; sfx.bad(); spectT=0;
        scoreEl.textContent='💥 '+pcoins+' 🪙';
        const fl=document.createElement('div'); fl.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:3;opacity:0;transition:opacity .5s;background:radial-gradient(circle at 50% 45%,rgba(255,70,50,0),rgba(190,12,12,.6))';
        (cv.parentElement||miniEl).appendChild(fl); requestAnimationFrame(()=>{ fl.style.opacity='1'; setTimeout(()=>{ fl.style.opacity='0'; },420); });
        setTimeout(()=>{ try{ fl.remove(); }catch(_){} }, 1100);
        pvy=1.2; pspin=(Math.random()<0.5?-1:1)*(4+Math.random()*3);
        const left=aliveGhosts();
        if(cc.defeat) banner=cc.defeat({ sub:left?('Noch in der Luft: '+left):'Alle abgestürzt', live:liveList(),
          skipAfter:left?1800:null, onSkip:()=>finish(true) });
        if(!left) setTimeout(()=>finish(true), 1300);   // nobody left to watch — the slam is just a beat
      }
      function noteGhostDown(){ if(!pDead) return;
        if(banner){ banner.setLive(liveList()); banner.setSub(aliveGhosts()?('Noch in der Luft: '+aliveGhosts()):'Alle abgestürzt'); }
        if(!aliveGhosts()) setTimeout(()=>finish(true), 1200); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now;
        const fwd=4.5 + Math.min(12, dist*0.05);   // starts slow, creeps ever faster
        if(!pDead){
          // input vector (world: +x right, +y up)
          let ix=(held.r?1:0)-(held.l?1:0)+jx+imp.x;
          let iy=(held.u?1:0)-(held.d?1:0)-jy+imp.y;
          const gp=padStick(); if(gp){ if(Math.abs(gp.x)>0.28) ix+=gp.x; if(Math.abs(gp.y)>0.28) iy-=gp.y; }
          ix=Math.max(-1,Math.min(1,ix)); iy=Math.max(-1,Math.min(1,iy));
          imp.x*=Math.pow(0.0001,dt); imp.y*=Math.pow(0.0001,dt);
          const SPEED=5.4;
          vx+=(ix*SPEED-vx)*Math.min(1,dt*9); vy+=(iy*SPEED-vy)*Math.min(1,dt*9);
          px=Math.max(-(XW-0.3),Math.min(XW-0.3, px+vx*dt));
          py=Math.max(LO,Math.min(HI, py+vy*dt));
          bat.position.set(px,py,FLYZ);
          scoreEl.textContent=pcoins+' 🪙';
        } else {
          // your broom tumbles out of the sky while the pack flies on
          pvy-=13*dt; py+=pvy*dt; bat.position.set(px,py,FLYZ);
          bat.rotation.z+=pspin*dt; bat.rotation.x+=pspin*0.5*dt;
          if(py<-4.5) bat.visible=false;
          spectT+=dt; if(spectT>SPECT_CAP){ finish(true); return; }
        }

        dist+=fwd*dt;

        // spawn by distance so density stays fair as the speed climbs; ease in gently
        if(dist-lastSpawnDist >= Math.max(7, 14-dist*0.025)){ lastSpawnDist=dist;
          let type='graves';
          if(dist>40){ const r=Math.random(); type = r<0.46?'graves' : r<0.74?'gate' : r<0.88?'church':'fence'; }
          else if(dist>14){ const r=Math.random(); type = r<0.62?'graves' : r<0.9?'gate':'fence'; }
          addObstacle(type, -38); }

        // move + collide + cull. Swept z-test: the obstacle counts only while its (thin) plane
        // actually sweeps through the flyer's body during this frame — so there are no phantom hits
        // from something still well ahead, and nothing tunnels through at high speed / low frame-rate.
        for(let i=obs.length-1;i>=0;i--){ const o=obs[i]; if(o.update) o.update(dt);   // gate doors swing -> its solids change every frame
          o.pz=o.group.position.z; o.group.position.z+=fwd*dt; const z=o.group.position.z;
          if(!pDead && o.pz<=FLYZ+0.25 && z>=FLYZ-0.45){ for(const s of o.solids){ if(px+R>s.x0 && px-R<s.x1 && py+R>s.y0 && py-R<s.y1){ crashPlayer(); break; } } }
          if(z>9){ scene.remove(o.group); disposeObj(o.group); obs.splice(i,1); } }

        // coins scroll with the scene; each flyer collects the ones that sweep through its own position
        // (non-exclusive — a coin passes the leading pack first, then you, so nobody steals yours).
        for(let i=coins.length-1;i>=0;i--){ const c=coins[i]; const pz=c.grp.position.z; c.grp.position.z+=fwd*dt; const z=c.grp.position.z;
          c.grp.rotation.y+=dt*4.5;
          if(c.follow){ const fx2=c.follow(); c.cx=fx2; c.grp.position.x=fx2; }   // the gate coin drifts into whichever door is open
          // forgiving pickup: a wide z-window (several frames even at top speed) plus the roomy
          // box from addCoin — see the comment there for why each radius is the size it is.
          if(!pDead && !c.takP && pz<=FLYZ+CZA && z>=FLYZ-CZB && onCoin(c, px, py)){
            c.takP=true; pcoins++; scoreEl.textContent=pcoins+' 🪙'; try{ sfx.coin(); }catch(_){}
            popCoin(c.grp.position.x, c.grp.position.y, c.grp.position.z);   // visible grab burst
            scoreEl.classList.remove('pulse'); void scoreEl.offsetWidth; scoreEl.classList.add('pulse');   // pop the tally
            scene.remove(c.grp); coins.splice(i,1); continue; }
          for(const g of ghosts){ if(g.crashed||c.takG[g.id]) continue;    // same generosity as the player's — nobody is handicapped
            if(pz<=g.zBase+CZA && z>=g.zBase-CZB && onCoin(c, g.px, g.py)){ c.takG[g.id]=true; g.coins++; g.nt.draw(g.coins); } }
          if(z>9){ scene.remove(c.grp); coins.splice(i,1); } }

        // advance pickup bursts: scroll with the scene, rise + scale + spin, fade out, then dispose
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life+=dt; const t=Math.min(1,e.life/e.dur);
          e.grp.position.z+=fwd*dt; e.ring.position.z+=fwd*dt;
          e.grp.position.y+=dt*1.7; e.ring.position.y+=dt*1.7;
          e.grp.scale.setScalar(1+t*1.6); e.grp.rotation.z+=dt*14; e.mat.opacity=1-t;
          e.ring.scale.setScalar(1+t*3.2); e.ringMat.opacity=0.9*(1-t);
          if(t>=1){ scene.remove(e.grp); scene.remove(e.ring); e.mat.dispose(); e.ringMat.dispose(); fx.splice(i,1); } }

        // the moon brightens as freedom nears
        moonMat.emissiveIntensity=1.1+Math.min(2.0, dist*0.02)+Math.sin(now/300)*0.15;
        moonLight.intensity=0.5+Math.min(1.4, dist*0.012);

        // fellow fliers dodge the same obstacles and weave around, so the pack flies together.
        // They collide for real: a flier that fails to clear a solid crashes and tumbles out of
        // the sky instead of ghosting through — and once down it is gone, not flying on forever.
        for(let gi=ghosts.length-1; gi>=0; gi--){ const gS=ghosts[gi];
          if(gS.crashed){ gS.vy-=13*dt; gS.py+=gS.vy*dt; gS.grp.rotation.z+=gS.spin*dt; gS.grp.rotation.x+=gS.spin*0.5*dt;
            gS.grp.position.set(gS.px,gS.py,gS.zBase);
            gS.grp.traverse(n=>{ if(n.material){ (Array.isArray(n.material)?n.material:[n.material]).forEach(m=>{ if(m.opacity!=null) m.opacity=Math.max(0,m.opacity-dt*0.8); }); } });
            if(gS.py<-3){ removeGhost(gS); } continue; }
          // Stamina: once a bot has flown its rolled distance it TIRES. It keeps flying and keeps
          // trying, but its reactions go to pieces — so it clips something a row or two later and
          // that reads as a genuine mistake. (The old version aimed straight at the nearest wall,
          // which looked like suicide; worse, the rolled distances used to be shorter than the
          // distance at which the very first obstacle even reaches the pack, so every bot bowed
          // out at the first gravestone row. The distances in DIFFS.fly are fixed to match.)
          if(gS.target!=null && dist>=gS.target && !gS.tired){
            gS.tired=true; gS.horizon=0.16; gS.think=0.5; gS.skill*=0.35; gS.greed=0.12; gS.aimErr=1.1; }
          // hard backstop: if a tired bot keeps getting lucky, it stops dodging altogether so a run
          // can never be dragged out by an immortal ghost
          const doomed = gS.tired && gS.target!=null && dist>=gS.target+45;

          // the nearest obstacle still sweeping toward THIS flier, measured in seconds away (tti) —
          // time, not distance, because the scroll speed nearly quadruples over a long run
          let near=null, nd=1e9;
          for(const o of obs){ const dz=gS.zBase-o.group.position.z; if(dz>-0.7 && dz<nd){ nd=dz; near=o; } }
          const tti = near ? nd/fwd : 99;
          if(near && tti>(doomed?0.7:gS.horizon)) near=null;  // still too far off to be thinking about

          // ---- decide on a route, but only every `think` seconds (reaction time) --------------
          gS.plT-=dt;
          // Commitment: inside the last third of a second the line is LOCKED. This is what a human
          // does — you stop steering just before you slip through the gap. It also kills the old
          // bug where a bot grabbed the first coin of a gravestone row and then immediately yanked
          // sideways toward the row's SECOND coin while still inside the stones, and died there.
          const committed = gS.plan && near===gS.planFor && tti<0.32;
          if(!committed && (gS.plT<=0 || near!==gS.planFor)){
            gS.plT=gS.think*(0.75+Math.random()*0.5);
            gS.planFor=near;
            let wx=Math.sin(now/900+gS.phase)*2.6, wy=2.6+Math.sin(now/1150+gS.phase)*1.4;   // idle weave
            // Coin wish: the nearest coin it could plausibly still get to. A bot will NOT lunge at a
            // coin it cannot reach in the time left (that is what used to send them into pillars),
            // and never at one hiding behind the next obstacle.
            if(!gS.tired && Math.random()<gS.greed){
              let pick=null, pc=1e9;
              for(const c of coins){ if(c.takG[gS.id]) continue;
                const dz=gS.zBase-c.grp.position.z;
                if(dz<0.15) continue;                                   // already level with it or past it
                if(near ? dz>nd+1.4 : dz>gS.horizon*fwd) continue;      // not behind the next obstacle
                const reach=3.6*gS.skill*(dz/fwd)+0.55;                 // how far sideways it can still get
                const ax=Math.abs(c.cx-gS.px), ay=Math.abs(c.cy-gS.py);
                if(ax>reach || ay>reach*1.15) continue;
                const cost=dz*0.35+ax*0.5+ay*0.4;
                if(cost<pc){ pc=cost; pick=c; } }
              if(pick){ wx=pick.cx; wy=pick.cy; } }
            // then make that wish safe: route it through an actual hole in the obstacle
            if(near && !doomed){
              const pl=planRoute(near, gS.px, gS.py, wx, wy, gS.skill);
              gS.plan = pl ? {x:pl.x+(Math.random()*2-1)*gS.aimErr*0.5, y:pl.y+(Math.random()*2-1)*gS.aimErr*0.35}
                           : {x:wx, y:wy};
            } else if(doomed && near){                                   // out of stamina for good — stop dodging
              let am=null, ad=1e9;
              for(const s of near.solids){ const ax=Math.max(-XLIM,Math.min(XLIM,(s.x0+s.x1)/2)); const d=Math.abs(ax-gS.px);
                if(d<ad){ ad=d; am={x:ax, y:Math.max(LO,Math.min(HI,(s.y0+s.y1)/2))}; } }
              gS.plan = am || {x:wx, y:wy};
            } else gS.plan={x:wx, y:wy};
            if(!gS.tired) gS.aimErr=(1-gS.skill)*0.7;                    // re-roll the sloppiness each decision
          }
          let tx=gS.plan?gS.plan.x:0, ty=gS.plan?gS.plan.y:2.6;

          // Panic: the line it is actually on would hit. One hard, late correction — which a good
          // bot makes in time and a weak, slow one does not. Overrides the commitment lock on
          // purpose: when you are about to hit something, you DO yank the stick.
          if(near && !gS.tired && tti<0.5 && !clearAt(near, gS.px, gS.py, 0.03)){
            let bx=null, bd=1e9;
            for(const r of gapsAt(near, gS.py)){ if(r.b-r.a<R*1.5) continue;
              const m=(r.a+r.b)/2; const d=Math.abs(m-gS.px); if(d<bd){ bd=d; bx=m; } }
            if(bx!=null){ tx=bx; gS.panic=0.3; }
            else { let top=-1;                                           // no hole at this height — go over
              for(const s of near.solids){ if(gS.px+R>s.x0 && gS.px-R<s.x1) top=Math.max(top,s.y1); }
              if(top>=0 && top+0.5<HI){ ty=Math.min(HI, top+0.5); gS.panic=0.3; } } }
          if(gS.panic>0) gS.panic-=dt;

          // real collision — swept, exactly like the player: only a genuine hit downs the flier,
          // so a crash always lines up with an obstacle instead of happening in empty air.
          for(const o of obs){ if(o.pz!=null && o.pz<=gS.zBase+0.25 && o.group.position.z>=gS.zBase-0.45){
            for(const s of o.solids){ if(gS.px+R>s.x0 && gS.px-R<s.x1 && gS.py+R>s.y0 && gS.py-R<s.y1){ killGhost(gS); break; } } } }
          if(gS.crashed) continue;
          // steer. Smoothed like the player's controls, and capped at a top speed below the player's
          // 5.4 — so a bot cannot teleport across the lane to save itself.
          const gain=(gS.panic>0?6.4:4.2), sm=(gS.panic>0?9:6.5);
          gS.vx+=((tx-gS.px)*gain-gS.vx)*Math.min(1,dt*sm); gS.vy+=((ty-gS.py)*gain-gS.vy)*Math.min(1,dt*sm);
          const vm=gS.vmax; gS.vx=Math.max(-vm,Math.min(vm,gS.vx)); gS.vy=Math.max(-vm,Math.min(vm,gS.vy));
          gS.px=Math.max(-XLIM,Math.min(XLIM,gS.px+gS.vx*dt)); gS.py=Math.max(LO,Math.min(HI,gS.py+gS.vy*dt));
          gS.grp.position.set(gS.px,gS.py,gS.zBase); gS.grp.rotation.z=Math.max(-0.5,Math.min(0.5,-gS.vx*0.12)); }

        // flight feel + chase camera
        bat.rotation.z=Math.max(-0.6,Math.min(0.6,-vx*0.12)); bat.rotation.x=Math.max(-0.4,Math.min(0.4,-vy*0.09));
        trailMat.opacity=0.4+0.4*Math.abs(Math.sin(now/120)); trail.scale.setScalar(0.8+0.4*Math.sin(now/90));
        glow.position.set(px, py+0.4, FLYZ+1.5);
        camera.position.set(px*0.3, py*0.35+2.4, 7.2); camera.lookAt(px*0.12, py*0.45+0.5, -12);
        renderer.render(scene,camera);
        raf=requestAnimationFrame(frame);
      }
      raf=requestAnimationFrame(frame);
    });
  };
})();
