/* BFMinispiele — geteilte Minispiel-Bibliothek von brettspiele.fun.
 *
 * Ein Spiel bietet ein kurzes, gewertetes Minispiel an (z. B. games/wurfwerk/minispiel.js):
 *
 *   BFMinispiele.registrieren({
 *     id:'wurfwerk-blitz',            // eindeutig, [a-z0-9-], Präfix = Spiel-Slug
 *     name:'Würfel-Blitz', ico:'🎲', kurz:'Zielsumme würfeln',
 *     beschreibung:'…', wertung:'Punkte', steuerung:['tap'],   // oder eigene Chips: [['👆','antippen']]
 *     modus:'nacheinander',           // oder 'zusammen' (alle gleichzeitig, siehe unten)
 *     bot:[4,14],                     // Spanne für Bot-Ergebnisse (oder Funktion stufe→{score,scoreText})
 *     text:s=>s+' Pkt',               // Ergebnis als Text (optional)
 *     spielen(u){ … u.ende(punkte); } // u = Umgebung, siehe unten
 *   });
 *
 * Gespielt wird es dann
 *   - eigenständig: BFMinispiele.modus({ziel}) (Auswahl → Hotseat → Wertung) oder
 *     BFMinispiele.starten(id,{ziel,spieler}) (eine Runde, Promise → {score,scoreText}),
 *   - oder in Gruftgesindel (Arena + Brett), dort über „🧩 Minispiele verwalten“ an-/abschaltbar.
 *
 * Umgebung u (bekommt spielen):
 *   u.buehne      leeres Element, füllt die Spielfläche (Gastgeber positioniert sie: fixed/absolute)
 *   u.spieler     {id,name,farbe}       u.stufe  0…1 (Bot-Stärke / Schwierigkeit)
 *   u.ton.{klick,gut,schlecht,muenze,sieg,los}()   u.reduce  (prefers-reduced-motion)
 *   u.leinwand()  → {cv,ctx,W,H} 2D-Canvas über die ganze Bühne (dpr-scharf)
 *   u.schleife(fn(dt,t))  rAF-Schleife, dt in s (auf 0,05 geklemmt), endet automatisch
 *   u.nach(ms,fn) Timeout, wird beim Ende aufgeräumt
 *   u.taste(fn(e)) keydown-Listener, wird beim Ende entfernt
 *   u.pad({act,move})  Gamepad-Handler (sofern der Gastgeber Gamepads weiterreicht)
 *   u.esc(s)      HTML-escapen         u.THREE  window.THREE oder null
 *   u.ende(score, scoreText?)  beendet das Minispiel (räumt alles auf)
 * spielen darf auch ein Promise auf {score,scoreText} zurückgeben statt u.ende zu rufen.
 *
 * modus 'nacheinander' (Standard): eine Runde = EIN Spieler; Menschen spielen reihum, Bots bekommen botErgebnis.
 * modus 'zusammen': EINE Runde für alle — Menschen am selben Gerät gleichzeitig, Bots spielen live mit
 *   (das Minispiel steuert sie selbst, Stärke u.stufe). Dazu:
 *   u.alle   [{id,name,farbe,cpu,taste:{code,label}|null}]   (taste nur für Menschen an diesem Gerät)
 *   u.lokal  nur die Menschen, u.bots nur die Bots
 *   u.ende({ <id>: score | {score,scoreText}, … })   — fehlende ids zählen 0
 *   Online spielt jedes Gerät seine eigenen Menschen (+ beim Host die Bots) in einer eigenen Runde.
 *
 * Doku + Katalog-Werkzeug: assets/minispiele/LIESMICH.md, tools/minispiele.py
 */
(function(){
  'use strict';
  if (window.BFMinispiele) return;

  const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
  const reg = {};                 // id → Definition
  const laedt = {};               // id → Promise (Skript lädt)
  let katalog = null, katalogP = null;

  // Wurzel der Seite aus dem eigenen <script src> (…/assets/minispiele/minispiele.js)
  const WURZEL = (function(){
    try{ const s=document.currentScript && document.currentScript.src;
      if(s) return s.replace(/assets\/minispiele\/minispiele\.js.*$/, ''); }catch(_){}
    return '/';
  })();
  const VERSION = (function(){ try{ const s=document.currentScript.src; const m=s.match(/[?&]v=([^&]+)/); return m?m[1]:''; }catch(_){ return ''; } })();

  const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function registrieren(def){
    if(!def || !ID_RE.test(def.id||'')) throw new Error('BFMinispiele: ungültige id '+(def&&def.id));
    if(typeof def.spielen!=='function') throw new Error('BFMinispiele: '+def.id+' braucht spielen(u)');
    const k = katalog && katalog.find(e=>e.id===def.id) || {};
    reg[def.id] = Object.assign({ name:def.id, ico:'🎲', kurz:'', beschreibung:'', wertung:'Punkte',
      steuerung:['tap'], niedrigerBesser:false, bot:[3,12], modus:'nacheinander', spiel:k.spiel||'' }, k, def);
    return reg[def.id];
  }
  function holen(id){ return reg[id] || null; }
  const zusammen = def => !!def && def.modus==='zusammen';
  // Tasten für mehrere Menschen an EINEM Gerät (layoutunabhängig über e.code). Allein: Leertaste.
  const SPIELERTASTEN=[{code:'KeyA',label:'A'},{code:'KeyL',label:'L'},{code:'Space',label:'Leertaste'},{code:'Enter',label:'Enter'}];
  function tastenFuer(alle){ const menschen=(alle||[]).filter(s=>!s.cpu);
    return (alle||[]).map(s=>{ if(s.cpu) return null; const i=menschen.indexOf(s);
      return menschen.length===1 ? {code:'Space',label:'Leertaste'} : (SPIELERTASTEN[i]||null); }); }
  function alle(){ return Object.keys(reg).map(k=>reg[k]); }

  function ladeKatalog(){
    if(katalog) return Promise.resolve(katalog);
    if(!katalogP) katalogP = fetch(WURZEL+'assets/minispiele/katalog.json'+(VERSION?'?v='+VERSION:''), {cache:'no-cache'})
      .then(r=>r.ok?r.json():{minispiele:[]}).catch(()=>({minispiele:[]}))
      .then(j=>{ katalog = Array.isArray(j.minispiele) ? j.minispiele.filter(e=>e && ID_RE.test(e.id||'') &&
          (e.art==='kurzmodus' ? typeof e.seite==='string' : typeof e.skript==='string')) : [];
        return katalog; });
    return katalogP;
  }
  function skriptLaden(src){ return new Promise((ok,fehler)=>{ const s=document.createElement('script');
    s.src=src; s.async=true; s.onload=ok; s.onerror=()=>fehler(new Error('Laden fehlgeschlagen: '+src)); document.head.appendChild(s); }); }

  // Lädt die Skripte der gewünschten Minispiele (ids) aus dem Katalog nach. Bereits registrierte
  // werden übersprungen. Ergebnis: Liste der Definitionen, die danach verfügbar sind.
  function laden(ids){
    return ladeKatalog().then(kat=>Promise.all((ids||[]).map(id=>{
      if(reg[id]) return reg[id];
      const e = kat.find(x=>x.id===id); if(!e) return null;
      if(e.art==='kurzmodus') return registrieren(kurzDef(e));
      if(!laedt[id]) laedt[id] = skriptLaden(WURZEL+e.skript.replace(/^\/+/,'')+(e.v?'?v='+encodeURIComponent(e.v):''))
        .catch(err=>{ delete laedt[id]; throw err; });
      return laedt[id].then(()=>reg[id]||null, ()=>null);
    }))).then(l=>l.filter(Boolean));
  }

  // ---------- Kurzmodus: das verkürzte Hauptspiel als Minispiel ----------
  // Katalog-Eintrag art:'kurzmodus' (aus game.json "kurzmodus") → Definition, die das echte Spiel
  // (seite?kurz=1&einbettung=1) als iframe auf die Bühne legt. Alle Spieler des Geräts spielen
  // EINE Partie zusammen (modus 'zusammen'), die Bots steuert das Spiel selbst. Gegenstück auf der
  // Spielseite: assets/minispiele/kurzmodus.js (BFKurzmodus).
  function kurzDef(e){
    const bot = Array.isArray(e.bot) && e.bot.length===2 ? e.bot : [20,80];
    return { id:e.id, name:e.name||e.id, ico:e.ico||'⚡', kurz:e.kurz||'', beschreibung:e.beschreibung||e.kurz||'',
      wertung:e.wertung||'Punkte', einheit:e.einheit||'Pkt', modus:'zusammen', kurzmodus:true, bot,
      niedrigerBesser:!!e.niedrigerBesser, steuerung:[['🎮','wie im Spiel']],
      spielen(u){
        const url = WURZEL + e.seite.replace(/^\/+/,'') + (e.seite.indexOf('?')<0?'?':'&') + 'kurz=1&einbettung=1' + (e.v?'&v='+encodeURIComponent(e.v):'');
        const f = document.createElement('iframe'); f.className='bfmini-kurz'; f.src=url; f.title=e.name||e.id;
        f.setAttribute('allow','autoplay; fullscreen; gamepad');
        u.buehne.appendChild(f);
        const spieler = u.alle.map(s=>({id:s.id, name:s.name, farbe:s.farbe, cpu:!!s.cpu}));
        const ziel = location.origin;
        const h = ev => { if(ev.source!==f.contentWindow || ev.origin!==ziel) return; const m=ev.data; if(!m || !m.bfKurz) return;
          if(m.typ==='bereit') f.contentWindow.postMessage({bfKurz:true, typ:'start', spieler, stufe:u.stufe}, ziel);
          if(m.typ==='ende') u.ende(m.ergebnis && typeof m.ergebnis==='object' ? m.ergebnis : {}); };
        window.addEventListener('message', h);
        // Aufgeben: alle bekommen 0 (der Gastgeber zeigt danach seine Wertung)
        const raus = document.createElement('button'); raus.type='button'; raus.className='bfmini-kurz-raus'; raus.textContent='✕';
        raus.title='Kurzspiel abbrechen'; raus.onclick=()=>{ if(confirm('Kurzspiel abbrechen? Alle bekommen 0 Punkte.')) u.ende({}); };
        u.buehne.appendChild(raus);
        // beim Ende: Listener weg, iframe entladen
        const altEnde = u.ende;
        u.ende = function(x){ window.removeEventListener('message', h); try{ f.src='about:blank'; }catch(_){} return altEnde.call(u, x); };
      } };
  }

  // Bot-Ergebnis ohne zu spielen (stufe 0…1).
  function botErgebnis(def, stufe){
    if(typeof def.bot==='function') return def.bot(stufe==null?0.5:stufe);
    const a=+def.bot[0]||0, b=+def.bot[1]||a; const st=stufe==null?0.5:stufe;
    const lo=a+(b-a)*0.15*st, hi=a+(b-a)*(0.45+0.55*st);
    let score=lo+Math.random()*(hi-lo); if(Number.isInteger(a)&&Number.isInteger(b)) score=Math.round(score);
    if(def.niedrigerBesser) score=a+b-score;
    return { score, scoreText: def.text ? def.text(score) : fmt(score)+(def.einheit?' '+def.einheit:'') };
  }
  const fmt = n => Number.isInteger(n) ? String(n) : n.toFixed(1);

  const NOOP_TON = { klick(){}, gut(){}, schlecht(){}, muenze(){}, sieg(){}, los(){} };
  function webTon(){ // kleiner eingebauter Synth, falls der Gastgeber keine Töne mitbringt
    let ac=null; const ctx=()=>{ try{ ac=ac||new (window.AudioContext||window.webkitAudioContext)(); if(ac.state==='suspended') ac.resume(); }catch(_){} return ac; };
    const ton=(f,d,typ,vol,f2)=>{ const a=ctx(); if(!a) return; const o=a.createOscillator(), g=a.createGain(), t=a.currentTime;
      o.type=typ||'sine'; o.frequency.setValueAtTime(f,t); if(f2) o.frequency.exponentialRampToValueAtTime(f2,t+d);
      g.gain.setValueAtTime(vol||0.12,t); g.gain.exponentialRampToValueAtTime(0.0001,t+d); o.connect(g).connect(a.destination); o.start(t); o.stop(t+d+0.02); };
    return { klick(){ try{ window.BFKlick&&BFKlick.play(); }catch(_){} }, gut(){ ton(660,0.12,'triangle',0.12,990); },
      schlecht(){ ton(220,0.22,'sawtooth',0.08,110); }, muenze(){ ton(990,0.08,'square',0.06,1480); },
      sieg(){ [523,659,784,1046].forEach((f,i)=>setTimeout(()=>ton(f,0.18,'triangle',0.1),i*110)); }, los(){ ton(440,0.15,'square',0.07,880); } };
  }

  // Baut die Umgebung u für EINE Runde. opts: {buehne, spieler, stufe, ton, pad(handler|null), reduce}
  function umgebung(def, opts, fertig){
    const b = opts.buehne; const aufraeumen=[]; let vorbei=false;
    b.innerHTML=''; b.classList.add('bfmini-buehne');
    const sp = opts.spieler || (opts.alle && opts.alle.find(s=>!s.cpu)) || {id:'p1',name:'Spieler',farbe:'#ff2d4a'};
    const roh = opts.alle && opts.alle.length ? opts.alle : [sp];
    const tasten = tastenFuer(roh);
    const alleSp = roh.map((s,i)=>Object.assign({id:'p'+(i+1), farbe:'#888', name:'Spieler '+(i+1)}, s, {cpu:!!s.cpu, taste:tasten[i]}));
    const text = n => def.text ? def.text(n) : fmt(n)+(def.einheit?' '+def.einheit:'');
    const u = {
      def, buehne:b, spieler:sp, alle:alleSp, lokal:alleSp.filter(s=>!s.cpu), bots:alleSp.filter(s=>s.cpu), text,
      stufe: opts.stufe==null?0.5:opts.stufe, ton: Object.assign({}, NOOP_TON, opts.ton||{}),
      reduce: opts.reduce!=null ? !!opts.reduce : !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches),
      THREE: window.THREE||null, esc,
      get vorbei(){ return vorbei; },
      leinwand(){ const cv=document.createElement('canvas'); cv.className='bfmini-cv'; b.appendChild(cv);
        const dpr=Math.min(2,window.devicePixelRatio||1); const W=Math.max(1,b.clientWidth||innerWidth), H=Math.max(1,b.clientHeight||innerHeight);
        cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); const ctx=cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0);
        return {cv,ctx,W,H}; },
      schleife(fn){ let raf=0, last=0, t=0; const f=now=>{ if(vorbei) return; if(!last) last=now;
          let dt=(now-last)/1000; last=now; if(dt<0) dt=0; if(dt>0.05) dt=0.05; t+=dt;
          try{ fn(dt,t); }catch(e){ console.error(e); u.ende(0,'Fehler'); return; } if(!vorbei) raf=requestAnimationFrame(f); };
        raf=requestAnimationFrame(f); aufraeumen.push(()=>cancelAnimationFrame(raf)); },
      nach(ms,fn){ const h=setTimeout(()=>{ if(!vorbei) fn(); },ms); aufraeumen.push(()=>clearTimeout(h)); return h; },
      taste(fn){ const h=e=>{ if(!vorbei) fn(e); }; window.addEventListener('keydown',h); aufraeumen.push(()=>window.removeEventListener('keydown',h)); },
      pad(h){ if(opts.pad){ opts.pad(h); aufraeumen.push(()=>opts.pad(null)); } },
      ende(score, scoreText){ if(vorbei) return; vorbei=true;
        aufraeumen.splice(0).forEach(f=>{ try{ f(); }catch(_){} });
        if(zusammen(def)){ const m=(score && typeof score==='object') ? score : {}, out={};
          alleSp.forEach(s=>{ const v=m[s.id]; const sc=v && typeof v==='object' ? +v.score||0 : +v||0;
            out[s.id]={ score:sc, scoreText: v && typeof v==='object' && v.scoreText!=null ? String(v.scoreText) : text(sc) }; });
          fertig(out); return; }
        score = +score||0;
        fertig({ score, scoreText: scoreText!=null ? String(scoreText) : text(score) }); }
    };
    return u;
  }

  // Eine Runde spielen (ohne eigenes Drumherum). → Promise {score,scoreText}
  // (modus 'zusammen': opts.alle angeben → Promise {<id>:{score,scoreText}})
  function spielen(id, opts){
    const def = typeof id==='string' ? reg[id] : id;
    if(!def) return Promise.reject(new Error('Minispiel „'+id+'“ nicht geladen'));
    return new Promise((ok)=>{
      const u = umgebung(def, opts, ok);
      let r; try{ r = def.spielen(u); }catch(e){ console.error(e); u.ende(0,'Fehler'); return; }
      if(r && typeof r.then==='function') r.then(x=>zusammen(def) ? u.ende(x) : u.ende(x&&x.score, x&&x.scoreText), e=>{ console.error(e); u.ende(0,'Fehler'); });
    });
  }

  // ---------- Eigenständige Oberfläche (für Spiele, die einen Minispiel-Modus wollen) ----------
  function ui(ziel){ ziel.classList.add('bfmini'); return ziel; }
  function warteKnopf(el){ return new Promise(ok=>{ const k=el.querySelector('[data-weiter]'); let t0=performance.now();
    const go=()=>{ if(performance.now()-t0<400) return; ok(); }; k.addEventListener('click',go); }); }
  function countdown(el, ton){ return new Promise(ok=>{ const seq=['3','2','1','LOS!']; let i=0;
    const step=()=>{ if(i>=seq.length) return ok(); el.innerHTML=`<div class="bfmini-cd${i===3?' los':''}">${seq[i]}</div>`;
      try{ (i===3?ton.los:ton.klick)(); }catch(_){} i++; setTimeout(step, i===4?550:620); }; step(); }); }

  // starten(id,{ziel, spieler, stufe, ton}) — Intro → 3·2·1 → spielen → Promise-Ergebnis.
  // modus 'zusammen': {ziel, alle:[…]} statt spieler → Promise {<id>:{score,scoreText}}.
  async function starten(id, opts){
    const def = reg[id] || (await laden([id]))[0]; if(!def) throw new Error('Minispiel „'+id+'“ unbekannt');
    const el = ui(opts.ziel); const ton = Object.assign({}, webTon(), opts.ton||{});
    el.innerHTML = introHTML(def, opts.spieler, opts.alle); await warteKnopf(el);
    await countdown(el, ton);
    el.innerHTML = '<div class="bfmini-flaeche"></div>';
    const r = await spielen(def, Object.assign({}, opts, {buehne:el.firstChild, ton}));
    return r;
  }
  function introHTML(def, sp, alle){
    let wer='';
    if(zusammen(def) && alle){ const t=tastenFuer(alle);
      wer=`<div class="bfmini-dran">👥 Alle spielen gleichzeitig</div><div class="bfmini-tabelle">${alle.map((s,i)=>`<div><i style="background:${esc(s.farbe||'#888')}"></i>${esc(s.name)}${s.cpu?' 🤖':''}<span>${t[i]?'⌨️ '+esc(t[i].label):''}</span></div>`).join('')}</div>`; }
    else if(sp) wer=`<div class="bfmini-dran"><i style="background:${esc(sp.farbe||'#888')}"></i>${esc(sp.name)} ist dran</div>`;
    return `<div class="bfmini-karte"><div class="bfmini-ico">${esc(def.ico)}</div><h2>${esc(def.name)}</h2>
      ${wer}
      <p>${esc(def.beschreibung||def.kurz)}</p>${def.spiel?`<div class="bfmini-quelle">aus <b>${esc(def.spiel)}</b></div>`:''}
      <button class="bfmini-knopf" data-weiter>Bereit! 🎮</button></div>`;
  }

  // modus({ziel, ids?, spieler?:[{name,farbe,cpu}], stufe?, titel?, beiEnde?}) — kompletter Minispiel-Modus:
  // Auswahl-Kacheln → reihum spielen (Bots bekommen ein Ergebnis) → Rangliste → zurück zur Auswahl.
  async function modus(opts){
    const el = ui(opts.ziel); const ton = Object.assign({}, webTon(), opts.ton||{});
    if(opts.ids) await laden(opts.ids);
    const liste = () => (opts.ids ? opts.ids.map(holen).filter(Boolean) : alle());
    const spieler = (opts.spieler && opts.spieler.length ? opts.spieler : [{name:'Du',farbe:'#ff2d4a'},{name:'Bot',farbe:'#4ad6ff',cpu:true}])
      .map((s,i)=>Object.assign({id:'p'+(i+1), punkte:0}, s));
    for(;;){
      el.innerHTML = `<div class="bfmini-karte breit"><h2>${esc(opts.titel||'🎮 Minispiele')}</h2>
        <div class="bfmini-wahl">${liste().map(d=>`<button class="bfmini-kachel" data-id="${esc(d.id)}"><span class="bfmini-ico">${esc(d.ico)}</span>
          <b>${esc(d.name)}</b><small>${esc(d.kurz)}${zusammen(d)?' · 👥 zusammen':''}</small></button>`).join('')||'<p>Keine Minispiele geladen.</p>'}</div>
        <div class="bfmini-tabelle">${spieler.slice().sort((a,b)=>b.punkte-a.punkte).map(s=>`<div><i style="background:${esc(s.farbe)}"></i>${esc(s.name)}${s.cpu?' 🤖':''}<span>${s.punkte}</span></div>`).join('')}</div>
        ${opts.beiEnde?'<button class="bfmini-knopf leise" data-ende>Fertig</button>':''}</div>`;
      const wahl = await new Promise(ok=>{ el.querySelectorAll('[data-id]').forEach(k=>k.onclick=()=>ok(k.dataset.id));
        const e=el.querySelector('[data-ende]'); if(e) e.onclick=()=>ok(null); });
      if(!wahl){ opts.beiEnde(spieler); return spieler; }
      const def = holen(wahl), erg=[];
      if(zusammen(def)){
        const m = await starten(def.id, {ziel:el, alle:spieler.map(s=>({id:s.id,name:s.name,farbe:s.farbe,cpu:!!s.cpu})), stufe:opts.stufe, ton:opts.ton});
        spieler.forEach(s=>erg.push(Object.assign({s}, m[s.id])));
      } else for(const s of spieler){
        if(s.cpu){ erg.push(Object.assign({s}, botErgebnis(def, opts.stufe))); continue; }
        const r = await starten(def.id, {ziel:el, spieler:{id:s.id,name:s.name,farbe:s.farbe}, stufe:opts.stufe, ton:opts.ton});
        erg.push(Object.assign({s}, r));
      }
      erg.sort((a,b)=>def.niedrigerBesser ? a.score-b.score : b.score-a.score);
      const pkt=[3,2,1]; erg.forEach((r,i)=>{ r.plus=pkt[i]||0; r.s.punkte+=r.plus; });
      try{ ton.sieg(); }catch(_){}
      el.innerHTML = `<div class="bfmini-karte"><div class="bfmini-ico">${esc(def.ico)}</div><h2>${esc(def.name)} – Wertung</h2>
        <div class="bfmini-tabelle">${erg.map((r,i)=>`<div><b>${i+1}.</b><i style="background:${esc(r.s.farbe)}"></i>${esc(r.s.name)}
          <small>${esc(def.wertung)}: ${esc(r.scoreText)}</small><span>+${r.plus}</span></div>`).join('')}</div>
        <button class="bfmini-knopf" data-weiter>Weiter</button></div>`;
      await warteKnopf(el);
    }
  }

  window.BFMinispiele = { registrieren, holen, alle, laden, ladeKatalog, katalog:()=>katalog||[],
    botErgebnis, spielen, starten, modus, umgebung, webTon, tastenFuer, zusammen, WURZEL };
})();
