// Teufels-Hatz (3D) — the whole party runs down the crypt corridor side by side in three lanes;
// dodge the fireballs the devil hurls at you. Survive longer than everyone else.
// There is NO time limit: the devil just keeps throwing faster until nobody can keep up.
//
// Like Höllenflug this is a SHARED round, not a solo run: every other player (human or bot) is on
// screen as a ghostly runner flown by a dodging AI, each with a stamina target from DIFFS.flee.
// When YOU are hit the round does NOT end — a fat DEFEATED slams over the screen and you keep
// watching until the last runner is down (cc.defeat(), shared helper in play.html).
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).flee = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, REDUCE, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('flee');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">0.0s</div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="lanebtns"><button class="lanebtn" id="lbL">◀</button><button class="lanebtn" id="lbR">▶</button></div></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'); const {W,H}=miniSize();
      if(!window.THREE){ scoreEl.textContent='3D n/a'; setTimeout(()=>resolve({score:0,scoreText:'0.0s'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x160810); scene.fog=new T.Fog(0x160810, 9, 30);
      camera.position.set(0, 2.3, 4.6); camera.lookAt(0, 0.6, -9);
      const glow=new T.PointLight(0xff6a2a, 1.3, 16); glow.position.set(0,2,2); scene.add(glow);

      const LANES=[-1.7,0,1.7];
      // No time limit. The pace climbs without a ceiling (the curve bends upwards), so the flight
      // time of a fireball eventually drops below anyone's reaction time: ~0.55 s at 25 s,
      // ~0.3 s at 45 s, ~0.2 s at 65 s. The round ends when the last runner is down.
      const SPEED0=12;
      function paceAt(s){ return 1+s*0.05+s*s*0.0006; }
      const PZ=0.35;       // the human's collision depth; the ghosts sit further up the corridor
      const HITX=0.72;     // a fireball hits whatever is within this much of its lane centre —
                           // the same test for the player and every ghost, so nobody is handicapped
      // corridor
      const floorMat=new T.MeshStandardMaterial({color:0x2a1016, roughness:1});
      const floor=new T.Mesh(new T.PlaneGeometry(7,160), floorMat); floor.rotation.x=-Math.PI/2; floor.position.set(0,0,-52); scene.add(floor);
      const wallMat=new T.MeshStandardMaterial({color:0x1a0a10, roughness:1});
      [-3.2,3.2].forEach(x=>{ const w=new T.Mesh(new T.PlaneGeometry(160,8), wallMat); w.rotation.y=x<0?Math.PI/2:-Math.PI/2; w.position.set(x,3,-52); scene.add(w); });
      // lane seams
      const seamMat=new T.MeshStandardMaterial({color:0x3a1820, emissive:0x3a1820, emissiveIntensity:0.4});
      [-0.85,0.85].forEach(x=>{ const s=new T.Mesh(new T.PlaneGeometry(0.06,160), seamMat); s.rotation.x=-Math.PI/2; s.position.set(x,0.01,-52); scene.add(s); });

      // ---- the corridor streams past: wall torches + floor dashes recycle towards the camera, so
      //      the whole pack reads as RUNNING (nothing actually travels in z but the fireballs) ----
      const torchGeo=new T.SphereGeometry(0.17,8,7);
      const torchMat=new T.MeshStandardMaterial({color:0xff9a3a, emissive:0xff6a1a, emissiveIntensity:1.5});
      const dashGeo=new T.PlaneGeometry(0.5,1.5);
      const dashMat=new T.MeshStandardMaterial({color:0x50202a, emissive:0x3a1016, emissiveIntensity:0.5});
      const SCROLL_Z0=-40, SCROLL_LEN=48;   // recycle window
      const scrollers=[];
      for(let i=0;i<10;i++){ const zz=SCROLL_Z0+i*(SCROLL_LEN/10);
        [-3.05,3.05].forEach(sx=>{ const m=new T.Mesh(torchGeo,torchMat); m.position.set(sx,2.5,zz); scene.add(m); scrollers.push(m); }); }
      for(let i=0;i<12;i++){ const zz=SCROLL_Z0+i*(SCROLL_LEN/12);
        [-2.45,2.45].forEach(sx=>{ const m=new T.Mesh(dashGeo,dashMat); m.rotation.x=-Math.PI/2; m.position.set(sx,0.02,zz); scene.add(m); scrollers.push(m); }); }

      // ---- runners: the human up front, every other player as a translucent ghost ahead of them ----
      // Forcing the stride: makeFigure registers with the central idle/walk ticker, which decides
      // "moving" from world movement — and nobody here moves in world space, so everyone would
      // stand still. We take the mixer off that ticker (userData.anim=null) and drive the walk
      // clip ourselves; a downed runner simply stops being updated and freezes mid-stumble.
      function mkRunner(q, ghost){
        const grp=new T.Group(); let fig=null, anim=null;
        try{ if(makeFigure) fig=makeFigure(q); }catch(e){ fig=null; }
        if(fig){ fig.rotation.y=Math.PI; fig.scale.setScalar(ghost?0.85:0.95); grp.add(fig);
          const ud=fig.userData; if(ud&&ud.anim){ anim=ud.anim; ud.anim=null; if(anim.setBase) anim.setBase(ud.walkClip); }
          if(ghost) fig.traverse(n=>{ if(n.material){ (Array.isArray(n.material)?n.material:[n.material]).forEach(m=>{ m.transparent=true; m.opacity=0.55; }); } });
        } else {
          grp.add(new T.Mesh(new T.SphereGeometry(0.4,16,14), new T.MeshStandardMaterial({color:(q.hex!=null?q.hex:0xcccccc), transparent:!!ghost, opacity:ghost?0.55:1})));
        }
        return {grp, fig, anim};
      }
      const player=new T.Group(); const me=mkRunner(p,false); player.add(me.grp); scene.add(player);

      const tagTex=[];
      function nameTag(q){ const c=document.createElement('canvas'); c.width=256; c.height=64; const g2=c.getContext('2d');
        const tx=new T.CanvasTexture(c); tagTex.push(tx);
        const s=new T.Sprite(new T.SpriteMaterial({map:tx, transparent:true, depthTest:false})); s.scale.set(2.0,0.5,1); s.position.set(0,1.5,0);
        function draw(txt){ g2.clearRect(0,0,256,64);
          g2.font='700 30px system-ui,sans-serif'; g2.textAlign='center'; g2.textBaseline='middle';
          g2.lineWidth=6; g2.strokeStyle='rgba(0,0,0,.7)'; g2.strokeText(txt,128,34);
          g2.fillStyle=q.color||'#e8e0ff'; g2.fillText(txt,128,32); tx.needsUpdate=true; }
        draw((q.cpu?'🤖 ':'')+(q.name||'')); return {sprite:s, draw};
      }
      // A runner's whole behaviour comes out of ONE skill number (DIFFS.fleeSkill via cc.botSkill):
      //   react  how many seconds before impact it starts side-stepping (early = safe)
      //   steer  how fast it actually crosses the lane once it decided
      //   wrong  chance it picks the wrong escape lane
      //   think  decision cooldown — a reaction time, not per-frame twitching
      function persona(skill){ const s=Math.max(0.15, Math.min(1, skill));
        return { skill:s, react:0.20+0.42*s, steer:8+7*s, wrong:(1-s)*0.30, think:0.20-0.13*s }; }
      const others=(cc.roster?cc.roster():[]).filter(q=>q && q.id!==p.id);
      const ghosts=others.map((q,i)=>{
        const r=mkRunner(q,true);
        const tag=nameTag(q); r.grp.add(tag.sprite);
        const lane=1+((i%2)?1:-1)*((i<2)?1:0);                       // spread over the lanes at the start
        const xOff=[-0.5,0.5,-0.25,0.25][i%4];                         // nudge apart so nobody hides behind anybody
        const z=-4.2-i*2.8;                                           // staggered up the corridor: they meet each fireball before you do
        const x=LANES[Math.max(0,Math.min(2,lane))]+xOff;
        r.grp.position.set(x, 0, z); scene.add(r.grp);
        const tgt=(cc.botTargets && cc.botTargets[q.id]!=null) ? cc.botTargets[q.id] : (7+Math.random()*11);
        const skl=(cc.botSkill && cc.botSkill[q.id]!=null) ? cc.botSkill[q.id] : 0.6;
        return Object.assign({ id:q.id, name:q.name, color:q.color, cpu:!!q.cpu, grp:r.grp, fig:r.fig, anim:r.anim, tag,
          lane:Math.max(0,Math.min(2,lane)), xOff, z, x, dead:false, deadAt:0, tumble:0, decT:Math.random()*0.15, target:tgt }, persona(skl));
      });
      const rivalRec={};      // id -> seconds survived, kept after the figure is cleared away
      function aliveGhosts(){ let n=0; for(const g of ghosts) if(!g.dead) n++; return n; }
      function buildRivals(){ const out={};
        for(const g of ghosts){ if(!g.cpu) continue;                  // other humans play their own round — their real score comes from that
          const s=g.dead?rivalRec[g.id]:t; out[g.id]={score:s, scoreText:s.toFixed(1)+'s'}; }
        return out; }
      function liveList(){ return ghosts.map(g=>({name:g.name, color:g.color, out:g.dead})); }

      const ballMat=new T.MeshStandardMaterial({color:0xff7a1a, emissive:0xff5a10, emissiveIntensity:1.1, roughness:0.4});
      const ballGeo=new T.SphereGeometry(0.42,14,12);
      let balls=[];   // {mesh, lane, pz}

      // the devil, looming ahead
      const devil=new T.Group();
      const dMat=new T.MeshStandardMaterial({color:0x6a1020, roughness:0.6, emissive:0x400810, emissiveIntensity:0.6});
      const dHead=new T.Mesh(new T.SphereGeometry(0.7,16,14), dMat); devil.add(dHead);
      [[-0.4,0.7],[0.4,0.7]].forEach(([x,y])=>{ const horn=new T.Mesh(new T.ConeGeometry(0.14,0.5,8), dMat); horn.position.set(x,y,0); horn.rotation.z=x<0?0.4:-0.4; devil.add(horn); });
      const dEyeMat=new T.MeshStandardMaterial({color:0xffdd33, emissive:0xffaa00, emissiveIntensity:1.2});
      [[-0.25,0.05],[0.25,0.05]].forEach(([x,y])=>{ const e=new T.Mesh(new T.SphereGeometry(0.1,10,8),dEyeMat); e.position.set(x,y,0.6); devil.add(e); });
      devil.position.set(0,2.4,-16); scene.add(devil);

      let lane=1, done=false, over=false, raf=0, last=0, t=0, spawnT=0, speed=SPEED0;
      let pDead=false, pTime=0, pTumble=0, banner=null;
      function move(d){ if(done||pDead) return; const n=Math.max(0,Math.min(2,lane+d)); if(n!==lane){ lane=n; sfx.hop(); } }
      const onKey=e=>{ if(e.code==='ArrowLeft'){e.preventDefault();move(-1);} else if(e.code==='ArrowRight'){e.preventDefault();move(1);} };
      window.addEventListener('keydown',onKey);
      cv.addEventListener('pointerdown',e=>{ e.preventDefault(); const r=cv.getBoundingClientRect(); move((e.clientX-r.left)<r.width/2?-1:1); });
      $('#lbL').addEventListener('pointerdown',e=>{e.preventDefault();move(-1);});
      $('#lbR').addEventListener('pointerdown',e=>{e.preventDefault();move(1);});
      miniEl.__pad={ left:()=>move(-1), right:()=>move(1) };

      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); miniEl.__pad=null;
        tagTex.forEach(x=>{ try{ x.dispose(); }catch(_){} }); dispose(); }
      // One exit for every ending (hit and nobody left, watched the field out, skipped): the
      // human's score is always the time THEY lasted — watching on afterwards never changes it.
      function finish(){ if(over) return; over=true; const rivals=buildRivals();
        const s=pDead?pTime:t;
        cleanup(); resolve({score:s, scoreText:s.toFixed(1)+'s', rivals});
      }
      // The human went down. Nothing ends — freeze their clock, slam DEFEATED over the screen and
      // keep the round running so they can watch the rest of the pack fall.
      function defeatPlayer(){
        if(pDead) return; pDead=true; pTime=t; sfx.bad();
        me.anim=null;                                                 // freeze the stride mid-stumble
        scoreEl.textContent='☠ '+t.toFixed(1)+'s';
        if(aliveGhosts()===0){ setTimeout(finish, 1300); }            // nobody left to watch — the slam is just a beat
        // without the shared helper (older play.html) you simply keep watching, banner-less
        if(cc.defeat) banner=cc.defeat({ sub:aliveGhosts()?('Noch im Rennen: '+aliveGhosts()):'Alle erledigt',
          live:liveList(), skipAfter:1800, onSkip:finish });
      }
      function killGhost(g){ if(g.dead) return; g.dead=true; g.deadAt=t; rivalRec[g.id]=t; g.anim=null;
        g.tag.draw('☠ '+t.toFixed(1)+'s');
        if(banner){ banner.setLive(liveList()); banner.setSub(aliveGhosts()?('Noch im Rennen: '+aliveGhosts()):'Alle erledigt'); }
        if(pDead && aliveGhosts()===0) setTimeout(finish, 1200);
      }

      // ---- ghost AI: would a fireball hit me if I committed to lane l? ----
      // Predicts the glide (where will I BE when the ball arrives, not where am I now) and only
      // sees balls closer than `react` seconds. Judging by the current x made a runner flip back
      // mid-sidestep and walk into the ball it was dodging. Returns seconds until the hit, or Infinity.
      function hitIn(g, l, react){ const tx=LANES[l]+g.xOff; let best=Infinity;
        for(const b of balls){ const dz=g.z-b.mesh.position.z; if(dz<=0) continue;   // already behind me
          const tti=dz/speed; if(tti>react || tti>=best) continue;
          const xAt=tx+(g.x-tx)*Math.exp(-g.steer*tti);
          if(Math.abs(LANES[b.lane]-xAt)<HITX+0.12) best=tti; }
        return best; }
      function thinkGhost(g, dt){
        g.decT-=dt; if(g.decT>0) return; g.decT=g.think;
        const tired=t>=g.target, doomed=t>=g.target+2.2;
        if(doomed){   // stamina gone: it stops fleeing and drifts into the next fireball — a
                      // visible mistake, not a teleport, so the pack thins out plausibly
          let nb=null, ndz=1e9;
          for(const b of balls){ const dz=g.z-b.mesh.position.z; if(dz<=0.4) continue; if(dz<ndz){ ndz=dz; nb=b; } }
          if(nb && Math.abs(nb.lane-g.lane)<=1) g.lane=nb.lane;
          return;
        }
        const react=tired?0.10:g.react;                               // tired = reacts far too late
        const cur=hitIn(g, g.lane, react);
        if(cur===Infinity) return;                                    // nothing coming for the lane I'm heading to
        const opts=[g.lane-1,g.lane+1].filter(l=>l>=0&&l<=2);
        let pick=g.lane;
        if(Math.random()<g.wrong) pick=opts[Math.floor(Math.random()*opts.length)];
        else { let bestT=cur;                                         // stay put unless a neighbour lane buys more time
          for(const l of opts){ const c=hitIn(g, l, react); if(c>bestT){ bestT=c; pick=l; } } }
        g.lane=pick;
      }

      // dt guard: the first rAF can carry a timestamp from BEFORE the WebGL setup finished
      // (negative dt), which would fling the first fireballs backwards out of the corridor.
      function frame(now){ if(done) return; if(!last) last=now; let dt=(now-last)/1000; last=now;
        if(!(dt>0)) dt=0; else if(dt>0.05) dt=0.05;
        t+=dt;                                                        // the clock runs on while you spectate
        const pace=paceAt(t); speed=SPEED0*pace;
        const every=Math.max(0.26,0.6-t*0.012);                      // the volleys tighten too
        const stride=dt*Math.min(2.4,0.8+pace*0.2);                  // legs speed up with the corridor

        // player lane glide (locked once you're down)
        if(!pDead){ const px=LANES[lane]; player.position.x+=(px-player.position.x)*Math.min(1,dt*14);
          player.rotation.z=(px-player.position.x)*0.25;
          if(me.anim) me.anim.mixer.update(stride);
        } else { pTumble=Math.min(1,pTumble+dt*2.6);                  // thrown to the ground, stays visible
          player.rotation.x=-1.45*pTumble; player.rotation.z*= (1-Math.min(1,dt*3)); player.position.y=-0.05*pTumble;
          // ease the camera back so the survivors are all in shot
          camera.position.y+=(3.3-camera.position.y)*Math.min(1,dt*1.2);
          camera.position.z+=(6.4-camera.position.z)*Math.min(1,dt*1.2);
          camera.lookAt(0,0.8,-9);
        }

        // corridor scroll — the fireballs are thrown faster than the floor rushes past
        for(const m of scrollers){ m.position.z+=speed*0.5*dt; if(m.position.z>6) m.position.z-=SCROLL_LEN; }

        spawnT-=dt; if(spawnT<=0){ spawnT=every; const ln=Math.floor(Math.random()*3);
          const b=new T.Mesh(ballGeo, ballMat); b.position.set(LANES[ln],0.9,-16); scene.add(b); balls.push({mesh:b,lane:ln,pz:-16}); }
        devil.position.x=Math.sin(t*3)*0.6; devil.rotation.z=Math.sin(t*5)*0.05;

        // ghosts: decide, glide, run
        for(const g of ghosts){
          if(!g.dead){ thinkGhost(g, dt);
            g.x+=(LANES[g.lane]+g.xOff-g.x)*Math.min(1,dt*g.steer);
            g.grp.position.x=g.x; g.grp.rotation.z=(LANES[g.lane]+g.xOff-g.x)*0.25;
            if(g.anim) g.anim.mixer.update(stride);
          } else { g.tumble=Math.min(1,g.tumble+dt*2.4);
            g.grp.rotation.x=-1.4*g.tumble; g.grp.position.y=-0.05*g.tumble;
            if(g.tumble>=1 && t-g.deadAt>2.2 && g.grp.visible) g.grp.visible=false;   // clears the view once it has been seen
          }
        }

        // fireballs: move, then check what they crossed this frame (same test for everyone)
        for(const b of balls){ b.pz=b.mesh.position.z; b.mesh.position.z+=speed*dt; b.mesh.rotation.x+=dt*8;
          const bz=b.mesh.position.z, bx=LANES[b.lane];
          for(const g of ghosts){ if(g.dead) continue;
            if(b.pz<=g.z && bz>g.z && Math.abs(bx-g.x)<HITX) killGhost(g); }
          if(!pDead && b.pz<=PZ && bz>PZ && Math.abs(bx-player.position.x)<HITX) defeatPlayer();
        }
        for(let i=balls.length-1;i>=0;i--){ if(balls[i].mesh.position.z>5){ scene.remove(balls[i].mesh); balls.splice(i,1); } }

        glow.position.set(pDead?0:player.position.x,2,2);
        if(!pDead) scoreEl.textContent=t.toFixed(1)+'s';
        renderer.render(scene,camera); raf=requestAnimationFrame(frame);
      }
      raf=requestAnimationFrame(frame);
    });
  };
})();
