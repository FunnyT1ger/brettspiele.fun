// Grusel-Puzzle (jigsaw / swap puzzle) — a spooky picture is sliced into a 3×3 grid and
// scrambled. Tap two tiles to swap them and rebuild the original. A thumbnail of the goal sits
// on top. Score rewards correct tiles, with a big time bonus for fully solving. Pure 2D.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).puzzle = function(p, cc){
    const { $, makeCanvas, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme } = cc;
    return new Promise(resolve=>{
      setMiniTheme('loot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="puTime">⏱ 60s</span><span id="puOk">🧩 0/9</span></div>
        <canvas id="mcv" class="minicv"></canvas>`;
      miniEl.classList.add('on');
      const {cv,ctx,W,H}=makeCanvas('mcv');
      const timeEl=$('#puTime'), okEl=$('#puOk');
      const N=3, TILES=N*N;

      // ---- Build the source picture on an offscreen canvas ----
      const S=360, src=document.createElement('canvas'); src.width=S; src.height=S; const sx=src.getContext('2d');
      const SCENES=[
        {bg:['#3a1030','#120616'], emoji:'🎃', deco:'🕸️'},
        {bg:['#0e2a2a','#04140f'], emoji:'👻', deco:'🌙'},
        {bg:['#2a1040','#0a0618'], emoji:'🧛', deco:'🦇'},
        {bg:['#301018','#12060a'], emoji:'💀', deco:'🔥'},
        {bg:['#102038','#050a16'], emoji:'🧟', deco:'⚰️'},
        {bg:['#2a2410','#120e04'], emoji:'🕷️', deco:'🕸️'},
      ];
      const sc=SCENES[Math.floor(Math.random()*SCENES.length)];
      (function paintSource(){
        const g=sx.createLinearGradient(0,0,S,S); g.addColorStop(0,sc.bg[0]); g.addColorStop(1,sc.bg[1]); sx.fillStyle=g; sx.fillRect(0,0,S,S);
        sx.textAlign='center'; sx.textBaseline='middle';
        sx.globalAlpha=.5; sx.font='120px serif';
        sx.fillText(sc.deco, S*0.24, S*0.26); sx.fillText(sc.deco, S*0.78, S*0.74);
        sx.globalAlpha=1; sx.font='210px serif';
        sx.fillText(sc.emoji, S/2, S/2+8);
        // faint grid so pieces read as pieces
        sx.strokeStyle='rgba(255,255,255,.14)'; sx.lineWidth=2;
        for(let i=1;i<N;i++){ sx.beginPath(); sx.moveTo(i*S/N,0); sx.lineTo(i*S/N,S); sx.stroke(); sx.beginPath(); sx.moveTo(0,i*S/N); sx.lineTo(S,i*S/N); sx.stroke(); }
      })();

      // slot[i] holds source-piece perm[i]. Solved when perm[i]===i for all.
      let perm=[...Array(TILES).keys()];
      do{ for(let i=perm.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [perm[i],perm[j]]=[perm[j],perm[i]]; } }
      while(perm.every((v,i)=>v===i));

      // Board geometry (centred square) + thumbnail up top.
      const board=Math.min(W,H*0.72)*0.82, bx=(W-board)/2, by=(H-board)/2+board*0.06, cell=board/N;
      const thumb=Math.min(120, board*0.34), tx=W-thumb-16, ty=Math.max(52, by-thumb-14);

      let sel=-1, done=false, left=60, raf=0, last=performance.now();
      function correctCount(){ let c=0; for(let i=0;i<TILES;i++) if(perm[i]===i) c++; return c; }
      function solved(){ return perm.every((v,i)=>v===i); }

      function slotAt(x,y){ if(x<bx||x>bx+board||y<by||y>by+board) return -1;
        const c=Math.floor((x-bx)/cell), r=Math.floor((y-by)/cell); if(c<0||c>=N||r<0||r>=N) return -1; return r*N+c; }
      function toCanvas(e){ const rr=cv.getBoundingClientRect(); return [ (e.clientX-rr.left)*(W/rr.width), (e.clientY-rr.top)*(H/rr.height) ]; }
      cv.addEventListener('pointerdown',e=>{ if(done)return; e.preventDefault(); const [x,y]=toCanvas(e); const s=slotAt(x,y); if(s<0)return;
        if(sel<0){ sel=s; sfx.hop(); }
        else if(sel===s){ sel=-1; }
        else { [perm[sel],perm[s]]=[perm[s],perm[sel]]; sel=-1; sfx.coin();
          const c=correctCount(); okEl.textContent='🧩 '+c+'/9';
          if(solved()){ finish(); return; } } });

      function draw(){
        ctx.clearRect(0,0,W,H);
        const g=ctx.createLinearGradient(0,0,0,H); g.addColorStop(0,'#1a1208'); g.addColorStop(1,'#0b0710'); ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
        ctx.fillStyle='rgba(255,255,255,.85)'; ctx.font='700 16px system-ui,sans-serif'; ctx.textAlign='left'; ctx.textBaseline='alphabetic';
        ctx.fillText('Vorlage:', tx, ty-8);
        ctx.drawImage(src,0,0,S,S, tx,ty,thumb,thumb);
        ctx.strokeStyle='rgba(255,255,255,.35)'; ctx.lineWidth=2; ctx.strokeRect(tx,ty,thumb,thumb);
        // board tiles
        for(let i=0;i<TILES;i++){ const r=Math.floor(i/N), c=i%N; const dx=bx+c*cell, dy=by+r*cell;
          const piece=perm[i]; const pr=Math.floor(piece/N), pc=piece%N;
          ctx.drawImage(src, pc*S/N,pr*S/N,S/N,S/N, dx+1,dy+1,cell-2,cell-2);
          if(perm[i]===i){ ctx.strokeStyle='rgba(120,255,170,.9)'; ctx.lineWidth=3; }
          else { ctx.strokeStyle='rgba(0,0,0,.5)'; ctx.lineWidth=2; }
          ctx.strokeRect(dx+1,dy+1,cell-2,cell-2);
          if(i===sel){ ctx.strokeStyle=p.color||'#ffd24a'; ctx.lineWidth=5; ctx.strokeRect(dx+3,dy+3,cell-6,cell-6); }
        }
        ctx.fillStyle='rgba(255,255,255,.7)'; ctx.font='600 15px system-ui,sans-serif'; ctx.textAlign='center';
        ctx.fillText('Tippe zwei Teile, um sie zu tauschen', W/2, by+board+30);
      }

      function finish(){ if(done)return; done=true; cancelAnimationFrame(raf); miniEl.__pad=null;
        const c=correctCount(), sv=solved();
        const val=c*10 + (sv?Math.ceil(left):0);
        sv?sfx.win():sfx.bad();
        resolve({score:val, scoreText: sv?('✅ '+Math.ceil(left)+'s'):(c+'/9')}); }
      miniEl.__pad=null;

      function frame(now){ if(done)return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; left-=dt;
        timeEl.textContent='⏱ '+Math.ceil(Math.max(0,left))+'s';
        draw();
        if(left<=0){ finish(); return; }
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
