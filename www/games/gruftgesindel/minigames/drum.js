// Toten-Trommel (rhythm) — skulls tumble down three lanes toward the beat line. Hit the
// matching lane the moment a skull crosses the line. Clean hits build a combo; misses break
// it. Score is your total. 2D canvas.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).drum = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeCanvas } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="scorebig cvscore" id="cvscore">0</div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="lanebtns"><button class="lanebtn" id="lb0">🥁</button><button class="lanebtn" id="lb1">🥁</button><button class="lanebtn" id="lb2">🥁</button></div>`;
      miniEl.classList.add('on');
      const scoreEl=$('#cvscore'); const {cv,ctx,W,H}=makeCanvas('mcv');
      const DUR=32, laneN=3, HITY=H*0.82, HITWIN=Math.max(28,H*0.06), FALL=H*0.5;
      const laneX=i=>W*(i+0.5)/laneN;
      let notes=[], score=0, combo=0, best=0, done=false, raf=0, last=performance.now(), t=0, spawnT=0, flash=[0,0,0];
      function spawn(){ notes.push({lane:Math.floor(Math.random()*laneN), y:-40, hit:false}); }
      function hitLane(i){ if(done) return; flash[i]=0.16; let bi=-1, bd=1e9;
        for(let k=0;k<notes.length;k++){ const n=notes[k]; if(n.lane!==i||n.hit) continue; const d=Math.abs(n.y-HITY); if(d<bd){bd=d;bi=k;} }
        if(bi>=0 && bd<HITWIN){ notes[bi].hit=true; combo++; best=Math.max(best,combo); score+=10+Math.min(20,combo); sfx.coin(); }
        else { combo=0; sfx.hop(); } }
      const keymap={ 'a':0,'s':1,'d':2,'ArrowLeft':0,'ArrowDown':1,'ArrowRight':2 };
      const onKey=e=>{ const k=(e.key in keymap)?keymap[e.key]:(e.code==='ArrowLeft'?0:e.code==='ArrowDown'?1:e.code==='ArrowRight'?2:-1);
        if(k>=0){ e.preventDefault(); hitLane(k); } };
      window.addEventListener('keydown',onKey);
      for(let i=0;i<laneN;i++) $('#lb'+i).addEventListener('pointerdown',e=>{e.preventDefault();hitLane(i);});
      miniEl.__pad={ left:()=>hitLane(0), act:()=>hitLane(1), right:()=>hitLane(2) };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); miniEl.__pad=null; }
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        spawnT-=dt; const rate=Math.max(0.34,0.62-t*0.006); if(spawnT<=0 && t<DUR-1){ spawnT=rate; spawn(); }
        for(const n of notes){ n.y+=FALL*dt; }
        notes=notes.filter(n=>{ if(n.hit) return false; if(n.y>HITY+HITWIN+12){ combo=0; return false; } return true; });
        for(let i=0;i<3;i++) if(flash[i]>0) flash[i]-=dt;
        // draw
        ctx.clearRect(0,0,W,H);
        for(let i=0;i<laneN;i++){ ctx.fillStyle=i%2?'rgba(255,255,255,.03)':'rgba(255,255,255,.06)'; ctx.fillRect(W*i/laneN,0,W/laneN,H);
          if(flash[i]>0){ ctx.fillStyle='rgba(180,120,255,'+(flash[i]/0.16*0.35)+')'; ctx.fillRect(W*i/laneN,0,W/laneN,H); } }
        ctx.strokeStyle='#b090ff'; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(0,HITY); ctx.lineTo(W,HITY); ctx.stroke();
        for(let i=0;i<laneN;i++){ ctx.globalAlpha=.5; ctx.beginPath(); ctx.arc(laneX(i),HITY,22,0,7); ctx.strokeStyle='#c9b0ff'; ctx.lineWidth=3; ctx.stroke(); ctx.globalAlpha=1; }
        ctx.font=Math.round(Math.min(W/laneN,64))*0.7+'px serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
        for(const n of notes){ if(n.hit) continue; ctx.fillText('💀', laneX(n.lane), n.y); }
        scoreEl.textContent=score+(combo>2?'  🔥'+combo:'');
        if(t>=DUR && notes.filter(n=>!n.hit).length===0){ cleanup(); sfx.win(); resolve({score, scoreText:score+'🎵'}); return; }
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
