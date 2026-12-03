// __NAME__ – Minispiel aus __SPIEL__, alle spielen GLEICHZEITIG (modus 'zusammen').
// Doku: assets/minispiele/LIESMICH.md · Angelegt mit: tools/minispiele.py neu __SLUG__ __ID__ --zusammen
// Eine Runde für alle: Menschen am selben Gerät haben je einen Knopf + eine Taste (u.alle[i].taste),
// Bots (u.bots) spielt das Minispiel selbst live mit (Stärke u.stufe 0…1). Ende: u.ende({<id>:punkte,…}).
(function(){
  if(!window.BFMinispiele) return;
  BFMinispiele.registrieren({
    id:'__ID__', spiel:'__SPIEL__', name:'__NAME__', ico:'⭐', kurz:'Kurzbeschreibung',
    modus:'zusammen',
    beschreibung:'Was ist zu tun? Ein, zwei Sätze für den Intro-Bildschirm.',
    wertung:'Punkte', einheit:'Pkt',
    steuerung:[['👆','eigener Knopf'],['⌨️','eigene Taste']],
    bot:[3,12],                 // nur Ersatz, falls ein Gastgeber Bots ohne Live-Runde werten muss
    spielen(u){
      // Beispiel: 15 Sekunden Tipp-Rennen – wer am öftesten auf seinen Knopf haut.
      let rest=15; const pkt={}; u.alle.forEach(s=>pkt[s.id]=0);
      u.buehne.innerHTML=`<div class="bfmini-hud"><span data-zeit>⏱ 15s</span></div>
        <div class="bfmini-mitte" style="display:grid;grid-template-columns:repeat(${Math.min(2,u.alle.length)},1fr);align-content:center">
        ${u.alle.map(s=>`<button class="bfmini-gross" data-id="${u.esc(s.id)}" style="background:${u.esc(s.farbe)};min-width:0">
          ${u.esc(s.name)}${s.cpu?' 🤖':''}<br><small>${s.taste?'⌨️ '+u.esc(s.taste.label):''}</small><br><span data-p>0</span></button>`).join('')}</div>`;
      const tipp=id=>{ if(u.vorbei) return; pkt[id]++;
        u.buehne.querySelector(`[data-id="${CSS.escape(id)}"] [data-p]`).textContent=pkt[id]; };
      u.buehne.addEventListener('pointerdown',e=>{ const k=e.target.closest('[data-id]'); if(!k) return;
        const s=u.alle.find(x=>x.id===k.dataset.id); if(s && !s.cpu){ e.preventDefault(); tipp(s.id); u.ton.klick(); } });
      u.taste(e=>{ const s=u.lokal.find(x=>x.taste && x.taste.code===e.code); if(s && !e.repeat){ e.preventDefault(); tipp(s.id); } });
      const botTakt={}; u.bots.forEach(s=>botTakt[s.id]=0);
      u.schleife(dt=>{ rest-=dt; u.buehne.querySelector('[data-zeit]').textContent='⏱ '+Math.max(0,Math.ceil(rest))+'s';
        u.bots.forEach(s=>{ botTakt[s.id]-=dt; if(botTakt[s.id]<=0){ tipp(s.id); botTakt[s.id]=0.28-0.16*u.stufe+Math.random()*0.12; } });
        if(rest<=0){ u.ton.sieg(); u.ende(pkt); } });
    }
  });
})();
