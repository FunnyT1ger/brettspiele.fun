// Geisterjagd (3D) — your figure stands at the front; bats and skulls swarm out of the
// depths toward you. Slide left/right and fire glowing bolts.
//
// Score = hits x accuracy. Counting raw hits alone made holding the trigger down the single
// best strategy, because a miss cost nothing. Pure accuracy would be worse still (one shot,
// one hit = 100%), so the two are multiplied: you need volume AND a steady trigger finger.
// Accuracy is shown live next to the hit count so the cost of spraying is never a surprise.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).shoot = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('shoot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">🎯 <span id="shHits">0</span><span class="accq" id="shAcc">—</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="shootctl"><button class="lanebtn" id="lbL">◀</button>
          <button class="firebtn" id="fireBtn">FEUER 🔫</button>
          <button class="lanebtn" id="lbR">▶</button></div></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'), hitsEl=$('#shHits'), accEl=$('#shAcc'); const {W,H}=miniSize();
      if(!window.THREE){ scoreEl.textContent='3D n/a'; setTimeout(()=>resolve({score:0,scoreText:'0💥'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x08161e); scene.fog=new T.Fog(0x08161e, 12, 34);
      camera.position.set(0, 2.6, 5.2); camera.lookAt(0, 1.0, -10);
      const muzzle=new T.PointLight(0x4ad6ff, 0, 10); muzzle.position.set(0,1.4,3); scene.add(muzzle);

      const floorMat=new T.MeshStandardMaterial({color:0x0f2530, roughness:1});
      const floor=new T.Mesh(new T.PlaneGeometry(16,160), floorMat); floor.rotation.x=-Math.PI/2; floor.position.set(0,0,-50); scene.add(floor);

      const XMIN=-2.6, XMAX=2.6, PZ=3.2;
      const player=new T.Group();
      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      if(fig){ fig.rotation.y=Math.PI; fig.scale.setScalar(0.95); player.add(fig); }
      else { player.add(new T.Mesh(new T.SphereGeometry(0.4,16,14), new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xcccccc)}))); }
      player.position.set(0,0,PZ); scene.add(player);

      const foeMat=new T.MeshStandardMaterial({color:0x3a2a4a, roughness:0.8, emissive:0x201530, emissiveIntensity:0.5});
      const eyeMat=new T.MeshStandardMaterial({color:0xff4a6a, emissive:0xff2a4a, emissiveIntensity:1});
      const foeGeo=new T.SphereGeometry(0.5,14,12);
      function makeFoe(){ const g=new T.Group(); const b=new T.Mesh(foeGeo, foeMat); b.scale.set(1,0.85,1); g.add(b);
        [[-0.18,0.05],[0.18,0.05]].forEach(([x,y])=>{ const e=new T.Mesh(new T.SphereGeometry(0.09,8,8),eyeMat); e.position.set(x,y,0.42); g.add(e); }); return g; }
      const boltMat=new T.MeshStandardMaterial({color:0x9ff0ff, emissive:0x4ad6ff, emissiveIntensity:1.4});
      const boltGeo=new T.SphereGeometry(0.14,8,8);

      let foes=[], bolts=[], dir=0, done=false, raf=0, last=performance.now(), t=0, spawnT=0, fireCd=0; const CAP=25;
      // A shot counts as resolved once it either hits or flies off the far end; bolts still in
      // the air when the round ends are neither, so a last-second shot can't dent your quota.
      let hits=0, misses=0;
      function accuracy(){ const r=hits+misses; return r ? hits/r : 1; }
      function points(){ return Math.round(hits*accuracy()); }
      function updHUD(flashMiss){ const a=accuracy(), any=(hits+misses)>0;
        hitsEl.textContent=hits;
        accEl.textContent = any ? Math.round(a*100)+'%' : '—';
        accEl.style.color = !any ? '#9a90a6' : a>=0.8 ? '#8fe0a8' : a>=0.55 ? '#ffd24a' : '#ff6a6a';
        if(flashMiss){ accEl.classList.remove('flash'); void accEl.offsetWidth; accEl.classList.add('flash'); } }
      function setDir(d){ dir=d; }
      function fire(){ if(done||fireCd>0) return; const b=new T.Mesh(boltGeo, boltMat);
        b.position.set(player.position.x,1.2,PZ-0.4); scene.add(b); bolts.push(b); fireCd=0.16; sfx.hop(); muzzle.intensity=1.4; }
      const onKey=e=>{ if(e.code==='ArrowLeft'){e.preventDefault();setDir(-1);} else if(e.code==='ArrowRight'){e.preventDefault();setDir(1);}
        else if(e.code==='Space'||e.code==='ArrowUp'){e.preventDefault();fire();} };
      const onKeyUp=e=>{ if((e.code==='ArrowLeft'&&dir<0)||(e.code==='ArrowRight'&&dir>0)) setDir(0); };
      window.addEventListener('keydown',onKey); window.addEventListener('keyup',onKeyUp);
      const press=(el,d)=>{ el.addEventListener('pointerdown',e=>{e.preventDefault();setDir(d);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>{ if((d<0&&dir<0)||(d>0&&dir>0)) setDir(0); })); };
      press($('#lbL'),-1); press($('#lbR'),1);
      $('#fireBtn').addEventListener('pointerdown',e=>{e.preventDefault();fire();});
      cv.addEventListener('pointerdown',e=>{e.preventDefault();fire();});
      miniEl.__pad={ left:()=>{ player.position.x=Math.max(XMIN,player.position.x-0.32); }, right:()=>{ player.position.x=Math.min(XMAX,player.position.x+0.32); }, act:fire };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); window.removeEventListener('keyup',onKeyUp); miniEl.__pad=null; dispose(); }
      function finish(hit){ if(done) return;
        const pct=Math.round(accuracy()*100), sc=points();
        const r={score:sc, scoreText:sc+'💥 · '+pct+'%'};
        updHUD(false);
        if(!hit){ cleanup(); sfx.win(); resolve(r); return; }
        done=true; cancelAnimationFrame(raf); sfx.bad();     // freeze; the GL context stays under the banner
        cc.defeatThen(()=>{ cleanup(); resolve(r); }, {sub:'Erwischt · '+hits+' Treffer · '+pct+'%'}); }
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt; fireCd-=dt;
        if(muzzle.intensity>0) muzzle.intensity=Math.max(0,muzzle.intensity-dt*6);
        if(t>=CAP){ finish(false); return; }
        player.position.x=Math.max(XMIN,Math.min(XMAX, player.position.x+dir*5*dt));
        const fall=5*(1+t*0.05), every=Math.max(0.5,1.1-t*0.02);
        spawnT-=dt; if(spawnT<=0){ spawnT=every; const g=makeFoe(); g.position.set(XMIN+Math.random()*(XMAX-XMIN),1.1,-26); scene.add(g); foes.push(g); }
        bolts.forEach(b=> b.position.z-=22*dt);
        for(let i=bolts.length-1;i>=0;i--){ if(bolts[i].position.z<-28){ scene.remove(bolts[i]); bolts.splice(i,1); misses++; updHUD(true); } }
        for(let fi=foes.length-1; fi>=0; fi--){ const g=foes[fi]; g.position.z+=fall*dt; g.rotation.y+=dt*3; g.position.y=1.1+Math.sin((t+fi)*4)*0.15;
          let hit=false;
          for(let bi=bolts.length-1; bi>=0; bi--){ const b=bolts[bi];
            if(Math.abs(b.position.z-g.position.z)<0.8 && Math.abs(b.position.x-g.position.x)<0.7){ hit=true; scene.remove(b); bolts.splice(bi,1); break; } }
          if(hit){ scene.remove(g); foes.splice(fi,1); hits++; sfx.coin(); updHUD(false); continue; }
          if(g.position.z>PZ-0.5){ if(Math.abs(g.position.x-player.position.x)<0.9){ finish(true); return; } scene.remove(g); foes.splice(fi,1); } }
        renderer.render(scene,camera); raf=requestAnimationFrame(frame);
      }
      raf=requestAnimationFrame(frame);
    });
  };
})();
