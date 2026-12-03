// Kürbis-Bombe (hot-potato) — the lit pumpkin bomb lands in your hands with a burning fuse.
// Tap to fling it on before it blows. It ricochets back off a rival a moment later with an
// ever-shorter fuse. Blow up three times and you're out. Score is how many throws you survive.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).bomb = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme } = cc;
    return new Promise(resolve=>{
      setMiniTheme('flee');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="bomb-wrap">
          <div class="bomb-info"><span id="bLives">❤❤❤</span><span id="bThrows">0 Würfe</span></div>
          <div class="bomb-emoji" id="bEmoji">🎃</div>
          <div class="bomb-fuse"><i id="bFuse"></i></div>
          <div class="bomb-msg" id="bMsg">Gleich geht's los…</div>
          <button class="firebtn bomb-btn" id="fireBtn">WEITER! 🎃</button>
        </div>`;
      miniEl.classList.add('on');
      const emoji=$('#bEmoji'), fuse=$('#bFuse'), msg=$('#bMsg'), livesEl=$('#bLives'), throwsEl=$('#bThrows'), fireBtn=$('#fireBtn');
      let lives=3, throws=0, state='wait', fuseLeft=1, fuseDur=2.2, awayLeft=0, boomLeft=0, done=false, raf=0, last=performance.now();
      function newFuse(){ fuseDur=Math.max(0.7, 2.2-throws*0.07); fuseLeft=fuseDur; }
      function toHold(){ state='hold'; newFuse(); emoji.textContent='🎃'; emoji.classList.add('hot'); msg.textContent='Wirf sie weiter!'; }
      function toAway(){ state='away'; awayLeft=0.55+Math.random()*0.9; emoji.classList.remove('hot'); emoji.textContent='👻'; msg.textContent='Gegner hat die Bombe…'; }
      function throwIt(){ if(done||state!=='hold') return; throws++; sfx.hop(); toAway(); }
      function boom(){ lives--; sfx.bad(); state='boom'; boomLeft=0.9; emoji.textContent='💥'; emoji.classList.remove('hot');
        msg.textContent='💥 Bumm! '+(lives>0?'Noch '+lives+' Leben':'Aus!'); }
      const onKey=e=>{ if(e.code==='Space'||e.key===' '||e.key==='Enter'){ e.preventDefault(); throwIt(); } };
      window.addEventListener('keydown',onKey);
      fireBtn.addEventListener('pointerdown',e=>{e.preventDefault();throwIt();});
      miniEl.__pad={ act:()=>throwIt() };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey); miniEl.__pad=null; }
      let waitLeft=0.9;
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now;
        if(state==='wait'){ waitLeft-=dt; if(waitLeft<=0) toHold(); }
        else if(state==='hold'){ fuseLeft-=dt; if(fuseLeft<=0) boom(); }
        else if(state==='away'){ awayLeft-=dt; if(awayLeft<=0) toHold(); }
        else if(state==='boom'){ boomLeft-=dt; if(boomLeft<=0){ if(lives<=0){ cleanup(); sfx.bad();
          cc.defeatThen(()=>resolve({score:throws, scoreText:throws+' Würfe'}), {sub:'Hochgegangen · '+throws+' Würfe'}); return; } toHold(); } }
        fuse.style.width=(state==='hold'?Math.max(0,fuseLeft/fuseDur)*100:0)+'%';
        livesEl.textContent='❤'.repeat(Math.max(0,lives))||'—'; throwsEl.textContent=throws+' Würfe';
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
