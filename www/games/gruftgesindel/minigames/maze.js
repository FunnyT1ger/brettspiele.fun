// Seelen-Irrgarten (3D, free first person) — a fresh random maze (recursive backtracker).
// Start in the CENTRE, feel your way to the one glowing opening in the outer wall.
// Continuous controls: hold ▲/▼ to walk forward/back, hold ◀/▶ to rotate smoothly.
// You only move while a button is held. Score = seconds left when you escape.
(function(){
  function genMaze(cols,rows){
    const g=Array.from({length:rows},()=>Array.from({length:cols},()=>({n:false,s:false,e:false,w:false,seen:false})));
    const stack=[[0,0]]; g[0][0].seen=true;
    const DIRS=[['n',0,-1,'s'],['s',0,1,'n'],['e',1,0,'w'],['w',-1,0,'e']];
    while(stack.length){ const [cx,cy]=stack[stack.length-1];
      const opts=DIRS.filter(([d,dx,dy])=>{ const nx=cx+dx,ny=cy+dy; return nx>=0&&nx<cols&&ny>=0&&ny<rows&&!g[ny][nx].seen; });
      if(!opts.length){ stack.pop(); continue; }
      const [d,dx,dy,opp]=opts[Math.floor(Math.random()*opts.length)];
      const nx=cx+dx,ny=cy+dy; g[cy][cx][d]=true; g[ny][nx][opp]=true; g[ny][nx].seen=true; stack.push([nx,ny]); }
    return g;
  }
  (window.GruftMinigames = window.GruftMinigames || {}).maze = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize } = cc;
    return new Promise(resolve=>{
      setMiniTheme('maze');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">45.0s</div>
        <canvas id="mcv" class="minicv"></canvas>
        </div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:-1,scoreText:'🧭 verirrt'}),500); return; }
      // Karte aus dem Arena-Editor (arenas/*.json): Raster aus Mauern (#), Start (S) und Ausgängen (E),
      // dazu die Spielzeit. Ohne Karte wie bisher ein ausgewürfelter Irrgarten mit dünnen Wänden.
      const AM=cc.arenaFor?cc.arenaFor('maze','grid'):null;
      const COLS=AM?AM.cols:9, ROWS=AM?AM.rows:11, CAP=(AM&&AM.opts.time)||45, CELL=AM?1.5:1.7, WALL=0.28, WH=2.6, PLR=0.28;
      const grid=AM?null:genMaze(COLS,ROWS);
      let ex=0, ey=0, edir='n';
      if(!AM){ const borders=[];
        for(let x=0;x<COLS;x++){ borders.push([x,0,'n']); borders.push([x,ROWS-1,'s']); }
        for(let y=0;y<ROWS;y++){ borders.push([0,y,'w']); borders.push([COLS-1,y,'e']); }
        [ex,ey,edir]=borders[Math.floor(Math.random()*borders.length)];
        grid[ey][ex][edir]=true; }
      const start={x:(COLS-1)>>1, y:(ROWS-1)>>1};
      const exits=[];
      if(AM) AM.cells.forEach((row,r)=>{ for(let c=0;c<row.length;c++){ if(row[c]==='S'){ start.x=c; start.y=r; } else if(row[c]==='E') exits.push([c,r]); } });

      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      scene.background=new T.Color(0x0b0906); scene.fog=new T.Fog(0x0b0906, 2.0, 13);
      scene.add(T.HemisphereLight?new T.HemisphereLight(0x6a6052,0x120d08,0.5):new T.AmbientLight(0x6a6052,0.5));
      const cX=gx=>(gx-(COLS-1)/2)*CELL, cZ=gy=>(gy-(ROWS-1)/2)*CELL;
      const gw=COLS*CELL, gd=ROWS*CELL;

      // ---- canvas textures: flag-stone floor, stone-brick walls, plank ceiling ----
      function ctex(w,h,draw,rx,ry){ const cv=document.createElement('canvas'); cv.width=w; cv.height=h; draw(cv.getContext('2d'));
        const tx=new T.CanvasTexture(cv); tx.wrapS=tx.wrapT=T.RepeatWrapping; if(rx) tx.repeat.set(rx,ry); if(T.sRGBEncoding!=null) tx.encoding=T.sRGBEncoding; return tx; }
      const rep=[Math.max(2,Math.round(gw/CELL/1.5)), Math.max(2,Math.round(gd/CELL/1.5))];
      const floorTex=ctex(256,256,g=>{ g.fillStyle='#272320'; g.fillRect(0,0,256,256);
        for(let i=0;i<5;i++)for(let j=0;j<5;j++){ const x=j*52-6+(i%2?10:0), y=i*52-6, w=46+Math.random()*8, h=46+Math.random()*8;
          const v=52+Math.random()*32|0; g.fillStyle='rgb('+v+','+(v-4)+','+(v-10)+')';
          g.beginPath(); g.moveTo(x+4,y); g.lineTo(x+w,y+2); g.lineTo(x+w-3,y+h); g.lineTo(x+1,y+h-2); g.closePath(); g.fill();
          g.strokeStyle='rgba(10,8,6,0.65)'; g.lineWidth=2; g.stroke();
          for(let s=0;s<10;s++){ g.fillStyle='rgba(0,0,0,'+(Math.random()*0.12).toFixed(2)+')'; g.fillRect(x+Math.random()*w,y+Math.random()*h,2,2); } } }, rep[0], rep[1]);
      const wallTex=ctex(256,256,g=>{ g.fillStyle='#1d1a17'; g.fillRect(0,0,256,256);
        const bh=40; for(let r=0;r<7;r++){ const off=(r%2)*40; for(let c=-1;c<5;c++){ const x=c*80+off, y=r*bh, w=76, h=bh-4;
          const v=58+Math.random()*28|0; g.fillStyle='rgb('+v+','+(v-5)+','+(v-12)+')'; g.fillRect(x+2,y+2,w,h);
          g.strokeStyle='rgba(8,6,4,0.7)'; g.lineWidth=3; g.strokeRect(x+2,y+2,w,h);
          for(let s=0;s<14;s++){ g.fillStyle='rgba(0,0,0,'+(Math.random()*0.13).toFixed(2)+')'; g.fillRect(x+2+Math.random()*w,y+2+Math.random()*h,2,2); } } } });
      const woodTex=ctex(256,256,g=>{ g.fillStyle='#38260f'; g.fillRect(0,0,256,256);
        for(let p=0;p<5;p++){ const y=p*52, v=38+Math.random()*20|0; g.fillStyle='rgb('+(66+v)+','+(44+v*0.7|0)+','+(24+v*0.4|0)+')'; g.fillRect(0,y+1,256,50);
          for(let s=0;s<9;s++){ g.strokeStyle='rgba(26,15,7,0.18)'; g.beginPath(); const yy=y+4+Math.random()*44; g.moveTo(0,yy); g.bezierCurveTo(85,yy+2,170,yy-2,256,yy); g.stroke(); }
          g.fillStyle='rgba(9,5,3,0.7)'; g.fillRect(0,y,256,2); } }, rep[0], rep[1]);

      const floor=new T.Mesh(new T.PlaneGeometry(gw+CELL,gd+CELL), new T.MeshStandardMaterial({map:floorTex, roughness:1}));
      floor.rotation.x=-Math.PI/2; floor.position.y=-0.01; scene.add(floor);
      // wooden plank ceiling overhead → the maze feels like a stone dungeon
      const ceil=new T.Mesh(new T.PlaneGeometry(gw+CELL,gd+CELL), new T.MeshStandardMaterial({map:woodTex, roughness:1, side:T.DoubleSide}));
      ceil.rotation.x=Math.PI/2; ceil.position.y=WH+0.03; scene.add(ceil);

      const wallMat=new T.MeshStandardMaterial({map:wallTex, color:0xd6d0c4, roughness:1});
      const wallGeoH=new T.BoxGeometry(CELL+WALL, WH, WALL);
      const wallGeoV=new T.BoxGeometry(WALL, WH, CELL+WALL);
      const wallMeshes=[], colliders=[];
      function wall(geo,x,z,hx,hz){ const m=new T.Mesh(geo, wallMat); m.position.set(x,WH/2,z); scene.add(m); wallMeshes.push(m); colliders.push({x,z,hx,hz}); }
      const HX=(CELL+WALL)/2, HZ=WALL/2;
      if(AM){ for(let y=0;y<ROWS;y++){ let x=0; while(x<COLS){ if(AM.cells[y][x]!=='#'){ x++; continue; }
          let x1=x; while(x1+1<COLS && AM.cells[y][x1+1]==='#') x1++;      // Mauerzellen einer Zeile zu einem Block
          const n=x1-x+1; wall(new T.BoxGeometry(n*CELL,WH,CELL), (cX(x)+cX(x1))/2, cZ(y), n*CELL/2, CELL/2); x=x1+1; } } }
      else for(let y=0;y<ROWS;y++){ for(let x=0;x<COLS;x++){ const c=grid[y][x], wx=cX(x), wz=cZ(y);
        if(!c.n) wall(wallGeoH, wx, wz-CELL/2, HX, HZ);
        if(!c.w) wall(wallGeoV, wx-CELL/2, wz, HZ, HX);
        if(x===COLS-1 && !c.e) wall(wallGeoV, wx+CELL/2, wz, HZ, HX);
        if(y===ROWS-1 && !c.s) wall(wallGeoH, wx, wz+CELL/2, HX, HZ); } }

      const EOFF={n:[0,-1],s:[0,1],w:[-1,0],e:[1,0]}[edir];
      // the exit is a WOODEN DOOR (two leaves, ajar) with a RED CARPET leading up to it
      const doorWood=new T.MeshStandardMaterial({map:woodTex.clone(), color:0x8a5a2e, roughness:0.8});
      doorWood.map.repeat.set(1,1);
      const ironMat=new T.MeshStandardMaterial({color:0x2a2420, roughness:0.6, metalness:0.5});
      const carpetMat=new T.MeshStandardMaterial({color:0x8e1414, roughness:0.95, emissive:0x3a0808, emissiveIntensity:0.4});
      const trimMat=new T.MeshStandardMaterial({color:0xc9a23a, roughness:0.5, metalness:0.4, emissive:0x3a2c08, emissiveIntensity:0.3});
      let portalMat=new T.MeshBasicMaterial({color:0xffc890, transparent:true, opacity:0.5, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide});
      // Gewonnen ist erst, wer DURCH die Tür geht: Schwelle in Richtung (ox,oz) überschreiten, vorher drinnen gewesen.
      const doors=[];
      // inLen = wie weit der Teppich von der Tür nach innen reichen darf, ohne durch eine Wand in den nächsten Gang zu laufen
      function buildExit(cx,cz,ox,oz,inLen){ const horiz=Math.abs(ox)>Math.abs(oz);
        // lokales +z zeigt nach draußen → die Flügel schwingen nach außen auf und stehen nicht im Weg
        const g=new T.Group(); g.position.set(cx,0,cz); g.rotation.y=Math.atan2(ox,oz); scene.add(g);
        doors.push({x:cx, z:cz, ox, oz, inside:false});
        const DW=CELL*0.92, DH=WH*0.9, PT=0.12;
        [-1,1].forEach(s=>{ const post=new T.Mesh(new T.BoxGeometry(PT,DH,PT*1.6), doorWood); post.position.set(s*DW/2, DH/2, 0); g.add(post); });
        const lint=new T.Mesh(new T.BoxGeometry(DW+PT*2,PT,PT*1.6), doorWood); lint.position.set(0,DH,0); g.add(lint);
        [-1,1].forEach(s=>{ const leaf=new T.Group(); leaf.position.set(s*DW/2,0,0); g.add(leaf);
          const panel=new T.Mesh(new T.BoxGeometry(DW/2-0.02,DH-PT,0.08), doorWood); panel.position.set(-s*DW/4,(DH-PT)/2,0); leaf.add(panel);
          [DH*0.28,DH*0.62].forEach(by=>{ const band=new T.Mesh(new T.BoxGeometry(DW/2-0.02,0.07,0.1), ironMat); band.position.set(-s*DW/4,by,0); leaf.add(band); });
          const knob=new T.Mesh(new T.SphereGeometry(0.055,8,6), ironMat); knob.position.set(-s*DW*0.42,DH*0.46,0.06); leaf.add(knob);
          leaf.rotation.y=s*1.2; });   // beide Flügel weit nach außen aufgeschwungen
        const glow=new T.Mesh(new T.PlaneGeometry(DW,DH), portalMat); glow.position.set(0,DH/2,-0.04); g.add(glow);
        const lite=new T.PointLight(0xffb060, 1.9, 12); lite.position.set(cx, WH*0.5, cz); scene.add(lite);
        // red carpet rolling inward from the door
        const CLn=inLen, CW=CELL*0.6, cxp=cx-ox*CLn/2, czp=cz-oz*CLn/2;
        const trim=new T.Mesh(new T.BoxGeometry(CW*1.16,0.03,CLn*1.02), trimMat); trim.position.set(cxp,0.015,czp); if(horiz) trim.rotation.y=Math.PI/2; scene.add(trim);
        const carpet=new T.Mesh(new T.BoxGeometry(CW,0.04,CLn), carpetMat); carpet.position.set(cxp,0.03,czp); if(horiz) carpet.rotation.y=Math.PI/2; scene.add(carpet); }
      if(AM){ const free=(c,r)=>!!(AM.cells[r] && AM.cells[r][c]!=null && AM.cells[r][c]!=='#');
        exits.slice(0,8).forEach(([c,r])=>{ const o = r===0?[0,-1] : r===ROWS-1?[0,1] : c===0?[-1,0] : c===COLS-1?[1,0] : [0,1];
          // Tür in der äußeren Hälfte des E-Felds (man kann nicht aus dem Raster laufen), Teppich bis zum Feldrand,
          // nur bei freiem Nachbarfeld noch eines weiter
          const inLen=CELL*0.7 + (free(c-o[0],r-o[1]) ? CELL*0.75 : -CELL*0.1);
          buildExit(cX(c)+o[0]*CELL*0.2, cZ(r)+o[1]*CELL*0.2, o[0], o[1], inLen); }); }
      else { const back={n:'s',s:'n',w:'e',e:'w'}[edir];
        // Teppich: durch das Ausgangsfeld, ins nächste nur, wenn dort keine Wand ist — und nie bis an dessen Ende
        const inLen=CELL - WALL*0.6 + (grid[ey][ex][back] ? CELL*0.75 : 0);
        buildExit(cX(ex)+EOFF[0]*CELL*0.5, cZ(ey)+EOFF[1]*CELL*0.5, EOFF[0], EOFF[1], inLen); }

      const player=new T.Group();
      let fig=null; try{ if(makeFigure) fig=makeFigure(p); }catch(e){ fig=null; }
      if(fig){ fig.scale.setScalar(0.7); player.add(fig); } else { player.add(new T.Mesh(new T.SphereGeometry(0.3,14,12), new T.MeshStandardMaterial({color:(p.hex!=null?p.hex:0xffffff)}))); }
      scene.add(player);
      const torch=new T.PointLight(0xffd9a0, 1.1, 6); scene.add(torch);

      let px=cX(start.x), pz=cZ(start.y), yaw=0;   // yaw 0 = facing -Z (north)
      const SPEED=3.0, TURN=2.6;
      let holdF=false, holdB=false, holdL=false, holdR=false, padF=false,padB=false,padL=false,padR=false;
      let done=false, raf=0, last=performance.now(), t=0;
      camera.position.set(px, 1.5, pz+2.2);
      let lookX=px, lookZ=pz-3;
      const ray=new T.Raycaster(), _o=new T.Vector3(), _d=new T.Vector3();

      function collide(nx,nz){ for(let pass=0;pass<2;pass++){ for(const w of colliders){
        const cxp=Math.max(w.x-w.hx, Math.min(nx, w.x+w.hx)), czp=Math.max(w.z-w.hz, Math.min(nz, w.z+w.hz));
        let dx=nx-cxp, dz=nz-czp, d2=dx*dx+dz*dz;
        if(d2 < PLR*PLR){ if(d2>1e-6){ const d=Math.sqrt(d2), push=(PLR-d)/d; nx+=dx*push; nz+=dz*push; }
          else { const ox=(w.hx+PLR)-Math.abs(nx-w.x), oz=(w.hz+PLR)-Math.abs(nz-w.z);
            if(ox<oz){ nx+=(nx>w.x?ox:-ox); } else { nz+=(nz>w.z?oz:-oz); } } } } }
        return [nx,nz]; }

      const kd=e=>{ const k=e.key;
        if(k==='ArrowUp'){ e.preventDefault(); holdF=true; } else if(k==='ArrowDown'){ e.preventDefault(); holdB=true; }
        else if(k==='ArrowLeft'){ e.preventDefault(); holdL=true; } else if(k==='ArrowRight'){ e.preventDefault(); holdR=true; } };
      const ku=e=>{ const k=e.key;
        if(k==='ArrowUp') holdF=false; else if(k==='ArrowDown') holdB=false;
        else if(k==='ArrowLeft') holdL=false; else if(k==='ArrowRight') holdR=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      function hpress(id, on){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault(); on(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>on(false))); }
      const joy=cc.makeJoystick((x,y)=>{ const dz=0.4; holdL=x<-dz; holdR=x>dz; holdF=y<-dz; holdB=y>dz; });
      miniEl.__pad={ up:()=>padF=true, down:()=>padB=true, left:()=>padL=true, right:()=>padR=true };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        const left=Math.max(0,CAP-t);
        if(left<=0){ done=true; cancelAnimationFrame(raf); sfx.bad(); scoreEl.textContent='🧭 verirrt';
          cc.defeatThen(()=>{ cleanup(); resolve({score:-1, scoreText:'🧭 verirrt'}); }, {sub:'Im Irrgarten verloren'}); return; }
        const L=holdL||padL, R=holdR||padR, F=holdF||padF, B=holdB||padB; padF=padB=padL=padR=false;
        yaw += ((R?1:0)-(L?1:0))*TURN*dt;
        const fx=Math.sin(yaw), fz=-Math.cos(yaw);
        const md=(F?1:0)-(B?1:0);
        if(md!==0){ let nx=px+fx*SPEED*dt*md, nz=pz+fz*SPEED*dt*md; [nx,nz]=collide(nx,nz);
          if(AM){ nx=Math.max(-gw/2+PLR, Math.min(gw/2-PLR, nx)); nz=Math.max(-gd/2+PLR, Math.min(gd/2-PLR, nz)); }   // offene Ränder: nicht aus dem Raster laufen
          px=nx; pz=nz; }
        player.position.set(px, md!==0?Math.abs(Math.sin(t*10))*0.05:0, pz);
        player.rotation.y=Math.atan2(fx,fz);
        torch.position.set(px,1.2,pz);
        // win: durch eine Tür gegangen (erst drinnen vor der Schwelle, dann ein Stück dahinter)
        let through=false;
        for(const d of doors){ const fwd=(px-d.x)*d.ox+(pz-d.z)*d.oz, lat=Math.abs((px-d.x)*d.oz-(pz-d.z)*d.ox);
          if(fwd<0 && lat<CELL*0.6) d.inside=true;
          if(d.inside && fwd>(AM?0.1:0.35) && lat<CELL*0.55) through=true; }
        if(through){ cleanup(); sfx.crystal();
          scoreEl.textContent=left.toFixed(1)+'s ✅'; resolve({score:left, scoreText:left.toFixed(1)+'s ✅'}); return; }
        // camera with wall collision
        const k=Math.min(1,dt*8);
        _o.set(px,1.5,pz); _d.set(-fx,0,-fz); ray.set(_o,_d);
        let cd=2.2; const hits=ray.intersectObjects(wallMeshes,false); if(hits.length&&hits[0].distance<2.2) cd=Math.max(0.35,hits[0].distance-0.3);
        camera.position.x+=((px-fx*cd)-camera.position.x)*k; camera.position.z+=((pz-fz*cd)-camera.position.z)*k; camera.position.y+=(1.5-camera.position.y)*k;
        lookX+=((px+fx*3)-lookX)*k; lookZ+=((pz+fz*3)-lookZ)*k; camera.lookAt(lookX,0.9,lookZ);
        portalMat.opacity=0.7+0.25*Math.abs(Math.sin(t*4));
        scoreEl.textContent=left.toFixed(1)+'s';
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
