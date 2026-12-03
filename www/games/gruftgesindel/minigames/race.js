// Höllenrennen (3D, free-drive circuit) — a RANDOM closed race track every time. You drive
// a real kart with free physics (you steer the car yourself, it never auto-follows the
// road); the camera always sits directly behind your kart. Rivals (players + CPUs) race the
// same track. 3 laps — best placement wins. Off the tarmac you crawl through the dirt.
(function(){
  (window.GruftMinigames = window.GruftMinigames || {}).race = function(p, cc){
    const { $, sfx, blobHTML, escapeHTML, miniEl, setMiniTheme, makeFigure, mini3D, miniSize, roster } = cc;
    return new Promise(resolve=>{
      setMiniTheme('fly');
      miniEl.innerHTML=`<div class="turnchip">${blobHTML(p.color)} ${escapeHTML(p.name)}</div>
        <div class="stage2 cvwrap"><div class="scorebig cvscore" id="cvscore">Rd 1/3</div>
        <canvas id="mcv" class="minicv"></canvas>
        <div class="duelctl"><div class="rbtns"><button class="firebtn" id="gasBtn">GAS 🔥</button><button class="firebtn" id="brakeBtn" style="background:#3a2350">BREMSE</button></div></div></div>`;
      miniEl.classList.add('on');
      const cv=$('#mcv'), scoreEl=$('#cvscore'); const {W,H}=miniSize();
      if(!window.THREE){ setTimeout(()=>resolve({score:0,scoreText:'P1'}),500); return; }
      const {T, renderer, scene, camera, dispose}=mini3D(cv,W,H);
      camera.fov=70; camera.aspect=W/H; if(camera.updateProjectionMatrix) camera.updateProjectionMatrix();
      scene.background=new T.Color(0x140e22); scene.fog=new T.Fog(0x140e22, 26, 85);
      scene.add(T.HemisphereLight?new T.HemisphereLight(0x6a5a9a,0x120a1e,0.75):new T.AmbientLight(0x6a5a9a,0.75));
      const sun=new T.DirectionalLight(0xfff0d0,0.6); sun.position.set(8,14,4); scene.add(sun);

      // ---- random closed track via a Catmull-Rom loop through jittered ring points ----
      const HALFW=3.2;
      // Strecke aus dem Arena-Editor (arenas/*.json): Wegpunkte in Fahrtrichtung, sonst ausgewürfelt.
      const AM=cc.arenaFor?cc.arenaFor('race','track'):null;
      const pts=AM?AM.points.map(q=>[q[0],q[1]]):[], NC=AM?pts.length:8+Math.floor(Math.random()*3);
      if(!AM) for(let i=0;i<NC;i++){ const a=(i/NC)*Math.PI*2 + (Math.random()-0.5)*0.5; const r=14+Math.random()*9; pts.push([Math.sin(a)*r*1.25, Math.cos(a)*r]); }
      function cr(p0,p1,p2,p3,t){ const t2=t*t,t3=t2*t; return 0.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3); }
      const SUB=16, CL=[];
      for(let i=0;i<NC;i++){ const a=pts[(i-1+NC)%NC], b=pts[i], c=pts[(i+1)%NC], d=pts[(i+2)%NC];
        for(let s=0;s<SUB;s++){ const t=s/SUB; CL.push({x:cr(a[0],b[0],c[0],d[0],t), z:cr(a[1],b[1],c[1],d[1],t)}); } }
      const M=CL.length;
      for(let i=0;i<M;i++){ const n=CL[(i+1)%M], pv=CL[(i-1+M)%M]; let tx=n.x-pv.x, tz=n.z-pv.z; const L=Math.hypot(tx,tz)||1; CL[i].dx=tx/L; CL[i].dz=tz/L; CL[i].nx=tz/L; CL[i].nz=-tx/L; }

      // ---- build the road ----
      const ground=new T.Mesh(new T.PlaneGeometry(260,260), new T.MeshStandardMaterial({color:0x120a1c, roughness:1})); ground.rotation.x=-Math.PI/2; ground.position.y=-0.06; scene.add(ground);
      const roadMat=new T.MeshStandardMaterial({color:0x211a30, roughness:1});
      const kerbMat=new T.MeshStandardMaterial({color:0xb14dff, emissive:0x50206a, emissiveIntensity:0.7});
      const postMat=new T.MeshStandardMaterial({color:0x3a2a5a, emissive:0x1a1030, emissiveIntensity:0.5, flatShading:true});
      for(let i=0;i<M;i++){ const a=CL[i], b=CL[(i+1)%M]; const dx=b.x-a.x, dz=b.z-a.z; const len=Math.hypot(dx,dz)*1.25||0.5; const ang=Math.atan2(dx,dz);
        const seg=new T.Mesh(new T.BoxGeometry(HALFW*2,0.06,len), roadMat); seg.position.set(a.x,0,a.z); seg.rotation.y=ang; scene.add(seg);
        if(i%2===0){ [1,-1].forEach(s=>{ const k=new T.Mesh(new T.BoxGeometry(0.3,0.12,len), kerbMat); k.position.set(a.x+a.nx*(HALFW+0.15)*s,0.05,a.z+a.nz*(HALFW+0.15)*s); k.rotation.y=ang; scene.add(k); }); }
        if(i%5===0){ [1,-1].forEach(s=>{ const post=new T.Mesh(new T.CylinderGeometry(0.12,0.14,1.4,7), postMat); post.position.set(a.x+a.nx*(HALFW+0.7)*s,0.7,a.z+a.nz*(HALFW+0.7)*s); scene.add(post); }); } }
      { const a=CL[0]; const band=new T.Mesh(new T.BoxGeometry(HALFW*2,0.08,0.5), new T.MeshStandardMaterial({color:0xe9e2cf, emissive:0x555044, emissiveIntensity:0.5})); band.position.set(a.x,0.06,a.z); band.rotation.y=Math.atan2(a.dx,a.dz); scene.add(band); }

      function makeKart(pl){ const g=new T.Group(); const col=(pl.hex!=null?pl.hex:0x88ffdd);
        const bodyMat=new T.MeshStandardMaterial({color:col, roughness:0.45, metalness:0.35, emissive:col, emissiveIntensity:0.06});
        const dark=new T.MeshStandardMaterial({color:0x14121a, roughness:0.5, metalness:0.3});
        const body=new T.Mesh(new T.BoxGeometry(1.05,0.34,1.9), bodyMat); body.position.set(0,0.36,0); g.add(body);
        const nose=new T.Mesh(new T.BoxGeometry(0.8,0.22,0.6), bodyMat); nose.position.set(0,0.32,1.05); g.add(nose);
        const spoil=new T.Mesh(new T.BoxGeometry(1.0,0.06,0.3), dark); spoil.position.set(0,0.62,-0.95); g.add(spoil);
        const wheels=[]; [[-0.56,-0.7,0],[0.56,-0.7,0],[-0.56,0.7,1],[0.56,0.7,1]].forEach(([x,z,fr])=>{ const w=new T.Mesh(new T.CylinderGeometry(0.3,0.3,0.24,12), dark); w.rotation.z=Math.PI/2; w.position.set(x,0.3,z); g.add(w); wheels.push({w,fr}); });
        let f=null; try{ if(makeFigure) f=makeFigure(pl); }catch(e){ f=null; }
        if(f){ f.scale.setScalar(0.5); f.position.set(0,0.42,-0.1); g.add(f); }
        scene.add(g); return { g, wheels }; }

      let rl=(roster && roster()) || []; if(!rl.length) rl=[p]; rl=rl.slice(0,5);
      if(rl.length<2) rl=rl.concat([{hex:0x9a2230,accent:0xff6a6a,key:'__rival__',id:-1,name:'Wicht'}]);
      const startYaw=Math.atan2(CL[0].dx, CL[0].dz);
      const cars=rl.map((pl,i)=>{ const k=makeKart(pl); const lane=((i%2)?1:-1)*(0.6+((i>>1)*0.9))*0.6;
        const back=1.6*i; const bx=CL[0].x - CL[0].dx*back + CL[0].nx*lane, bz=CL[0].z - CL[0].dz*back + CL[0].nz*lane;
        return { pl, mesh:k.g, wheels:k.wheels, x:bx, z:bz, yaw:startYaw, speed:0, laps:0, idx:0, isHuman:pl.id===p.id,
          cruise:12+((i*37)%5)*0.8, wp:2 }; });
      const me=cars.find(c=>c.isHuman) || cars[0];
      const LAPS=(AM&&AM.opts.laps)||3, CAP=(AM&&AM.opts.time)||75, MAXSPD=17, TURN=2.5, ACCEL=13, BRAKE=22, FRIC=6;

      let holdL=false,holdR=false,holdA=false,holdB=false, padL=false,padR=false,padA=false,padB=false;
      let done=false, raf=0, last=performance.now(), t=0, cx=me.x-Math.sin(startYaw)*6, cy=4, cz=me.z-Math.cos(startYaw)*6;
      const kd=e=>{ const k=e.code;
        if(k==='ArrowLeft'){e.preventDefault();holdL=true;} else if(k==='ArrowRight'){e.preventDefault();holdR=true;}
        else if(k==='ArrowUp'||k==='Space'){e.preventDefault();holdA=true;} else if(k==='ArrowDown'){e.preventDefault();holdB=true;} };
      const ku=e=>{ const k=e.code;
        if(k==='ArrowLeft')holdL=false; else if(k==='ArrowRight')holdR=false; else if(k==='ArrowUp'||k==='Space')holdA=false; else if(k==='ArrowDown')holdB=false; };
      window.addEventListener('keydown',kd); window.addEventListener('keyup',ku);
      function hpr(id,on){ const el=$(id); el.addEventListener('pointerdown',e=>{e.preventDefault();on(true);});
        ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>on(false))); }
      hpr('#gasBtn',v=>holdA=v); hpr('#brakeBtn',v=>holdB=v);
      const joy=cc.makeJoystick((x)=>{ const dz=0.4; holdL=x<-dz; holdR=x>dz; });
      miniEl.__pad={ left:()=>padL=true, right:()=>padR=true, up:()=>padA=true, down:()=>padB=true, act:()=>padA=true };
      function cleanup(){ done=true; cancelAnimationFrame(raf); window.removeEventListener('keydown',kd); window.removeEventListener('keyup',ku); joy&&joy.destroy(); miniEl.__pad=null; dispose(); }

      // nearest centreline index (+ dist) searched in a window around the car's last index
      function near(c){ let best=c.idx, bd=1e18; for(let k=-5;k<=12;k++){ const idx=((c.idx+k)%M+M)%M; const s=CL[idx]; const dd=(s.x-c.x)**2+(s.z-c.z)**2; if(dd<bd){bd=dd;best=idx;} } return {idx:best, dist:Math.sqrt(bd)}; }
      const prog=c=>c.laps + c.idx/M;
      function rankOf(c){ let r=1; for(const o of cars) if(o!==c && prog(o)>prog(c)) r++; return r; }
      function finish(){ if(done) return; cleanup(); const rank=rankOf(me), nC=cars.length, fin=me.laps>=LAPS;
        (rank===1)?sfx.win():sfx.bad();
        const score=(nC-rank+1)*100 + Math.floor(prog(me)*18) + (fin?40:0);
        resolve({ score, scoreText:'P'+rank+'/'+nC+' · '+Math.min(LAPS,me.laps)+' Rd.' }); }
      function angWrap(a){ while(a>Math.PI)a-=2*Math.PI; while(a<-Math.PI)a+=2*Math.PI; return a; }

      function frame(now){ if(done) return; let dt=(now-last)/1000; if(dt>0.05)dt=0.05; last=now; t+=dt;
        const L=holdL||padL,R=holdR||padR,A=holdA||padA,B=holdB||padB; padL=padR=padA=padB=false;
        if(t>=CAP){ finish(); return; }
        for(const c of cars){
          const fx=Math.sin(c.yaw), fz=Math.cos(c.yaw);
          if(c.isHuman){ const nr=near(c); const offroad=nr.dist>HALFW+0.3; const maxs=offroad?MAXSPD*0.45:MAXSPD;
            if(A) c.speed+=ACCEL*dt; else if(B) c.speed-=BRAKE*dt; else c.speed-=FRIC*dt;
            c.speed=Math.max(0,Math.min(maxs,c.speed));
            // chase cam sits behind the kart, so screen-right = world −x: RIGHT must lower yaw
            c.yaw+=((L?1:0)-(R?1:0))*TURN*dt*Math.min(1,c.speed/3);
            c.steer=((L?1:0)-(R?1:0));
          } else {
            // Aim a little way AHEAD of the nearest point on the track — this can never orbit
            // forever the way a fixed capture-radius waypoint does (that was the "bots circle"
            // bug), and ease off the gas through tight bends so the turn radius fits the corner.
            const nr=near(c); const look=CL[(nr.idx+7)%M];
            const want=Math.atan2(look.x-c.x, look.z-c.z); const dy=angWrap(want-c.yaw);
            c.yaw+=Math.max(-TURN*dt, Math.min(TURN*dt, dy*2.5));
            const tf=1-Math.min(0.6,Math.abs(dy)*0.7);
            c.speed+=((c.cruise*tf)-c.speed)*Math.min(1,dt*2);
            c.steer=Math.max(-1,Math.min(1,dy*2));
          }
          c.x+=fx*c.speed*dt; c.z+=fz*c.speed*dt;
          // progress / laps
          const nr2=near(c); if(c.idx>M*0.7 && nr2.idx<M*0.3) c.laps++; c.idx=nr2.idx;
          // place mesh
          c.mesh.position.set(c.x,0,c.z); c.mesh.rotation.y=c.yaw; c.mesh.rotation.z=-(c.steer||0)*0.12;
          for(const wo of c.wheels){ wo.w.rotation.x-=c.speed*dt*1.5; if(wo.fr) wo.w.rotation.y=(c.steer||0)*0.4; }
        }
        if(me.laps>=LAPS){ finish(); return; }
        // camera locked directly behind the kart
        const fx=Math.sin(me.yaw), fz=Math.cos(me.yaw), k=Math.min(1,dt*6);
        cx+=((me.x-fx*6)-cx)*k; cz+=((me.z-fz*6)-cz)*k; cy+=(3.4-cy)*k;
        camera.position.set(cx,cy,cz); camera.lookAt(me.x+fx*5, 0.9, me.z+fz*5);
        scoreEl.textContent='Rd '+Math.min(LAPS,me.laps+1)+'/'+LAPS+' · P'+rankOf(me);
        renderer.render(scene,camera); raf=requestAnimationFrame(frame); }
      raf=requestAnimationFrame(frame);
    });
  };
})();
