// Turm-Flucht (vertical climb) — bounce up an endless tower of ledges while the lava creeps
// up from below. Steer ◀ / ▶ to land on the next ledge; miss and you drop into the fire.
// The higher you climb, the higher your score. 2D canvas.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).climb = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeCanvas } = cc;
    return new Promise(resolve=>{
      setMiniTheme('flee');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="scorebig cvscore" id="cvscore">0m</div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="lanebtns"><button class="lanebtn" id="lbL">◀</button><button class="lanebtn" id="lbR">▶</button></div>`;
      miniEl.classList.add('on');
      const scoreEl=$('#cvscore'); const {cv,ctx,W,H}=makeCanvas('mcv');
      const G=H*1.9, JUMP=H*0.95, PW=W*0.22, MOVE=W*0.9;
      let px=W/2, py=H*0.7, vy=0, cam=py-H*0.55, camStart=cam, creep=0, meters=0, done=false, raf=0, last=performance.now();
      let holdL=false,holdR=false,padL=false,padR=false, highY=py;
      const plats=[{x:px-PW/2,y:py+6,w:PW}];
      for(let i=0;i<16;i++){ highY-=60+Math.random()*55; plats.push({x:Math.random()*(W-PW), y:highY, w:PW}); }
      const onKey=e=>{ if(e.code==='ArrowLeft'){e.preventDefault();holdL=true;} else if(e.code==='ArrowRight'){e.preventDefault();holdR=true;} };
      const onKeyU=e=>{ if(e.code==='ArrowLeft')holdL=false; else if(e.code==='ArrowRight')holdR=false; };
      window.addEventListener('keydown',onKey); window.addEventListener('keyup',onKeyU);
      function hpr(id,set){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();set(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>set(false))); }
      hpr('#lbL',v=>padL=v); hpr('#lbR',v=>padR=v);
      miniEl.__pad={ left:()=>{ px-=W*0.08; }, right:()=>{ px+=W*0.08; } };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); window.removeEventListener('keyup',onKeyU); miniEl.__pad=null; }
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now;
        const inp=((holdR||padR)?1:0)-((holdL||padL)?1:0);
        px+=inp*MOVE*dt; if(px<0)px+=W; else if(px>W)px-=W;
        vy+=G*dt; py+=vy*dt;
        if(vy>0){ for(const pl of plats){ if(py>=pl.y && py<=pl.y+18 && px>pl.x-4 && px<pl.x+pl.w+4){ py=pl.y; vy=-JUMP; sfx.hop(); break; } } }
        cam=Math.min(cam, py-H*0.55);
        meters=Math.max(meters, Math.floor((camStart-cam)/(H*0.12)));
        // recycle platforms
        while(highY > cam-40){ highY-=60+Math.random()*55; plats.push({x:Math.random()*(W-PW), y:highY, w:PW}); }
        for(let i=plats.length-1;i>=0;i--){ if(plats[i].y>cam+H+60) plats.splice(i,1); }
        // lava
        creep += (H*0.02 + meters*H*0.0006)*dt; const lavaY=Math.max(H*0.1, H-creep);
        if(py-cam >= lavaY-4 || py-cam > H+30){ cleanup(); sfx.bad();
          // frozen 2D frame stays on screen under the banner — no GL context to lose here
          cc.defeatThen(()=>resolve({score:meters, scoreText:meters+'m'}), {sub:'Die Lava hat dich · '+meters+'m'}); return; }
        // draw
        ctx.clearRect(0,0,W,H);
        ctx.fillStyle='#c9bfa8';
        for(const pl of plats){ const sy=pl.y-cam; if(sy<-20||sy>H+20) continue; ctx.fillRect(pl.x, sy, pl.w, 12); }
        // lava
        const lg=ctx.createLinearGradient(0,lavaY,0,H); lg.addColorStop(0,'#ff8a20'); lg.addColorStop(1,'#a01800');
        ctx.fillStyle=lg; ctx.fillRect(0,lavaY,W,H-lavaY);
        ctx.fillStyle='rgba(255,180,80,.5)'; ctx.fillRect(0,lavaY-4,W,4);
        // player
        ctx.font='34px serif'; ctx.textAlign='center'; ctx.textBaseline='alphabetic'; ctx.fillText('🧗', px, py-cam);
        scoreEl.textContent=meters+'m';
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
