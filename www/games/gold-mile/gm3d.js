/* Goldmeile — echtes 3D-Brett (three.js r164, window.GM3D).
   Wird von ../../assets/tisch3d/three-global.js NACH three.js geladen (data-danach in
   index.html), Tisch und Sitzplätze kommen aus der gemeinsamen Bibliothek
   ../../assets/tisch3d/tisch3d.js (BFTisch3D). Spiellogik/Globale (S, GROUPS, cssColor,
   showTileInfo …) stammen aus dem Hauptskript in index.html.
================= ECHTES 3D-BRETT (three.js) =================
  Ersetzt das CSS-2,5D-Brett durch eine echte three.js-Szene. Die Kamera lässt
  sich NICHT manuell zoomen/bewegen — sie fährt nur bei Spielaktionen
  (Würfeln → Impuls, Ziehen → folgt der Figur, Landen → Zoom aufs Zielfeld,
  Zug-Ende → Übersicht). Angesteuert über window.GM3D aus der Spiel-Logik. */
"use strict";
if(window.THREE&&THREE.ColorManagement) THREE.ColorManagement.enabled=false;   // Farben wie unter r128
window.GM3D = !window.THREE ? null : (function(){
  // Spielstand: `let S` im Hauptskript ist global, aber NICHT window.S.
  const _S=()=> (typeof S!=='undefined' ? S : null);
  const CELL=4, HALF=6;                 // 11×11-Raster, Mitte bei Rasterindex 6
  let renderer,scene,camera,host,shell,raycaster,pointer,inited=false,started=false;
  let boardGroup=null, tileGroup=null, pawnGroup=null, houseGroup=null, hi=null;
  const tiles=[];                        // je Feld: {group,box,boxMat,faceMat,center,side}
  const pawns={};                        // id -> {mesh,target}
  const _v=new THREE.Vector3(), _v2=new THREE.Vector3();
  // Kamera-Tween: gewünschte Pose wird pro Frame angenähert
  const camNow={pos:new THREE.Vector3(0,54,44), tgt:new THREE.Vector3(0,0,2)};
  const camWant={pos:new THREE.Vector3(0,54,44), tgt:new THREE.Vector3(0,0,2)};
  let camK=0.05, shake=0, tPrev=0, camMode='overview';   // camMode: aktive Kameraeinstellung (für resize-Neurahmung)
  let maxAniso=8;                                       // vom Renderer unterstütztes Anisotropie-Maximum (nach init gesetzt)
  let smokeGroup=null, puffTex=null; const puffs=[];   // Auspuff-Rauchwolken (Auto)
  let waveTex=null, waveGeo=null; const waves=[];      // Kielwellen-Ringe (Schiff)
  let cityGroup=null, beacon=null, airship=null, cityT=0; const cityLights=[];   // lebendige Stadt in der Mitte
  let _sac=null, _sgain=null;                           // WebAudio-Kontext + Master-Gain für Figuren-Töne
  const _leanAxis=new THREE.Vector3(), _idQuat=new THREE.Quaternion();  // wiederverwendet für die Lauf-Neigung

  /* ---- Geschwungener Rundkurs statt Viereck ----
     Geschlossene Kurve in Polarform r(a)=A0·(1+Σ amp·cos(k·a+φ)). Weil r(a)>0
     ist die Kurve garantiert einfach (keine Selbstüberschneidung) und sternförmig
     um den Ursprung → „innen“ = Richtung Mittelpunkt. Die 40 Felder werden nach
     BOGENLÄNGE gleichmäßig verteilt, damit sie überall gleich dicht sitzen. Der
     Radius (rmax≈20) entspricht dem alten Quadrat-Footprint → Tisch/Kamera bleiben. */
  // Grundradius des Rundkurses. 2026-10-18: 16.7 → 23, damit das Brett ~80–85 % des
  // Bibliothekstischs (Radius 34) füllt (Nutzerwunsch). BRETT_K skaliert die Übersichtskamera mit.
  const BRETT_R=23, BRETT_K=BRETT_R/16.7;
  const LOOP=(function(){
    const A0=BRETT_R, MOD=[[0.10,2,0.0],[0.06,3,0.6],[0.05,5,1.2]];
    const rAt=a=>{ let s=1; for(const m of MOD) s+=m[0]*Math.cos(m[1]*a+m[2]); return A0*s; };
    const N=1440, px=new Array(N+1), pz=new Array(N+1), cum=new Array(N+1); cum[0]=0;
    for(let k=0;k<=N;k++){ const a=k/N*Math.PI*2, r=rAt(a); px[k]=r*Math.cos(a); pz[k]=r*Math.sin(a);
      if(k>0) cum[k]=cum[k-1]+Math.hypot(px[k]-px[k-1],pz[k]-pz[k-1]); }
    const total=cum[N];
    const at=s=>{ s=((s%total)+total)%total; let lo=0,hi=N;
      while(lo<hi){ const mid=(lo+hi)>>1; if(cum[mid]<s) lo=mid+1; else hi=mid; }
      const i=Math.max(1,lo), f=(s-cum[i-1])/Math.max(1e-6,cum[i]-cum[i-1]);
      return [px[i-1]+(px[i]-px[i-1])*f, pz[i-1]+(pz[i]-pz[i-1])*f]; };
    return { total, rAt,
      atFrac:f=>at((((f%1)+1)%1)*total),                         // Punkt bei Bruchteil 0..1 der Kurve
      point:(idx,n)=>{ n=n||40; return at(((((idx%n)+n)%n)/n)*total); } };  // Punkt für Feld idx von n Feldern
  })();
  // Feldzahl ist jetzt variabel (editierbare Karten). NF = aktuelle Feldzahl,
  // SEG = Feldabstand entlang der Kurve. Beide werden in buildTiles() aus der
  // aktuellen Karte neu gesetzt; hier nur Startwerte (klassische 40 Felder).
  let NF=40;
  let SEG=LOOP.total/NF;                  // gleichmäßiger Feldabstand entlang der Kurve

  /* ---- Feldmaße ----
     Breite (tangential) ist durch den Feldabstand SEG festgelegt — mehr geht
     nicht, ohne dass Nachbarfelder ineinanderlaufen. Größer werden die Felder
     deshalb in der TIEFE (radial), wie die Rechtecke auf einem echten Brett.
     Die Tiefe wächst nach AUSSEN (Versatz TILE_OFF): dort läuft der Rundkurs
     auseinander, nach innen würden die Feldecken stärker überlappen. */
  // 1.5 ist bewusst gewählt: die Feldtextur ist dann 512×768 — beides Zweier-
  // potenzen. Sonst skaliert three die Textur auf WebGL1-Geräten auf 512×512
  // herunter (NPOT + Mipmaps) und die Beschriftung würde gestaucht.
  const TILE_DEPTH=1.5;                  // Tiefe = TILE_DEPTH × Breite (Normalfeld)
  // Texel-Breite der Feld-Textur. Regelt die Schärfe der Beschriftung, wenn die
  // Kamera nah heranzoomt: höher = schärfer, aber mehr GPU-Speicher (∝ Wert²).
  // 768 hält die Schrift beim Heranfahren scharf; auf schwachen Handys ggf. auf
  // 640 oder 512 senken, falls der WebGL-Kontext knapp wird. Zweierpotenz-nah
  // bleiben ist nicht nötig (Textur wird als NPOT ohne Mipmaps ausgegeben).
  const TILE_TEX=768;
  // Eckfelder (START, Gefängnis, Park and Ride, Ab ins Gefängnis) sind die
  // „Sonderfelder“ und sollen deutlich größer wirken. Tangential (Breite) geht
  // nur wenig mehr, sonst laufen sie in die Nachbarn; den Zugewinn holen sie
  // vor allem in der TIEFE (ragen weiter nach außen).
  const CORNER_W=1.16;                   // Breitenfaktor Eckfeld (× SEG)
  const CORNER_DEPTH=2.15;               // Tiefe Eckfeld = CORNER_DEPTH × Breite
  // Höhe der Eckfelder = normale Feldhöhe: ein dickerer Block hätte die Figuren
  // darauf verdeckt/verschluckt. Die Eckfelder bleiben über ihre größere
  // GRUNDFLÄCHE (Breite × Tiefe) als Sonderfelder erkennbar.
  const TILE_H=0.78, TILE_H_CORNER=0.78; // Höhe des Feldkörpers (Eckfelder gleich hoch wie normale Felder)
  const PAWN_Y=TILE_H-0.07;              // Standhöhe der Figuren auf der Feldoberkante
  const PAWN_SCALE=1.06;                 // Grund-Skalierung der Figuren (Squash/Stretch multipliziert darauf)
  /* ---- Animations-Regler ("Juice") — hier justieren, wie lebendig die Figuren wirken ---- */
  const ANIM={
    stretch:0.28,   // Streckung beim Aufsteigen / Stauchung beim Absinken im Sprung
    lean:0.30,      // Neigung in Laufrichtung (rad) bei voller Fahrt
    land:0.22,      // Stärke der Aufprall-Stauchung bei der Landung
    landMs:260,     // Abklingzeit der Landungs-Stauchung
    idleBob:0.045,  // Höhe des Atmens/Wippens im Stand
    idleScale:0.03, // Größen-Atmen im Stand
    idleSpeed:1.7   // Tempo des Atmens im Stand
  };
  // Standhöhe je Form: der flache, breite Hut würde sonst mit der Krempe im Feld
  // versinken → etwas anheben. Andere Formen sitzen bündig auf der Feldkante.
  const pawnLift=shape=> shape==='hat'?0.12:0;
  // Standhöhe einer Figur AUF einem konkreten Feld — nutzt die reale Feldoberkante
  // (tiles[pos].top), damit Figuren auf den dickeren Eckfeldern (Los/Gefängnis/…)
  // nicht einsinken, sondern oben aufliegen.
  function restY(pos,shape){
    const t=tiles[(((pos|0)%NF)+NF)%NF];
    const top=t?t.top:(TILE_H-0.01);
    return top-0.06+pawnLift(shape);
  }
  const TILE_OFF=(SEG*0.99*TILE_DEPTH-SEG*0.99)/2;   // Versatz nach außen (Normalfeld)

  /* ---- Feld-Weltposition aus Brett-Index (Punkt auf dem Rundkurs) ---- */
  // Eckfelder (START, Gefängnis, Park and Ride, Ab ins Gefängnis) bekommen
  // CORNER_SPAN-mal so viel Platz entlang der Kurve wie ein Normalfeld — nur so
  // können sie deutlich größer sein, ohne in die Nachbarn zu laufen.
  // fieldFrac[i] = Lage der Feldmitte als Bruchteil der Kurve (in buildTiles gesetzt).
  const CORNER_SPAN=2;
  let fieldFrac=null;
  function isCorner(t){ return !!t&&(t.type==='go'||t.type==='jail'||t.type==='parking'||t.type==='gotojail'); }
  function layoutFields(board){
    const w=board.map(t=>isCorner(t)?CORNER_SPAN:1), sum=w.reduce((a,b)=>a+b,0)||1;
    fieldFrac=[]; let s=-w[0]/2;                       // Feld 0 bleibt mittig auf Kurvenanfang
    w.forEach(x=>{ fieldFrac.push((s+x/2)/sum); s+=x; });
    return LOOP.total/sum;                             // Abstand zweier Normalfelder
  }
  function center(i){
    const n=NF, k=((i%n)+n)%n;
    const p=(fieldFrac&&fieldFrac.length===n)?LOOP.atFrac(fieldFrac[k]):LOOP.point(k,n);
    return new THREE.Vector3(p[0],0,p[1]); }
  /* Fahrtrichtung an einem Feld = Richtung vom Feld zum nächsten (im Kurs-Umlauf). */
  function tileHeading(pos){ const a=center(((pos%NF)+NF)%NF), b=center((((pos+1)%NF)+NF)%NF);
    const hx=b.x-a.x, hz=b.z-a.z; if(hx*hx+hz*hz<1e-6) return null; return Math.atan2(-hz,hx); }
  /* Ausrichtung eines Feldes: Farbband/Text zeigen zum Mittelpunkt (gilt für jede Form). */
  function sideAngle(i){ const c=center(i); return Math.atan2(c.x,c.z); }
  function innerDir(c){ _v2.set(-c.x,0,-c.z); if(_v2.lengthSq()<0.001)_v2.set(0,0,-1); return _v2.clone().normalize(); }

  /* ---- Canvas-Textur für ein Feld (Balken/Name/Preis/Icon wie im 2D-Look) ---- */
  function cssColor(v){ // GROUPS liefert z.B. 'var(--g-braun)'; auf echte Farbe auflösen
    if(typeof v==='string' && v.indexOf('var(')===0){
      const name=v.slice(4,-1).trim();
      const c=getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return c||'#caa050';
    }
    return v||'#caa050';
  }
  function _rgb(str){ str=(str||'').trim();
    if(str[0]==='#'){ const h=str.slice(1); const n=h.length===3?h.split('').map(c=>c+c).join(''):h; const v=parseInt(n,16); return {r:(v>>16)&255,g:(v>>8)&255,b:v&255}; }
    const m=str.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/); return m?{r:+m[1],g:+m[2],b:+m[3]}:{r:200,g:160,b:80}; }
  function _lighten(str,f){ const c=_rgb(str), L=v=>Math.round(v+(255-v)*f); return `rgb(${L(c.r)},${L(c.g)},${L(c.b)})`; }
  function _darken(str,f){ const c=_rgb(str), D=v=>Math.round(v*(1-f)); return `rgb(${D(c.r)},${D(c.g)},${D(c.b)})`; }
  function _hexNum(str){ const c=_rgb(str); return (c.r<<16)|(c.g<<8)|c.b; }
  function tileTexture(t,dratio){
    // Hochformat wie das Feld selbst (P breit × PH tief, gleiche Texel-Dichte in
    // beide Richtungen) + Text mit hellem Schein → die Beschriftung bleibt auch
    // im flachen Kamerawinkel gut lesbar. dratio = Tiefe/Breite des Feldes
    // (Eckfelder tiefer → hochformatigere Textur).
    dratio=dratio||TILE_DEPTH;
    // P/PH bleiben die Design-Koordinaten (512-Raster), auf die alle Schrift- und
    // Liniengrößen unten abgestimmt sind. Für die Schärfe beim Heranzoomen wird
    // die Canvas-Auflösung per Supersampling (SS) hochgezogen und der Kontext
    // entsprechend skaliert — der Zeichencode darunter bleibt unverändert.
    const P=512, PH=Math.round(P*dratio), SS=TILE_TEX/P, cv=document.createElement('canvas');
    cv.width=Math.round(P*SS); cv.height=Math.round(PH*SS);
    const x=cv.getContext('2d'); x.scale(SS,SS);
    const grd=x.createLinearGradient(0,0,0,PH); grd.addColorStop(0,'#f4e0a2'); grd.addColorStop(0.5,'#e2c37f'); grd.addColorStop(1,'#c0964f');
    x.fillStyle=grd; x.fillRect(0,0,P,PH);
    // Tiefen-Vignette: nimmt dem Pergament die Blässe, gibt jedem Feld Volumen
    const vg=x.createRadialGradient(P/2,PH*0.58,P*0.20,P/2,PH*0.58,PH*0.72);
    vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(56,36,6,.22)');
    x.fillStyle=vg; x.fillRect(0,0,P,PH);
    x.strokeStyle='rgba(48,30,4,.78)'; x.lineWidth=12; x.strokeRect(6,6,P-12,PH-12);
    x.textAlign='center'; x.lineJoin='round';
    const isStreet=t.type==='street';
    // Farbband an der Innenkante: Anteil an der TIEFE, damit es beim tieferen
    // Feld nicht mitwächst (der Bordstein deckt die innere Hälfte davon ab).
    const bandH=Math.round(PH*0.22);
    if(isStreet){
      const gc=cssColor(GROUPS[t.group].c);
      // Glanzkante nur im obersten Fünftel — darunter steht die volle Farbe,
      // sonst wäscht der Verlauf über das ganze Band die Sättigung wieder aus.
      const bg=x.createLinearGradient(0,0,0,bandH);
      bg.addColorStop(0,_lighten(gc,0.22)); bg.addColorStop(0.20,gc);
      bg.addColorStop(0.86,gc); bg.addColorStop(1,_darken(gc,0.18));
      x.fillStyle=bg; x.fillRect(0,0,P,bandH);
      x.strokeStyle='rgba(0,0,0,.5)'; x.lineWidth=8; x.strokeRect(4,4,P-8,bandH-4);
    }
    // Der gewonnene Platz geht an Symbol und Name — beide dürfen größer werden.
    // Der Name sitzt bewusst hinter der Feldmitte: die Figuren stehen auf dem
    // Kurspunkt, also bei knapp einem Drittel der Feldtiefe.
    let y=isStreet?bandH+(PH-bandH)*0.46:PH*0.30;
    if(!isStreet && t.ico){ x.font='150px "Segoe UI Emoji",serif'; x.fillText(t.ico, P/2, PH*0.40); y=PH*0.66; }
    // Name: kräftiges Schwarz, mit hellem Schein umrandet → Kontrast auf jedem Grund
    const nm=((typeof tileName==='function'?tileName(t):t.name)||'').toUpperCase(), maxw=P-44; let fs=68;
    x.font='800 '+fs+'px Cinzel, Georgia, serif';
    const longest=nm.split(' ').reduce((a,w)=>Math.max(a,x.measureText(w).width),0);
    if(longest>maxw){ fs=Math.max(34,Math.floor(fs*maxw/longest)); x.font='800 '+fs+'px Cinzel, Georgia, serif'; }
    x.strokeStyle='rgba(248,234,186,.9)'; x.lineWidth=8; x.fillStyle='#180f04';
    wrap(x, nm, P/2, y, maxw, fs+8);
    if(t.price!=null){ x.font='700 56px Georgia,serif'; x.strokeStyle='rgba(248,234,186,.85)'; x.lineWidth=7; x.fillStyle='#231907';
      x.strokeText(t.price+' G', P/2, PH-56); x.fillText(t.price+' G', P/2, PH-56); }
    // WICHTIG: Canvas-Daten sind sRGB. Ohne diese Kennzeichnung nimmt three sie
    // als linear an und gamma-kodiert sie beim Ausgeben ein zweites Mal — genau
    // das macht Pergament und Farbbänder blass und kontraktarm.
    const tex=new THREE.CanvasTexture(cv); tex.anisotropy=maxAniso; tex.magFilter=THREE.LinearFilter; tex.colorSpace=THREE.SRGBColorSpace;
    // Eckfeld-Textur (dratio≠1.5) ist nicht mehr Zweierpotenz hoch → auf WebGL1
    // ohne Mipmaps/Clamp ausgeben, sonst wird sie schwarz oder heruntergestaucht.
    if(Math.abs(dratio-TILE_DEPTH)>1e-6){ tex.generateMipmaps=false; tex.minFilter=THREE.LinearFilter; tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping; }
    return tex;
  }
  function wrap(x,text,cx,cy,maxw,lh){
    const words=text.split(' '); let line='', lines=[];
    words.forEach(w=>{ const test=line?line+' '+w:w; if(x.measureText(test).width>maxw && line){lines.push(line);line=w;} else line=test; });
    if(line)lines.push(line); const start=cy-(lines.length-1)*lh/2;
    // erst heller Schein (Umriss), dann Füllung → Text hebt sich klar vom Grund ab
    lines.forEach((l,i)=>{ const yy=start+i*lh; if(x.lineWidth>0)x.strokeText(l,cx,yy); x.fillText(l,cx,yy); });
  }

  /* ---- 3D-Spielfiguren je Token-Form (metallisch, in Spielerfarbe) ---- */
  function tokenMesh(shape,hex){
    const g=new THREE.Group();
    // Klarlack-Metall in Spielerfarbe: envMap (scene.environment) sorgt für Glanz,
    // clearcoat für die lackierte Oberfläche → die Form wird durch Reflexe lesbar.
    const mat=new THREE.MeshPhysicalMaterial({color:new THREE.Color(hex),metalness:.82,roughness:.24,clearcoat:.7,clearcoatRoughness:.2,envMapIntensity:1.15});
    const dark=new THREE.MeshPhysicalMaterial({color:new THREE.Color(hex).multiplyScalar(.5),metalness:.9,roughness:.34,clearcoat:.45,envMapIntensity:1.0});
    const trim=new THREE.MeshStandardMaterial({color:0xf3e3ab,metalness:1,roughness:.22,envMapIntensity:1.25});   // Gold-Zierteile
    const glass=new THREE.MeshPhysicalMaterial({color:0x0e141b,metalness:.2,roughness:.06,clearcoat:1,clearcoatRoughness:.05,envMapIntensity:1.4}); // getöntes Glas
    const add=(geo,m,px,py,pz,rx,ry,rz)=>{const me=new THREE.Mesh(geo,m||mat);me.position.set(px||0,py||0,pz||0);if(rx)me.rotation.x=rx;if(ry)me.rotation.y=ry;if(rz)me.rotation.z=rz;me.castShadow=true;g.add(me);return me;};
    if(shape==='hat'){
      add(new THREE.CylinderGeometry(1.12,1.12,.14,40),dark,0,.07,0);          // Krempe
      add(new THREE.CylinderGeometry(.62,.66,1.42,40),mat,0,.86,0);            // Zylinder
      add(new THREE.TorusGeometry(.645,.075,14,40),trim,0,.44,0,Math.PI/2);    // Zierband (gold)
      add(new THREE.CylinderGeometry(.63,.63,.05,40),dark,0,1.585,0);          // Deckel
    }else if(shape==='car'){
      add(new THREE.BoxGeometry(2.06,.2,1.02),dark,0,.24,0);                   // Fahrgestell
      add(new THREE.BoxGeometry(1.94,.46,.96),mat,0,.55,0);                    // Karosserie
      add(new THREE.BoxGeometry(1.02,.5,.82),mat,-.12,.98,0);                  // Kabine
      add(new THREE.BoxGeometry(.94,.28,.86),glass,-.12,1.02,0);              // Fensterband
      add(new THREE.BoxGeometry(.1,.24,.9),trim,1.0,.46,0);                    // Kühlergrill vorn
      add(new THREE.SphereGeometry(.1,16,12),trim,.99,.62,.33);               // Scheinwerfer
      add(new THREE.SphereGeometry(.1,16,12),trim,.99,.62,-.33);
      [[-.62,.53],[.62,.53],[-.62,-.53],[.62,-.53]].forEach(w=>{
        add(new THREE.CylinderGeometry(.32,.32,.2,24),dark,w[0],.3,w[1],Math.PI/2);   // Reifen
        add(new THREE.CylinderGeometry(.14,.14,.22,18),trim,w[0],.3,w[1],Math.PI/2);  // Nabe (gold)
      });
    }else if(shape==='ship'){
      add(new THREE.BoxGeometry(2.02,.46,.9),mat,0,.5,0);                      // Rumpf
      add(new THREE.BoxGeometry(.64,.46,.64),mat,1.15,.5,0,0,Math.PI/4,0);     // Bug (spitzer Vordersteven, +x = vorn)
      add(new THREE.BoxGeometry(2.04,.09,.92),trim,0,.31,0);                   // Wasserlinie (gold)
      add(new THREE.BoxGeometry(.64,.09,.64),trim,1.15,.31,0,0,Math.PI/4,0);   // Wasserlinie am Bug (gold)
      add(new THREE.BoxGeometry(.92,.4,.62),mat,-.2,.9,0);                     // Deckaufbau
      add(new THREE.BoxGeometry(.7,.2,.5),glass,-.2,.96,0);                    // Fenster
      [.18,-.18].forEach(z=>{
        add(new THREE.CylinderGeometry(.16,.18,.78,20),dark,.24,1.33,z);       // Schornstein
        add(new THREE.TorusGeometry(.17,.04,10,20),trim,.24,1.6,z,Math.PI/2);  // Band (gold)
      });
    }else if(shape==='boot'){
      add(new THREE.BoxGeometry(.72,1.5,.9),mat,-.35,.95,0);                   // Schaft
      add(new THREE.BoxGeometry(1.4,.6,.86),mat,.25,.4,0);                     // Fuß
      add(new THREE.BoxGeometry(1.62,.2,.94),dark,.2,.1,0);                    // Sohle
      add(new THREE.BoxGeometry(.5,.22,.94),dark,-.55,.1,0);                   // Absatz
      add(new THREE.BoxGeometry(.82,.24,.96),trim,-.35,1.62,0);               // Schaftrand (gold)
    }else if(shape==='thimble'){
      add(new THREE.CylinderGeometry(.74,.94,1.5,32),mat,0,.82,0);            // Becher
      const dome=add(new THREE.SphereGeometry(.74,28,20),mat,0,1.55,0); dome.scale.set(1,.7,1);  // Kuppe
      add(new THREE.TorusGeometry(.9,.08,12,32),trim,0,.16,0,Math.PI/2);      // Randband (gold)
      // ein paar Prägenäpfchen auf der Kuppe (dunkel)
      [[.35,1.6,.2],[-.35,1.62,.15],[0,1.72,-.3],[.15,1.55,-.42]].forEach(d=>add(new THREE.SphereGeometry(.1,10,8),dark,d[0],d[1],d[2]));
    }else if(shape==='lantern'){
      add(new THREE.BoxGeometry(1.16,.28,1.16),dark,0,.36,0);                  // Sockel
      add(new THREE.BoxGeometry(1.0,1.25,1.0),glass,0,1.05,0);                 // Glaskorpus
      [[.5,.5],[-.5,.5],[.5,-.5],[-.5,-.5]].forEach(c=>add(new THREE.BoxGeometry(.12,1.32,.12),trim,c[0],1.05,c[1]));  // Kanten (gold)
      add(new THREE.ConeGeometry(.9,.55,4),dark,0,1.98,0,0,Math.PI/4);        // Dach
      add(new THREE.TorusGeometry(.2,.05,10,20),trim,0,2.42,0,Math.PI/2);     // Henkel (gold)
    }else if(shape==='bell'){
      add(new THREE.CylinderGeometry(.5,1.0,1.35,36),mat,0,.85,0);            // Glockenkörper
      const cap=add(new THREE.SphereGeometry(.5,28,18),mat,0,1.5,0); cap.scale.set(1,.8,1);  // Haube
      add(new THREE.TorusGeometry(.22,.07,12,24),trim,0,1.95,0,Math.PI/2);    // Öse (gold)
      add(new THREE.TorusGeometry(1.0,.09,12,36),trim,0,.2,0,Math.PI/2);      // Randring (gold)
      add(new THREE.SphereGeometry(.17,14,12),dark,0,.28,0);                  // Klöppel
    }else{ // bag (Geldsack)
      const s=add(new THREE.SphereGeometry(.86,28,22),mat,0,.8,0); s.scale.set(1,1.08,1);
      add(new THREE.CylinderGeometry(.4,.62,.5,24),mat,0,1.5,0);               // Hals
      add(new THREE.TorusGeometry(.4,.09,12,24),trim,0,1.55,0,Math.PI/2);      // goldene Schnur
      add(new THREE.SphereGeometry(.12,14,12),trim,0,1.82,0);                  // Knoten
    }
    g.scale.setScalar(PAWN_SCALE);
    g.traverse(o=>{o.castShadow=true;});
    return g;
  }

  /* ---- Weiche runde Rauchtextur (einmal erzeugt, geteilt) ---- */
  function _puffTexture(){
    const P=64, cv=document.createElement('canvas'); cv.width=cv.height=P;
    const x=cv.getContext('2d');
    const g=x.createRadialGradient(P/2,P/2,0,P/2,P/2,P/2);
    g.addColorStop(0,'rgba(255,255,255,0.9)');
    g.addColorStop(0.5,'rgba(210,210,210,0.5)');
    g.addColorStop(1,'rgba(200,200,200,0)');
    x.fillStyle=g; x.fillRect(0,0,P,P);
    return new THREE.CanvasTexture(cv);
  }
  /* ---- Eine Rauchwolke am Heck des Autos ausstoßen ---- */
  function emitPuff(mesh,heading){
    if(!smokeGroup||!puffTex||puffs.length>60) return;
    const h=(heading==null?0:heading);
    const fx=Math.cos(h), fz=-Math.sin(h);                 // Fahrtrichtung (Welt)
    const rx=mesh.position.x-fx*1.1, rz=mesh.position.z-fz*1.1;   // Heck
    const mat=new THREE.SpriteMaterial({map:puffTex,color:0x8f8f8a,transparent:true,opacity:0.5,depthWrite:false});
    const s=new THREE.Sprite(mat); s.position.set(rx,PAWN_Y,rz);
    const s0=0.5; s.scale.set(s0,s0,1); smokeGroup.add(s);
    puffs.push({s,life:0,ttl:0.7+Math.random()*0.3,
      vx:(Math.random()-0.5)*0.4-fx*0.3, vy:1.4+Math.random()*0.6, vz:(Math.random()-0.5)*0.4-fz*0.3,
      s0:s0, s1:2.0+Math.random()});
  }

  /* ---- Ringförmige Wellen-Textur (einmal erzeugt, geteilt) ----
     Durchsichtige Mitte, heller Ring, weich auslaufender Rand → sieht als flach
     auf dem Wasser liegender Ring aus, der sich ausbreitet. */
  function _waveTexture(){
    const P=64, cv=document.createElement('canvas'); cv.width=cv.height=P;
    const x=cv.getContext('2d');
    const g=x.createRadialGradient(P/2,P/2,0,P/2,P/2,P/2);
    g.addColorStop(0.00,'rgba(255,255,255,0)');
    g.addColorStop(0.55,'rgba(210,235,255,0)');
    g.addColorStop(0.74,'rgba(224,244,255,0.85)');   // heller Ringkamm
    g.addColorStop(0.86,'rgba(150,200,240,0.35)');
    g.addColorStop(1.00,'rgba(150,200,240,0)');
    x.fillStyle=g; x.fillRect(0,0,P,P);
    return new THREE.CanvasTexture(cv);
  }
  /* ---- Heller Himmel-Hintergrund (vertikaler Verlauf, Vollbild) ---- */
  function _skyTexture(){
    const W=16,H=256, cv=document.createElement('canvas'); cv.width=W; cv.height=H;
    const x=cv.getContext('2d'); const g=x.createLinearGradient(0,0,0,H);
    g.addColorStop(0.00,'#0c1f15');   // tiefes Nachtgrün (Zenit)
    g.addColorStop(0.42,'#173a28');
    g.addColorStop(0.74,'#24533a');
    g.addColorStop(1.00,'#3c7458');   // gedämpfter Salbei-Horizont
    x.fillStyle=g; x.fillRect(0,0,W,H);
    const t=new THREE.CanvasTexture(cv); t.colorSpace=THREE.SRGBColorSpace; return t;
  }
  /* ---- Warme Holz-Textur (konzentrische Maserringe) für die Tischplatte ---- */
  function _woodTexture(){
    const P=512, cv=document.createElement('canvas'); cv.width=cv.height=P;
    const x=cv.getContext('2d'); const cx=P/2, cy=P/2;
    x.fillStyle='#b07c42'; x.fillRect(0,0,P,P);
    for(let r=P*0.72;r>0;r-=5+Math.random()*7){
      x.beginPath(); x.ellipse(cx,cy,r,r*0.92,0.3,0,Math.PI*2);
      const t=r/(P*0.72); x.strokeStyle=`rgba(${90+t*50|0},${54+t*34|0},${20+t*18|0},0.5)`;
      x.lineWidth=1.4+Math.random()*2.2; x.stroke();
    }
    const t=new THREE.CanvasTexture(cv); t.anisotropy=maxAniso; t.colorSpace=THREE.SRGBColorSpace;
    return t;
  }
  /* ---- Eine Kielwelle ums Schiff ausstoßen (flacher Ring auf der Feldoberfläche) ---- */
  function emitWave(mesh){
    if(!smokeGroup||!waveTex||waves.length>36) return;
    const m=new THREE.Mesh(waveGeo,new THREE.MeshBasicMaterial({map:waveTex,transparent:true,opacity:0.6,depthWrite:false}));
    m.rotation.x=-Math.PI/2; m.position.set(mesh.position.x,TILE_H+0.02,mesh.position.z);   // knapp über der Feldkante
    const s0=1.1; m.scale.set(s0,s0,1); smokeGroup.add(m);
    waves.push({m,life:0,ttl:1.1+Math.random()*0.4,s0,s1:3.4+Math.random()*0.9});
  }

  /* ---- Figuren-Töne (WebAudio) — respektiert den globalen Stummschalter ---- */
  function _audio(){
    if(window.BrettSounds && BrettSounds.isMuted && BrettSounds.isMuted()) return null;
    try{ if(!_sac){ _sac=new (window.AudioContext||window.webkitAudioContext)();
        _sgain=_sac.createGain(); _sgain.connect(_sac.destination); }
      if(_sac.state==='suspended') _sac.resume(); return _sac; }catch(e){ return null; }
  }
  function _sfxVol(){ try{ return (window.BrettSounds&&BrettSounds.getSfxVolume)?BrettSounds.getSfxVolume()/100:1; }catch(e){ return 1; } }
  function _tone(c,dest,type,f0,f1,t0,dur,peak){
    const o=c.createOscillator(); o.type=type; o.frequency.setValueAtTime(f0,t0);
    if(f1!=null) o.frequency.linearRampToValueAtTime(f1,t0+dur);
    const g=c.createGain(); g.gain.setValueAtTime(0.0001,t0);
    g.gain.exponentialRampToValueAtTime(peak,t0+0.02);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+dur);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0+dur+0.02);
  }
  function tokenSound(shape){
    const c=_audio(); if(!c) return;
    const dest=_sgain; dest.gain.value=_sfxVol()*0.5;   // geteilter Master-Gain (kein Node-Leak pro Zug)
    const t=c.currentTime;
    if(shape==='car'){            // Hupe: zwei kurze Töne
      _tone(c,dest,'square',440,440,t,0.14,0.35);
      _tone(c,dest,'square',400,400,t+0.18,0.18,0.35);
    }else if(shape==='ship'){     // Schiffshorn: tief & lang
      _tone(c,dest,'sine',150,140,t,0.55,0.5);
      _tone(c,dest,'sine',75,72,t,0.55,0.3);
    }else if(shape==='hat'){      // dezenter Aufstiegston
      _tone(c,dest,'triangle',300,520,t,0.22,0.3);
    }else if(shape==='bell'){     // Glocke: heller Doppelklang
      _tone(c,dest,'sine',880,860,t,0.5,0.4);
      _tone(c,dest,'sine',1320,1300,t,0.45,0.2);
    }else if(shape==='boot'){     // Stiefel: zwei dumpfe Schritte
      _tone(c,dest,'sine',120,90,t,0.14,0.4);
      _tone(c,dest,'sine',120,90,t+0.2,0.14,0.4);
    }else if(shape==='thimble'){  // Fingerhut: feines Metall-Ping
      _tone(c,dest,'triangle',1500,1750,t,0.12,0.3);
    }else if(shape==='lantern'){  // Laterne: warmes Glimmen
      _tone(c,dest,'sine',520,660,t,0.3,0.3);
    }else{                        // Geldsack: Münzgeklimper
      [0,0.07,0.14].forEach((dt,i)=>_tone(c,dest,'triangle',900+i*260,1400+i*260,t+dt,0.10,0.25));
    }
  }

  /* ================= GRAFIKSTUFE + KONTEXTVERLUST (2026-11-28) ================= */
  let kontextWeg=false, _letzterWebGLFehler='';
  // three.js meldet den Grund nur per console.error („…blocked“) — für den Hinweis mitlesen.
  try{ const ce=console.error.bind(console); console.error=function(){ try{ const t=[].join.call(arguments,' '); if(/WebGL/.test(t)) _letzterWebGLFehler+=' '+t; }catch(e){} return ce.apply(console,arguments); }; }catch(e){}
  function _qualitaet(){
    let leicht=false; try{ leicht=sessionStorage.getItem('goldmile.gfx')==='leicht'||localStorage.getItem('goldmile.gfx')==='leicht'; }catch(e){}
    const handy=(window.matchMedia&&matchMedia('(pointer:coarse)').matches)||(navigator.deviceMemory&&navigator.deviceMemory<=4);
    if(leicht) return {leicht:true,aa:false,dpr:1,schatten:0,aniso:2};
    if(handy) return {leicht:false,aa:false,dpr:1.5,schatten:1024,aniso:4};
    return {leicht:false,aa:true,dpr:2,schatten:2048,aniso:8};
  }
  function _kontextWaechter(cv){
    let uhr=null;
    cv.addEventListener('webglcontextlost',e=>{
      e.preventDefault(); kontextWeg=true;      // preventDefault = Browser darf ihn wiederherstellen
      console.warn('[gold-mile] WebGL-Kontext verloren');
      clearTimeout(uhr);
      uhr=setTimeout(()=>{ if(!kontextWeg) return;
        // Kam nicht zurück: einmal mit leichter Grafik neu laden (Spielstand/Online-Sitzung übersteht das).
        let n=0; try{ n=+sessionStorage.getItem('goldmile.ctxReload')||0; }catch(e){}
        try{ sessionStorage.setItem('goldmile.gfx','leicht'); }catch(e){}
        if(n<1){ try{ sessionStorage.setItem('goldmile.ctxReload',String(n+1)); }catch(e){} location.reload(); }
        else if(window.gmOhne3D) window.gmOhne3D(true);
      },3000);
    },false);
    cv.addEventListener('webglcontextrestored',()=>{ kontextWeg=false; clearTimeout(uhr);
      console.warn('[gold-mile] WebGL-Kontext wieder da'); },false);
    // Läuft es eine Weile stabil, darf ein späterer Verlust wieder einmal neu laden.
    setTimeout(()=>{ if(!kontextWeg) try{ sessionStorage.removeItem('goldmile.ctxReload'); }catch(e){} },60000);
  }

  /* ================= AUFBAU ================= */
  function init(){
    host=document.getElementById('board'); if(!host) return;
    shell=host.closest('.board-shell'); if(shell)shell.classList.add('gm3d');
    host.classList.add('gm3d');
    if(inited){ return; }
    const w=host.clientWidth||600, h=host.clientHeight||w;
    // 2026-11-28: Grafikstufe. Am Handy (Brave/Android) riss der Grafikspeicher → Kontextverlust,
    // nach mehreren davon sperrt der Browser WebGL für die ganze Seite. Daher am Handy sparsam
    // (Pixeldichte ≤1,5, Schatten 1024, kein MSAA) und nach einem Verlust eine Stufe „leicht“.
    const Q=_qualitaet();
    try{ renderer=new THREE.WebGLRenderer({antialias:Q.aa,alpha:false,powerPreference:'default'}); }
    catch(e){ e.gmGesperrt=/blocked|context loss/i.test(String(e&&e.message)+' '+_letzterWebGLFehler); throw e; }
    try{ maxAniso=Math.min(Q.aniso,renderer.capabilities.getMaxAnisotropy()||8); }catch(e){}
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,Q.dpr));
    renderer.setSize(w,h,false);
    renderer.shadowMap.enabled=Q.schatten>0; renderer.shadowMap.type=Q.leicht?THREE.PCFShadowMap:THREE.PCFSoftShadowMap;
    _kontextWaechter(renderer.domElement);
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    // Umzug r128 → r164 (gemeinsame Fassung der Tisch-Bibliothek): Licht und Farben sollen
    // aussehen wie vorher — also klassische Lichtstärken und Hex-Farben ohne Umrechnung.
    renderer.useLegacyLights=true;
    // ACES-Filmic zog helle, gesättigte Töne (Farbbänder!) Richtung Weiß. Linear
    // hält die Sättigung; die Belichtung bleibt knapp unter 1, damit das helle
    // Pergament unter dem Key-Licht nicht ausbrennt.
    renderer.toneMapping=THREE.LinearToneMapping; renderer.toneMappingExposure=0.9;
    host.appendChild(renderer.domElement);

    scene=new THREE.Scene();
    // 2026-10-08: gedämpfter Violett-Himmel (Twilight) statt des vorher zu
    // grell-weißen Verlaufs. Vertikaler Verlauf (tiefes Nachtviolett → sanfter
    // Mauve-Horizont); lässt den hellen Tisch und die bunten Punkte abheben,
    // ohne den Spieler zu blenden.
    scene.background=_skyTexture();
    // Nebel nur für den fernen Tisch/Hintergrund — die Distanzen werden in
    // overview() an die Kamera-Entfernung gekoppelt, damit das Spielfeld selbst
    // (auch beim Herauszoomen) nie eingenebelt/abgedunkelt wird. Heller, luftiger
    // Nebelton, damit die Ränder nicht abdunkeln.
    scene.fog=new THREE.Fog(0x24503a,140,340);
    camera=new THREE.PerspectiveCamera(42,w/h,0.1,400);
    camNow.pos.copy(camWant.pos); camNow.tgt.copy(camWant.tgt);

    // Licht (dramatisch) — Füll-Licht bewusst knapp gehalten: weißes Ambient
    // wäscht Sättigung aus. Key-Licht so bemessen, dass das helle Pergament
    // unter linearem Tonemapping nicht ausbrennt.
    // Hellere, fröhliche Grundbeleuchtung (vorher bewusst düster fürs Grün):
    // kräftigeres Ambient + Himmel-Hemisphere lassen die Szene luftig wirken.
    // 2026-10-08: Beleuchtung deutlich zurückgenommen — vorher brannte der helle
    // Boden komplett aus (grell weiß). Gedämpfte Twilight-Stimmung, die Punkte
    // leuchten durch eigene Sättigung, nicht durch Überbelichtung.
    scene.add(new THREE.AmbientLight(0xffffff,.22));
    scene.add(new THREE.HemisphereLight(0xb9c6ff,0x6a5230,.34));
    const key=new THREE.DirectionalLight(0xffe9c2,1.02);
    key.position.set(-34,52,30); key.castShadow=true;
    key.shadow.mapSize.set(Q.schatten||512,Q.schatten||512); key.shadow.camera.near=10; key.shadow.camera.far=160;
    const sc=key.shadow.camera; sc.left=-40; sc.right=40; sc.top=40; sc.bottom=-40;
    scene.add(key);
    const rim=new THREE.DirectionalLight(0x7fb0ff,.42); rim.position.set(30,26,-34); scene.add(rim);
    const warm=new THREE.PointLight(0xffc98a,.34,120); warm.position.set(0,30,26); scene.add(warm);

    // Weiche Studio-Umgebung (IBL): gibt Metall/Messing echte Reflexe und nimmt
    // der Szene die Blässe. Aus einem kleinen Verlaufs-Canvas via PMREM erzeugt.
    try{
      const ec=document.createElement('canvas'); ec.width=128; ec.height=64; const ex=ec.getContext('2d');
      const eg=ex.createLinearGradient(0,0,0,64);
      // 2026-10-08: IBL stark gedämpft — der vorher fast weiße Verlauf (#fff7e6)
      // wusch über scene.environment jede matte Fläche Richtung Weiß (grell).
      eg.addColorStop(0.00,'#a3c4ae'); eg.addColorStop(0.46,'#6f977f');   // gedämpftes Oberlicht (Mauve)
      eg.addColorStop(0.54,'#4d715b'); eg.addColorStop(1.00,'#2a4636');   // Horizont → tiefes Violett
      ex.fillStyle=eg; ex.fillRect(0,0,128,64);
      ex.globalAlpha=.4;
      [['#d8e8c8',30],['#9fc6b6',96]].forEach(s=>{ ex.fillStyle=s[0]; ex.beginPath(); ex.ellipse(s[1],17,22,10,0,0,Math.PI*2); ex.fill(); });
      ex.globalAlpha=1;
      const etex=new THREE.CanvasTexture(ec); etex.mapping=THREE.EquirectangularReflectionMapping; etex.colorSpace=THREE.SRGBColorSpace;
      const pm=new THREE.PMREMGenerator(renderer); pm.compileEquirectangularShader&&pm.compileEquirectangularShader();
      scene.environment=pm.fromEquirectangular(etex).texture;
      etex.dispose(); pm.dispose();
    }catch(e){ /* ohne IBL fällt es sauber auf die reine Lichtberechnung zurück */ }

    boardGroup=new THREE.Group(); scene.add(boardGroup);
    // 2026-10-08: heller, verspielter Tisch statt dunkler Auffangfläche.
    // Runde Holzplatte + pastellfarbene Spielmatte (Filz) mit Konfetti-Sprenkeln
    // in den Gruppenfarben. Die Spieler sitzen rundherum (buildSeats).
    try{ buildTable(); }catch(e){ console.warn('[gold-mile] Tisch übersprungen:', e); }
    try{ buildCity(); }catch(e){ console.warn('[gold-mile] Stadt-Mittelpunkt übersprungen:', e); }
    try{ buildPath(); }catch(e){ console.warn('[gold-mile] Pfad-Band übersprungen:', e); }

    tileGroup=new THREE.Group(); boardGroup.add(tileGroup);
    pawnGroup=new THREE.Group(); boardGroup.add(pawnGroup);
    houseGroup=new THREE.Group(); boardGroup.add(houseGroup);
    smokeGroup=new THREE.Group(); boardGroup.add(smokeGroup); puffTex=_puffTexture();
    waveTex=_waveTexture(); waveGeo=new THREE.PlaneGeometry(1,1);
    // Highlight-Ring (leuchtet flach unter dem aktiven Punkt)
    hi=new THREE.Mesh(new THREE.RingGeometry(1.12,1.46,44),
      new THREE.MeshBasicMaterial({color:0xffe27a,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide}));
    hi.rotation.x=-Math.PI/2; hi.position.y=0.07; hi.renderOrder=5; boardGroup.add(hi);
    hi.userData.pos=null;

    raycaster=new THREE.Raycaster(); pointer=new THREE.Vector2();
    _kameraSteuerung(renderer.domElement);
    if(window.ResizeObserver){ new ResizeObserver(resize).observe(host); }
    window.addEventListener('resize', resize);
    tPrev=performance.now();
    if(!started){ started=true; requestAnimationFrame(loop); }
    inited=true;   // erst bei erfolgreichem Aufbau — bei WebGL-Fehler bleibt false
  }

  /* ---- Fenster-Textur (emissive): zufällig beleuchtete Fenster für die Skyline ---- */
  function buildWindowTex(cols,rows){
    const c=document.createElement('canvas'); c.width=48; c.height=96; const x=c.getContext('2d');
    x.fillStyle='#0c111a'; x.fillRect(0,0,48,96);
    const mw=48/cols, mh=96/rows;
    for(let r=0;r<rows;r++) for(let k=0;k<cols;k++){
      const on=Math.random()<0.66;
      x.fillStyle = on ? (Math.random()<0.5?'#ffd98a':'#fff3cf') : '#141b28';
      x.fillRect(k*mw+mw*0.24, r*mh+mh*0.22, mw*0.52, mh*0.5);
    }
    const t=new THREE.CanvasTexture(c); t.anisotropy=4; t.colorSpace=THREE.SRGBColorSpace; return t;
  }

  /* ================= STADT IM INNEREN (2026-11-26) =================
     Die Stadt füllt das ganze Innere bis an die Grundstücke: Stadtsockel, Ringstraße direkt
     hinter den Grundstücken (Autos in beiden Richtungen, Fußgänger auf den Gehwegen), Alleen
     zum Platz in der Mitte (Turm, Teich), Ringbahn mit Bahnhof (Zug hält dort) und Häuserblöcke
     in natürlichen Anstrichen — außen niedrige Wohnhäuser mit Ziegeldach, innen höher.
     Alle Häuser liegen in EINEM Mesh (eigene Zusammenführung, Farbe als Vertexfarbe), Autos und
     Menschen sind InstancedMeshes → wenige Draw-Calls, auch am Handy.
     Farben: Hex = sRGB → lin() (ColorManagement ist aus, sonst blass/grau).
     Radien hängen vom Winkel ab (Rundkurs ist kein Kreis): STR(a)/BAHN(a)/PLATZ. */
  const PLATZ_R=6.0;
  const lin=h=>new THREE.Color(h).convertSRGBToLinear();
  const STR=a=>LOOP.rAt(a)-6.3;                         // Mitte der Ringstraße
  const STR_HALB=0.85, GEH=0.45;                        // halbe Fahrbahn, Gehwegbreite
  const BAHN=a=>Math.max(PLATZ_R+2.0,0.47*LOOP.rAt(a)); // Mitte der Ringbahn
  const ALLEEN=[0.4,1.75,3.6,5.1], BHF_A=2.65;          // Winkel der Alleen und des Bahnhofs
  const KREIS_R=5.3, AL_HALB=0.65;                      // Kreisverkehr um den Platz, halbe Alleebreite
  let stadtHoch=null, stadtLeben=null, stadtDaten=null;
  function _winkelAbst(a,b){ let d=((a-b)%(Math.PI*2)+Math.PI*3)%(Math.PI*2)-Math.PI; return Math.abs(d); }
  /* Band entlang einer Radius-Funktion r(a) (±hw), y fest. u = Bogenlänge (für Strichtexturen). */
  function _band(rFn,hw,y,mat,N,skip){
    N=N||360; const v=[],uv=[],ix=[]; let s=0, px=null, pz=null;
    for(let k=0;k<=N;k++){ const a=k/N*Math.PI*2, r=rFn(a), c=Math.cos(a), sn=Math.sin(a);
      const x=c*r, z=sn*r; if(px!=null) s+=Math.hypot(x-px,z-pz); px=x; pz=z;
      v.push(c*(r+hw),y,sn*(r+hw), c*(r-hw),y,sn*(r-hw)); uv.push(s,1, s,0); }
    for(let k=0;k<N;k++){ if(skip&&skip((k+0.5)/N*Math.PI*2)) continue; const o=k*2; ix.push(o,o+1,o+2, o+1,o+3,o+2); }   // Normale nach oben; skip = Lücke (Einmündung)
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(v,3)); g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(ix); g.computeVertexNormals();
    const m=new THREE.Mesh(g,mat); m.receiveShadow=true; return m; }
  /* Polylinie entlang r(a) mit Bogenlänge → Punkt + Richtung bei Strecke s (für Zug/Autos). */
  function _bahnLinie(rFn,N){
    N=N||720; const P=[], cum=[0];
    for(let k=0;k<=N;k++){ const a=k/N*Math.PI*2, r=rFn(a); P.push([Math.cos(a)*r,Math.sin(a)*r]);
      if(k) cum.push(cum[k-1]+Math.hypot(P[k][0]-P[k-1][0],P[k][1]-P[k-1][1])); }
    const total=cum[N];
    return { total, at(s){ s=((s%total)+total)%total; let lo=0,hi=N; while(lo<hi){ const m=(lo+hi)>>1; if(cum[m]<s) lo=m+1; else hi=m; }
      const i=Math.max(1,lo), f=(s-cum[i-1])/Math.max(1e-6,cum[i]-cum[i-1]), A=P[i-1], B=P[i];
      return {x:A[0]+(B[0]-A[0])*f, z:A[1]+(B[1]-A[1])*f, dx:B[0]-A[0], dz:B[1]-A[1]}; },
      sVon(a){ const k=Math.round((((a%(Math.PI*2))+Math.PI*2)%(Math.PI*2))/(Math.PI*2)*N); return cum[k]; } };
  }
  /* Geschlossene Autoroute aus Mittellinienpunkten: Ecken per Chaikin abrunden (Abbiegen in weichem
     Bogen), dann um `spur` nach rechts versetzen (Rechtsverkehr). Liefert at(s) wie _bahnLinie. */
  function _route(P,spur){
    for(let it=0;it<3;it++){ const Q=[]; for(let i=0;i<P.length;i++){ const a=P[i], b=P[(i+1)%P.length];
      Q.push([a[0]*0.75+b[0]*0.25,a[1]*0.75+b[1]*0.25],[a[0]*0.25+b[0]*0.75,a[1]*0.25+b[1]*0.75]); } P=Q; }
    const n=P.length, O=[], cum=[0];
    for(let i=0;i<n;i++){ const a=P[(i-1+n)%n], b=P[(i+1)%n]; let dx=b[0]-a[0], dz=b[1]-a[1]; const L=Math.hypot(dx,dz)||1;
      O.push([P[i][0]-dz/L*spur, P[i][1]+dx/L*spur]); }
    O.push(O[0]); for(let i=1;i<O.length;i++) cum.push(cum[i-1]+Math.hypot(O[i][0]-O[i-1][0],O[i][1]-O[i-1][1]));
    const total=cum[cum.length-1];
    return { total, at(s){ s=((s%total)+total)%total; let lo=0,hi=cum.length-1; while(lo<hi){ const m=(lo+hi)>>1; if(cum[m]<s) lo=m+1; else hi=m; }
      const i=Math.max(1,lo), f=(s-cum[i-1])/Math.max(1e-6,cum[i]-cum[i-1]), A=O[i-1], B=O[i];
      return {x:A[0]+(B[0]-A[0])*f, z:A[1]+(B[1]-A[1])*f, dx:B[0]-A[0], dz:B[1]-A[1]}; } };
  }
  /* Mehrere Geometrien (schon in Weltlage) zu einer zusammenfügen; color je Teil als Vertexfarbe. */
  function _zusammen(teile){
    let n=0; const gs=teile.map(t=>{ const g=t.g.index?t.g.toNonIndexed():t.g; n+=g.attributes.position.count; return {g,c:t.c}; });
    const pos=new Float32Array(n*3), nor=new Float32Array(n*3), uv=new Float32Array(n*2), col=new Float32Array(n*3);
    let o=0;
    for(const {g,c} of gs){ const P=g.attributes.position, N=g.attributes.normal, U=g.attributes.uv, k=P.count;
      pos.set(P.array,o*3); nor.set(N.array,o*3); if(U) uv.set(U.array,o*2);
      for(let i=0;i<k;i++){ col[(o+i)*3]=c.r; col[(o+i)*3+1]=c.g; col[(o+i)*3+2]=c.b; }
      o+=k; }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(pos,3)); g.setAttribute('normal',new THREE.BufferAttribute(nor,3));
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2)); g.setAttribute('color',new THREE.BufferAttribute(col,3));
    g.computeBoundingSphere(); return g; }
  /* Fassade: 4×4 Fenster je Kachel, weiße Wand (wird mit der Hausfarbe multipliziert). */
  function _fassadenTex(){
    const mk=(licht)=>{ const c=document.createElement('canvas'); c.width=c.height=256; const x=c.getContext('2d');
      x.fillStyle=licht?'#000':'#fff'; x.fillRect(0,0,256,256);
      for(let r=0;r<4;r++) for(let k=0;k<4;k++){ const X=k*64+18, Y=r*64+16;
        if(licht){ if(Math.random()<0.4){ x.fillStyle=Math.random()<0.5?'#ffcf7a':'#ffe7b0'; x.fillRect(X+2,Y+2,24,30); } continue; }
        x.fillStyle='#e9e2d4'; x.fillRect(X-3,Y-3,34,40);                       // Fensterrahmen
        x.fillStyle='#4a5d70'; x.fillRect(X,Y,28,34);                           // Glas
        x.fillStyle='rgba(255,255,255,.25)'; x.fillRect(X,Y,12,34);
        x.fillStyle='#d5cbb8'; x.fillRect(X-4,Y+36,36,4); }                       // Sims
      const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t; };
    return {map:mk(false), licht:mk(true)}; }
  /* Box (Weltlage) mit Fassaden-UVs: ein Fenster je 0,55 Breite und 0,62 Höhe, Dach/Boden = Wand. */
  const MOD_W=0.55, MOD_H=0.62;
  function _hausBox(w,h,d,px,pz,rot){
    const g=new THREE.BoxGeometry(w,h,d), uv=g.attributes.uv;
    const breite=[d,d,0,0,w,w];                                   // Flächen: +x −x +y −y +z −z
    for(let f=0;f<6;f++) for(let i=0;i<4;i++){ const j=f*4+i;
      if(!breite[f]){ uv.setXY(j,0.02,0.02); continue; }
      uv.setXY(j, uv.getX(j)*breite[f]/(4*MOD_W), uv.getY(j)*h/(4*MOD_H)+0.02); }
    g.translate(0,h/2,0); g.rotateY(rot); g.translate(px,0,pz); return g; }
  let _prisma=null;
  function _dachGiebel(w,h,d,hr,px,pz,rot){
    if(!_prisma) _prisma=new THREE.CylinderGeometry(0.5,0.5,1,3).rotateZ(Math.PI/2).rotateX(-Math.PI/2);
    const g=_prisma.clone(); g.scale(w*1.06,hr/0.75,d*1.08/0.866); g.translate(0,h+0.25*hr/0.75,0);
    g.rotateY(rot); g.translate(px,0,pz); return g; }

  function buildCity(){
    cityGroup=new THREE.Group(); boardGroup.add(cityGroup);
    stadtHoch=new THREE.Group(); stadtLeben=new THREE.Group(); cityGroup.add(stadtHoch); cityGroup.add(stadtLeben);
    const M=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:lin(c),metalness:.02,roughness:.85,envMapIntensity:.5},o||{}));
    const rnd=(a,b)=>a+Math.random()*(b-a), wahl=l=>l[(Math.random()*l.length)|0];

    // ---- Stadtsockel: Pflaster bis kurz vor die Felder, Seitenwand als Bordstein ----
    const sh=new THREE.Shape();
    for(let k=0;k<=240;k++){ const a=k/240*Math.PI*2, r=LOOP.rAt(a)-1.75; const x=Math.cos(a)*r, z=Math.sin(a)*r;
      k?sh.lineTo(x,-z):sh.moveTo(x,-z); }
    const sg=new THREE.ExtrudeGeometry(sh,{depth:0.9,bevelEnabled:false,curveSegments:1}); sg.rotateX(-Math.PI/2); sg.translate(0,-0.9,0);
    const sockel=new THREE.Mesh(sg,[M('#8c8371'),M('#6f6656')]); sockel.receiveShadow=true; cityGroup.add(sockel);

    // ---- Ringstraße mit Gehwegen und Mittellinie ----
    const asphalt=M('#55565c',{roughness:.95}), geh=M('#a39b8c'), bord=M('#e6dfcf');
    cityGroup.add(_band(STR,STR_HALB,0.02,asphalt));
    cityGroup.add(_band(a=>STR(a)+STR_HALB+GEH/2,GEH/2,0.06,geh));
    // Innerer Gehweg der Ringstraße entsteht unten mit den Einmündungen (exakte Lücken)
    const strichC=document.createElement('canvas'); strichC.width=64; strichC.height=4; const sx=strichC.getContext('2d');
    sx.fillStyle='#f4efe2'; sx.fillRect(0,0,34,4);
    const strich=new THREE.CanvasTexture(strichC); strich.wrapS=THREE.RepeatWrapping; strich.repeat.set(1/1.2,1); strich.colorSpace=THREE.SRGBColorSpace;
    cityGroup.add(_band(STR,0.035,0.035,new THREE.MeshBasicMaterial({map:strich,transparent:true,toneMapped:false})));
    // ---- Alleen vom Kreisverkehr zur Ringstraße: Gehwege, abgerundete Einmündung, Zebrastreifen, Bahnübergang ----
    const zebraC=document.createElement('canvas'); zebraC.width=8; zebraC.height=64; const zx=zebraC.getContext('2d');
    for(let k=0;k<4;k++){ zx.fillStyle='#f4efe2'; zx.fillRect(0,k*16+3,8,10); }
    const zebra=new THREE.CanvasTexture(zebraC); zebra.colorSpace=THREE.SRGBColorSpace;
    const zebraM=new THREE.MeshBasicMaterial({map:zebra,transparent:true,toneMapped:false});
    const planke=M('#6d6258',{roughness:.9});
    const flach=(geo,y,al,mat)=>{ geo.rotateX(-Math.PI/2); geo.translate(0,y,0); geo.rotateY(-al); const m=new THREE.Mesh(geo,mat); m.receiveShadow=true; cityGroup.add(m); return m; };
    const lokal=(x0,x1,w,yz)=>{ const g=new THREE.PlaneGeometry(x1-x0,w); g.translate((x0+x1)/2,-(yz||0),0); return g; };   // x radial, y = −lateral
    /* 2026-11-26: Einmündungen exakt an der echten (gekrümmten) Straßenkante gerechnet, damit Gehwege,
       Eckrundungen und Fahrbahn bündig anschließen (vorher: Keil in der Fahrbahn, überstehende Ecken,
       Pflasterstreifen zwischen Allee und Kreisel). Koordinaten je Allee: ax = entlang der Allee (radial),
       la = quer dazu. e(a) = Fahrbahnkante; s = Seite der Allee (−1 innen an der Ringstraße, +1 außen am Kreisel). */
    const RF=0.6;                                            // Radius der Bordsteinrundung
    const W2=(al,ax,la)=>[ax*Math.cos(al)-la*Math.sin(al), ax*Math.sin(al)+la*Math.cos(al)];
    const PW=(a,r)=>[Math.cos(a)*r, Math.sin(a)*r];
    const quer=(e,a,al)=>e(a)*Math.sin(a-al), laengs=(e,a,al)=>e(a)*Math.cos(a-al);
    const findA=(e,al,sd,L)=>{ let lo=al, hi=al+sd*0.9; for(let k=0;k<50;k++){ const m=(lo+hi)/2; if(quer(e,m,al)*sd<L) lo=m; else hi=m; } return (lo+hi)/2; };
    const flaeche=(pts,y,mat)=>{ const sh=new THREE.Shape(pts.map(p=>new THREE.Vector2(p[0],-p[1])));
      const g=new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI/2); g.translate(0,y,0); const m=new THREE.Mesh(g,mat); m.receiveShadow=true; cityGroup.add(m); return m; };
    const bez=(A,C,B,n)=>{ const o=[]; for(let k=1;k<n;k++){ const t=k/n, u=1-t; o.push([u*u*A[0]+2*u*t*C[0]+t*t*B[0], u*u*A[1]+2*u*t*C[1]+t*t*B[1]]); } return o; };
    function knoten(e,s,al){
      const seite={};
      for(const sd of [-1,1]){
        const aC=findA(e,al,sd,AL_HALB), a1=findA(e,al,sd,AL_HALB+RF), C=PW(aC,e(aC)), xC=laengs(e,aC,al);
        const P1=PW(a1,e(a1)), P2=W2(al,xC+s*RF,sd*AL_HALB), rund=bez(P2,C,P1,10);
        const eh=a=>e(a)+s*GEH, aQ=findA(eh,al,sd,AL_HALB+GEH);
        const hinten=[]; for(let k=0;k<=6;k++){ const a=a1+(aQ-a1)*k/6; hinten.push(PW(a,eh(a))); }
        flaeche([P2,...rund,P1,...hinten,W2(al,xC+s*RF,sd*(AL_HALB+GEH))],0.06,geh);   // Gehweg-Ecke
        seite[sd]={a1,P1,P2,rund,x2:xC+s*RF};
      }
      // Fahrbahn-Trichter: Rundung links → ein Stück in die Querstraße hinein → Rundung rechts
      const L=seite[-1], R=seite[1], qpts=[];
      for(let k=0;k<=8;k++){ const a=L.a1+(R.a1-L.a1)*k/8; qpts.push(PW(a,e(a)-s*0.35)); }
      flaeche([L.P2,...L.rund,L.P1,...qpts,R.P1,...R.rund.slice().reverse(),R.P2,
        W2(al,R.x2+s*0.4,AL_HALB),W2(al,L.x2+s*0.4,-AL_HALB)],0.024,asphalt);
      return seite;
    }
    // Gehweg entlang e(a) mit Lücken (Intervalle exakt an den Einmündungen)
    function gehwegRing(e,s,luecken,N){
      luecken.sort((x,y)=>x[0]-y[0]); const v=[],ix=[];
      const ints=luecken.map((g,i)=>[g[1], i+1<luecken.length?luecken[i+1][0]:luecken[0][0]+Math.PI*2]);
      for(const [a0,a1] of ints){ const n=Math.max(2,Math.ceil((a1-a0)/(Math.PI*2)*N)), o=v.length/3;
        for(let k=0;k<=n;k++){ const a=a0+(a1-a0)*k/n, r=e(a), c=Math.cos(a), sn=Math.sin(a);
          v.push(c*(r+s*GEH),0.06,sn*(r+s*GEH), c*r,0.06,sn*r); }
        for(let k=0;k<n;k++){ const q=o+k*2; ix.push(q,q+1,q+2, q+1,q+3,q+2); } }
      const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(v,3)); g.setIndex(ix);
      // Wicklung je nach Seite so drehen, dass die Normale nach oben zeigt
      g.computeVertexNormals(); if(g.attributes.normal.getY(0)<0){ const a=g.index.array; for(let k=0;k<a.length;k+=3){ const t=a[k+1]; a[k+1]=a[k+2]; a[k+2]=t; } g.computeVertexNormals(); }
      const m=new THREE.Mesh(g,geh); m.receiveShadow=true; cityGroup.add(m); }
    const RING_E=a=>STR(a)-STR_HALB, KREIS_E=()=>KREIS_R+0.55;
    const lueckenRing=[], lueckenKreis=[];
    for(const al of ALLEEN){
      const aussen=knoten(RING_E,-1,al), innen=knoten(KREIS_E,1,al);
      lueckenRing.push([aussen[-1].a1,aussen[1].a1]); lueckenKreis.push([innen[-1].a1,innen[1].a1]);
      const x1=RING_E(al), xa=Math.min(innen[-1].x2,innen[1].x2), xb=Math.max(aussen[-1].x2,aussen[1].x2);
      flach(lokal(KREIS_R,xb+0.05,AL_HALB*2),0.025,al,asphalt);
      // Gehwege entlang der Allee: genau von Ecke zu Ecke
      for(const sd of [-1,1]) flach(lokal(innen[sd].x2,aussen[sd].x2,GEH,sd*(AL_HALB+GEH/2)),0.06,al,geh);
      // Mittelstrich bis vor den Zebrastreifen
      const st=strich.clone(); st.repeat.set((x1-1.3-(xa+0.3))/1.2,1); st.needsUpdate=true;
      flach(lokal(xa+0.3,x1-1.3,0.06),0.04,al,new THREE.MeshBasicMaterial({map:st,transparent:true,toneMapped:false}));
      flach(lokal(x1-1.15,x1-0.7,AL_HALB*1.9),0.045,al,zebraM);
      // Bahnübergang: Bohlen zwischen den Schienen (auch über die Gehwege)
      const rb=BAHN(al); flach(lokal(rb-0.6,rb+0.6,AL_HALB*2+GEH*2),0.105,al,planke);
    }
    gehwegRing(RING_E,-1,lueckenRing,1440);
    gehwegRing(KREIS_E,1,lueckenKreis,240);
    // Kreisverkehr um den Platz
    cityGroup.add(_band(()=>KREIS_R,0.55,0.07,asphalt,180));
    cityGroup.add(_band(()=>KREIS_R-0.6,0.06,0.075,M('#e6dfcf'),180));
    // ---- Platz in der Mitte ----
    const platz=new THREE.Mesh(new THREE.CylinderGeometry(KREIS_R+0.55,KREIS_R+0.55,0.06,64),M('#a99b7d')); platz.position.y=0.03; platz.receiveShadow=true; cityGroup.add(platz);
    const rasen=new THREE.Mesh(new THREE.RingGeometry(3.2,4.6,48).rotateX(-Math.PI/2),M('#4f8a3e')); rasen.position.y=0.065; cityGroup.add(rasen);

    // ---- Ringbahn: Schotter, Schwellen (instanziert), Schienen ----
    cityGroup.add(_band(BAHN,0.55,0.03,M('#8b8072',{roughness:1})));
    const linie=_bahnLinie(BAHN), nSchw=Math.floor(linie.total/0.42);
    const schw=new THREE.InstancedMesh(new THREE.BoxGeometry(0.16,0.06,0.9),M('#6b4a32'),nSchw), d=new THREE.Object3D();
    for(let i=0;i<nSchw;i++){ const p=linie.at(i*0.42); d.position.set(p.x,0.07,p.z); d.rotation.set(0,Math.atan2(-p.dz,p.dx),0); d.updateMatrix(); schw.setMatrixAt(i,d.matrix); }
    schw.receiveShadow=true; cityGroup.add(schw);
    const stahl=M('#9aa0a6',{metalness:.7,roughness:.35});
    cityGroup.add(_band(a=>BAHN(a)+0.28,0.04,0.12,stahl)); cityGroup.add(_band(a=>BAHN(a)-0.28,0.04,0.12,stahl));

    // ---- Bahnhof: Bahnsteig, Dach auf Stützen, Empfangsgebäude mit Uhr ----
    const bhf=new THREE.Group(), rB=BAHN(BHF_A); bhf.position.set(Math.cos(BHF_A)*rB,0,Math.sin(BHF_A)*rB); bhf.rotation.y=-BHF_A;   // lokal +x = nach außen
    const steig=new THREE.Mesh(new THREE.BoxGeometry(0.9,0.28,5.2),M('#d8cbb0')); steig.position.set(1.05,0.14,0); steig.receiveShadow=true; bhf.add(steig);
    const kante=new THREE.Mesh(new THREE.BoxGeometry(0.08,0.02,5.2),M('#f1d24a')); kante.position.set(0.66,0.29,0); bhf.add(kante);
    const dachM=M('#7a2f24',{roughness:.6}), stuetzeM=M('#3b3f44',{metalness:.4,roughness:.5});
    const dach=new THREE.Mesh(new THREE.BoxGeometry(1.2,0.08,4.6),dachM); dach.position.set(1.05,1.25,0); dach.rotation.z=-0.12; dach.castShadow=true; bhf.add(dach);
    for(const z of [-1.9,-0.6,0.6,1.9]){ const st=new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.04,0.95,6),stuetzeM); st.position.set(1.25,0.75,z); bhf.add(st); }
    const empf=new THREE.Mesh(new THREE.BoxGeometry(1.4,1.5,3.0),M('#b5553d')); empf.position.set(2.2,0.75,0); empf.castShadow=true; bhf.add(empf);
    const eDach=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,1,3).rotateZ(Math.PI/2).rotateX(-Math.PI/2).rotateY(Math.PI/2),M('#4b4e57'));
    eDach.scale.set(1.5/0.866,0.7/0.75,3.2); eDach.position.set(2.2,1.5+0.25*0.7/0.75,0); eDach.castShadow=true; bhf.add(eDach);
    const uhr=new THREE.Mesh(new THREE.CylinderGeometry(0.26,0.26,0.05,20).rotateZ(Math.PI/2),M('#f7f2e4',{emissive:lin('#fff2c4'),emissiveIntensity:.3})); uhr.position.set(1.48,1.15,0); bhf.add(uhr);
    for(const z of [-0.9,0,0.9]){ const tr=new THREE.Mesh(new THREE.BoxGeometry(0.03,0.6,0.4),M('#3d5a74')); tr.position.set(1.49,0.45,z); bhf.add(tr); }
    stadtHoch.add(bhf);

    // ---- Häuser: Raster über das Innere, außen niedrig mit Giebeldach, innen höher ----
    const WOHN=['#e9dcc0','#e2b77d','#d98a5f','#c45f45','#f1ead9','#e8c766','#b9cfa8','#dba3a0','#a9c1d6','#d6b48c'];
    const MITTEL=['#e2c99a','#c98d63','#b8604a','#ecd9b2','#d4a86e','#a7c0d2','#e8c77c','#a86f55','#c7d6a8'];
    const HOCH=['#d8c39a','#c98f6b','#e3d3b4','#9fbad0','#b9705a','#d6b77e'];
    const ZIEGEL=['#a8452f','#93392a','#b65a3a','#5d5f66','#7a4a33'];
    const koerper=[], daecher=[];
    const STEP=1.85;
    for(let gx=-32;gx<=32;gx+=STEP) for(let gz=-32;gz<=32;gz+=STEP){
      const x=gx+rnd(-0.25,0.25), z=gz+rnd(-0.25,0.25), r=Math.hypot(x,z), a=Math.atan2(z,x), L=LOOP.rAt(a);
      const w=rnd(1.05,1.45), dd=rnd(1.0,1.4), halb=Math.max(w,dd)*0.6;
      const aussen=STR(a)-STR_HALB-GEH-0.15-halb, bahn=BAHN(a);
      if(r>aussen || r<PLATZ_R+0.4+halb || Math.abs(r-bahn)<0.55+0.3+halb) continue;
      if(ALLEEN.some(al=>Math.cos(a-al)>0 && Math.abs(r*Math.sin(a-al))<0.65+0.25+halb)) continue;
      if(_winkelAbst(a,BHF_A)*r<3.4 && r>bahn-1 && r<bahn+3.8) continue;          // Bahnhof
      if(Math.random()<0.07) continue;                                              // Lücken = Höfe
      const t=Math.min(1,Math.max(0,(r-PLATZ_R)/Math.max(1,aussen-PLATZ_R))), rot=-a+(Math.random()<0.15?0.12:0);
      const h=Math.max(1.05,0.95+Math.pow(1-t,1.7)*5.2+rnd(-0.3,1.0)), stock=Math.round(h/MOD_H);
      const hh=Math.max(2,stock)*MOD_H+0.1;
      const farbe=hh<2.3?wahl(WOHN):hh<4?wahl(MITTEL):wahl(HOCH);
      koerper.push({g:_hausBox(w,hh,dd,x,z,rot),c:lin(farbe)});
      if(hh<2.3) daecher.push({g:_dachGiebel(w,hh,dd,rnd(0.5,0.75),x,z,rot),c:lin(wahl(ZIEGEL))});
      else { const fl=new THREE.BoxGeometry(w*0.96,0.12,dd*0.96); fl.translate(0,hh+0.06,0); fl.rotateY(rot); fl.translate(x,0,z);
        daecher.push({g:fl,c:lin(hh<4?'#7d6a58':'#6a6460')});
        if(Math.random()<0.5){ const ka=new THREE.BoxGeometry(w*0.3,0.3,dd*0.3); ka.translate(rnd(-w*0.2,w*0.2),hh+0.27,rnd(-dd*0.2,dd*0.2)); ka.rotateY(rot); ka.translate(x,0,z);
          daecher.push({g:ka,c:lin('#8a8580')}); } } }
    const tex=_fassadenTex();
    const hausMat=new THREE.MeshStandardMaterial({vertexColors:true,map:tex.map,roughness:.78,metalness:.02,envMapIntensity:.45,
      emissive:0xffffff,emissiveMap:tex.licht,emissiveIntensity:.35});
    if(koerper.length){ const hm=new THREE.Mesh(_zusammen(koerper),hausMat); hm.castShadow=true; hm.receiveShadow=true; stadtHoch.add(hm); }
    if(daecher.length){ const dm=new THREE.Mesh(_zusammen(daecher),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.7,metalness:.03,envMapIntensity:.4}));
      dm.castShadow=true; dm.receiveShadow=true; stadtHoch.add(dm); }
    cityLights.push({mat:hausMat, phase:0, amp:0.08, base:0.35});

    // ---- Wahrzeichen-Turm, Leuchtfeuer, Teich, Bäume, Laternen ----
    const tMat=M('#e0c98f',{metalness:.45,roughness:.35,envMapIntensity:1.0});
    const tower=new THREE.Mesh(new THREE.CylinderGeometry(0.75,1.15,8.4,6),tMat); tower.position.y=4.2; tower.castShadow=true; stadtHoch.add(tower);
    const spire=new THREE.Mesh(new THREE.ConeGeometry(0.75,2.2,6),tMat); spire.position.y=9.5; spire.castShadow=true; stadtHoch.add(spire);
    beacon=new THREE.Group(); beacon.position.y=10.7; stadtHoch.add(beacon);
    const blMat=new THREE.MeshStandardMaterial({color:0xffe08a,emissive:0xffcf5a,emissiveIntensity:1.15,metalness:.2,roughness:.4});
    [0.95,-0.95].forEach(dx=>{ const bl=new THREE.Mesh(new THREE.SphereGeometry(0.26,14,10),blMat); bl.position.set(dx,0,0); beacon.add(bl); });
    const pond=new THREE.Mesh(new THREE.CylinderGeometry(1.25,1.25,0.08,36),M('#3f7fa0',{metalness:.5,roughness:.12,envMapIntensity:1.2}));
    pond.position.set(2.4,0.08,-1.6); stadtHoch.add(pond);
    // Bäume: alle in einem Mesh (Vertexfarben) — einzeln waren es >150 Draw-Calls
    const baumTeile=[], LAUB=['#3f8a45','#4f9a3e','#2f7a48','#5a9a3a'];
    const baum=(px,pz,s)=>{ baumTeile.push({g:new THREE.CylinderGeometry(0.08*s,0.11*s,0.55*s,6).translate(px,0.06+0.27*s,pz),c:lin('#6a4527')});
      baumTeile.push({g:new THREE.IcosahedronGeometry(0.5*s,0).translate(px,0.06+0.85*s,pz),c:lin(wahl(LAUB))}); };
    for(let k=0;k<14;k++){ const a=k/14*Math.PI*2+0.1; if(ALLEEN.some(al=>_winkelAbst(a,al)<0.25)||Math.hypot(Math.cos(a)*3.9-2.4,Math.sin(a)*3.9+1.6)<1.7) continue; baum(Math.cos(a)*3.9,Math.sin(a)*3.9,rnd(0.8,1.1)); }
    // Alleebäume beidseits der Alleen
    for(const al of ALLEEN) for(let r=PLATZ_R+1.0;r<STR(al)-STR_HALB-1.4;r+=1.7) for(const sd of [-1,1]){
      const px=Math.cos(al)*r+Math.cos(al+Math.PI/2)*1.25*sd, pz=Math.sin(al)*r+Math.sin(al+Math.PI/2)*1.25*sd;
      if(Math.abs(r-BAHN(al))<1.0) continue; baum(px,pz,0.55); }
    if(baumTeile.length){ const bm=new THREE.Mesh(_zusammen(baumTeile),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8,metalness:0,envMapIntensity:.4}));
      bm.castShadow=true; stadtHoch.add(bm); }
    const lampMat=new THREE.MeshStandardMaterial({color:0xffe6a0,emissive:0xffcf6a,emissiveIntensity:1.0}), postMat=M('#2e2e33',{metalness:.4,roughness:.6});
    for(let k=0;k<12;k++){ const a=k/12*Math.PI*2+0.13, r=KREIS_R-0.72, cx=Math.cos(a)*r, cz=Math.sin(a)*r;
      const post=new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.05,0.9,6),postMat); post.position.set(cx,0.5,cz); stadtHoch.add(post);
      const lamp=new THREE.Mesh(new THREE.SphereGeometry(0.12,10,8),lampMat); lamp.position.set(cx,1.0,cz); stadtHoch.add(lamp); }
    // ---- Luftschiff ----
    airship=new THREE.Group();
    const body=new THREE.Mesh(new THREE.SphereGeometry(1.4,20,14),M('#b6382f',{metalness:.2,roughness:.5})); body.scale.set(2.3,1,1); body.castShadow=true; airship.add(body);
    const fin=new THREE.Mesh(new THREE.BoxGeometry(0.8,1.0,0.08),M('#f0e2b0')); fin.position.set(-3.0,0,0); airship.add(fin);
    const gond=new THREE.Mesh(new THREE.BoxGeometry(1.3,0.5,0.5),M('#362c22')); gond.position.set(0,-1.25,0); airship.add(gond);
    airship.position.set(7,17,0); airship.scale.setScalar(0.75); stadtHoch.add(airship);

    // ---- Leben: Autos, Menschen, Zug ----
    const AUTO_F=['#c0392b','#2e6fb0','#f0c419','#ecf0f1','#27ae60','#34495e','#e67e22','#8e44ad','#d5d8dc','#1f3a5f'];
    // Routen: Ring in beiden Richtungen + je Alleenpaar eine Schleife (Ring → Allee hinein → Kreisverkehr →
    // nächste Allee hinaus → Ring zurück). Rechtsverkehr, Kurven über _route() geglättet.
    const pol=(a,r)=>[Math.cos(a)*r,Math.sin(a)*r];
    const ringPts=[]; for(let a=0;a<Math.PI*2;a+=1/STR(a)) ringPts.push(pol(a,STR(a)));
    const routen=[_route(ringPts,0.42),_route(ringPts.slice().reverse(),0.42)];
    ALLEEN.forEach((ai,k)=>{ let aj=ALLEEN[(k+1)%ALLEEN.length]; if(aj<=ai) aj+=Math.PI*2; const P=[];
      for(let r=STR(ai);r>KREIS_R;r-=1) P.push(pol(ai,r));
      for(let a=ai;a<aj;a+=1/KREIS_R) P.push(pol(a,KREIS_R));
      for(let r=KREIS_R;r<STR(aj);r+=1) P.push(pol(aj,r));
      for(let a=aj;a>ai;a-=1/STR(a)) P.push(pol(a,STR(a)));
      routen.push(_route(P,0.36)); });
    const autos=[], belegung=[7,5,2,2,2,2];
    routen.forEach((R,ri)=>{ const n=belegung[ri]||2; for(let i=0;i<n;i++)
      autos.push({R,s:i/n*R.total+rnd(0,1),v:(ri<2?2.0:1.6)*rnd(0.96,1.04),bus:ri<2&&Math.random()<0.14}); });
    const nA=autos.length;
    const karo=new THREE.InstancedMesh(new THREE.BoxGeometry(0.82,0.24,0.4),new THREE.MeshStandardMaterial({roughness:.35,metalness:.3,envMapIntensity:.9}),nA);
    const kabine=new THREE.InstancedMesh(new THREE.BoxGeometry(0.44,0.2,0.36),M('#26323d',{roughness:.2,metalness:.5}),nA);
    const raeder=new THREE.InstancedMesh(new THREE.BoxGeometry(0.66,0.12,0.44),M('#1b1b1d'),nA);
    autos.forEach((c,i)=>karo.setColorAt(i,lin(c.bus?'#e8b72c':wahl(AUTO_F))));
    [karo,kabine,raeder].forEach(m=>{ m.castShadow=true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); stadtLeben.add(m); });
    const KLEID=['#c0392b','#2980b9','#27ae60','#f1c40f','#8e44ad','#e67e22','#ecf0f1','#2c3e50','#d35400','#16a085'];
    const HAUT=['#f2c9a0','#d9a47a','#a8714d','#6e4a32','#f5d6b8'];
    const leute=[];
    for(let i=0;i<34;i++){ const sd=Math.random()<0.5?1:-1; leute.push({typ:'str',o:sd*(STR_HALB+GEH/2)+rnd(-0.1,0.1),a:Math.random()*Math.PI*2,dir:Math.random()<0.5?1:-1,v:rnd(0.22,0.38),ph:Math.random()*6}); }
    for(let i=0;i<12;i++) leute.push({typ:'platz',r:rnd(6.1,6.5),a:Math.random()*Math.PI*2,dir:Math.random()<0.5?1:-1,v:rnd(0.2,0.32),ph:Math.random()*6});
    for(let i=0;i<5;i++) leute.push({typ:'steig',z:rnd(-2.2,2.2),ph:Math.random()*6});     // warten am Bahnsteig
    const nL=leute.length;
    const rumpf=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075,0.095,0.3,7),new THREE.MeshStandardMaterial({roughness:.8}),nL);
    const kopf=new THREE.InstancedMesh(new THREE.SphereGeometry(0.07,8,6),new THREE.MeshStandardMaterial({roughness:.7}),nL);
    leute.forEach((p,i)=>{ rumpf.setColorAt(i,lin(wahl(KLEID))); kopf.setColorAt(i,lin(wahl(HAUT))); });
    [rumpf,kopf].forEach(m=>{ m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); stadtLeben.add(m); });
    // Zug: Lok + 3 Wagen
    const zug=[], zugF=[['#c8102e','#f4f1ea'],['#f4f1ea','#c8102e'],['#f4f1ea','#c8102e'],['#f4f1ea','#c8102e']];
    zugF.forEach((f,k)=>{ const g=new THREE.Group();
      const wk=new THREE.Mesh(new THREE.BoxGeometry(1.02,0.42,0.48),M(f[0],{roughness:.45,metalness:.2})); wk.position.y=0.36; wk.castShadow=true; g.add(wk);
      const band=new THREE.Mesh(new THREE.BoxGeometry(1.03,0.08,0.49),M(f[1])); band.position.y=0.42; g.add(band);
      const fen=new THREE.Mesh(new THREE.BoxGeometry(0.86,0.12,0.5),M('#2b3c4f',{roughness:.2,metalness:.5})); fen.position.y=0.5; g.add(fen);
      const dachz=new THREE.Mesh(new THREE.BoxGeometry(1.0,0.06,0.44),M('#5a5f66')); dachz.position.y=0.6; g.add(dachz);
      if(!k){ const nase=new THREE.Mesh(new THREE.BoxGeometry(0.18,0.3,0.46),M(f[0])); nase.position.set(0.56,0.3,0); g.add(nase);
        const licht=new THREE.Mesh(new THREE.BoxGeometry(0.02,0.06,0.3),new THREE.MeshBasicMaterial({color:0xfff2b0})); licht.position.set(0.66,0.3,0); g.add(licht); }
      stadtLeben.add(g); zug.push(g); });
    const sBhf=linie.sVon(BHF_A);
    stadtDaten={autos,karo,kabine,raeder,leute,rumpf,kopf,zug,linie,
      zs:sBhf+linie.total*0.5, halt:2.5, sBhf, dummy:new THREE.Object3D(), bhf, t:0};
  }
  /* Bewegung von Autos, Menschen und Zug (aus loop()). */
  function _stadtSchritt(dt){
    const D=stadtDaten; if(!D||!stadtLeben.visible) return;
    D.t+=dt; const d=D.dummy, eps=0.002;
    const lage=(rFn,a)=>{ const r=rFn(a), r2=rFn(a+eps), x=Math.cos(a)*r, z=Math.sin(a)*r;
      return {x,z,tx:Math.cos(a+eps)*r2-x, tz:Math.sin(a+eps)*r2-z}; };
    // Autos
    D.autos.forEach((c,i)=>{
      c.s+=c.v*dt; const p=c.R.at(c.s), hd=Math.atan2(-p.dz,p.dx), L=c.bus?2.0:1;
      d.position.set(p.x,0.06,p.z); d.rotation.set(0,hd,0);
      d.scale.set(L,c.bus?1.5:1,1); d.position.y=0.1+0.12+0.06; d.updateMatrix(); D.karo.setMatrixAt(i,d.matrix);
      d.scale.set(c.bus?L*1.7:1,c.bus?1.2:1,1); d.position.y=0.1+0.24+0.1+(c.bus?0.12:0); d.updateMatrix(); D.kabine.setMatrixAt(i,d.matrix);
      d.scale.set(L,1,1); d.position.y=0.1+0.06; d.updateMatrix(); D.raeder.setMatrixAt(i,d.matrix); });
    D.karo.instanceMatrix.needsUpdate=D.kabine.instanceMatrix.needsUpdate=D.raeder.instanceMatrix.needsUpdate=true;
    // Menschen
    const bhf=D.bhf;
    D.leute.forEach((m,i)=>{
      let x,z,hd;
      if(m.typ==='steig'){ const lx=1.05, lz=m.z; const c=Math.cos(bhf.rotation.y), s=Math.sin(bhf.rotation.y);
        x=bhf.position.x+lx*c+lz*s; z=bhf.position.z-lx*s+lz*c; hd=bhf.rotation.y+Math.PI; }
      else { const rf=m.typ==='str'?(a=>STR(a)+m.o):(()=>m.r);
        m.a+=m.dir*m.v*dt/Math.max(3,rf(m.a)); const p=lage(rf,m.a); x=p.x; z=p.z; hd=Math.atan2(-p.tz*m.dir,p.tx*m.dir); }
      const geht=m.typ!=='steig', hop=geht?Math.abs(Math.sin(D.t*7+m.ph))*0.035:0;
      const y0=(m.typ==='steig'?0.28:0.07)+hop;
      d.scale.set(1,1,1); d.rotation.set(0,hd,0);
      d.position.set(x,y0+0.15,z); d.updateMatrix(); D.rumpf.setMatrixAt(i,d.matrix);
      d.position.set(x,y0+0.37,z); d.updateMatrix(); D.kopf.setMatrixAt(i,d.matrix); });
    D.rumpf.instanceMatrix.needsUpdate=D.kopf.instanceMatrix.needsUpdate=true;
    // Zug: fährt die Ringbahn, bremst vor dem Bahnhof, hält dort und fährt wieder an
    const T=D.linie.total, VMAX=2.6;
    if(D.halt>0){ D.halt-=dt; }
    else { const bis=((D.sBhf-D.zs)%T+T)%T, seit=((D.zs-D.sBhf)%T+T)%T;
      const v=VMAX*Math.min(1,Math.max(0.22,bis/4.5),Math.max(0.22,Math.min(1,seit/4.5+0.05)));
      const neu=D.zs+v*dt;
      if(bis>0.0001 && v*dt>=bis){ D.zs=D.sBhf; D.halt=3.2; } else D.zs=neu; }
    D.zug.forEach((g,k)=>{ const p=D.linie.at(D.zs-k*1.12); g.position.set(p.x,0.12,p.z); g.rotation.y=Math.atan2(-p.dz,p.dx); });
  }

  /* ================= TISCH + SPIELER RUNDHERUM =================
     Helle, verspielte Spielumgebung: runde Holzplatte mit pastellfarbener
     Spielmatte und Konfetti im Rand, dazu für jeden Spieler ein Stuhl mit
     Avatar in Spielerfarbe rund um den Tisch. Der aktive Spieler leuchtet
     (Puls in loop()). buildTable einmal in init(), buildSeats bei jedem
     buildTiles (Spielerzahl/-farben können wechseln). */
  let tableGroup=null, matMesh=null, seatGroup=null; const seats=[];
  /* ---- Gemeinsamer 3D-Tisch (../../assets/tisch3d/tisch3d.js) ----
     Die Vorlage misst in Metern (Tisch Radius ~1); Goldmeile in Brett-Einheiten
     (Spielmatte r=28). TISCH_K skaliert Tisch, Stühle und Meeples gemeinsam. */
  const TISCH_K=34, TISCH_TOP=0.72;
  const FILZ_Y=-0.9;
  const TISCH_Y=FILZ_Y-(TISCH_TOP+0.03)*TISCH_K;        // Filz-Oberkante bei y=-0.9
  let tischBodenY=-0.86;                                // worauf die Würfel liegen (Filz bzw. eigene Matte)
  const SITZ_R=1.36;                                    // Sitzring (wie Hellhound: Tisch 1.95 → Plätze 2.65)
  // Standardfiguren freier Plätze: die Figurengruppen der Bibliothek (data-figuren am tisch3d-Tag).
  const MEEPLES=(window.BFTisch3D&&BFTisch3D.figuren&&BFTisch3D.figuren.length)?BFTisch3D.figuren.slice():['zauberer','pirat','roboter','astronaut','koch','ninja','ritter','alien'];
  let _T3;
  function tischLib(){
    if(_T3===undefined){
      try{ _T3=window.BFTisch3D ? BFTisch3D.create(THREE,{GLTFLoader:THREE.GLTFLoader, anpassen:{
        filz:{farben:['#235e3d','#194b30','#0f321f'],funken:'#e6cf88',zeichen:''}, raum:{boden:0x08140d}}}) : null; }
      catch(e){ console.warn('[gold-mile] BFTisch3D:',e); _T3=null; }
    }
    return _T3;
  }
  function buildTable(){
    if(tableGroup){ boardGroup.remove(tableGroup); }
    tableGroup=new THREE.Group(); boardGroup.add(tableGroup);
    const span=CELL*11;                 // 44
    const tableR=span*1.2;              // ~52.8 (runde Tischkante)
    // Tisch aus der gemeinsamen Bibliothek (BFTisch3D, wie Durak/Hellhound): runder Tisch
    // mit Radius 1, auf TISCH_K hochskaliert, Filz-Oberkante genau unter der Spielmatte.
    const T3=tischLib();
    if(T3){
      // Nur der Bibliothekstisch (Filz + Holzwulst), keine eigene Matte darüber —
      // die Würfel rollen direkt auf dem Filz (Oberkante y=FILZ_Y).
      const g=T3.tisch({rx:1,rz:1,topY:TISCH_TOP});
      g.scale.setScalar(TISCH_K); g.position.y=TISCH_Y; tableGroup.add(g);
      tischBodenY=FILZ_Y; matMesh=null;
      return;
    }else{
      // Holzplatte
      const woodTex=_woodTexture();
      const top=new THREE.Mesh(new THREE.CylinderGeometry(tableR,tableR,1.8,84),
        new THREE.MeshStandardMaterial({map:woodTex,metalness:.08,roughness:.72,envMapIntensity:.55}));
      top.position.y=-1.8; top.receiveShadow=true; tableGroup.add(top);
      // abgesetzte dunklere Kante
      const edge=new THREE.Mesh(new THREE.CylinderGeometry(tableR*1.016,tableR*1.016,1.1,84),
        new THREE.MeshStandardMaterial({color:0x7a5230,metalness:.12,roughness:.55,envMapIntensity:.5}));
      edge.position.y=-2.35; tableGroup.add(edge);
    }
    // pastellfarbene Spielmatte (Filz) — fängt die Schatten
    const matR=span*0.64;               // ~28 (deckt Brett r~21 + Rand)
    matMesh=new THREE.Mesh(new THREE.CircleGeometry(matR,84),
      new THREE.MeshStandardMaterial({color:0x3b2d60,metalness:.02,roughness:.98,envMapIntensity:.4}));   // tiefes Traubenviolett-Filz (nicht mehr grell weiß)
    matMesh.rotation.x=-Math.PI/2; matMesh.position.y=-0.86; matMesh.receiveShadow=true; tableGroup.add(matMesh);
    // farbiger Zierring am Mattenrand
    const ring=new THREE.Mesh(new THREE.RingGeometry(matR*0.965,matR,84),
      new THREE.MeshBasicMaterial({color:0xe3ccff,transparent:true,opacity:.7,side:THREE.DoubleSide,depthWrite:false}));
    ring.rotation.x=-Math.PI/2; ring.position.y=-0.84; tableGroup.add(ring);
    // Konfetti im Rand-Ring (zwischen Brett und Mattenrand) in Gruppenfarben
    const cols=Object.values(GROUPS).map(g=>_hexNum(cssColor(g.c)));
    const cGeo=new THREE.CircleGeometry(0.42,5);
    const cMats=cols.map(c=>new THREE.MeshStandardMaterial({color:c,roughness:.7,metalness:.05,side:THREE.DoubleSide}));
    for(let k=0;k<150;k++){
      const ang=Math.random()*Math.PI*2, rad=23+Math.random()*(matR-24.2);
      const m=new THREE.Mesh(cGeo,cMats[k%cMats.length]);
      m.position.set(Math.cos(ang)*rad,-0.83,Math.sin(ang)*rad);
      m.rotation.x=-Math.PI/2; m.rotation.z=Math.random()*Math.PI;
      const s=0.6+Math.random()*0.95; m.scale.set(s,s,s); tableGroup.add(m);
    }
  }
  /* Je Spieler ein Sitzplatz aus der Bibliothek (Meeple auf Stuhl, Leuchtring) rund um
     den Tisch. Ohne Bibliothek: einfacher Stuhl + Figur aus Grundkörpern (alter Stand). */
  function buildSeats(){
    if(seatGroup){ boardGroup.remove(seatGroup); }
    seatGroup=new THREE.Group(); boardGroup.add(seatGroup); seats.length=0;
    const pls=(_S()&&S.players)?S.players:[]; const n=pls.length; if(!n) return;
    const T3=tischLib();
    // Gewählte Meeples (Menü-Figur) zuerst; die übrigen Plätze bekommen eine freie Standardfigur.
    const belegt=new Set(pls.map(p=>p.meeple).filter(m=>MEEPLES.includes(m))); 
    const meepleVon=(p,i)=>{ if(MEEPLES.includes(p.meeple)) return p.meeple;
      for(let k=0;k<MEEPLES.length;k++){ const m=MEEPLES[(i+k)%MEEPLES.length]; if(!belegt.has(m)){ belegt.add(m); return m; } }
      return MEEPLES[i%MEEPLES.length]; };
    pls.forEach((p,i)=>{
      const ang=-Math.PI/2 + i*(Math.PI*2/n);
      const col=_hexNum(p.color||'#caa050');
      if(T3){
        const R=SITZ_R*TISCH_K, cx=Math.cos(ang)*R, cz=Math.sin(ang)*R;
        const pl=T3.platz(col);
        pl.group.scale.setScalar(TISCH_K); pl.group.position.set(cx,TISCH_Y,cz); pl.group.lookAt(0,TISCH_Y,0);
        pl.spot.visible=false;                 // Platz-Spot ist für Tische in Metern bemessen
        T3.figurSetzen(pl, meepleVon(p,p.id!=null?p.id:i), 'thron');
        seatGroup.add(pl.group);
        seats.push({g:pl.group,glow:pl.glow,bodyMat:null,baseY:TISCH_Y,lift:1.2});
        return;
      }
      const R=36, baseY=-0.9, cx=Math.cos(ang)*R, cz=Math.sin(ang)*R;
      const g=new THREE.Group(); g.position.set(cx,baseY,cz); g.rotation.y=Math.atan2(cx,cz); // +z = nach außen
      const seatMat=new THREE.MeshStandardMaterial({color:col,roughness:.6,metalness:.12,envMapIntensity:.5});
      const cushion=new THREE.Mesh(new THREE.CylinderGeometry(2.1,2.1,0.7,22),seatMat);
      cushion.position.y=0.35; cushion.castShadow=true; cushion.receiveShadow=true; g.add(cushion);
      const back=new THREE.Mesh(new THREE.BoxGeometry(3.6,2.6,0.5),seatMat);
      back.position.set(0,1.6,2.0); back.castShadow=true; g.add(back);   // Lehne außen
      const bodyMat=new THREE.MeshStandardMaterial({color:col,roughness:.5,metalness:.12,envMapIntensity:.6,emissive:col,emissiveIntensity:0});
      const body=new THREE.Mesh(new THREE.CylinderGeometry(1.0,1.45,2.3,20),bodyMat);
      body.position.y=1.6; body.castShadow=true; g.add(body);
      const head=new THREE.Mesh(new THREE.SphereGeometry(0.85,20,16),
        new THREE.MeshStandardMaterial({color:0xf2c89a,roughness:.6,metalness:.02}));
      head.position.y=3.15; head.castShadow=true; g.add(head);
      const glow=new THREE.Mesh(new THREE.RingGeometry(2.5,3.4,30),
        new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
      glow.rotation.x=-Math.PI/2; glow.position.y=0.04; g.add(glow);
      seatGroup.add(g);
      seats.push({g,glow,bodyMat,baseY,lift:0.35});
    });
  }

  /* ================= MARIO-PARTY-PUNKTE =================
     Statt klassischer Monopoly-Felder (Pergament-Kacheln mit Farbband) sind die
     40 Positionen jetzt bunte, glänzende Spielpunkte (flache Scheiben) auf einem
     verbundenen Pfad — wie die Felder in Mario Party. Die Farbe trägt die
     Identität (Straßengruppe bzw. Feldtyp), ein Symbol kennzeichnet Sonderfelder.
     Ein Klick auf einen Punkt öffnet die Besitzkarte mit Preisen
     (onPick → showTileInfo, unverändert). */
  const DOT_COLOR={
    go:'#2ecc71', gemeinschaft:'#f4c430', ereignis:'#28b6e8', tax:'#e0533a',
    station:'#596273', utility:'#1fb6a6', jail:'#8a93a6', gotojail:'#e23b2e',
    parking:'#4f8ff0'
  };
  /* Sonderfelder (keine Straßen) unterscheiden sich in FORM und Farbe von den runden, bunten
     Straßenpunkten: n = Ecken der Scheibe, top = Deckfarbe (bewusst keine Gruppenfarbe),
     glyph = gezeichnetes Zeichen statt Emoji. Ecken (START, Gefängnis …) bleiben große Runde. */
  const FELD_FORM={
    ereignis:    {n:6, top:'#3a2370', glyph:'?', glyphCol:'#ffd75e'},
    gemeinschaft:{n:8, top:'#f3e6c4'},
    station:     {n:4, top:'#3d4656'},
    utility:     {n:5, top:'#dfe6ee'},
    tax:         {n:8, top:'#c0291f'}
  };
  function feldForm(t){ return (t&&t.type!=='street'&&!isCorner(t))?FELD_FORM[t.type]||null:null; }
  function dotColor(t){ const f=feldForm(t); if(f) return f.top;
    return t.type==='street'?cssColor(GROUPS[t.group].c):(DOT_COLOR[t.type]||'#caa050'); }
  function dotIcon(t){ return t.type==='street'?null:(t.ico||null); }
  /* Glänzende „Bonbon“-Oberseite eines Punktes: radialer Verlauf + Glanzlicht +
     optional ein Symbol (nur Sonderfelder). Wird auf die Deckfläche der Scheibe
     gelegt (Zylinder-Deckel-UV = eingeschriebener Kreis → passt genau). */
  function discTexture(hex, icon, k){
    k=k||1;                                            // k=2: doppelte Auflösung für die großen Eckfelder
    const P=256, cv=document.createElement('canvas'); cv.width=cv.height=P*k;
    const x=cv.getContext('2d'); x.scale(k,k); const cx=P/2, cy=P/2, R=P/2;
    x.clearRect(0,0,P,P);
    const grd=x.createRadialGradient(cx-R*0.3,cy-R*0.4,R*0.08,cx,cy,R);
    grd.addColorStop(0,_lighten(hex,0.60)); grd.addColorStop(0.45,_lighten(hex,0.14));
    grd.addColorStop(0.80,hex); grd.addColorStop(1,_darken(hex,0.30));
    x.beginPath(); x.arc(cx,cy,R,0,Math.PI*2); x.fillStyle=grd; x.fill();
    x.lineWidth=14; x.strokeStyle=_darken(hex,0.44); x.beginPath(); x.arc(cx,cy,R-7,0,Math.PI*2); x.stroke();
    x.lineWidth=4;  x.strokeStyle=_lighten(hex,0.62); x.beginPath(); x.arc(cx,cy,R-17,0,Math.PI*2); x.stroke();
    x.save(); x.globalAlpha=0.45; x.fillStyle='#ffffff';
    x.beginPath(); x.ellipse(cx,cy-R*0.42,R*0.5,R*0.24,0,0,Math.PI*2); x.fill(); x.restore();
    if(icon){ x.font='118px "Segoe UI Emoji",serif'; x.textAlign='center'; x.textBaseline='middle';
      x.shadowColor='rgba(0,0,0,.35)'; x.shadowBlur=6; x.shadowOffsetY=3; x.fillText(icon,cx,cy+4); }
    const tex=new THREE.CanvasTexture(cv); tex.anisotropy=maxAniso; tex.colorSpace=THREE.SRGBColorSpace;
    tex.generateMipmaps=false; tex.minFilter=THREE.LinearFilter; tex.magFilter=THREE.LinearFilter;
    tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
    return tex;
  }
  /* Deckel eines Vieleck-Sonderfelds: Zylinder-Deckel-UV legt Ecke k bei
     (cos θ, sin θ)·½+½ ab (θ = 2πk/n) → im Canvas (y gespiegelt) bei (½+cos θ/2, ½−sin θ/2).
     Ganze Fläche füllen (das Vieleck schneidet sie zu), Rahmen innen entlang der Kanten. */
  function polyTexture(f, icon){
    const P=256, cv=document.createElement('canvas'); cv.width=cv.height=P;
    const x=cv.getContext('2d'), cx=P/2, cy=P/2, R=P/2, hex=f.top;
    const grd=x.createRadialGradient(cx-R*0.3,cy-R*0.4,R*0.08,cx,cy,R*1.05);
    grd.addColorStop(0,_lighten(hex,0.45)); grd.addColorStop(0.55,hex); grd.addColorStop(1,_darken(hex,0.28));
    x.fillStyle=grd; x.fillRect(0,0,P,P);
    const poly=(r)=>{ x.beginPath(); for(let k=0;k<f.n;k++){ const th=k/f.n*Math.PI*2;
      const px=cx+Math.cos(th)*r, py=cy-Math.sin(th)*r; k?x.lineTo(px,py):x.moveTo(px,py); } x.closePath(); };
    const hell=(parseInt(hex.slice(1,3),16)*0.3+parseInt(hex.slice(3,5),16)*0.59+parseInt(hex.slice(5,7),16)*0.11)>150;
    x.lineJoin='round';
    x.lineWidth=12; x.strokeStyle=hell?'rgba(90,70,40,.55)':'rgba(255,225,140,.85)'; poly(R-10); x.stroke();
    x.lineWidth=3;  x.strokeStyle=hell?'rgba(255,255,255,.9)':'rgba(255,255,255,.35)'; poly(R-22); x.stroke();
    x.save(); x.globalAlpha=0.3; x.fillStyle='#ffffff';
    x.beginPath(); x.ellipse(cx,cy-R*0.42,R*0.46,R*0.2,0,0,Math.PI*2); x.fill(); x.restore();
    x.textAlign='center'; x.textBaseline='middle';
    if(f.glyph){ x.font='900 150px Georgia,"Times New Roman",serif'; x.lineWidth=10; x.strokeStyle='rgba(0,0,0,.45)';
      x.strokeText(f.glyph,cx,cy+8); x.fillStyle=f.glyphCol||'#fff'; x.fillText(f.glyph,cx,cy+8); }
    else if(icon){ x.font='112px "Segoe UI Emoji",serif'; x.shadowColor='rgba(0,0,0,.35)'; x.shadowBlur=6; x.shadowOffsetY=3; x.fillText(icon,cx,cy+4); }
    const tex=new THREE.CanvasTexture(cv); tex.anisotropy=maxAniso; tex.colorSpace=THREE.SRGBColorSpace;
    tex.generateMipmaps=false; tex.minFilter=THREE.LinearFilter; tex.magFilter=THREE.LinearFilter;
    return tex;
  }
  /* Verbindender Pfad (flaches Band entlang des Rundkurses) — lässt die Punkte
     wie Felder auf einem Weg wirken. Einmal in init() gebaut (LOOP ist konstant). */
  let pathGroup=null;
  function buildPath(){
    if(pathGroup){ boardGroup.remove(pathGroup); }
    pathGroup=new THREE.Group(); boardGroup.add(pathGroup);
    const N=480, half=SEG*0.40, pts=[];
    for(let k=0;k<N;k++){ const p=LOOP.atFrac(k/N); pts.push([p[0],p[1]]); }
    const verts=[], idx=[];
    for(let k=0;k<N;k++){
      const a=pts[k], b=pts[(k+1)%N], c=pts[(k-1+N)%N];
      let tx=b[0]-c[0], tz=b[1]-c[1]; const L=Math.hypot(tx,tz)||1; tx/=L; tz/=L;
      const nx=-tz, nz=tx;
      verts.push(a[0]+nx*half,0,a[1]+nz*half, a[0]-nx*half,0,a[1]-nz*half);
    }
    for(let k=0;k<N;k++){ const o=k*2, o2=((k+1)%N)*2; idx.push(o,o+1,o2, o+1,o2+1,o2); }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    g.setIndex(idx); g.computeVertexNormals();
    const mat=new THREE.MeshStandardMaterial({color:0xb89a6a,metalness:.04,roughness:.96,envMapIntensity:.5,side:THREE.DoubleSide});
    const band=new THREE.Mesh(g,mat); band.position.y=0.05; band.receiveShadow=true; pathGroup.add(band);
  }

  let fahnenFokus=null;   // Spieler-ID, deren Grundstücke gerade hervorgehoben werden (Hover auf Spielerkärtchen)
  function besitzZeigen(pid){ fahnenFokus=(pid==null?null:pid); }

  /* ===== Besitz-Ansicht (Knopf 🗺️): Brett wie eine Strategiekarte — jedes Grundstück im Ton
     seines Besitzers, freie grau, Sonderfelder abgedunkelt, dazu eine Legende. ===== */
  let besitzAn=false, besitzKnopf=null, besitzLegende=null;
  const _kappenMat={};
  function _kappe(T){
    if(T.kappe) return T.kappe;
    const R=T.Rf||T.r, n=T.ff?T.ff.n:48;
    const k=new THREE.Mesh(new THREE.CylinderGeometry(R*1.02,R*1.02,0.05,n),null);
    k.rotation.y=T.discRotY||0; k.position.y=T.top+0.03; k.renderOrder=5; k.userData.tile=T.group.userData.tile;
    T.group.add(k); return T.kappe=k; }
  function _kappenMaterial(key,hex,op){
    if(!_kappenMat[key]){ const c=new THREE.Color(hex).convertSRGBToLinear();
      _kappenMat[key]=new THREE.MeshBasicMaterial({color:c,transparent:op<1,opacity:op,toneMapped:false,fog:false,depthWrite:op>=1}); }
    return _kappenMat[key]; }
  function _kappenFaerben(){
    const St=_S(); if(!St||!St.board) return;
    St.board.forEach((t,i)=>{ const T=tiles[i]; if(!T) return; const k=_kappe(T);
      const prop=t.type==='street'||t.type==='station'||t.type==='utility', ow=t.owner!=null?St.players[t.owner]:null;
      if(ow) k.material=_kappenMaterial('p'+ow.color+(t.mortgaged?'h':''),t.mortgaged?'#5b5b5b':ow.color,t.mortgaged?0.95:1);
      else if(prop) k.material=_kappenMaterial('frei','#d9d4c7',0.9);
      else k.material=_kappenMaterial('sonder','#0b1a12',0.62);
      k.visible=besitzAn; });
    _legendeBauen(); }
  function _legendeBauen(){
    const St=_S(); if(!besitzLegende||!St||!St.players) return;
    const T=(k,f)=>(typeof tr==='function')?tr(k):f;
    const zeilen=St.players.filter(p=>p.alive!==false).map(p=>{
      const n=St.board.filter(t=>t.owner===p.id).length, ico=(typeof glyphSVG==='function'&&p.tok)?glyphSVG(p.tok.shape,'#fff',13):'';
      return `<div class="z"><i style="background:${p.color}">${ico}</i><span>${p.name}</span><b>${n}</b></div>`; }).join('');
    const frei=St.board.filter(t=>(t.type==='street'||t.type==='station'||t.type==='utility')&&t.owner==null).length;
    besitzLegende.innerHTML=`<h4>${T('gm.own.title','Besitz')}</h4>${zeilen}<div class="z frei"><i></i><span>${T('gm.own.free','frei')}</span><b>${frei}</b></div>`;
  }
  function besitzAnsicht(an){
    besitzAn=(an==null)?!besitzAn:!!an;
    if(besitzAn&&camMode!=='dice'&&!followMesh) overview();
    _kappenFaerben();
    if(stadtHoch) stadtHoch.visible=!besitzAn; if(stadtLeben) stadtLeben.visible=!besitzAn;   // Häuser/Verkehr aus: ruhiger Kartenblick (Straßen bleiben)
    if(besitzKnopf){ besitzKnopf.classList.toggle('an',besitzAn); besitzKnopf.setAttribute('aria-pressed',besitzAn?'true':'false'); }
    if(besitzLegende) besitzLegende.classList.toggle('an',besitzAn);
    return besitzAn; }
  function _besitzKnopfBauen(el){
    besitzKnopf=document.createElement('button'); besitzKnopf.type='button'; besitzKnopf.className='gm-besitz-knopf';
    besitzKnopf.innerHTML='<span aria-hidden="true">🗺️</span><em></em>'; besitzKnopf.setAttribute('aria-pressed','false');
    const beschriften=()=>{ const t=(typeof tr==='function')?tr('gm.own.btn'):'Besitz';
      besitzKnopf.querySelector('em').textContent=t; besitzKnopf.title=(typeof tr==='function')?tr('gm.own.hint'):t; if(besitzAn) _legendeBauen(); };
    beschriften(); window.addEventListener('brettspiele-language-change',beschriften);
    besitzKnopf.addEventListener('click',()=>besitzAnsicht());
    besitzLegende=document.createElement('div'); besitzLegende.className='gm-besitz-legende';
    el.parentNode.appendChild(besitzKnopf); el.parentNode.appendChild(besitzLegende);
    window.addEventListener('keydown',e=>{ if((e.key==='b'||e.key==='B')&&!e.repeat&&!/input|textarea|select/i.test((e.target&&e.target.tagName)||'')) besitzAnsicht(); });
  }

  function buildTiles(){
    if(!inited) init();
    while(tileGroup.children.length) tileGroup.remove(tileGroup.children[0]);
    while(pawnGroup.children.length) pawnGroup.remove(pawnGroup.children[0]);
    while(houseGroup.children.length) houseGroup.remove(houseGroup.children[0]);
    _hausSig=null;
    for(const k in pawns) delete pawns[k];
    tiles.length=0;
    // Feldzahl (variabel bei editierbaren Karten) → NF/SEG neu setzen und den
    // verbindenden Pfad passend zur Feldgröße neu aufbauen.
    NF=(S?S.board:BOARD).length||40; SEG=NF>0&&(S?S.board:BOARD).length?layoutFields(S?S.board:BOARD):LOOP.total/NF;
    try{ buildPath(); }catch(e){}
    (S?S.board:BOARD).forEach((t,i)=>{
      // Ecken = große Sonderpunkte: nicht mehr an Index 0/10/20/30 gebunden
      // (variable Karten), sondern am Feldtyp erkannt.
      const c=center(i), corner=isCorner(t);
      const col=dotColor(t);
      // Eckfelder (START/Gefängnis/…) sind deutlich größere, höhere Sonderpunkte;
      // ihr Radius füllt den Extra-Platz aus layoutFields() (gleiche Lücke wie zwischen Normalfeldern).
      const R=corner?SEG*((CORNER_SPAN+1)/2-0.54):SEG*0.46, H=corner?0.58:0.46;
      const gp=new THREE.Group(); gp.position.copy(c);
      // Scheibe: Seite (dunkler), Deckel (Bonbon-Textur), Boden (dunkel).
      const sideMat=new THREE.MeshStandardMaterial({color:new THREE.Color(_darken(col,0.30)),metalness:.08,roughness:.55});
      const ff=feldForm(t);
      const topMat =new THREE.MeshStandardMaterial({map:ff?polyTexture(ff,dotIcon(t)):discTexture(col,dotIcon(t),corner?2:1),metalness:.08,roughness:.42,transparent:!ff});
      const botMat =new THREE.MeshStandardMaterial({color:0x1c130a,metalness:.1,roughness:.8});
      // Vieleck etwas größer, damit es optisch so viel Fläche hat wie ein runder Punkt
      const Rf=ff?R*(1+0.5/ff.n):R;
      const disc=new THREE.Mesh(new THREE.CylinderGeometry(Rf,Rf*0.92,H,ff?ff.n:48),[sideMat,topMat,botMat]);
      if(ff){ const tg=center(i+1).sub(center(i-1)); disc.rotation.y=Math.atan2(tg.x,tg.z)+Math.PI/ff.n;
        // Kante am Weg ausrichten, Symbol aber wie bei den runden Punkten gerade lassen
        topMat.map.center.set(0.5,0.5); topMat.map.rotation=disc.rotation.y; }
      disc.position.y=H/2; disc.castShadow=true; disc.receiveShadow=true; gp.add(disc);
      // Hypotheken-Deckel (dunkel, durchscheinend) über der Scheibe.
      const mortCap=new THREE.Mesh(new THREE.CircleGeometry(R*0.95,40),
        new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:0.5,depthWrite:false}));
      mortCap.rotation.x=-Math.PI/2; mortCap.position.y=H+0.02; mortCap.visible=false; mortCap.renderOrder=4; gp.add(mortCap);
      gp.userData.tile=i; disc.userData.tile=i;
      tileGroup.add(gp);
      tiles[i]={group:gp,disc:disc,sideMat:sideMat,topMat:topMat,ff:ff,Rf:Rf,discRotY:disc.rotation.y,mortCap:mortCap,
                center:c,corner:corner,top:H,r:R};
    });
    try{ buildSeats(); }catch(e){ console.warn('[gold-mile] Spielerstühle übersprungen:', e); }
    if(besitzAn) _kappenFaerben();
  }

  /* ---- Figuren aktualisieren (Zielpositionen setzen; Meshes bleiben bestehen) ---- */
  function updatePawns(){
    if(!inited||!S) return;
    const byPos={};
    S.players.forEach(p=>{ if(p.alive) (byPos[p.pos]||(byPos[p.pos]=[])).push(p); });
    // vorhandene Meshes sicherstellen
    S.players.forEach(p=>{
      if(!pawns[p.id]){
        const mesh=tokenMesh(p.tok.shape,p.color);
        const ry=restY(p.pos,p.tok.shape);
        const c=center(p.pos); mesh.position.set(c.x,ry,c.z);
        // Fahrzeuge (Auto/Schiff) von Anfang an in Fahrtrichtung ausrichten
        if(p.tok.shape==='car'||p.tok.shape==='ship'){ const h0=tileHeading(p.pos); if(h0!=null) mesh.rotation.y=h0; }
        pawnGroup.add(mesh);
        pawns[p.id]={mesh, shape:p.tok.shape, heading:null, emit:0, base:new THREE.Vector3(c.x,ry,c.z),
          from:new THREE.Vector3(), to:new THREE.Vector3(), t:0, dur:0, moving:false,
          phase:Math.random()*Math.PI*2, land:0, wasMoving:false};   // phase: eigener Atem-Takt, land: Landungs-Stauchung
      }
      pawns[p.id].mesh.visible=p.alive;
      pawns[p.id].pos=p.pos;
    });
    Object.keys(byPos).forEach(pos=>{
      const arr=byPos[pos], c=center(+pos), n=arr.length;
      arr.forEach((p,k)=>{
        const ang=(k/Math.max(1,n))*Math.PI*2, r=n>1?(SEG*0.30):0;
        pawns[p.id].base.set(c.x+Math.cos(ang)*r,restY(+pos,p.tok.shape),c.z+Math.sin(ang)*r);
      });
    });
  }

  /* Eine Feld-Bewegung einer Figur weich animieren (zeitbasiert, mit Bogen-
     Hüpfer). Gibt ein Promise zurück, das nach der Dauer auflöst — so kann
     advance() Schritt für Schritt sauber darauf warten. */
  const easeInOut = k => k<0.5 ? 4*k*k*k : 1-Math.pow(-2*k+2,3)/2;
  function moveOne(id,toPos,dur){
    const p=pawns[id]; if(!p||!inited) return Promise.resolve();
    dur=dur||200; const c=center(toPos);
    const ty=restY(toPos,p.shape);
    p.from.copy(p.mesh.position); p.to.set(c.x,ty,c.z);
    p.fromY=p.from.y; p.toY=ty;                                 // Feldhöhe weich überblenden (Eckfelder sind höher)
    const hx=p.to.x-p.from.x, hz=p.to.z-p.from.z;               // Fahrtrichtung für Fahrzeug-Ausrichtung
    if(hx*hx+hz*hz>1e-4) p.heading=Math.atan2(-hz,hx);
    // p.base NICHT auf die Feldmitte zwingen — der Nebeneinander-Versatz kommt aus
    // updatePawns() (von den Aufrufern vor moveOne gesetzt), damit geteilte Felder
    // gleich sauber getrennt werden statt erst nachträglich.
    p.t=0; p.dur=dur/1000; p.moving=true; p.movingPath=false;
    return new Promise(res=>setTimeout(res,dur));
  }
  /* Mehrere Felder in EINER durchgehenden Bewegung — die Figur gleitet flüssig
     über den ganzen Weg (sanftes Anfahren/Abbremsen nur am Anfang/Ende, konstante
     Fahrt dazwischen) statt an jedem Feld zu stoppen. path = Feld-Indizes inkl.
     Startfeld. */
  function moveAlong(id,path,perMs){
    const p=pawns[id]; if(!p||!inited||!path||path.length<2) return Promise.resolve();
    p.path=path.map(idx=>center(idx)); p.pathN=path.length-1;
    p.pathY=path.map(idx=>restY(idx,p.shape));   // Feldhöhe je Wegpunkt (Eckfelder höher) → weiche Höhenüberblendung
    // Letztes Wegstück direkt auf den (ggf. seitlich versetzten) Standplatz führen,
    // damit die Figur ohne Nachrutschen neben einer schon dort stehenden landet.
    if(p.base){ p.path[p.path.length-1]=p.base.clone(); p.pathY[p.pathN]=p.base.y; }
    p.pathT=0; p.pathDur=Math.max(0.001,(path.length-1)*(perMs||180)/1000);
    p.movingPath=true; p.moving=false;
    return new Promise(res=>setTimeout(res,p.pathDur*1000));
  }
  let followMesh=null;
  function startFollow(id){ const p=pawns[id]; followMesh=p?p.mesh:null; camK=0.13; }
  function stopFollow(){ followMesh=null; }

  /* ---- Häuser/Hotels + Besitzer-Tönung + Hypothek ----
     2026-10-20: Gebäude stehen nicht mehr AUF dem Feld, sondern auf einem eigenen
     Grundstück AUSSERHALB des Rundkurses neben der Straße (Rasen-Parzelle, Gehweg
     zum Feld, Bäumchen, Dachfarbe = Straßengruppe). Kommt ein Gebäude dazu, sieht
     jeder (auch Online-Gäste — der Vergleich läuft hier auf dem Snapshot) eine
     Baustelle: Kran schwenkt, Gerüst, das Haus wächst aus dem Boden, Staub;
     die Kamera schaut kurz hin (BAU_*-Regler). */
  const BAU_DAUER=2.2;        // Sekunden je Baustelle (Kran + Wachsen)
  const BAU_KAMERA=2.8;       // so lange bleibt die Kamera auf dem Grundstück
  let _hausSig=null, _hausMat=null, _hausAlt=null;
  const lots={};              // Feldindex → {g, n} (Grundstück-Gruppe, Gebäudezahl)
  const baustellen=[];        // laufende Bau-Animationen
  let bauKamT=0;
  function _hausMats(){
    if(_hausMat) return _hausMat;
    const M=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:lin(c),metalness:.05,roughness:.6},o||{}));   // sRGB→linear: sonst blass
    _hausMat={ wall:M(0xfff4dc,{roughness:.5}), wall2:M(0xe9d7b4), hotel:M(0xdc4038,{roughness:.5}), hotelTop:M(0x8e231d),
      gold:M(0xf2c14e,{metalness:.5,roughness:.35,emissive:0x5a3c00,emissiveIntensity:.35}),
      win:M(0x2b3a4d,{roughness:.3,emissive:0xffd27a,emissiveIntensity:.25}),
      grass:M(0x5fa35a,{roughness:.95}), soil:M(0x6b4a2c,{roughness:1}), walk:M(0xd8c7a4,{roughness:.95}),
      trunk:M(0x6b4423), leaf:M(0x3f8f4a,{roughness:.8}),
      crane:M(0xf5b81f,{roughness:.5}), craneDark:M(0x3a3a3a), scaff:M(0xd08a2e,{roughness:.7}),
      roofs:{} };
    return _hausMat;
  }
  // Dach in der Farbe des Besitzers (ohne Besitzer: Gruppenfarbe)
  function _roofMat(t,own){ const H=_hausMats(), key=own&&own.color?'p'+own.color:(t.group||'x');
    if(!H.roofs[key]){ let c=lin(0xb0413e); try{ c=lin(_darken(own&&own.color?own.color:dotColor(t),own?0.06:0.12)); }catch(e){}
      H.roofs[key]=new THREE.MeshStandardMaterial({color:c,metalness:.05,roughness:.55}); }
    return H.roofs[key]; }
  // Lage des Grundstücks: außen neben dem Feld, Ausrichtung entlang des Wegs.
  function _lotFrame(i){
    // 2026-11-26: Grundstücke liegen INNEN (zur Stadt hin); lokal +z zeigt von Feld weg zur Stadt.
    const T=tiles[i], c=T.center, ind=innerDir(c);
    const tg=center(i+1).sub(center(i-1)); tg.y=0; tg.normalize();
    const W=SEG*0.86, D=SEG*0.9, gap=0.3;                // innen rücken Nachbarn zusammen → etwas schmaler
    const pos=c.clone().addScaledVector(ind,T.r+gap+D/2);
    return {pos, out:ind, tg, W, D, rotY:Math.atan2(ind.x,ind.z)};
  }
  // Ein Gebäude als Gruppe (Ursprung = Bodenmitte), damit es von unten wachsen kann.
  function _haus(t,s,own){
    const H=_hausMats(), g=new THREE.Group();
    const w=s, h=s*0.9, d=s*0.85;
    const body=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),H.wall); body.position.y=h/2; g.add(body);
    // Satteldach (Prisma) in Gruppenfarbe
    const roof=new THREE.Mesh(new THREE.CylinderGeometry(s*0.62,s*0.62,d*1.12,3),_roofMat(t,own));
    // -90° um x: First zeigt nach oben (mit +90° stand das Dach auf dem Kopf)
    roof.rotation.x=-Math.PI/2; roof.rotation.z=Math.PI/2; roof.scale.set(1,1,0.62); roof.position.y=h+s*0.17; g.add(roof);
    const door=new THREE.Mesh(new THREE.BoxGeometry(w*0.24,h*0.45,0.02),H.soil); door.position.set(0,h*0.225,d/2+0.01); g.add(door);
    for(const sx of [-1,1]){ const wi=new THREE.Mesh(new THREE.BoxGeometry(w*0.2,w*0.2,0.02),H.win); wi.position.set(sx*w*0.3,h*0.6,d/2+0.01); g.add(wi); }
    const ch=new THREE.Mesh(new THREE.BoxGeometry(s*0.14,s*0.4,s*0.14),H.wall2); ch.position.set(w*0.25,h+s*0.3,-d*0.15); g.add(ch);
    g.traverse(o=>{ if(o.isMesh){ o.castShadow=true; o.receiveShadow=true; } });
    return g;
  }
  function _hotel(t,W,D,own){
    const H=_hausMats(), g=new THREE.Group();
    const w=W*0.5, d=D*0.48, h=W*0.62;   // kleiner: Grundstück bleibt sichtbar
    const body=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),H.hotel); body.position.y=h/2; g.add(body);
    const top=new THREE.Mesh(new THREE.BoxGeometry(w*1.08,h*0.08,d*1.08),_roofMat(t,own)); top.position.y=h+h*0.04; g.add(top);
    const sign=new THREE.Mesh(new THREE.BoxGeometry(w*0.5,h*0.16,0.06),H.gold); sign.position.set(0,h*1.18,0); g.add(sign);
    for(let r=0;r<3;r++) for(let c=0;c<3;c++){ const wi=new THREE.Mesh(new THREE.BoxGeometry(w*0.15,h*0.13,0.02),H.win);
      wi.position.set((c-1)*w*0.28,h*(0.3+r*0.24),d/2+0.01); g.add(wi); }
    const dach=new THREE.Mesh(new THREE.BoxGeometry(w*0.4,h*0.05,d*0.5),_roofMat(t,own)); dach.position.set(0,h*0.06,d/2+d*0.18); g.add(dach);
    g.traverse(o=>{ if(o.isMesh){ o.castShadow=true; o.receiveShadow=true; } });
    return g;
  }
  function _baum(s){ const H=_hausMats(), g=new THREE.Group();
    const tr=new THREE.Mesh(new THREE.CylinderGeometry(s*0.06,s*0.08,s*0.4,6),H.trunk); tr.position.y=s*0.2; g.add(tr);
    const lf=new THREE.Mesh(new THREE.IcosahedronGeometry(s*0.3,0),H.leaf); lf.position.y=s*0.55; g.add(lf);
    g.traverse(o=>{ if(o.isMesh) o.castShadow=true; }); return g; }
  // Stellplätze für 1–4 Häuser auf dem Grundstück (lokal: x = entlang Weg, z = nach außen)
  const HAUS_PLATZ=[[-0.27,-0.18],[0.27,-0.18],[-0.27,0.22],[0.27,0.22]];
  /* Besitzer-Material (Zaun/Schild): Spielerfarbe, sRGB→linear (ColorManagement ist aus). */
  const _besitzMats={};
  function _besitzMat(p,hyp){ const k=(p.color||'')+(hyp?'h':'');
    if(!_besitzMats[k]){ const c=new THREE.Color(p.color||'#caa050').convertSRGBToLinear();
      if(hyp) c.lerp(new THREE.Color(0x060606),0.6);
      _besitzMats[k]=new THREE.MeshLambertMaterial({color:c,emissive:c.clone().multiplyScalar(0.45)}); }
    return _besitzMats[k]; }
  /* Schild-Textur: Spielerfarbe mit weißem Figuren-Symbol (glyphSVG aus index.html). */
  const _schildTex={};
  function _schildTextur(p,hyp,rund){ const shape=(p.tok&&p.tok.shape)||'', k=(p.color||'')+'|'+shape+(hyp?'h':'')+(rund?'r':'');
    if(_schildTex[k]) return _schildTex[k];
    const cv=document.createElement('canvas'); cv.width=cv.height=128; const g=cv.getContext('2d');
    const tex=new THREE.CanvasTexture(cv); tex.colorSpace=THREE.SRGBColorSpace; tex.anisotropy=4;
    const malen=img=>{ g.clearRect(0,0,128,128);
      g.fillStyle=p.color||'#caa050'; g.beginPath();
      if(rund) g.arc(64,64,60,0,Math.PI*2); else if(g.roundRect) g.roundRect(4,4,120,120,22); else g.rect(4,4,120,120);
      g.fill(); g.lineWidth=7; g.strokeStyle='rgba(255,255,255,.85)'; g.stroke();
      if(img) g.drawImage(img,22,22,84,84);
      if(hyp){ g.fillStyle='rgba(20,20,20,.55)'; if(rund){ g.beginPath(); g.arc(64,64,64,0,Math.PI*2); g.fill(); } else g.fillRect(0,0,128,128); }
      tex.needsUpdate=true; };
    malen(null);
    try{ if(typeof glyphSVG==='function'&&shape){ const img=new Image();
      img.onload=()=>malen(img);
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(glyphSVG(shape,'#fff',96).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ')); } }catch(e){}
    return _schildTex[k]=tex; }
  function _lotZaun(g,F,p,hyp){
    const m=_besitzMat(p,hyp), hz=0.42, th=0.16, y0=0.12, ix=F.W/2-0.08, iz=F.D/2-0.08, tor=F.W*0.13;
    const latte=(x,z,lx,lz)=>{ for(const hy of [hz*0.45,hz*0.9]){ const b=new THREE.Mesh(new THREE.BoxGeometry(lx||th,th*0.8,lz||th),m);
        b.position.set(x,y0+hy,z); b.castShadow=true; g.add(b); } };
    const pfosten=(x,z)=>{ const b=new THREE.Mesh(new THREE.BoxGeometry(th*1.4,hz+0.12,th*1.4),m); b.position.set(x,y0+(hz+0.12)/2,z); b.castShadow=true; g.add(b); };
    latte(0,iz,ix*2,0); latte(-ix,0,0,iz*2); latte(ix,0,0,iz*2);                  // hinten + Seiten
    const vl=ix-tor; latte(-(tor+vl/2),-iz,vl,0); latte(tor+vl/2,-iz,vl,0);           // vorn mit Tor zum Gehweg
    for(const q of [[-ix,-iz],[ix,-iz],[-ix,iz],[ix,iz],[-tor,-iz],[tor,-iz],[0,iz],[-ix,0],[ix,0]]) pfosten(q[0],q[1]);
  }
  /* Besitzer-Plakette AUF dem Feld: flache runde Scheibe in Spielerfarbe mit Figurensymbol.
     Straßen: mittig; Bahnhof/Werk (haben ein eigenes Symbol): kleiner am äußeren Rand. */
  function _feldPlakette(i,t,p,hyp){
    const T=tiles[i]; if(!T) return null;
    const street=t.type==='street', r=street?T.r*0.62:T.r*0.4;
    const m=_besitzMat(p,hyp), top=new THREE.MeshBasicMaterial({map:_schildTextur(p,hyp,true),toneMapped:false});
    const pl=new THREE.Mesh(new THREE.CylinderGeometry(r,r,0.07,40),[m,top,m]);
    const g=new THREE.Group(); g.add(pl); pl.position.y=0.035; pl.castShadow=true;
    let x=0,z=0; if(!street){ const d=innerDir(T.center); x=-d.x*T.r*0.58; z=-d.z*T.r*0.58; }
    g.position.set(x,T.top+0.03,z); g.userData.y0=T.top+0.03; g.userData.phase=Math.random()*6.28;
    pl.userData.tile=i; T.group.add(g); return g; }
  function _lotBauen(i,t,neuAb,own){
    const H=_hausMats(), F=_lotFrame(i), n=t.type==='street'?(t.houses||0):0;
    const g=new THREE.Group(); g.position.copy(F.pos); g.rotation.y=F.rotY;   // lokal +z = nach außen
    // Parzelle: Erdsockel bis auf den Filz + Rasen obenauf
    const base=new THREE.Mesh(new THREE.BoxGeometry(F.W,1.0,F.D),H.soil); base.position.y=-0.45; base.receiveShadow=true; g.add(base);
    const gras=new THREE.Mesh(new THREE.BoxGeometry(F.W*0.97,0.08,F.D*0.97),H.grass); gras.position.y=0.08; gras.receiveShadow=true; g.add(gras);
    // Gehweg zum Feld (Richtung -z = zur Straße)
    const weg=new THREE.Mesh(new THREE.BoxGeometry(F.W*0.16,0.03,0.5+F.D*0.1),H.walk); weg.position.set(0,0.13,-F.D/2-0.05); g.add(weg);
    const items=[];
    if(n>=5){
      const ho=_hotel(t,F.W,F.D,own); ho.position.set(0,0.12,F.D*0.05); g.add(ho); items.push(ho);
    }else{
      const s=Math.min(F.W,F.D)*0.33;   // Häuser kleiner als die Parzelle
      for(let k=0;k<n;k++){ const hs=_haus(t,s,own); hs.position.set(HAUS_PLATZ[k][0]*F.W,0.12,HAUS_PLATZ[k][1]*F.D); hs.rotation.y=Math.PI; g.add(hs); items.push(hs); }
    }
    // Bäumchen in freien Ecken → wirkt wie eingewachsen
    const s=Math.min(F.W,F.D);
    [[0.42,0.4],[-0.42,0.4]].forEach((q,k)=>{ if(n<5&&n>2+k) return; const b=_baum(s*0.75); b.position.set(q[0]*F.W,0.12,q[1]*F.D); g.add(b); });
    let schild=null;
    if(own){ _lotZaun(g,F,own,!!t.mortgaged); schild=_feldPlakette(i,t,own,!!t.mortgaged); }
    g.traverse(o=>{ o.userData.tile=i; });
    houseGroup.add(g); lots[i]={g,n,F,schild,owner:own?own.id:null};
    // neue Gebäude als Baustelle animieren
    if(neuAb!=null){ const neu=n>=5?items:items.slice(neuAb); if(neu.length) _baustelle(i,neu); }
  }
  function _lotWeg(i){ const L=lots[i]; if(!L) return; houseGroup.remove(L.g);
    if(L.schild&&L.schild.parent){ L.schild.parent.remove(L.schild); L.schild.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); }
    L.g.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); delete lots[i]; }
  function _baustelle(i,neu){
    const L=lots[i], H=_hausMats(), F=L.F, s=Math.min(F.W,F.D);
    neu.forEach(o=>{ o.scale.set(1,0.001,1); });
    // Kran: Mast + Ausleger + Seil, steht an der äußeren Ecke des Grundstücks
    const kran=new THREE.Group(), mh=s*1.9;
    const mast=new THREE.Mesh(new THREE.BoxGeometry(s*0.07,mh,s*0.07),H.crane); mast.position.y=mh/2; kran.add(mast);
    const arm=new THREE.Group(); arm.position.y=mh; kran.add(arm);
    const jib=new THREE.Mesh(new THREE.BoxGeometry(s*1.1,s*0.06,s*0.06),H.crane); jib.position.x=s*0.35; arm.add(jib);
    const gw=new THREE.Mesh(new THREE.BoxGeometry(s*0.16,s*0.14,s*0.14),H.craneDark); gw.position.x=-s*0.2; arm.add(gw);
    const seil=new THREE.Mesh(new THREE.CylinderGeometry(0.015,0.015,mh*0.6,4),H.craneDark); seil.position.set(s*0.8,-mh*0.3,0); arm.add(seil);
    kran.position.set(F.W*0.46,0.12,F.D*0.42); kran.scale.set(1,0.001,1);
    kran.traverse(o=>{ if(o.isMesh) o.castShadow=true; });
    L.g.add(kran);
    // Gerüst (Pfosten) um jedes neue Gebäude
    const gerueste=neu.map(o=>{ const bb=new THREE.Box3().setFromObject(o); const gs=new THREE.Group();
      const w=Math.max(0.3,(bb.max.x-bb.min.x)), ph=s*0.8;
      for(const q of [[-1,-1],[1,-1],[-1,1],[1,1]]){ const p=new THREE.Mesh(new THREE.CylinderGeometry(0.025,0.025,ph,4),H.scaff);
        p.position.set(q[0]*w*0.6,ph/2,q[1]*w*0.6); gs.add(p); }
      const lat=new THREE.Mesh(new THREE.BoxGeometry(w*1.25,0.04,w*1.25),H.scaff); lat.position.y=ph*0.55; gs.add(lat);
      gs.position.copy(o.position); L.g.add(gs); return gs; });
    baustellen.push({i,neu,kran,arm,gerueste,t0:performance.now(),t:0,staub:0});
    // Kamera schaut hin — außer, gerade läuft eine Figur oder rollen Würfel
    if(!followMesh && camMode!=='dice' && camMode!=='follow') _bauKamera(i);
  }
  function _bauKamera(i){ const L=lots[i]; if(!L) return; stopFollow();
    const p=L.g.position, o=L.F.out;
    camMode='bau'; camK=0.07; bauKamT=performance.now()+BAU_KAMERA*1000;
    setWant(p.x+o.x*9,9.5,p.z+o.z*9, p.x-o.x*1.5,0.6,p.z-o.z*1.5); }
  function _staub(L,o){
    if(!smokeGroup||!puffTex||puffs.length>80) return;
    const wp=o.getWorldPosition(new THREE.Vector3());
    const mat=new THREE.SpriteMaterial({map:puffTex,color:0xc9b48f,transparent:true,opacity:0.55,depthWrite:false});
    const sp=new THREE.Sprite(mat); sp.position.set(wp.x+(Math.random()-0.5)*0.8,0.3,wp.z+(Math.random()-0.5)*0.8);
    sp.scale.set(0.4,0.4,1); smokeGroup.add(sp);
    puffs.push({s:sp,life:0,ttl:0.8+Math.random()*0.4,vx:(Math.random()-0.5)*0.8,vy:0.9+Math.random()*0.5,vz:(Math.random()-0.5)*0.8,s0:0.4,s1:1.6+Math.random()});
  }
  const _easeBack=k=>{ const c=1.7; return 1+(c+1)*Math.pow(k-1,3)+c*Math.pow(k-1,2); };
  function _stepBau(dt){
    if(bauKamT>0 && performance.now()>bauKamT){ bauKamT=0; if(camMode==='bau') overview(); }
    for(let bi=baustellen.length-1;bi>=0;bi--){ const B=baustellen[bi]; B.t=(performance.now()-B.t0)/1000; const k=B.t/BAU_DAUER;   // echte Zeit (Loop-dt ist gedeckelt)
      // Phasen: 0–0.2 Kran/Gerüst kommen hoch · 0.2–0.8 Haus wächst, Kran schwenkt · 0.8–1 Kran/Gerüst weg
      const up=Math.min(1,k/0.2), weg=k>0.82?Math.max(0,1-(k-0.82)/0.18):1, sc=Math.max(0.001,Math.min(up,weg));
      B.kran.scale.y=sc; B.gerueste.forEach(g=>g.scale.set(1,sc,1));
      B.arm.rotation.y=Math.sin(B.t*2.2)*0.9;
      const gk=Math.max(0,Math.min(1,(k-0.2)/0.6));
      B.neu.forEach(o=>o.scale.set(1,Math.max(0.001,gk>0?_easeBack(gk):0.001),1));
      if(k<0.85){ B.staub-=dt; if(B.staub<=0){ B.staub=0.09; B.neu.forEach(o=>_staub(null,o)); } }
      if(k>=1){ B.neu.forEach(o=>o.scale.set(1,1,1));
        const L=lots[B.i]; if(L){ L.g.remove(B.kran); B.gerueste.forEach(g=>L.g.remove(g)); }
        baustellen.splice(bi,1); shake=Math.max(shake,0.25); }
    }
  }
  function updateTiles(){
    if(!inited||!S) return;
    // Häuser nur neu bauen, wenn sich ihre Zahl geändert hat — online kommt bei jedem
    // Snapshot (mehrmals pro Sekunde) ein updateTiles(), das Neubauen ließ den Gast ruckeln.
    const lotKey=t=>(t.type==='street'?(t.houses||0):0)+':'+(t.owner!=null&&S.players[t.owner]?t.owner+':'+(S.players[t.owner].color||'')+':'+(S.players[t.owner].tok&&S.players[t.owner].tok.shape||''):'')+':'+(t.mortgaged?1:0);
    const hausSig=S.board.map(lotKey).join(',')+'|'+tiles.length;
    const ersteMal=_hausSig===null;
    const hausNeu=hausSig!==_hausSig; _hausSig=hausSig;
    if(ersteMal){ for(const k in lots) _lotWeg(+k); baustellen.length=0; _hausAlt=null; }
    S.board.forEach((t,i)=>{
      const T=tiles[i]; if(!T) return;
      // Besitz zeigt das eingezäunte Grundstück mit Schild (_lotBauen); Hypothek zusätzlich dunkler Deckel
      T.besitzer=(t.owner!=null&&S.players[t.owner])?t.owner:null;
      T.mortCap.visible=T.besitzer!=null&&!!t.mortgaged;
      if(!hausNeu) return;
      const n=t.type==='street'?(t.houses||0):0, alt=_hausAlt?(_hausAlt[i]||0):n, key=lotKey(t);
      const own=(t.owner!=null&&S.players[t.owner])?S.players[t.owner]:null;
      if(lots[i]?lots[i].key===key:(n===0&&!own)) return;
      const warLeer=!lots[i];
      // laufende Baustelle auf diesem Grundstück abbrechen
      for(let bi=baustellen.length-1;bi>=0;bi--) if(baustellen[bi].i===i) baustellen.splice(bi,1);
      _lotWeg(i);
      if(n>0||own){ _lotBauen(i,t,(n>alt)?(n>=5?0:alt):null,own); lots[i].key=key;
        if(warLeer&&!ersteMal&&own) pops.push({g:lots[i].g,t:0}); }   // frisch gekauft: Grundstück ploppt auf
    });
    if(hausNeu) _hausAlt=S.board.map(t=>t.type==='street'?(t.houses||0):0);
    if(besitzAn) _kappenFaerben();
  }

  function highlight(pos){ if(!hi) return; hi.userData.pos=(pos==null?null:pos);
    if(pos!=null){ const c=center(pos), T=tiles[pos], R=(T&&T.r)||SEG*0.46;
      // Der Ring sitzt mittig unter dem Punkt und wird auf dessen Radius skaliert.
      hi.position.set(c.x,(T?T.top:0.4)+0.04,c.z);
      hi.scale.set(R,R,1); hi.rotation.set(-Math.PI/2,0,0); } }

  /* ================= KAMERA ================= */
  function setWant(px,py,pz,tx,ty,tz){ camWant.pos.set(px,py,pz); camWant.tgt.set(tx,ty,tz); }
  // Näher dran → Brett füllt das Bild, Felder besser lesbar. Weiter ran geht
  // nicht: das kreisende Luftschiff (y≈16, r=15) läuft sonst oben aus dem Bild.
  // Übersicht: bei schmalem Hochformat (Handy) weiter weg, damit das runde Brett
  // in die Breite passt und nicht seitlich abgeschnitten wird.
  function overview(){ stopFollow(); camMode='overview'; camK=0.05;
    const a=camera?sichtAsp():1, f=(a<1?Math.min(2.3,1.14/a):1)*(camera?sichtWeit():1);
    const k=BRETT_K*(a<1?1.12:0.68);            // quer: Tischrand darf angeschnitten sein; hochkant: ganze Brettbreite
    // steiler von oben (≈62° statt 53°): Felder überdecken sich kaum noch, der Thron vorne ragt
    // nicht mehr ins Brett, Besitz-Fähnchen und Häuser sind rundum gleich gut zu lesen
    setWant(0,60*f*k,32*f*k,0,0,1.5);
    // Nebel hinter das komplette Brett schieben (Brett-Radius ~20 → +70 Puffer),
    // damit auch die abgewandte Hälfte im Herauszoom hell und vollständig bleibt.
    if(scene&&scene.fog){ const d=Math.hypot(54*f,41*f)*k; scene.fog.near=d+70; scene.fog.far=d+260; } }
  function follow(i){ camMode='follow'; camK=0.09; const c=center(i), d=innerDir(c); setWant(c.x-d.x*15,16,c.z-d.z*15,c.x+d.x*2,0.5,c.z+d.z*2); }
  function focusTile(i){ stopFollow(); camMode='tile'; camK=0.09; const c=center(i), d=innerDir(c); setWant(c.x-d.x*10,11,c.z-d.z*10,c.x+d.x*1,0.4,c.z+d.z*1); }
  // Prüfhilfe (Screenshots): Kamera auf eine Einmündung Allee k → Ringstraße (oder Kreisverkehr bei innen=true)
  function strassenBlick(k,innen){ stopFollow(); camMode='blick'; camK=1; const al=ALLEEN[k||0], r=innen?KREIS_R+0.8:STR(al)-STR_HALB;
    const c=Math.cos(al), sn=Math.sin(al), q=-sn, w=c;
    setWant(c*(r-2.2)+q*2.6, 4.2, sn*(r-2.2)+w*2.6, c*r, 0, sn*r); }
  function blickAufGrundstueck(i){ const L=lots[i]; if(!L||!L.g) return false; const w=new THREE.Vector3(); L.g.getWorldPosition(w);
    const c=center(i); stopFollow(); camMode='blick'; camK=1; setWant(c.x+(c.x-w.x)*1.2, 3.2, c.z+(c.z-w.z)*1.2, w.x, 0.6, w.z); return true; }
  function focusPlayer(i){ stopFollow(); camMode='player'; camK=0.06; const c=center(i), d=innerDir(c); setWant(c.x-d.x*20,22,c.z-d.z*20,c.x,0.5,c.z); }
  function impulse(){ shake=Math.max(shake,0.7); }
  /* Kurzer „Pop" eines Punktes (Kauf/Hausbau): Scale-Impuls, in loop() animiert. */
  const pops=[];
  function pop(pos){ const T=tiles[(((pos|0)%NF)+NF)%NF]; if(T&&T.group) pops.push({g:T.group,t:0}); }

  /* ================= 3D-WÜRFEL =================
     Zwei echte Würfel rollen über das Spielfeld (Taumeln + Aufprall), legen sich
     dann mit den gewürfelten Augen nach oben hin. Danach zeigt das HTML das große
     Ergebnis (showBigDice). In loop() animiert über diceAnim. */
  let diceGroup=null, diceMeshes=[], diceAnim=null;
  const DIE_EDGE=1.5;
  const DIE_NORMALS={1:[1,0,0],6:[-1,0,0],2:[0,1,0],5:[0,-1,0],3:[0,0,1],4:[0,0,-1]};
  function _dieFaceTex(n){
    const P=128, cv=document.createElement('canvas'); cv.width=cv.height=P; const x=cv.getContext('2d');
    const bg=x.createLinearGradient(0,0,P,P); bg.addColorStop(0,'#fffdf4'); bg.addColorStop(1,'#ece0c2');
    x.fillStyle=bg; x.fillRect(0,0,P,P);
    x.strokeStyle='rgba(120,90,30,.35)'; x.lineWidth=5; x.strokeRect(2.5,2.5,P-5,P-5);
    const map={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
    const on=map[n], pad=P*0.26, step=(P-2*pad)/2, r=P*0.1;
    for(let i=0;i<9;i++){ if(!on.includes(i))continue;
      const cx=pad+(i%3)*step, cy=pad+Math.floor(i/3)*step;
      const g=x.createRadialGradient(cx-r*0.35,cy-r*0.35,r*0.1,cx,cy,r);
      g.addColorStop(0,'#5a4718'); g.addColorStop(1,'#190f03');
      x.beginPath(); x.arc(cx,cy,r,0,Math.PI*2); x.fillStyle=g; x.fill(); }
    const t=new THREE.CanvasTexture(cv); t.anisotropy=maxAniso; t.colorSpace=THREE.SRGBColorSpace; return t;
  }
  function _makeDie(){
    // Materialreihenfolge der BoxGeometry: +X,-X,+Y,-Y,+Z,-Z → Augen 1,6,2,5,3,4
    const mats=[1,6,2,5,3,4].map(v=>new THREE.MeshStandardMaterial({map:_dieFaceTex(v),metalness:.04,roughness:.42}));
    const m=new THREE.Mesh(new THREE.BoxGeometry(DIE_EDGE,DIE_EDGE,DIE_EDGE),mats);
    m.castShadow=true; m.receiveShadow=true; return m;
  }
  const _up=new THREE.Vector3(0,1,0);
  function _dieUpQuat(value){
    const n=new THREE.Vector3(...DIE_NORMALS[value]);
    const q=new THREE.Quaternion().setFromUnitVectors(n,_up);
    const yaw=new THREE.Quaternion().setFromAxisAngle(_up,(Math.random()*2-1)*0.7);
    return yaw.multiply(q);
  }
  /* Echter Wurf: Jeder Würfel wird vorab in festen Schritten durchgerechnet (Flug mit Taumeln,
     Aufprall mit Rücksprung, danach Abrollen über die Kante mit Reibung bis zum Stillstand).
     Die gesamte Drehung D ist danach bekannt; die Startlage q0 = D⁻¹·Ziellage sorgt dafür,
     dass der Würfel ohne Nachkorrektur mit der gewürfelten Zahl oben liegen bleibt.
     Die Höhe folgt der Drehung (halbe Höhe des schrägen Würfels), so kippt er sichtbar
     über die Kanten statt in den Filz zu sinken. */
  const DIE_DT=1/60, DIE_G=-70, _m4=new THREE.Matrix4(), _dv=new THREE.Vector3(), _dq=new THREE.Quaternion();
  function _dieHalfH(q){ _m4.makeRotationFromQuaternion(q); const e=_m4.elements;
    return DIE_EDGE/2*(Math.abs(e[1])+Math.abs(e[5])+Math.abs(e[9])); }
  function _simDie(dir,speed){
    let x=0,z=0,y=5+Math.random()*1.5, vx=dir.x*speed, vz=dir.z*speed, vy=3+Math.random()*3, boden=false, ruhe=0;
    const luft=new THREE.Vector3(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize(), w=13+Math.random()*8;
    const D=new THREE.Quaternion(), frames=[];
    for(let k=0;k<720;k++){
      vy+=DIE_G*DIE_DT; y+=vy*DIE_DT;
      if(y<=0){ y=0;
        if(vy<-5){ vy=-vy*0.36; vx*=0.8; vz*=0.8; (frames.hit=frames.hit||[]).push(k); }
        else vy=0;
        boden=true; }
      let sp=Math.hypot(vx,vz);
      if(boden&&y===0){ const f=Math.max(0,sp-20*DIE_DT)/Math.max(sp,1e-6); vx*=f; vz*=f; sp*=f; }
      x+=vx*DIE_DT; z+=vz*DIE_DT;
      if(!boden) _dq.setFromAxisAngle(luft,w*DIE_DT);
      else if(sp>1e-4) _dq.setFromAxisAngle(_dv.set(vz,0,-vx).normalize(), sp*DIE_DT/(DIE_EDGE/2)*0.85);
      else _dq.identity();
      D.premultiply(_dq);
      frames.push({x,y,z,q:D.clone()});
      if(boden&&vy===0&&sp<0.2){ if(++ruhe>3) break; }
    }
    return frames;
  }
  function rollDice(a,b){
    return new Promise(resolve=>{
      if(!inited){ resolve(); return; }
      if(!diceGroup){ diceGroup=new THREE.Group(); boardGroup.add(diceGroup); }
      if(!diceMeshes.length){ diceMeshes=[_makeDie(),_makeDie()]; diceMeshes.forEach(d=>diceGroup.add(d)); }
      diceGroup.visible=true;
      // Geworfen wird auf der Seite des aktiven Spielers über den Filzring zwischen Weg und Stadt
      // (Stadt bis r≈12, Weg ab r≈17); die Würfel kommen von außen über den Weg herein.
      const St=_S(), n=(St&&St.players&&St.players.length)||1, cur=(St&&St.cur)||0;
      const th=-Math.PI/2+cur*(Math.PI*2/n), sgn=Math.random()<0.5?1:-1;
      const tang=new THREE.Vector3(-Math.sin(th)*sgn,0,Math.cos(th)*sgn), inw=new THREE.Vector3(-Math.cos(th),0,-Math.sin(th));
      // 2026-11-26: innen ist jetzt Stadt → Würfel landen AUSSEN auf dem Filz zwischen Rundkurs und Tischrand
      const za=th+sgn*0.2, zr=Math.min(30.2,LOOP.rAt(za)+3.6);
      const ziel=new THREE.Vector3(Math.cos(za)*zr,0,Math.sin(za)*zr);
      const dir=tang.clone().multiplyScalar(0.97).addScaledVector(inw,0.12).normalize();
      const quer=new THREE.Vector3(-dir.z,0,dir.x);
      const vals=[a,b];
      const states=diceMeshes.map((m,i)=>{
        const fr=_simDie(dir.clone().addScaledVector(quer,(i?1:-1)*0.05).normalize(), 9+Math.random()*1.8);
        const last=fr[fr.length-1], endQ=_dieUpQuat(vals[i]);
        const q0=last.q.clone().invert().multiply(endQ);    // endQ = D·q0  →  q0 = D⁻¹·endQ
        const rest=ziel.clone().addScaledVector(quer,(i?1:-1)*1.25).addScaledVector(dir,i?0.5:-0.5);
        const start=new THREE.Vector3(rest.x-last.x,0,rest.z-last.z);
        return { m, fr, q0, start };
      });
      // Kamera von außen (über dem Weg) auf die Wurfbahn; die Stadt liegt dahinter.
      const mitte=states[0].start.clone().add(ziel).multiplyScalar(0.5);
      const d0=innerDir(mitte);
      const asp=camera?sichtAsp():1, df=(asp<1?Math.min(2.2,1.05/asp):1)*(camera?sichtWeit():1);
      // Blick auf den Landeplatz (außen auf dem Filz), schräg von außen, Brett und Stadt dahinter
      const dz=innerDir(ziel), zm=ziel.clone().addScaledVector(mitte.clone().sub(ziel),0.3);
      setWant(zm.x-dz.x*9*df, 13*df, zm.z-dz.z*9*df, zm.x+dz.x*0.8, -0.6, zm.z+dz.z*0.8); camMode='dice'; camK=0.12;
      const dauer=Math.max(...states.map(s=>s.fr.length))*DIE_DT;
      const A={ t:0, t0:performance.now(), dauer, states, done:false, resolve, hits:new Set() }; diceAnim=A;
      _stepDice(0);
      // Absicherung: im Hintergrund-Tab steht requestAnimationFrame still — dann den Wurf per
      // Timer beenden (Endlage setzen), sonst bliebe das Spiel (online: der Host) im Wurf hängen.
      setTimeout(()=>{ if(diceAnim===A&&!A.done){ A.t0-=1e6; _stepDice(0); } },(dauer+0.6)*1000+400);
    });
  }
  function clearDice(){ if(diceGroup) diceGroup.visible=false; diceAnim=null; }
  // Prüfhilfe: welche Augenzahl liegt bei jedem Würfel oben?
  function wuerfelOben(){ return diceMeshes.map(m=>{ let best=0,val=0;
    for(const v in DIE_NORMALS){ const y=_dv.set(...DIE_NORMALS[v]).applyQuaternion(m.quaternion).y; if(y>best){best=y;val=+v;} }
    return val; }); }
  function _stepDice(dt){
    const A=diceAnim; if(!A) return;
    A.t=(performance.now()-A.t0)/1000; const f=A.t/DIE_DT;   // echte Zeit (Loop-dt ist gedeckelt)
    for(const s of A.states){
      const k=Math.min(s.fr.length-1,Math.floor(f)), k2=Math.min(s.fr.length-1,k+1), u=Math.min(1,f-k);
      const a=s.fr[k], b=s.fr[k2];
      s.m.quaternion.copy(a.q).slerp(b.q,u).multiply(s.q0);
      const y=a.y+(b.y-a.y)*u;
      s.m.position.set(s.start.x+a.x+(b.x-a.x)*u, tischBodenY+y+_dieHalfH(s.m.quaternion), s.start.z+a.z+(b.z-a.z)*u);
      // Aufprall: kleiner Kamera-Ruck
      if(s.fr.hit) for(const h of s.fr.hit){ const key=s.m.uuid+h; if(k>=h&&!A.hits.has(key)){ A.hits.add(key); shake=Math.max(shake,0.35); } }
    }
    if(A.t>=A.dauer+0.12 && !A.done){ A.done=true; const r=A.resolve; diceAnim=null; if(r) r(); }
  }

  function loop(now){
    requestAnimationFrame(loop);
    const dt=Math.min(0.05,(now-tPrev)/1000); tPrev=now;
    // Live-Follow: Kamera folgt der laufenden Figur kontinuierlich (weich)
    if(followMesh){ const c=followMesh.position, d=innerDir(c);
      camWant.pos.set(c.x-d.x*15,16,c.z-d.z*15); camWant.tgt.set(c.x+d.x*2,0.5,c.z+d.z*2); }
    // Kamera annähern
    camNow.pos.lerp(camWant.pos,camK); camNow.tgt.lerp(camWant.tgt,camK);
    camera.position.copy(camNow.pos);
    _nutzerKamera();
    if(shake>0.001){ shake*=Math.pow(0.02,dt); camera.position.x+=(Math.random()-0.5)*shake*1.4; camera.position.y+=(Math.random()-0.5)*shake*1.4; }
    camera.lookAt(camNow.tgt);
    // Übersicht von oben: der Thron direkt vor der Kamera verdeckte das halbe Brett → ausblenden
    if(seatGroup){ const cx=camera.position.x, cz=camera.position.z, cl=Math.hypot(cx,cz), hoch=camera.position.y>26;
      for(const st of seats){ const g=st.g, gl=Math.hypot(g.position.x,g.position.z)||1;
        g.visible=!(hoch && cl>4 && (g.position.x*cx+g.position.z*cz)/(gl*cl)>0.8); } }
    // Besitzer-Schilder: Grundstücke des fokussierten Spielers (Hover auf Kärtchen) wachsen und hüpfen
    { const tt=now/1000; for(const k in lots){ const L=lots[k], sc=L.schild; if(!sc) continue;
        const an=fahnenFokus!=null&&L.owner===fahnenFokus, aus=fahnenFokus!=null&&!an;
        const ziel=an?1.7:(aus?0.75:1); sc.scale.setScalar(sc.scale.x+(ziel-sc.scale.x)*0.2);
        sc.position.y=(sc.userData.y0||0)+(an?Math.abs(Math.sin(tt*4+sc.userData.phase))*0.6:0); } }
    // Figuren: zeitbasierter Tween mit Bogen-Hüpfer, sonst weiches Einrasten.
    // Zusätzlich „Juice": Squash&Stretch übers Sprungprofil, Neigung in Laufrichtung,
    // Aufprall-Stauchung bei der Landung und ruhiges Atmen im Stand (siehe ANIM).
    for(const id in pawns){ const p=pawns[id], m=p.mesh;
      const wasMove=p.wasMoving, isCar=(p.shape==='car'), isShip=(p.shape==='ship'), isVehicle=isCar||isShip;
      const y0=restY(p.pos,p.shape);                    // aktuelle Standhöhe (Eckfelder höher)
      let hopT=null, dirX=0, dirZ=0;                    // hopT: 0..1 im Sprung (nur hüpfende Figuren), dir: Laufrichtung
      if(p.movingPath){ p.pathT+=dt; let u=p.pathDur>0?p.pathT/p.pathDur:1; if(u>=1){u=1;p.movingPath=false;}
        // sanftes Anfahren/Abbremsen über den GESAMTEN Weg → durchgehend flüssig
        const prog=easeInOut(u)*p.pathN; let seg=Math.floor(prog); if(seg>=p.pathN)seg=p.pathN-1;
        const frac=prog-seg, a=p.path[seg], b=p.path[seg+1];
        m.position.x=a.x+(b.x-a.x)*frac;
        m.position.z=a.z+(b.z-a.z)*frac;
        dirX=b.x-a.x; dirZ=b.z-a.z;
        const baseY=(p.pathY?p.pathY[seg]+(p.pathY[seg+1]-p.pathY[seg])*frac:y0);   // Feldhöhe entlang des Wegs überblenden
        if(isVehicle){                                                  // Auto & Schiff fahren: Federung + Ausrichtung
          m.position.y=baseY+Math.sin(Math.PI*frac)*0.08;
          if(dirX*dirX+dirZ*dirZ>1e-4){ const hd=Math.atan2(-dirZ,dirX); let dy=hd-m.rotation.y;
            while(dy>Math.PI)dy-=2*Math.PI; while(dy<-Math.PI)dy+=2*Math.PI; m.rotation.y+=dy*0.5;
            p.emit=(p.emit||0)+dt; if(p.emit>(isCar?0.045:0.11)){ p.emit=0; isCar?emitPuff(m,hd):emitWave(m); } }
        } else {
          m.position.y=baseY+Math.sin(Math.PI*frac)*0.85;              // Hüpfer je Feld, aber durchgehende Fahrt
          hopT=frac;
        }
      } else if(p.moving){ p.t+=dt; let k=p.dur>0?p.t/p.dur:1; if(k>=1){k=1;p.moving=false;}
        const e=easeInOut(k);
        m.position.x=p.from.x+(p.to.x-p.from.x)*e;
        m.position.z=p.from.z+(p.to.z-p.from.z)*e;
        dirX=p.to.x-p.from.x; dirZ=p.to.z-p.from.z;
        const baseY=(p.fromY!=null&&p.toY!=null?p.fromY+(p.toY-p.fromY)*e:y0);   // Feldhöhe weich überblenden
        if(isVehicle){
          m.position.y=baseY+Math.sin(Math.PI*k)*0.10;                 // Federung statt Hüpfer — das Fahrzeug fährt
          if(p.heading!=null){ let dy=p.heading-m.rotation.y;          // in Fahrtrichtung drehen (kürzester Weg)
            while(dy>Math.PI)dy-=2*Math.PI; while(dy<-Math.PI)dy+=2*Math.PI; m.rotation.y+=dy*0.35; }
          p.emit=(p.emit||0)+dt;                                       // Auto: Auspuffrauch · Schiff: Kielwelle
          if(p.emit>(isCar?0.045:0.11)){ p.emit=0; isCar?emitPuff(m,p.heading):emitWave(m); }
        } else {
          m.position.y=baseY+Math.sin(Math.PI*k)*0.95;                 // Hüpfbogen
          hopT=k;
        }
      } else {
        m.position.x+=(p.base.x-m.position.x)*0.22;
        m.position.z+=(p.base.z-m.position.z)*0.22;
        m.position.y+=(y0-m.position.y)*0.22;
        if(isVehicle && p.pos!=null){ const hd=tileHeading(p.pos);   // im Stand: in Fahrtrichtung des Feldes drehen
          if(hd!=null){ let dy=hd-m.rotation.y; while(dy>Math.PI)dy-=2*Math.PI; while(dy<-Math.PI)dy+=2*Math.PI; m.rotation.y+=dy*0.2; } }
      }
      // Landung erkennen: gerade noch in Bewegung, jetzt zur Ruhe gekommen → Stauchungs-Impuls
      const nowMove=p.moving||p.movingPath;
      if(wasMove && !nowMove) p.land=1; p.wasMoving=nowMove;
      if(p.land>0) p.land=Math.max(0,p.land-dt*1000/ANIM.landMs);
      if(!isVehicle){
        // ---- Squash & Stretch, Landungs-Stauchung, Atmen im Stand (nur hüpfende Figuren) ----
        let sy=1;
        if(hopT!=null) sy=1+ANIM.stretch*Math.cos(Math.PI*hopT);        // Start gestreckt → Landung gestaucht
        if(p.land>0) sy*=1-ANIM.land*p.land;
        if(!nowMove && p.land<=0){                                      // ruhiges Atmen/Wippen im Stand
          const b=Math.sin(now*0.001*ANIM.idleSpeed+p.phase);
          m.position.y+=b*ANIM.idleBob; sy*=1+b*ANIM.idleScale;
        }
        const sxz=1-(sy-1)*0.5;                                         // grob volumenerhaltend
        m.scale.set(PAWN_SCALE*Math.max(0.2,sxz),PAWN_SCALE*Math.max(0.2,sy),PAWN_SCALE*Math.max(0.2,sxz));
        // Neigung in Laufrichtung
        const sp=Math.hypot(dirX,dirZ);
        if(hopT!=null && sp>1e-4){ const inv=1/sp;
          m.quaternion.setFromAxisAngle(_leanAxis.set(-dirZ*inv,0,dirX*inv), -ANIM.lean*Math.sin(Math.PI*hopT));
        } else { m.quaternion.slerp(_idQuat,0.15); }                    // im Stand sanft aufrichten
      } else if(isShip){
        // Schiff schaukelt sanft auf dem Wasser (im Stand ruhiger, in Fahrt etwas mehr)
        m.rotation.z=Math.sin(now*0.0016+p.phase)*0.05 + (nowMove?Math.sin(now*0.02)*0.02:0);
        if(!nowMove) m.position.y+=Math.sin(now*0.0011+p.phase)*0.025;  // leichtes Dümpeln
      }
    }
    // Rauchwolken: aufsteigen, wachsen, ausblenden
    for(let qi=puffs.length-1; qi>=0; qi--){ const q=puffs[qi]; q.life+=dt; const kk=q.life/q.ttl;
      if(kk>=1){ smokeGroup.remove(q.s); if(q.s.material)q.s.material.dispose(); puffs.splice(qi,1); continue; }
      q.s.position.x+=q.vx*dt; q.s.position.y+=q.vy*dt; q.s.position.z+=q.vz*dt;
      const sc=q.s0+(q.s1-q.s0)*kk; q.s.scale.set(sc,sc,1); q.s.material.opacity=0.5*(1-kk);
    }
    // Kielwellen: flach ausbreiten und ausblenden
    for(let wi=waves.length-1; wi>=0; wi--){ const w=waves[wi]; w.life+=dt; const kk=w.life/w.ttl;
      if(kk>=1){ smokeGroup.remove(w.m); if(w.m.material)w.m.material.dispose(); waves.splice(wi,1); continue; }
      const sc=w.s0+(w.s1-w.s0)*kk; w.m.scale.set(sc,sc,1); w.m.material.opacity=0.6*(1-kk);
    }
    // Highlight pulsieren
    if(hi){ const on=hi.userData.pos!=null; hi.material.opacity += ((on?0.34:0)-hi.material.opacity)*0.15;
      if(on) hi.material.opacity=0.22+0.16*(0.5+0.5*Math.sin(now*0.005)); }
    // Lebendige Stadt: Fenster glimmen, Leuchtfeuer dreht, Luftschiff kreist
    cityT+=dt;
    for(let li=0;li<cityLights.length;li++){ const L=cityLights[li];
      L.mat.emissiveIntensity=Math.max(0, L.base+Math.sin(cityT*0.7+L.phase)*L.amp); }
    // Spieler rund um den Tisch: aktiver Stuhl leuchtet + hebt sich leicht
    if(seats.length){ const ci=(_S()&&typeof S.cur==='number')?S.cur:-1, pulse=0.5+0.5*Math.sin(now*0.004);
      for(let si=0;si<seats.length;si++){ const s=seats[si], on=si===ci;
        s.glow.material.opacity += ((on?0.45+0.4*pulse:0)-s.glow.material.opacity)*0.12;
        if(s.bodyMat) s.bodyMat.emissiveIntensity += ((on?0.28+0.22*pulse:0)-s.bodyMat.emissiveIntensity)*0.12;
        s.g.position.y += ((on?s.baseY+s.lift+0.12*Math.sin(now*0.004):s.baseY)-s.g.position.y)*0.1; } }
    if(beacon) beacon.rotation.y+=dt*1.5;
    if(airship){ const a=cityT*0.11;
      airship.position.set(Math.cos(a)*7, 17+Math.sin(cityT*0.5)*0.4, Math.sin(a)*7);   // enger Kreis über der Stadt: verdeckt keine Felder
      airship.rotation.y=Math.atan2(-Math.cos(a),-Math.sin(a)); }
    _stadtSchritt(dt);
    // Kauf-/Baustein-Pop: kurzer Scale-Impuls am Punkt
    for(let pi=pops.length-1;pi>=0;pi--){ const q=pops[pi]; q.t+=dt; const k=q.t/0.42;
      if(k>=1){ if(q.g)q.g.scale.setScalar(1); pops.splice(pi,1); continue; }
      const s=1+0.33*Math.sin(Math.PI*k); if(q.g) q.g.scale.setScalar(s); }
    if(diceAnim) _stepDice(dt);
    if(baustellen.length||bauKamT>0) _stepBau(dt);
    _schilderStellen();
    if(!kontextWeg){ try{ renderer.render(scene,camera); }catch(e){ if(!renderer.getContext().isContextLost()) throw e; } }
  }

  // Am Handy liegt die Zug-Leiste (.bfa-unten) ÜBER dem Brett, darunter läuft die Szene bis
  // zum Rand (Site-Knöpfe schweben darauf). Bildmitte um die halbe verdeckte Höhe nach oben,
  // Einrahmen nach dem sichtbaren Teil. Picking bleibt richtig (steckt in der Projektion).
  let verdeckt=0;
  function sichtAsp(){ const w=host.clientWidth||600,h=host.clientHeight||w; return w/Math.max(1,h-verdeckt); }
  // gleiche Größe auf dem Schirm wie ohne Überlagerung: Abstand × Gesamthöhe/sichtbare Höhe
  function sichtWeit(){ const h=host.clientHeight||1; return h/Math.max(1,h-verdeckt); }
  function resize(){ if(!renderer||!host) return; const w=host.clientWidth||600,h=host.clientHeight||w;
    const u=host.closest('.bfa-buehne')&&host.closest('.bfa-buehne').querySelector('.bfa-unten');
    verdeckt=0;
    if(u&&getComputedStyle(u).position==='absolute'){ const hb=host.getBoundingClientRect().bottom, ut=u.getBoundingClientRect().top;
      verdeckt=Math.max(0,Math.min(h*0.6,hb-ut)); }
    if(u&&window.ResizeObserver&&!u._gmBeobachtet){ u._gmBeobachtet=true; new ResizeObserver(resize).observe(u); }
    renderer.setSize(w,h,false); camera.aspect=w/h;
    if(verdeckt>0) camera.setViewOffset(w,h,0,Math.round(verdeckt/2),w,h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if(camMode==='overview') overview();   // Seitenverhältnis geändert → Übersicht neu einrahmen
  }

  /* ================= FELDNAMEN-SCHILDER =================
     Namen stehen nicht dauerhaft auf dem Brett (zu voll), sondern als kleines HTML-Schild
     über dem Feld unter der Maus und über dem Feld, auf dem die aktive Figur angekommen ist. */
  let _tippT=0, schildMaus=null, schildFigur=null, mausFeld=null;
  const _sv=new THREE.Vector3();
  function _neuesSchild(){ const d=document.createElement('div'); d.className='gm-feldschild'; d.setAttribute('aria-hidden','true');
    d.innerHTML='<i></i><span></span>'; host.appendChild(d); return d; }
  function _schildSetzen(el,i){
    const St=_S(), t=St&&St.board?St.board[i]:null, T=tiles[i];
    if(!el||!t||!T){ if(el) el.classList.remove('an'); return; }
    const ow=(t.owner!=null&&St.players)?St.players[t.owner]:null, key=i+'|'+(ow?ow.id+(t.mortgaged?'h':''):'');
    if(el._feld!==key){ el._feld=key;
      el.querySelector('span').textContent=(typeof tileName==='function')?tileName(t):(t.name||'');
      el.querySelector('i').style.background=dotColor(t);
      let b=el.querySelector('b'); if(!b){ b=document.createElement('b'); el.appendChild(b); }
      if(ow){ b.textContent=ow.name+(t.mortgaged?' · HYP':''); b.style.background=ow.color; b.hidden=false; } else b.hidden=true; }
    _sv.set(T.center.x,(T.top||0.5)+1.3,T.center.z).project(camera);
    if(_sv.z>1){ el.classList.remove('an'); return; }
    const w=host.clientWidth, h=host.clientHeight;
    el.style.transform='translate('+((_sv.x+1)/2*w).toFixed(1)+'px,'+((1-_sv.y)/2*h).toFixed(1)+'px) translate(-50%,-100%)';
    el.classList.add('an');
  }
  function _schilderStellen(){
    if(!host||!camera) return;
    if(!schildMaus){ schildMaus=_neuesSchild(); schildFigur=_neuesSchild(); schildFigur.classList.add('figur'); }
    let figFeld=null; const St=_S();
    if(St&&St.players&&St.players[St.cur]&&St.players[St.cur].alive&&!diceAnim){
      const pw=pawns[St.players[St.cur].id]; if(pw&&!pw.movingPath&&!pw.moving&&!followMesh) figFeld=pw.pos; }
    if(figFeld!=null) _schildSetzen(schildFigur,figFeld); else schildFigur.classList.remove('an');
    if(mausFeld!=null&&mausFeld!==figFeld) _schildSetzen(schildMaus,mausFeld); else schildMaus.classList.remove('an');
  }
  function _mausFeld(e){
    if(!raycaster||e.pointerType==='touch') return;
    const r=renderer.domElement.getBoundingClientRect();
    pointer.x=((e.clientX-r.left)/r.width)*2-1; pointer.y=-((e.clientY-r.top)/r.height)*2+1;
    raycaster.setFromCamera(pointer,camera);
    const hits=raycaster.intersectObjects(tileGroup.children,true);
    let o=hits.length?hits[0].object:null; while(o&&o.userData.tile==null)o=o.parent;
    mausFeld=o?o.userData.tile:null;
    renderer.domElement.style.cursor=mausFeld!=null?'pointer':'';
  }

  /* ================= FREIE KAMERA =================
     Ziehen (Maus/1 Finger) dreht um den Blickpunkt, Mausrad/2 Finger zoomen, Doppelklick
     oder ⟲-Knopf setzen zurück. Die Spielkamera (Übersicht, Figur folgen, Würfel) läuft
     weiter; die Nutzerdrehung/-zoom liegt als Versatz darüber und bleibt erhalten. */
  const nutzer={yaw:0,pitch:0,zoom:1}, nutzerIst={yaw:0,pitch:0,zoom:1};
  const _off=new THREE.Vector3(), _sph=new THREE.Spherical();
  let resetKnopf=null;
  function _nutzerGeaendert(){ return Math.abs(nutzer.yaw)>0.02||Math.abs(nutzer.pitch)>0.02||Math.abs(nutzer.zoom-1)>0.02; }
  function _nutzerKamera(){
    nutzerIst.yaw+=(nutzer.yaw-nutzerIst.yaw)*0.2; nutzerIst.pitch+=(nutzer.pitch-nutzerIst.pitch)*0.2;
    nutzerIst.zoom+=(nutzer.zoom-nutzerIst.zoom)*0.2;
    _off.copy(camNow.pos).sub(camNow.tgt); _sph.setFromVector3(_off);
    _sph.theta+=nutzerIst.yaw; _sph.phi=Math.min(1.4,Math.max(0.08,_sph.phi+nutzerIst.pitch)); _sph.radius*=nutzerIst.zoom;
    camera.position.copy(camNow.tgt).add(_off.setFromSpherical(_sph));
    if(camera.position.y<2) camera.position.y=2;
    // Nebel an die echte Entfernung koppeln, damit das Brett auch herausgezoomt klar bleibt
    if(scene.fog){ const d=_sph.radius; scene.fog.near=d+70; scene.fog.far=d+260; }
    if(resetKnopf) resetKnopf.classList.toggle('an',_nutzerGeaendert());
  }
  function kameraZurueck(){ nutzer.yaw=0; nutzer.pitch=0; nutzer.zoom=1; }
  function _kameraSteuerung(el){
    el.style.touchAction='none';
    const ptr=new Map(); let weg=0, gezogen=false, pinch=0;
    const abst=()=>{ const v=[...ptr.values()]; return v.length<2?0:Math.hypot(v[0].x-v[1].x,v[0].y-v[1].y); };
    const zoomAuf=z=>{ nutzer.zoom=Math.min(2.2,Math.max(0.4,z)); };
    el.addEventListener('pointerdown',e=>{
      ptr.set(e.pointerId,{x:e.clientX,y:e.clientY});
      try{ el.setPointerCapture(e.pointerId); }catch(_){}
      if(ptr.size===1){ weg=0; gezogen=false; } else { gezogen=true; pinch=abst(); }
    });
    el.addEventListener('pointermove',e=>{
      const p=ptr.get(e.pointerId); if(!p){ _mausFeld(e); return; }
      const dx=e.clientX-p.x, dy=e.clientY-p.y; p.x=e.clientX; p.y=e.clientY;
      if(ptr.size===1){
        weg+=Math.abs(dx)+Math.abs(dy); if(weg>7) gezogen=true;
        if(gezogen){ nutzer.yaw-=dx*0.0065; nutzer.pitch=Math.min(1.1,Math.max(-1.1,nutzer.pitch-dy*0.005)); }
      }else if(ptr.size===2){ const d=abst(); if(pinch>0&&d>0) zoomAuf(nutzer.zoom*pinch/d); pinch=d; }
    });
    const ende=e=>{
      if(!ptr.has(e.pointerId)) return;
      if(e.type==='pointerup'&&ptr.size===1&&!gezogen){ onPick(e); if(e.pointerType==='touch'){ _mausFeld({...e,pointerType:'maus',clientX:e.clientX,clientY:e.clientY}); clearTimeout(_tippT); _tippT=setTimeout(()=>{ mausFeld=null; },2500); } }
      ptr.delete(e.pointerId); if(ptr.size<2) pinch=0;
    };
    el.addEventListener('pointerup',ende); el.addEventListener('pointercancel',ende);
    el.addEventListener('pointerleave',()=>{ mausFeld=null; });
    el.addEventListener('wheel',e=>{ e.preventDefault(); zoomAuf(nutzer.zoom*Math.exp(e.deltaY*0.0012)); },{passive:false});
    el.addEventListener('dblclick',kameraZurueck);
    // ⟲-Knopf oben rechts im Brett, nur sichtbar, wenn die Ansicht verstellt ist
    resetKnopf=document.createElement('button'); resetKnopf.type='button'; resetKnopf.className='gm-cam-reset';
    resetKnopf.textContent='⟲';
    const beschriften=()=>{ const t=(typeof tr==='function')?tr('gm.cam.reset'):'Ansicht zurücksetzen';
      resetKnopf.title=t; resetKnopf.setAttribute('aria-label',t); };
    beschriften(); window.addEventListener('brettspiele-language-change',beschriften);
    resetKnopf.addEventListener('click',kameraZurueck);
    el.parentNode.appendChild(resetKnopf);
    _besitzKnopfBauen(el);
  }

  function onPick(e){ if(!raycaster) return;
    const r=renderer.domElement.getBoundingClientRect();
    pointer.x=((e.clientX-r.left)/r.width)*2-1; pointer.y=-((e.clientY-r.top)/r.height)*2+1;
    raycaster.setFromCamera(pointer,camera);
    const hits=raycaster.intersectObjects(tileGroup.children,true);
    if(hits.length){ let o=hits[0].object; while(o&&o.userData.tile==null)o=o.parent;
      if(o&&o.userData.tile!=null && typeof showTileInfo==='function') showTileInfo(o.userData.tile); }
  }

  return { init, buildTiles, updatePawns, updateTiles, highlight,
           overview, follow, focusTile, focusPlayer, impulse, pop,
           moveOne, moveAlong, startFollow, stopFollow, tokenSound,
           rollDice, clearDice, kameraZurueck, strassenBlick, blickAufGrundstueck, wuerfelOben, besitzZeigen, besitzAnsicht,
           get ready(){return inited;}, get kamModus(){return camMode;} };
})();

window.dispatchEvent(new Event("gm3d-ready"));
