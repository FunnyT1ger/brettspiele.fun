// Fluch-Sequenz (memory / Simon-says) — six grave-runes light up in a growing sequence.
// Repeat it back by tapping. Each level adds one more flash; one wrong rune ends the run.
// Score is how many levels you clear. No 3D.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).simon = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      const RUNES=['🔮','💀','🕯️','🦇','🕸️','⚰️'], COLORS=['#b060ff','#ff5a6a','#ffd24a','#4ad6ff','#8affc0','#ff9a3a'];
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="eyebrow">Fluch-Sequenz</div><h2 id="simTitle">Merke dir die Runen…</h2>
        <div class="sim-grid" id="simGrid">${RUNES.map((r,i)=>`<button class="sim-cell" data-i="${i}" style="--rc:${COLORS[i]}">${r}</button>`).join('')}</div>
        <div class="sim-msg" id="simMsg">Stufe 1</div>`;
      miniEl.classList.add('on');
      const grid=$('#simGrid'), title=$('#simTitle'), msg=$('#simMsg');
      const cells=[...grid.querySelectorAll('.sim-cell')];
      let seq=[], userPos=0, cleared=0, accept=false, done=false; const timers=[];
      function T(fn,ms){ const id=setTimeout(fn,ms); timers.push(id); return id; }
      function clearTs(){ timers.forEach(clearTimeout); timers.length=0; }
      function light(i,on){ cells[i].classList.toggle('lit',on); }
      function playSeq(){ accept=false; title.textContent='Merke dir die Runen…'; let k=0;
        const step=()=>{ if(done) return; if(k>=seq.length){ accept=true; userPos=0; title.textContent='Jetzt du!'; return; }
          const i=seq[k]; light(i,true); sfx.hop(); T(()=>{ light(i,false); T(()=>{ k++; step(); }, 200); }, 460); };
        T(step, 550); }
      function nextLevel(){ seq.push(Math.floor(Math.random()*RUNES.length)); msg.textContent='Stufe '+seq.length; playSeq(); }
      function pick(i){ if(!accept||done) return; light(i,true); T(()=>light(i,false),160);
        if(i!==seq[userPos]){ sfx.bad(); finish(true); return; }
        sfx.coin(); userPos++;
        if(userPos>=seq.length){ cleared++; accept=false; title.textContent='✅ Richtig!'; sfx.crystal(); T(nextLevel, 700); } }
      function finish(wrong){ if(done) return; done=true; accept=false; clearTs(); window.removeEventListener('keydown',onKey); miniEl.__pad=null;
        title.textContent='💀 Fehler!';
        const r={score:cleared, scoreText:cleared+' Stufen'};
        if(wrong) cc.defeatThen(()=>resolve(r), {sub:'Falsche Rune · '+cleared+' Stufen'});
        else { sfx.win(); resolve(r); } }
      cells.forEach(c=>c.addEventListener('pointerdown',e=>{e.preventDefault();pick(+c.dataset.i);}));
      const onKey=e=>{ const n=parseInt(e.key,10); if(n>=1&&n<=RUNES.length){ e.preventDefault(); pick(n-1); } };
      window.addEventListener('keydown',onKey);
      miniEl.__pad=null;
      T(nextLevel, 800);
    });
  };
})();
