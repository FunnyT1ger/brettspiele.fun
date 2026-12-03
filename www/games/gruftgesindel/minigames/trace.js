// Geister-Zeichnung (trace / lets-draw) — a cursed sigil is shown as a faint guide line.
// Trace over it with your finger before the sand runs out. Your score is how accurately you
// covered the shape (coverage × precision, 0–100 %). Closest tracer wins. Pure 2D, no THREE.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).trace = function(p, cc){
    const { $, makeCanvas, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="duelhud"><span id="trTime">⏱ 20s</span><span id="trAcc">✏️ 0%</span></div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl" style="gap:10px">
          <button class="firebtn" id="trClear" style="flex:1;max-width:150px;background:#3a2350">↺ Neu</button>
          <button class="firebtn" id="trDone" style="flex:1;max-width:200px">Fertig ✓</button>
        </div>`;
      miniEl.classList.add('on');
      const {cv,ctx,W,H}=makeCanvas('mcv');
      const timeEl=$('#trTime'), accEl=$('#trAcc');

      // ---- Shapes: each is a list of stroke polylines in normalised [0..1] coords ----
      const SHAPES=[
        { name:'Stern', strokes:[(function(){const pts=[];for(let i=0;i<=5;i++){const a=-Math.PI/2+i*4*Math.PI/5;pts.push([0.5+0.45*Math.cos(a),0.5+0.45*Math.sin(a)]);}return pts;})()] },
        { name:'Herz', strokes:[(function(){const pts=[];for(let i=0;i<=48;i++){const t=Math.PI-i/48*2*Math.PI;const x=16*Math.pow(Math.sin(t),3);const y=13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t);pts.push([0.5+x/40,0.42-y/40]);}return pts;})()] },
        { name:'Gespenst', strokes:[[[0.28,0.85],[0.28,0.45],[0.30,0.30],[0.40,0.18],[0.55,0.15],[0.68,0.24],[0.72,0.40],[0.72,0.85],[0.63,0.75],[0.55,0.85],[0.47,0.75],[0.39,0.85],[0.28,0.85]]] },
        { name:'Blitz', strokes:[[[0.58,0.12],[0.34,0.52],[0.50,0.52],[0.40,0.88],[0.68,0.42],[0.52,0.42],[0.62,0.12]]] },
        { name:'Spirale', strokes:[(function(){const pts=[];for(let i=0;i<=90;i++){const t=i/90;const a=t*Math.PI*5;const r=0.06+t*0.40;pts.push([0.5+r*Math.cos(a),0.5+r*Math.sin(a)]);}return pts;})()] },
        { name:'Sarg', strokes:[[[0.42,0.12],[0.58,0.12],[0.72,0.40],[0.62,0.88],[0.38,0.88],[0.28,0.40],[0.42,0.12]]] },
        { name:'Mond', strokes:[(function(){const pts=[];for(let i=0;i<=40;i++){const a=-Math.PI*0.55+i/40*Math.PI*1.55;pts.push([0.5+0.42*Math.cos(a),0.5+0.42*Math.sin(a)]);}for(let i=0;i<=40;i++){const a=Math.PI*0.55-i/40*Math.PI*1.05;pts.push([0.5+0.22*Math.cos(a)+0.14,0.5+0.28*Math.sin(a)]);}return pts;})()] },
      ];
      const shape=SHAPES[Math.floor(Math.random()*SHAPES.length)];

      // Map normalised coords to a centred square drawing area.
      const box=Math.min(W,H)*0.74, ox=(W-box)/2, oy=(H-box)/2;
      const M=(nx,ny)=>[ox+nx*box, oy+ny*box];
      // Densify the target into evenly-spaced sample points for scoring + drawing.
      const target=[];
      for(const st of shape.strokes){
        for(let i=0;i<st.length-1;i++){
          const a=M(st[i][0],st[i][1]), b=M(st[i+1][0],st[i+1][1]);
          const seg=Math.hypot(b[0]-a[0],b[1]-a[1]); const n=Math.max(1,Math.round(seg/5));
          for(let k=0;k<n;k++){ const t=k/n; target.push([a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t]); }
        }
        const last=M(st[st.length-1][0],st[st.length-1][1]); target.push(last);
      }
      const TOL=box*0.065;

      let drawn=[], drawing=false, done=false, left=20, raf=0, last=performance.now();
      const covered=new Uint8Array(target.length);

      function score(){
        // coverage: share of target samples that a drawn point passed near.
        let cov=0; for(let i=0;i<target.length;i++) if(covered[i]) cov++;
        const coverage=cov/target.length;
        // precision: share of drawn points that landed on/near the target (anti-scribble).
        let near=0; for(const d of drawn){ let ok=false; for(const t of target){ if(Math.hypot(d[0]-t[0],d[1]-t[1])<TOL){ok=true;break;} } if(ok)near++; }
        const precision=drawn.length? near/drawn.length : 0;
        return Math.round(100*coverage*(0.45+0.55*precision));
      }
      function markCovered(px,py){ for(let i=0;i<target.length;i++){ if(!covered[i]){ if(Math.hypot(px-target[i][0],py-target[i][1])<TOL) covered[i]=1; } } }

      function toCanvas(e){ const r=cv.getBoundingClientRect(); return [ (e.clientX-r.left)*(W/r.width), (e.clientY-r.top)*(H/r.height) ]; }
      function addPt(e){ const [x,y]=toCanvas(e); drawn.push([x,y]); markCovered(x,y); accEl.textContent='✏️ '+score()+'%'; }
      cv.addEventListener('pointerdown',e=>{ if(done)return; e.preventDefault(); drawing=true; try{cv.setPointerCapture(e.pointerId);}catch(_){} addPt(e); });
      cv.addEventListener('pointermove',e=>{ if(done||!drawing)return; e.preventDefault(); addPt(e); });
      const stop=()=>{ drawing=false; };
      cv.addEventListener('pointerup',stop); cv.addEventListener('pointercancel',stop); cv.addEventListener('pointerleave',stop);

      function draw(){
        ctx.clearRect(0,0,W,H);
        const g=ctx.createLinearGradient(0,0,0,H); g.addColorStop(0,'#170a24'); g.addColorStop(1,'#0c0716'); ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
        // guide dots for the target
        ctx.fillStyle='rgba(150,120,220,.5)';
        for(let i=0;i<target.length;i+=2){ ctx.beginPath(); ctx.arc(target[i][0],target[i][1],2.2,0,7); ctx.fill(); }
        // covered target points glow
        ctx.fillStyle='rgba(120,255,190,.9)';
        for(let i=0;i<target.length;i+=1){ if(covered[i]){ ctx.beginPath(); ctx.arc(target[i][0],target[i][1],2.6,0,7); ctx.fill(); } }
        // player's line
        if(drawn.length){ ctx.strokeStyle=p.color||'#ff4a6a'; ctx.lineWidth=Math.max(4,box*0.02); ctx.lineJoin='round'; ctx.lineCap='round';
          ctx.beginPath(); ctx.moveTo(drawn[0][0],drawn[0][1]); for(let i=1;i<drawn.length;i++){ const a=drawn[i-1],b=drawn[i];
            if(Math.hypot(b[0]-a[0],b[1]-a[1])>box*0.25){ ctx.moveTo(b[0],b[1]); } else ctx.lineTo(b[0],b[1]); } ctx.stroke(); }
        // shape label
        ctx.fillStyle='rgba(255,255,255,.85)'; ctx.font='700 '+Math.round(box*0.05)+'px system-ui,sans-serif'; ctx.textAlign='center';
        ctx.fillText('Zeichne nach: '+shape.name, W/2, oy-Math.max(14,box*0.04));
      }

      function finish(){ if(done)return; done=true; cancelAnimationFrame(raf); miniEl.__pad=null;
        const s=score(); (s>=60?sfx.win:s>=30?sfx.coin:sfx.bad)(); resolve({score:s, scoreText:s+'%'}); }
      $('#trClear').addEventListener('pointerdown',e=>{e.preventDefault(); drawn=[]; covered.fill(0); accEl.textContent='✏️ 0%'; sfx.hop();});
      $('#trDone').addEventListener('pointerdown',e=>{e.preventDefault(); finish();});
      miniEl.__pad={ act:()=>finish() };

      function frame(now){ if(done)return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; left-=dt;
        timeEl.textContent='⏱ '+Math.ceil(Math.max(0,left))+'s';
        draw();
        if(left<=0){ finish(); return; }
        raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
