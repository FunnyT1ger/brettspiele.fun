// Seelen-Angeln (timing) — cast into the cursed pond and strike when the bobber sweeps
// through the glowing centre band. The closer to the middle, the fatter the soul. Reel in
// as many as you can before time runs out. Pure timing, no 3D.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).fish = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme } = cc;
    return new Promise(resolve=>{
      setMiniTheme('shoot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="tim-wrap">
          <div class="tim-head"><span id="fTime">⏱ 30s</span><span id="fScore">👻 0</span></div>
          <div class="tim-track"><div class="tim-zone"></div><div class="tim-needle" id="fNeedle"></div></div>
          <div class="tim-msg" id="fMsg">🎣 Tippe, wenn der Schwimmer in der Mitte ist!</div>
          <button class="firebtn tim-btn" id="fireBtn">ANSCHLAG 🎣</button>
        </div>`;
      miniEl.classList.add('on');
      const needle=$('#fNeedle'), timeEl=$('#fTime'), scoreEl=$('#fScore'), msg=$('#fMsg'); const fireBtn=$('#fireBtn');
      const DUR=30; let score=0, pos=0, dir=1, speed=0.9, cool=0, done=false, raf=0, last=performance.now(), left=DUR;
      function strike(){ if(done||cool>0) return; const d=Math.abs(pos-50);
        let v=0; if(d<7)v=3; else if(d<15)v=2; else if(d<24)v=1;
        if(v>0){ score+=v; cool=0.45; sfx.coin(); if(v===3) sfx.crystal();
          msg.textContent = v===3?'🐟 Fette Seele! +3':(v===2?'👻 Gute Seele +2':'🫧 Kleine Seele +1'); }
        else { cool=0.5; sfx.bad(); msg.textContent='💨 Daneben!'; }
        speed=Math.min(2.4, speed+0.05); }
      const onKey=e=>{ if(e.code==='Space'||e.key===' '||e.key==='Enter'){ e.preventDefault(); strike(); } };
      window.addEventListener('keydown',onKey);
      fireBtn.addEventListener('pointerdown',e=>{e.preventDefault();strike();});
      miniEl.__pad={ act:()=>strike() };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); miniEl.__pad=null; }
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; left-=dt;
        if(cool>0)cool-=dt;
        pos+=dir*speed*60*dt; if(pos>=100){pos=100;dir=-1;} else if(pos<=0){pos=0;dir=1;}
        needle.style.left=pos+'%'; timeEl.textContent='⏱ '+Math.ceil(Math.max(0,left))+'s'; scoreEl.textContent='👻 '+score;
        if(left<=0){ cleanup(); sfx.win(); resolve({score, scoreText:score+'👻'}); return; }
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
