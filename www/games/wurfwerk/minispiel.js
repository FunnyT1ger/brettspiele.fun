// Wurfwerk – Minispiel „Würfel-Blitz“ (für die geteilte Minispiel-Bibliothek, assets/minispiele/).
// Fünf Würfel liegen auf dem Tisch, oben steht eine Zielsumme. Tippe Würfel an, bis ihre Summe
// GENAU die Zielsumme ergibt – dann gibt's Punkte und frische Würfel. Drüber = Wurf verpatzt.
// 30 Sekunden. Läuft eigenständig (BFMinispiele.modus) und in Gruftgesindel.
(function(){
  if(!window.BFMinispiele) return;
  const PIPS={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
  const STIL=`
  .wwb{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:64px 14px 24px;
    background:radial-gradient(ellipse at 50% 40%,#2c5a3a 0%,#173322 70%,#0e1f15 100%)}
  .wwb-ziel{text-align:center;font:900 min(18vw,96px)/1 system-ui,sans-serif;color:#ffd36a;text-shadow:0 4px 0 rgba(0,0,0,.35)}
  .wwb-ziel small{display:block;font-size:14px;letter-spacing:.12em;color:#cfe8d4;text-transform:uppercase;margin-bottom:6px}
  .wwb-summe{font-weight:800;font-size:18px;color:#cfe8d4;min-height:1.4em}
  .wwb-reihe{display:flex;flex-wrap:wrap;justify-content:center;gap:min(3vw,16px);max-width:560px}
  .wwb-w{--s:min(15vw,78px);position:relative;width:var(--s);height:var(--s);border-radius:18%;border:0;padding:0;cursor:pointer;touch-action:manipulation;
    background:linear-gradient(145deg,#fffdf5,#e7dcc4);box-shadow:0 6px 0 #b9a77f,0 10px 18px rgba(0,0,0,.35);transition:transform .12s,box-shadow .12s}
  .wwb-w i{position:absolute;width:18%;height:18%;border-radius:50%;background:#2a2420;transform:translate(-50%,-50%);pointer-events:none}
  .wwb-w.an{transform:translateY(5px);background:linear-gradient(145deg,#ffe08a,#f59e0b);box-shadow:0 1px 0 #b9741f,0 0 0 3px #fff6}
  .wwb-w.neu{animation:wwbRoll .35s ease}
  .wwb.patzer .wwb-reihe{animation:wwbWackel .35s}
  @keyframes wwbRoll{from{transform:rotate(-200deg) scale(.4);opacity:0}to{transform:none;opacity:1}}
  @keyframes wwbWackel{0%,100%{transform:none}25%{transform:translateX(-10px)}75%{transform:translateX(10px)}}`;
  function stil(){ if(document.getElementById('wwb-stil')) return; const s=document.createElement('style'); s.id='wwb-stil'; s.textContent=STIL; document.head.appendChild(s); }

  BFMinispiele.registrieren({
    id:'wurfwerk-blitz', spiel:'Wurfwerk', name:'Würfel-Blitz', ico:'🎲', kurz:'Zielsumme genau treffen',
    beschreibung:'Tippe Würfel an, bis ihre Summe genau die Zielsumme ergibt – dann gibt es Punkte und neue Würfel. Wer drüber kommt, verpatzt den Wurf. 30 Sekunden, je schneller, desto mehr Punkte!',
    wertung:'Punkte', einheit:'Pkt', steuerung:[['👆','Würfel antippen'],['1–5','Tasten'],['R','neu würfeln']], bot:[4,16],
    spielen(u){
      stil();
      const DAUER=30; let rest=DAUER, punkte=0, serie=0, wuerfel=[], ziel=0, wahl=new Set(), seit=0;
      u.buehne.innerHTML=`<div class="bfmini-hud"><span data-zeit>⏱ ${DAUER}s</span><span data-pkt>🎲 0</span></div>
        <div class="wwb"><div class="wwb-ziel"><small>Zielsumme</small><span data-ziel></span></div>
        <div class="wwb-reihe" data-reihe></div><div class="wwb-summe" data-summe></div>
        <button class="bfmini-gross" data-neu style="font-size:16px;min-width:0;padding:12px 18px">🔄 Neu würfeln (−2 s)</button></div>`;
      const $=s=>u.buehne.querySelector(s), feld=$('.wwb');
      function wurf(){
        wuerfel=Array.from({length:5},()=>1+Math.floor(Math.random()*6));
        // Ziel = Summe einer zufälligen Auswahl von 2–4 Würfeln → immer lösbar
        const idx=[0,1,2,3,4].sort(()=>Math.random()-0.5).slice(0,2+Math.floor(Math.random()*3));
        ziel=idx.reduce((a,i)=>a+wuerfel[i],0); wahl.clear(); seit=0; zeichnen(true);
      }
      function zeichnen(neu){
        $('[data-ziel]').textContent=ziel;
        $('[data-reihe]').innerHTML=wuerfel.map((w,i)=>`<button class="wwb-w${wahl.has(i)?' an':''}${neu?' neu':''}" data-i="${i}" aria-label="Würfel ${w}">${
          PIPS[w].map(k=>`<i style="left:${24+26*(k%3)}%;top:${24+26*Math.floor(k/3)}%"></i>`).join('')}</button>`).join('');
        const s=[...wahl].reduce((a,i)=>a+wuerfel[i],0);
        $('[data-summe]').textContent=wahl.size?`Summe: ${s}`:'Tippe Würfel an';
        $('[data-pkt]').textContent='🎲 '+punkte;
      }
      function tippen(i){
        if(u.vorbei) return;
        wahl.has(i)?wahl.delete(i):wahl.add(i); u.ton.klick();
        const s=[...wahl].reduce((a,j)=>a+wuerfel[j],0);
        if(s===ziel){ serie++; const plus=1+(seit<3?1:0)+(serie>=3?1:0); punkte+=plus; u.ton.muenze(); wurf(); return; }
        if(s>ziel){ serie=0; u.ton.schlecht(); feld.classList.remove('patzer'); void feld.offsetWidth; feld.classList.add('patzer'); wahl.clear(); }
        zeichnen(false);
      }
      $('[data-reihe]').addEventListener('pointerdown',e=>{ const b=e.target.closest('[data-i]'); if(b){ e.preventDefault(); tippen(+b.dataset.i); } });
      $('[data-neu]').addEventListener('click',()=>{ if(u.vorbei) return; rest-=2; serie=0; u.ton.schlecht(); wurf(); });
      u.taste(e=>{ const n=parseInt(e.key,10); if(n>=1&&n<=5){ e.preventDefault(); tippen(n-1); } else if(e.key==='r'||e.key==='R'){ rest-=2; serie=0; wurf(); } });
      u.pad({ act:()=>{} });
      wurf();
      u.schleife(dt=>{ rest-=dt; seit+=dt;
        $('[data-zeit]').textContent='⏱ '+Math.max(0,Math.ceil(rest))+'s';
        if(rest<=0){ u.ton.sieg(); u.ende(punkte); } });
    }
  });
})();
