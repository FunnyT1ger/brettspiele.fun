// Knochenturm (stacking) — a bone slab slides back and forth; drop it to land on the stack.
// Whatever hangs over the edge is chipped away, so each floor can get narrower. A perfect
// drop keeps the full width. Stack as high as you can. 2D canvas.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).tower = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeCanvas } = cc;
    return new Promise(resolve=>{
      setMiniTheme('loot');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="scorebig cvscore" id="cvscore">0</div>
        <canvas id="mcv" class="minicv"></canvas>
        <button class="flapbtn" id="dropBtn">FALLEN LASSEN ⬇</button>`;
      miniEl.classList.add('on');
      const scoreEl=$('#cvscore'); const {cv,ctx,W,H}=makeCanvas('mcv');
      const BH=Math.max(18,Math.min(40,H*0.05)), topY=H*0.30;
      let stack=[{x:W*0.3, w:W*0.4}], floor=0, done=false, raf=0, last=performance.now();
      let act={ x:0, w:W*0.4, dir:1, speed:W*0.5 }, dropAnim=null;
      function spawn(){ const top=stack[stack.length-1]; act={ x:(Math.random()<0.5?0:W-top.w), w:top.w, dir:1, speed:Math.min(W*1.4, W*0.5*(1+floor*0.06)) }; if(act.x>0) act.dir=-1; }
      function drop(){ if(done||dropAnim) return; const top=stack[stack.length-1];
        const left=Math.max(act.x, top.x), right=Math.min(act.x+act.w, top.x+top.w), ov=right-left;
        if(ov<=4){ sfx.bad(); end(true); return; }
        const perfect=Math.abs(act.x-top.x)<7; const w2=perfect?top.w:ov, x2=perfect?top.x:left;
        dropAnim={ x:act.x, w:act.w, y:topY, ty:topY+BH, place:{x:x2,w:w2} };
        if(perfect) sfx.crystal(); else sfx.coin(); }
      function end(collapsed){ if(done) return; done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',onKey);
        cv.removeEventListener('pointerdown',onTap); miniEl.__pad=null;
        const r={score:floor, scoreText:floor+' Etagen'};
        if(collapsed) cc.defeatThen(()=>resolve(r), {sub:'Turm eingestürzt · '+floor+' Etagen'});
        else { sfx.win(); resolve(r); } }
      const onKey=e=>{ if(e.code==='Space'||e.key===' '||e.key==='Enter'){ e.preventDefault(); drop(); } };
      const onTap=e=>{ e.preventDefault(); drop(); };
      window.addEventListener('keydown',onKey); cv.addEventListener('pointerdown',onTap);
      $('#dropBtn').addEventListener('pointerdown',onTap);
      miniEl.__pad={ act:()=>drop() };
      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now;
        if(dropAnim){ dropAnim.y+=Math.max(H*1.4,900)*dt; if(dropAnim.y>=dropAnim.ty){ stack.push(dropAnim.place); floor++; dropAnim=null; spawn(); } }
        else { act.x+=act.dir*act.speed*dt; if(act.x<=0){act.x=0;act.dir=1;} else if(act.x+act.w>=W){act.x=W-act.w;act.dir=-1;} }
        ctx.clearRect(0,0,W,H);
        // draw stack from the top downward
        for(let k=stack.length-1, row=1; k>=0 && row<Math.ceil(H/BH)+1; k--, row++){ const b=stack[k]; drawSlab(b.x, topY+row*BH, b.w, k===stack.length-1); }
        if(dropAnim) drawSlab(dropAnim.x, dropAnim.y, dropAnim.w, true);
        else drawSlab(act.x, topY, act.w, true);
        scoreEl.textContent=floor+' 🦴';
        raf=requestAnimationFrame(frame); }
      function drawSlab(x,y,w,top){ ctx.fillStyle=top?'#e8e0d0':'#c9bfa8'; ctx.strokeStyle='#8a7f66'; ctx.lineWidth=2;
        const r=Math.min(10,BH/2); ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+BH,r); ctx.arcTo(x+w,y+BH,x,y+BH,r); ctx.arcTo(x,y+BH,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      spawn(); raf=requestAnimationFrame(frame);
    });
  };
})();
