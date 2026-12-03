// Wurfwerk – Minispiel „Pasch-Schnapp“ (modus 'zusammen', geteilte Bibliothek assets/minispiele/).
// Alle spielen GLEICHZEITIG an einem Bildschirm: zwei Würfel rollen immer wieder neu. Zeigen beide
// dieselbe Zahl (Pasch), haut jeder auf seinen Buzzer – der Schnellste bekommt den Punkt. Wer ohne
// Pasch buzzert, verliert einen Punkt und ist kurz gesperrt. Bots buzzern live mit (Reaktion je Stufe).
// Jeder Mensch hat einen eigenen Knopf (Mehrfach-Touch) und eine eigene Taste (u.alle[i].taste).
(function(){
  if(!window.BFMinispiele) return;
  const PIPS={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
  const STIL=`
  .wwp{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;padding:60px 12px 14px;gap:12px;
    background:radial-gradient(ellipse at 50% 35%,#2c5a3a 0%,#173322 70%,#0e1f15 100%)}
  .wwp-tisch{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;min-height:0}
  .wwp-wuerfel{display:flex;gap:min(6vw,34px)}
  .wwp-w{--s:min(24vw,120px);position:relative;width:var(--s);height:var(--s);border-radius:18%;
    background:linear-gradient(145deg,#fffdf5,#e7dcc4);box-shadow:0 7px 0 #b9a77f,0 12px 22px rgba(0,0,0,.4)}
  .wwp-w i{position:absolute;width:18%;height:18%;border-radius:50%;background:#2a2420;transform:translate(-50%,-50%)}
  .wwp-w.roll{animation:wwpRoll .28s ease}
  .wwp.pasch .wwp-w{box-shadow:0 7px 0 #b9741f,0 0 0 4px #ffd36a,0 0 34px #ffd36a}
  .wwp-msg{min-height:1.5em;font:800 20px/1.2 system-ui,sans-serif;color:#ffe9a8;text-align:center;text-shadow:0 2px 6px rgba(0,0,0,.5)}
  .wwp-knoepfe{width:min(640px,100%);display:grid;gap:10px;grid-template-columns:repeat(var(--n),1fr)}
  .wwp-b{position:relative;border:0;border-radius:18px;padding:16px 8px;min-height:84px;color:#fff;cursor:pointer;touch-action:none;
    font:900 18px/1.15 system-ui,sans-serif;background:var(--c);box-shadow:0 6px 0 rgba(0,0,0,.35);transition:transform .08s,filter .2s}
  .wwp-b small{display:block;font-size:12px;font-weight:800;opacity:.85;margin-top:4px}
  .wwp-b b{position:absolute;top:6px;right:10px;font-size:20px}
  .wwp-b{text-shadow:0 1px 3px rgba(0,0,0,.55)}
  .wwp-bots{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
  .wwp-b.bot{cursor:default;min-height:0;padding:7px 34px 7px 12px;border-radius:999px;font-size:14px;box-shadow:0 3px 0 rgba(0,0,0,.35)}
  .wwp-b.bot b{top:50%;transform:translateY(-50%);font-size:15px}
  .wwp-b.bot.hit{transform:translateY(2px)}
  .wwp-b.hit{transform:translateY(5px);box-shadow:0 1px 0 rgba(0,0,0,.35)}
  .wwp-b.gesperrt{filter:grayscale(1) brightness(.6)}
  .wwp-b.sieg{animation:wwpSieg .5s ease}
  @keyframes wwpRoll{from{transform:rotate(-120deg) scale(.6)}to{transform:none}}
  @keyframes wwpSieg{30%{transform:scale(1.08);filter:brightness(1.5)}}
  @media (max-width:520px){ .wwp-knoepfe.viele{grid-template-columns:repeat(2,1fr)} }
  .wwp-knoepfe.einer .wwp-b{min-height:110px;font-size:22px}`;
  function stil(){ if(document.getElementById('wwp-stil')) return; const s=document.createElement('style'); s.id='wwp-stil'; s.textContent=STIL; document.head.appendChild(s); }
  const augen=w=>PIPS[w].map(k=>`<i style="left:${24+26*(k%3)}%;top:${24+26*Math.floor(k/3)}%"></i>`).join('');

  BFMinispiele.registrieren({
    id:'wurfwerk-pasch', spiel:'Wurfwerk', name:'Pasch-Schnapp', ico:'🎯', kurz:'Bei Pasch zuerst buzzern',
    beschreibung:'Alle gleichzeitig! Zwei Würfel rollen immer wieder. Zeigen beide dieselbe Zahl, hau auf deinen Buzzer – der Schnellste bekommt den Punkt. Wer ohne Pasch drückt, verliert einen Punkt und ist kurz gesperrt.',
    modus:'zusammen', wertung:'Päsche', einheit:'Pkt', bot:[2,9],
    steuerung:[['👆','eigener Buzzer'],['⌨️','eigene Taste']],
    spielen(u){
      stil();
      const DAUER=35, st=u.stufe;
      const pkt={}, sperre={}; u.alle.forEach(s=>{ pkt[s.id]=0; sperre[s.id]=0; });
      let rest=DAUER, a=1, b=2, pasch=false, offen=false, naechster=0.9, botPlan=[];
      u.buehne.innerHTML=`<div class="bfmini-hud"><span data-zeit>⏱ ${DAUER}s</span></div>
        <div class="wwp"><div class="wwp-tisch"><div class="wwp-wuerfel"><div class="wwp-w" data-a></div><div class="wwp-w" data-b></div></div>
        <div class="wwp-msg" data-msg>Warte auf einen Pasch …</div></div>
        ${u.bots.length?`<div class="wwp-bots">${u.bots.map(s=>`<div class="wwp-b bot" data-id="${u.esc(s.id)}" style="--c:${u.esc(s.farbe)}">🤖 ${u.esc(s.name)}<b data-p>0</b></div>`).join('')}</div>`:''}
        <div class="wwp-knoepfe${u.lokal.length>2?' viele':''}${u.lokal.length===1?' einer':''}" style="--n:${Math.max(1,Math.min(4,u.lokal.length))}">${u.lokal.map(s=>`
          <button class="wwp-b" data-id="${u.esc(s.id)}" style="--c:${u.esc(s.farbe)}">${u.esc(s.name)}
          <small>${s.taste?'⌨️ '+u.esc(s.taste.label)+' · ':''}antippen</small><b data-p>0</b></button>`).join('')}</div></div>`;
      const $=q=>u.buehne.querySelector(q), feld=$('.wwp'), msg=$('[data-msg]');
      const knopf=id=>u.buehne.querySelector(`.wwp-b[data-id="${CSS.escape(id)}"]`);
      const zeig=id=>{ const k=knopf(id); if(k) k.querySelector('[data-p]').textContent=pkt[id]; };
      function rollen(){
        a=1+Math.floor(Math.random()*6);
        b=Math.random()<0.3 ? a : 1+Math.floor(Math.random()*6);
        pasch=a===b; offen=pasch; feld.classList.toggle('pasch',pasch);
        ['[data-a]','[data-b]'].forEach((q,i)=>{ const w=$(q); w.innerHTML=augen(i?b:a); w.classList.remove('roll'); void w.offsetWidth; w.classList.add('roll'); });
        msg.textContent=pasch?'PASCH! 💥':'…'; u.ton.klick();
        naechster = pasch ? 1.4 : 0.75+Math.random()*0.5;
        // Bots planen ihre Reaktion: stärker = schneller; schwache greifen manchmal daneben
        botPlan = u.bots.map(s=>({ id:s.id, t: pasch ? 0.34+(1-st)*0.5+Math.random()*0.35
          : (Math.random()<0.05*(1-st) ? 0.25+Math.random()*0.4 : Infinity) }));
      }
      function buzz(id){
        if(u.vorbei || sperre[id]>0) return;
        const k=knopf(id); if(k){ k.classList.add('hit'); setTimeout(()=>k.classList.remove('hit'),110); }
        const s=u.alle.find(x=>x.id===id);
        if(offen){ offen=false; pkt[id]++; zeig(id); u.ton.muenze();
          msg.textContent=`${s.name} schnappt den Pasch! +1`; if(k){ k.classList.remove('sieg'); void k.offsetWidth; k.classList.add('sieg'); }
          naechster=Math.min(naechster,0.8); }
        else if(!pasch){ pkt[id]=Math.max(0,pkt[id]-1); zeig(id); sperre[id]=1.2; u.ton.schlecht();
          if(k) k.classList.add('gesperrt'); msg.textContent=`${s.name}: zu früh! −1`; }
        // Pasch schon vergeben → nichts passiert
      }
      u.buehne.querySelector('.wwp-knoepfe').addEventListener('pointerdown',e=>{
        const k=e.target.closest('.wwp-b'); if(!k || k.classList.contains('bot')) return; e.preventDefault(); buzz(k.dataset.id); });
      u.taste(e=>{ const s=u.lokal.find(x=>x.taste && x.taste.code===e.code); if(s){ e.preventDefault(); if(!e.repeat) buzz(s.id); } });
      if(u.lokal.length===1) u.pad({ act:()=>buzz(u.lokal[0].id) });
      rollen();
      u.schleife(dt=>{
        rest-=dt; $('[data-zeit]').textContent='⏱ '+Math.max(0,Math.ceil(rest))+'s';
        for(const id in sperre) if(sperre[id]>0){ sperre[id]-=dt; if(sperre[id]<=0){ const k=knopf(id); if(k) k.classList.remove('gesperrt'); } }
        botPlan.forEach(p=>{ p.t-=dt; if(p.t<=0){ p.t=Infinity; buzz(p.id); } });
        naechster-=dt; if(naechster<=0) rollen();
        if(rest<=0){ u.ton.sieg(); u.ende(pkt); }
      });
    }
  });
})();
