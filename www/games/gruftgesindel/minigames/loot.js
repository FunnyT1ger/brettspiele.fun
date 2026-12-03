// Grabraub (3D) — a moonlit graveyard patrolled by grave wardens.
//
// The predecessor was a pure lottery: tap a grave, roll a hidden dice, press "bank". This
// version keeps the push-your-luck core but makes every part of it a decision you can see:
//   * You walk the yard yourself (joystick / arrow keys) and HOLD ⛏️ to dig. Digging roots
//     you to the spot; stepping away only lets the progress bleed back, it isn't lost.
//   * Every grave advertises its worth with will-o'-wisps: more wisps = fatter haul, but a
//     longer dig and a louder one. Red wisps mark a cursed grave — the richest prize in the
//     yard, but cracking it screams and every warden comes straight at you.
//   * Wardens patrol behind a visible light cone. Noise (the ring on the ground) pulls them
//     to where you dug. Standing still makes you hard to spot; carrying loot makes you glow
//     brighter AND walk slower, so a fat haul is genuinely dangerous to hold on to.
//   * Getting caught spills everything you carry onto the ground. You can scoop it back up —
//     with the warden standing right on top of it.
//   * Only what reaches the crypt counts, and one big delivery pays a courage bonus, so
//     "one more grave" is always a real temptation.
// Score = banked treasure.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).loot = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('loot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap">
          <div class="lootstats" style="width:min(440px,92vw)"><span id="lhands">🖐️ 0</span><span class="scorebig" id="lbank" style="margin:0;font-size:30px">⚰️ 0</span></div>
          <div class="loottime" style="width:min(440px,92vw)"><i id="ltf"></i></div>
          <canvas id="mcv" class="minicv"></canvas>
          <div class="lootdanger" id="ldanger"></div>
          <div class="lootpop" id="lpop"></div>
          <div class="duelctl"><div class="rbtns"><button class="firebtn" id="digBtn">⛏️ GRABEN</button></div></div>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), tf=$('#ltf'), handsEl=$('#lhands'), bankEl=$('#lbank'),
            digBtn=$('#digBtn'), dangerEl=$('#ldanger'), popEl=$('#lpop');
      const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'0💎'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);

      // ---------------------------------------------------------------- layout
      // The yard is deliberately narrow and DEEP: a phone screen is ~1:2, and depth is what a
      // tilted camera compresses, so a long graveyard fills the frame where a square one only
      // letterboxes. It also gives the map a real gradient — the crypt sits at the near end and
      // the richest graves at the far one, so "is it worth the walk?" is every trip's question.
      const DUR=42;
      const FX=4.15, FZ0=-10.4, FZ1=7.0;                  // walkable bounds
      const XS=[-2.85,0,2.85], ZS=[-8.4,-5.6,-2.8,0.0];   // 4 rows x 3; row 0 is the far, rich one
      const CRYPT={x:0, z:5.3}, CRYPT_R=1.6, SAFE_R=2.9;   // wardens never set foot in the crypt's ground
      const ELEV=60*Math.PI/180;

      scene.background=new T.Color(0x0b1712);
      const moon=new T.PointLight(0xbfe6c0, 0.85, 44); moon.position.set(-5,13,7); scene.add(moon);
      scene.add(new T.AmbientLight(0x4a6a58, 0.55));

      const ground=new T.Mesh(new T.PlaneGeometry(30,30), new T.MeshStandardMaterial({color:0x14211a, roughness:1}));
      ground.rotation.x=-Math.PI/2; scene.add(ground);
      // a low wall ring so the yard reads as enclosed (and so the far end has an edge)
      const wallMat=new T.MeshStandardMaterial({color:0x2a3730, roughness:1, flatShading:true});
      const WW=FX*2+1.6, WD=FZ1-FZ0+1.6;
      [FZ0-0.8, FZ1+0.8].forEach(z=>{ const m=new T.Mesh(new T.BoxGeometry(WW,0.8,0.45), wallMat); m.position.set(0,0.4,z); scene.add(m); });
      [-FX-0.8, FX+0.8].forEach(x=>{ const m=new T.Mesh(new T.BoxGeometry(0.45,0.8,WD), wallMat); m.position.set(x,0.4,(FZ0+FZ1)/2); scene.add(m); });

      // ---------------------------------------------------------------- the crypt
      const cryptStone=new T.MeshStandardMaterial({color:0x7a8189, roughness:0.85, flatShading:true});
      const crypt=new T.Group(); crypt.position.set(CRYPT.x,0,CRYPT.z); scene.add(crypt);
      [-1.05,1.05].forEach(x=>{ const c=new T.Mesh(new T.BoxGeometry(0.55,2.0,0.75), cryptStone); c.position.set(x,1.0,0); crypt.add(c); });
      const lintel=new T.Mesh(new T.BoxGeometry(2.65,0.45,0.85), cryptStone); lintel.position.set(0,2.22,0); crypt.add(lintel);
      const mawMat=new T.MeshBasicMaterial({color:0x2fbf6a, transparent:true, opacity:0.5});
      const maw=new T.Mesh(new T.PlaneGeometry(1.5,2.0), mawMat); maw.position.set(0,1.0,0.38); crypt.add(maw);
      // the floor of the crypt glows: seen from almost straight above, THIS is what says "home"
      const floorMat=new T.MeshBasicMaterial({color:0x49c26a, transparent:true, opacity:0.55, side:T.DoubleSide});
      const cfloor=new T.Mesh(new T.PlaneGeometry(2.0,1.5), floorMat); cfloor.rotation.x=-Math.PI/2; cfloor.position.set(0,0.06,0.15); crypt.add(cfloor);
      const cryptLight=new T.PointLight(0x49c26a, 0.9, 8); cryptLight.position.set(0,1.4,0.9); crypt.add(cryptLight);
      const padMat=new T.MeshBasicMaterial({color:0x49c26a, transparent:true, opacity:0.2, side:T.DoubleSide});
      const pad=new T.Mesh(new T.RingGeometry(CRYPT_R-0.18, CRYPT_R, 30), padMat);
      pad.rotation.x=-Math.PI/2; pad.position.set(CRYPT.x,0.03,CRYPT.z); scene.add(pad);
      const safeMat=new T.MeshBasicMaterial({color:0x2fbf6a, transparent:true, opacity:0.1, side:T.DoubleSide, depthWrite:false});
      const safeRing=new T.Mesh(new T.RingGeometry(SAFE_R-0.12, SAFE_R, 40), safeMat);
      safeRing.rotation.x=-Math.PI/2; safeRing.position.set(CRYPT.x,0.02,CRYPT.z); scene.add(safeRing);

      // ---------------------------------------------------------------- graves
      // Worth, dig time and noise all scale together: the fat graves are the loud, slow ones.
      // Cursed graves pay best of all but wake the whole yard the moment they crack open.
      const TIERS={
        1:{val:2, dig:0.85, noise:3.3, col:0x8fe0a8, wisps:1},
        2:{val:3, dig:1.35, noise:4.6, col:0xffd24a, wisps:2},
        3:{val:5, dig:2.05, noise:6.0, col:0xff9a20, wisps:3},
        4:{val:8, dig:1.55, noise:0,   col:0xff3a4a, wisps:3, cursed:true}
      };
      // Row 0 lies farthest from the crypt, so it carries the richest odds — the long walk home
      // is the price of the good stuff.
      function rollTier(row){ const r=Math.random();
        if(row===0) return r<0.12?4:r<0.48?3:r<0.86?2:1;
        if(row===1) return r<0.07?4:r<0.26?3:r<0.72?2:1;
        return r<0.04?4:r<0.13?3:r<0.52?2:1; }

      const stoneMat=new T.MeshStandardMaterial({color:0x6d7680, roughness:0.9, flatShading:true});
      const moundMat=new T.MeshStandardMaterial({color:0x24331f, roughness:1});
      const holeMat=new T.MeshStandardMaterial({color:0x070d09, roughness:1});
      const barBgMat=new T.MeshBasicMaterial({color:0x08120c, transparent:true, opacity:0.75, side:T.DoubleSide});
      const barFgMat=new T.MeshBasicMaterial({color:0xffd24a, side:T.DoubleSide});
      const barBgGeo=new T.PlaneGeometry(1.25,0.15);
      const barFgGeo=new T.PlaneGeometry(1.18,0.1); barFgGeo.translate(0.59,0,0);   // grows from its left edge
      const wispGeo=new T.SphereGeometry(0.15,10,8);
      const haloGeo=new T.SphereGeometry(0.34,10,8);
      const curseGeo=new T.RingGeometry(0.98,1.22,28);

      const graves=[];
      ZS.forEach((z,row)=>{ XS.forEach(x=>{
        const g=new T.Group(); g.position.set(x,0,z); scene.add(g);
        const mound=new T.Mesh(new T.SphereGeometry(0.85,16,10), moundMat); mound.scale.set(1,0.35,1.2); mound.position.y=0.1; g.add(mound);
        const hole=new T.Mesh(new T.CircleGeometry(0.72,18), holeMat); hole.rotation.x=-Math.PI/2; hole.position.y=0.02; hole.visible=false; g.add(hole);
        const stone=new T.Mesh(new T.BoxGeometry(0.9,1.15,0.24), stoneMat); stone.position.set(0,0.75,-0.55); g.add(stone);
        const top=new T.Mesh(new T.CylinderGeometry(0.45,0.45,0.24,16,1,false,0,Math.PI), stoneMat);
        top.rotation.z=Math.PI/2; top.rotation.y=Math.PI/2; top.position.set(0,1.32,-0.55); g.add(top);
        // The tell: unlit (MeshBasic) wisps with a soft halo shell. Self-lit on purpose — one
        // PointLight per grave compiled into every material in the scene and tanked the frame rate.
        const wisps=[], halos=[];
        for(let i=0;i<3;i++){ const m=new T.Mesh(wispGeo, new T.MeshBasicMaterial({color:0xffd24a}));
          m.position.set(-0.42+i*0.42, 1.12, 0.12); g.add(m); wisps.push(m);
          const h=new T.Mesh(haloGeo, new T.MeshBasicMaterial({color:0xffd24a, transparent:true, opacity:0.18, depthWrite:false}));
          h.position.copy(m.position); g.add(h); halos.push(h); }
        const curseRing=new T.Mesh(curseGeo, new T.MeshBasicMaterial({color:0xff3a4a, transparent:true, opacity:0.4, side:T.DoubleSide, depthWrite:false}));
        curseRing.rotation.x=-Math.PI/2; curseRing.position.y=0.04; curseRing.visible=false; g.add(curseRing);
        const barBg=new T.Mesh(barBgGeo, barBgMat); barBg.position.set(0,1.95,-0.5); barBg.rotation.x=-ELEV; barBg.visible=false; g.add(barBg);
        const barFg=new T.Mesh(barFgGeo, barFgMat); barFg.position.set(-0.59,1.95,-0.46); barFg.rotation.x=-ELEV; barFg.visible=false; g.add(barFg);
        const gv={x, z, row, g, mound, hole, wisps, halos, curseRing, barBg, barFg, tier:1, prog:0, open:false, refill:0};
        setTier(gv, rollTier(row)); graves.push(gv);
      }); });

      function setTier(gv, t){ gv.tier=t; const T2=TIERS[t];
        for(let i=0;i<3;i++){ const on=i<T2.wisps; gv.wisps[i].visible=on; gv.halos[i].visible=on;
          if(on){ gv.wisps[i].material.color.setHex(T2.col); gv.halos[i].material.color.setHex(T2.col); } }
        gv.curseRing.visible=!!T2.cursed; }

      // ---------------------------------------------------------------- the robber
      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      const rig=new T.Group(); scene.add(rig);
      if(fig){ rig.add(fig); } else { const b=new T.Mesh(new T.SphereGeometry(0.4,14,12), new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xcccccc)})); b.position.y=0.4; rig.add(b); }
      const carry=new T.Group(); carry.position.y=1.85; rig.add(carry);
      const gemGeo=new T.OctahedronGeometry(0.13,0);
      const gemMat=new T.MeshStandardMaterial({color:0xffd24a, emissive:0xffb020, emissiveIntensity:1.3, roughness:0.35});
      const carryGems=[]; for(let i=0;i<12;i++){ const m=new T.Mesh(gemGeo, gemMat);
        const a=i*0.9; m.position.set(Math.cos(a)*0.3, Math.floor(i/4)*0.18, Math.sin(a)*0.3); m.visible=false; carry.add(m); carryGems.push(m); }
      const glowLight=new T.PointLight(0xffd24a, 0.0, 6.5); glowLight.position.y=1.3; rig.add(glowLight);

      // ---------------------------------------------------------------- wardens
      const FOV=84*Math.PI/180, SIGHT=5.1, TURN=3.4;
      const coneGeo=new T.ConeGeometry(Math.tan(FOV/2), 1, 20, 1, true);
      function markTex(ch,color){ const c=document.createElement('canvas'); c.width=c.height=64; const g=c.getContext('2d');
        g.font='bold 54px sans-serif'; g.textAlign='center'; g.textBaseline='middle';
        g.lineWidth=7; g.strokeStyle='rgba(0,0,0,.75)'; g.strokeText(ch,32,34); g.fillStyle=color; g.fillText(ch,32,34);
        return new T.CanvasTexture(c); }
      const texAsk=markTex('?','#ffd24a'), texBang=markTex('!','#ff5a4a');
      const eyeGeo=new T.SphereGeometry(0.085,8,6);
      const wardens=[];
      function addWarden(x,z){
        const w={x, z, yaw:0, state:'patrol', tx:x, tz:z, lost:0, sweep:0, hold:0, rise:0};
        const wr=new T.Group(); wr.position.set(x,0,z); scene.add(wr);
        let f=null; try{ if(makeFigure) f=makeFigure({key:'reaper', name:'Schnitter', color:'#4a4660', hex:0x2b2838, accent:0xff3030}); }catch(e){ f=null; }
        if(f){ f.scale.setScalar(1.05); wr.add(f); }
        else { const b=new T.Mesh(new T.CylinderGeometry(0.3,0.42,1.6,10), new T.MeshStandardMaterial({color:0x2b2838})); b.position.y=0.8; wr.add(b); }
        const coneG=new T.Group(); coneG.position.y=0.14;
        const cone=new T.Mesh(coneGeo, new T.MeshBasicMaterial({color:0xffe9b0, transparent:true, opacity:0.12, side:T.DoubleSide, depthWrite:false}));
        cone.rotation.x=-Math.PI/2; cone.position.z=0.5; coneG.add(cone); wr.add(coneG);
        const lamp=new T.PointLight(0xffd9a0, 1.0, 8); lamp.position.set(0,1.5,0.6); wr.add(lamp);
        const mark=new T.Sprite(new T.SpriteMaterial({map:texAsk, transparent:true, depthTest:false}));
        mark.scale.set(1.15,1.15,1.15); mark.position.y=3.0; mark.visible=false; wr.add(mark);
        // the reaper is near-black against near-black ground — the eyes are what you actually track
        const eyeMat=new T.MeshBasicMaterial({color:0xff3030}), eyes=new T.Group();
        [-0.1,0.1].forEach(ex=>{ const e=new T.Mesh(eyeGeo, eyeMat); e.position.set(ex,0,0); eyes.add(e); });
        eyes.position.set(0,1.58,0.24); eyes.userData.mat=eyeMat; wr.add(eyes);
        w.obj=wr; w.cone=cone; w.coneG=coneG; w.lamp=lamp; w.mark=mark; w.eyes=eyes; wardens.push(w); return w;
      }
      addWarden(-2.3,-7.2).yaw=Math.PI; addWarden(2.3,-3.2).yaw=Math.PI;   // start facing away from the crypt
      let thirdIn=DUR*0.55;   // a third warden claws its way out past halfway
      let grace=1.8;          // ...and nobody spots you in the first moments of the round

      // ---------------------------------------------------------------- fx pools
      const fx=[];   // noise rings, bursts
      const ringGeo=new T.RingGeometry(0.62,0.8,30);
      function noiseRing(x,z,r,col){ const m=new T.Mesh(ringGeo, new T.MeshBasicMaterial({color:col, transparent:true, opacity:0.55, side:T.DoubleSide}));
        m.rotation.x=-Math.PI/2; m.position.set(x,0.05,z); scene.add(m); fx.push({m, life:0.75, max:0.75, grow:r}); }

      const coins=[];   // spilled loot lying on the ground
      const coinGeo=new T.OctahedronGeometry(0.17,0);
      function spill(n,x,z){ for(let i=0;i<Math.min(n,16);i++){ const a=Math.random()*Math.PI*2, d=0.5+Math.random()*1.5;
        const m=new T.Mesh(coinGeo, gemMat.clone()); m.material.transparent=true;
        const cx=Math.max(-FX+0.4,Math.min(FX-0.4,x+Math.cos(a)*d)), cz=Math.max(FZ0+0.4,Math.min(FZ1-0.4,z+Math.sin(a)*d));
        m.position.set(cx,0.3,cz); scene.add(m); coins.push({m, x:cx, z:cz, life:11, ph:Math.random()*6}); } }

      // ---------------------------------------------------------------- camera
      // Fit the yard's real bounding box: width needs dist >= halfW/(tan(fov/2)*aspect), depth
      // needs dist >= halfD*sin(ELEV)/tan(fov/2) (a tilted camera squashes depth by sin(ELEV)).
      // Taking the max keeps the whole yard on screen in portrait AND in landscape. The near
      // end gets a deliberate margin of empty ground: it lands under the ⛏️ button, which would
      // otherwise sit right on top of the crypt — exactly where you bank.
      (function fitCam(){ const ty=0.4, zFar=FZ0-1.0, zNear=FZ1+3.8;
        const cz=(zFar+zNear)/2, halfW=FX+1.0, halfD=(zNear-zFar)/2;
        const tanv=Math.tan(camera.fov*Math.PI/360), aspect=W/H;
        const dist=Math.max(halfW/(tanv*aspect), halfD*Math.sin(ELEV)/tanv)*1.03;
        camera.position.set(0, ty+dist*Math.sin(ELEV), cz+dist*Math.cos(ELEV)); camera.lookAt(0,ty,cz);
        scene.fog=new T.Fog(0x0b1712, dist*0.5, dist*1.8); })();

      // ---------------------------------------------------------------- input
      let holdF=false,holdB=false,holdL=false,holdR=false,digHeld=false,
          padF=false,padB=false,padL=false,padR=false,padDig=false;
      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'){e.preventDefault();holdF=true;} else if(k==='ArrowDown'){e.preventDefault();holdB=true;}
        else if(k==='ArrowLeft'){e.preventDefault();holdL=true;} else if(k==='ArrowRight'){e.preventDefault();holdR=true;}
        else if(k===' '||k==='Spacebar'||k==='Enter'||k==='f'||k==='F'){e.preventDefault();digHeld=true;} };
      const ku=e=>{ const k=e.key;
        if(k==='ArrowUp')holdF=false; else if(k==='ArrowDown')holdB=false; else if(k==='ArrowLeft')holdL=false;
        else if(k==='ArrowRight')holdR=false; else if(k===' '||k==='Spacebar'||k==='Enter'||k==='f'||k==='F')digHeld=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      const joy=cc.makeJoystick((x,y)=>{ const dz=0.36; holdL=x<-dz; holdR=x>dz; holdF=y<-dz; holdB=y>dz; });
      (function(){ const el=digBtn; el.addEventListener('pointerdown',e=>{e.preventDefault();digHeld=true;});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>digHeld=false)); })();
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true, act:()=>padDig=true };

      // ---------------------------------------------------------------- state
      let px=0, pz=3.4, fx2=0, fz2=-1;
      let banked=0, hands=0, stun=0, kbx=0, kbz=0, chased=0;
      let done=false, raf=0, last=performance.now(), t=0, timeLeft=DUR;
      let digTarget=null, digNoise=0;

      function updHUD(){ handsEl.textContent='🖐️ '+hands; bankEl.textContent='⚰️ '+banked; }
      function pop(text,color){ popEl.textContent=text; popEl.style.color=color||'#ffd24a';
        popEl.classList.remove('show'); void popEl.offsetWidth; popEl.classList.add('show'); }
      updHUD();

      function nearGrave(){ let best=null, bd=1e9;
        for(const gv of graves){ if(gv.open) continue; const d=Math.hypot(px-gv.x, pz-gv.z); if(d<1.25 && d<bd){ bd=d; best=gv; } }
        return best; }

      function alertNoise(x,z,r){ noiseRing(x,z,r,0xffe08a);
        for(const w of wardens){ if(w.state==='chase') continue;
          if(Math.hypot(w.x-x, w.z-z) < r){ w.state='alert'; w.tx=x; w.tz=z; w.sweep=0; } } }

      function collect(gv){ const ti=TIERS[gv.tier];
        hands+=ti.val; gv.open=true; gv.prog=0; gv.refill=8.5;
        gv.mound.visible=false; gv.hole.visible=true; gv.curseRing.visible=false;
        gv.wisps.forEach(w=>w.visible=false); gv.halos.forEach(h=>h.visible=false);
        gv.barBg.visible=false; gv.barFg.visible=false;
        if(ti.cursed){ sfx.bad(); noiseRing(gv.x,gv.z,9,0xff3a4a); pop('+'+ti.val+' 💎  FLUCH!','#ff5a4a');
          for(const w of wardens){ w.state='chase'; w.lost=0; w.tx=px; w.tz=pz; }
          if(navigator.vibrate){ try{ navigator.vibrate(90); }catch(e){} } }
        else { sfx.coin(); pop('+'+ti.val+' 💎','#ffd24a'); alertNoise(gv.x,gv.z,ti.noise); }
        updHUD(); }

      function bank(){ if(hands<=0) return;
        const bonus = hands>=14?7 : hands>=10?4 : hands>=6?2 : 0;
        banked+=hands+bonus; sfx.crystal();
        pop(bonus?('⚰️ +'+hands+'  MUT +'+bonus):('⚰️ +'+hands), '#8fe0a8');
        hands=0; updHUD(); }

      function caught(w){ if(hands>0){ spill(hands,px,pz); pop('−'+hands+' 💎  ERWISCHT!','#ff5a4a'); hands=0; updHUD(); }
        else pop('ERWISCHT!','#ff5a4a');
        sfx.bad(); if(navigator.vibrate){ try{ navigator.vibrate(120); }catch(e){} }
        const a=Math.atan2(px-w.x, pz-w.z); kbx=Math.sin(a)*7; kbz=Math.cos(a)*7; stun=0.85;
        w.hold=1.2; w.state='alert'; w.tx=px; w.tz=pz; w.sweep=0;
        if(digTarget){ digTarget.prog=0; digTarget=null; } }

      function wrapPi(a){ while(a>Math.PI)a-=2*Math.PI; while(a<-Math.PI)a+=2*Math.PI; return a; }

      // ---------------------------------------------------------------- warden brain
      function stepWarden(w, dt, digging, moving, safeNow){
        if(w.rise>0){ w.rise-=dt; w.obj.position.y=-1.6*Math.max(0,w.rise/1.2); return; }
        w.obj.position.y=0;
        // how visible is the robber right now?
        let range=SIGHT + Math.min(2.9, hands*0.26);
        if(digging) range*=1.3; else if(!moving && stun<=0) range*=0.55;      // hold still to melt into the dark
        const dx=px-w.x, dz=pz-w.z, d=Math.hypot(dx,dz);
        let seen=false;
        if(d<range){ const ang=Math.abs(wrapPi(Math.atan2(dx,dz)-w.yaw)); if(ang<FOV*0.5 || d<1.7) seen=true; }
        // Home is home: inside the crypt's ground a warden can neither reach you nor keep a
        // lock on you. Without that they simply camp the one tile the whole game funnels into.
        if(grace>0 || safeNow) seen=false;
        if(seen){ if(w.state!=='chase'){ sfx.hop(); } w.state='chase'; w.lost=0; w.tx=px; w.tz=pz; }

        let speed=0;
        if(w.hold>0){ w.hold-=dt; speed=0; }
        else if(w.state==='chase'){
          w.lost+=dt; if(!seen && w.lost>2.6){ w.state='alert'; w.sweep=0; }
          speed=3.35 + (t/DUR)*0.95;                                          // the yard tightens as time runs out
          if(d<0.82){ caught(w); }
        }
        else if(w.state==='alert'){
          speed=3.0;
          if(Math.hypot(w.tx-w.x, w.tz-w.z)<0.5){ w.sweep+=dt; speed=0; w.yaw+=Math.sin(w.sweep*3.2)*2.6*dt;
            if(w.sweep>1.8){ w.state='patrol'; pickPatrol(w); } }
        }
        else { speed=2.15;
          if(Math.hypot(w.tx-w.x, w.tz-w.z)<0.5) pickPatrol(w); }

        if(speed>0){ const tx=w.tx-w.x, tz=w.tz-w.z;
          const want=Math.atan2(tx,tz), turn=wrapPi(want-w.yaw);
          w.yaw+=Math.max(-TURN*dt, Math.min(TURN*dt, turn));
          // walk along the nose, not straight at the target — that is what makes the cone dodgeable
          const fwd=Math.max(0, Math.cos(turn));
          w.x+=Math.sin(w.yaw)*speed*fwd*dt; w.z+=Math.cos(w.yaw)*speed*fwd*dt; }
        for(const o of wardens){ if(o===w) continue; const ox=w.x-o.x, oz=w.z-o.z, od=Math.hypot(ox,oz);
          if(od>0.01 && od<1.8){ const push=(1.8-od)*1.6*dt; w.x+=ox/od*push; w.z+=oz/od*push; } }
        { const sx=w.x-CRYPT.x, sz=w.z-CRYPT.z, sd=Math.hypot(sx,sz);           // shoved out of the safe ground
          if(sd<SAFE_R){ const k=sd<0.01?1:SAFE_R/sd; w.x=CRYPT.x+sx*k; w.z=CRYPT.z+sz*k; } }
        w.x=Math.max(-FX+0.3,Math.min(FX-0.3,w.x)); w.z=Math.max(FZ0+0.3,Math.min(FZ1-0.3,w.z));
        w.obj.position.x=w.x; w.obj.position.z=w.z; w.obj.rotation.y=w.yaw;

        const chase=w.state==='chase';
        w.coneG.scale.set(range, range*0.45, range);
        w.cone.material.color.setHex(chase?0xff4040 : w.state==='alert'?0xffd24a : 0xffe9b0);
        w.cone.material.opacity=chase?0.22:(w.state==='alert'?0.17:0.11);
        w.lamp.color.setHex(chase?0xff5040 : w.state==='alert'?0xffd080 : 0xffd9a0);
        w.eyes.userData.mat.color.setHex(chase?0xff2020 : w.state==='alert'?0xffa020 : 0x963030);
        w.eyes.scale.setScalar(chase?1.25+Math.sin(t*12)*0.25:1);
        w.mark.visible = w.state!=='patrol';
        if(w.mark.visible){ w.mark.material.map = chase?texBang:texAsk;
          w.mark.position.y=3.0+Math.sin(t*9)*0.09; }
      }
      function pickPatrol(w){ // patrol the graves, with a slice of pure wandering so it never loops
        if(Math.random()<0.72){ const gv=graves[Math.floor(Math.random()*graves.length)];
          w.tx=gv.x+(Math.random()-0.5)*1.4; w.tz=gv.z+(Math.random()-0.5)*1.4; }
        else { w.tx=(Math.random()*2-1)*(FX-0.8); w.tz=FZ0+0.8+Math.random()*(FZ1-FZ0-1.6); }
        const sd=Math.hypot(w.tx-CRYPT.x, w.tz-CRYPT.z);
        if(sd<SAFE_R+0.4){ w.tx=CRYPT.x+(w.tx-CRYPT.x)/(sd||1)*(SAFE_R+0.4); w.tz=CRYPT.z+(w.tz-CRYPT.z)/(sd||1)*(SAFE_R+0.4); } }
      wardens.forEach(pickPatrol);

      // ---------------------------------------------------------------- loop
      function cleanup(){ done=true; cancelAnimationFrame(raf);
        window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku);
        joy&&joy.destroy(); miniEl.__pad=null;
        try{ texAsk.dispose(); texBang.dispose(); }catch(_){}
        dispose(); }

      sfx.go();
      function frame(now){ if(done) return;
        let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt; timeLeft-=dt; if(grace>0) grace-=dt;
        tf.style.width=(Math.max(0,timeLeft)/DUR*100)+'%';
        if(timeLeft<=0){ cleanup(); sfx.win(); resolve({score:banked, scoreText:banked+'💎'}); return; }

        if(thirdIn>0 && (thirdIn-=dt)<=0){ const gv=graves[Math.floor(Math.random()*3)];   // out of the back row
          const w=addWarden(gv.x, gv.z); w.rise=1.2; pickPatrol(w); sfx.bad(); noiseRing(gv.x,gv.z,4,0xff3a4a); }

        // ---- movement -------------------------------------------------
        const L=holdL||padL, R=holdR||padR, F=holdF||padF, B=holdB||padB, DIG=digHeld||padDig;
        padF=padB=padL=padR=padDig=false;
        let dx=(R?1:0)-(L?1:0), dz=(B?1:0)-(F?1:0);
        const wantMove=!!(dx||dz) && stun<=0;
        const speed=Math.max(2.9, 5.05 - hands*0.15);   // a fat haul is a slow haul
        if(wantMove){ const n=Math.hypot(dx,dz); dx/=n; dz/=n; fx2=dx; fz2=dz;
          px+=dx*speed*dt; pz+=dz*speed*dt; }
        if(stun>0){ stun-=dt; px+=kbx*dt; pz+=kbz*dt; const kd2=Math.pow(0.5,dt/0.12); kbx*=kd2; kbz*=kd2; }
        px=Math.max(-FX+0.3,Math.min(FX-0.3,px)); pz=Math.max(FZ0+0.3,Math.min(FZ1-0.3,pz));

        // ---- digging --------------------------------------------------
        const on=nearGrave();
        const digging = DIG && !!on && !wantMove && stun<=0;
        if(digTarget && digTarget!==on){ digTarget.barBg.visible=false; digTarget.barFg.visible=false; digTarget=null; }
        if(digging){ digTarget=on; const ti=TIERS[on.tier];
          on.prog=Math.min(1, on.prog + dt/ti.dig);
          on.barBg.visible=true; on.barFg.visible=true; on.barFg.scale.x=Math.max(0.001,on.prog);
          digNoise-=dt; if(digNoise<=0 && !ti.cursed){ digNoise=0.5; alertNoise(on.x,on.z,ti.noise*0.75); }
          if(on.prog>=1) collect(on); }
        else { digNoise=0;
          for(const gv of graves){ if(gv.prog>0 && gv!==digTarget){ gv.prog=Math.max(0, gv.prog-dt*0.45);
              if(gv.prog<=0){ gv.barBg.visible=false; gv.barFg.visible=false; } else { gv.barFg.scale.x=Math.max(0.001,gv.prog); } } } }
        digBtn.style.opacity = on ? '1' : '0.5';

        // ---- refill dug graves ---------------------------------------
        for(const gv of graves){ if(gv.open){ gv.refill-=dt;
          if(gv.refill<=0){ gv.open=false; gv.mound.visible=true; gv.hole.visible=false; setTier(gv, rollTier(gv.row)); } } }

        // ---- banking --------------------------------------------------
        if(hands>0 && Math.hypot(px-CRYPT.x, pz-CRYPT.z) < CRYPT_R) bank();

        // ---- scooping spilled loot ------------------------------------
        for(let i=coins.length-1;i>=0;i--){ const c=coins[i]; c.life-=dt; c.ph+=dt*3;
          c.m.position.y=0.3+Math.sin(c.ph)*0.07; c.m.rotation.y+=dt*3;
          if(c.m.material.opacity!=null) c.m.material.opacity=Math.min(1, c.life/1.6);
          if(Math.hypot(px-c.x, pz-c.z)<0.8 && stun<=0){ hands+=1; sfx.coin(); updHUD();
            scene.remove(c.m); c.m.material.dispose(); coins.splice(i,1); continue; }
          if(c.life<=0){ scene.remove(c.m); c.m.material.dispose(); coins.splice(i,1); } }

        // ---- robber presentation --------------------------------------
        rig.position.set(px,0,pz);
        if(fig) fig.rotation.y=Math.atan2(fx2,fz2);
        rig.rotation.z = stun>0 ? Math.sin(t*38)*0.16 : (digging ? 0.14 : 0);
        rig.position.y = digging ? -0.06+Math.abs(Math.sin(t*9))*0.06 : 0;
        const shown=Math.min(12,hands);
        for(let i=0;i<12;i++) carryGems[i].visible = i<shown;
        carry.rotation.y += dt*1.5; carry.position.y=1.85+Math.sin(t*2.4)*0.04;
        glowLight.intensity = hands>0 ? 0.35+Math.min(1.5, hands*0.13) : 0;

        // ---- wardens ---------------------------------------------------
        let anyChase=false;
        const safeNow = Math.hypot(px-CRYPT.x, pz-CRYPT.z) < SAFE_R-0.3;
        for(const w of wardens){ stepWarden(w, dt, digging, wantMove, safeNow); if(w.state==='chase') anyChase=true; }
        chased = anyChase ? Math.min(1,chased+dt*4) : Math.max(0,chased-dt*3);
        dangerEl.classList.toggle('on', chased>0.4);

        // ---- crypt + grave idle ----------------------------------------
        const pulse=0.75+Math.sin(t*3)*0.2;
        cryptLight.intensity = hands>0 ? 1.1+Math.min(1.4,hands*0.1)*pulse : 0.75;
        mawMat.opacity = hands>0 ? 0.45+0.35*pulse : 0.4;
        floorMat.opacity = hands>0 ? 0.5+0.35*pulse : 0.42;
        padMat.opacity = hands>0 ? 0.18+0.22*pulse : 0.14;
        safeMat.opacity = safeNow ? 0.16+0.1*pulse : 0.08;
        for(let i=0;i<graves.length;i++){ const gv=graves[i]; if(gv.open) continue;
          for(let k=0;k<3;k++){ const m=gv.wisps[k]; if(!m.visible) continue;
            const y=1.12+Math.sin(t*2.1+i*0.7+k*1.3)*0.15; m.position.y=y; gv.halos[k].position.y=y; }
          if(gv.curseRing.visible) gv.curseRing.material.opacity=0.28+Math.sin(t*4+i)*0.18; }

        // ---- fx --------------------------------------------------------
        for(let i=fx.length-1;i>=0;i--){ const e=fx[i]; e.life-=dt; const pr=1-e.life/e.max;
          e.m.scale.setScalar(0.25+pr*e.grow); e.m.material.opacity=Math.max(0,(1-pr)*0.55);
          if(e.life<=0){ scene.remove(e.m); e.m.material.dispose(); fx.splice(i,1); } }

        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
