// __NAME__ – Minispiel aus __SPIEL__ (geteilte Minispiel-Bibliothek, Doku: assets/minispiele/LIESMICH.md).
// Angelegt mit: tools/minispiele.py neu __SLUG__ __ID__
// Läuft eigenständig (BFMinispiele.modus) und in Gruftgesindel (Arena + Brett), sobald es dort
// eingeschaltet ist („🧩 Minispiele verwalten“ oder tools/minispiele.py hinzu gruftgesindel __ID__).
(function(){
  if(!window.BFMinispiele) return;
  BFMinispiele.registrieren({
    id:'__ID__', spiel:'__SPIEL__', name:'__NAME__', ico:'⭐', kurz:'Kurzbeschreibung',
    modus:'nacheinander',       // reihum, eine Runde je Spieler (für gleichzeitig: tools/minispiele.py neu … --zusammen)
    beschreibung:'Was ist zu tun? Ein, zwei Sätze für den Intro-Bildschirm.',
    wertung:'Punkte', einheit:'Pkt',
    steuerung:['tap'],          // Steuer-Chips im Intro: tap, tapTime, move, fire, swipe, lanes, draw … oder eigene ['👆','Text']
    bot:[3,12],                 // Spanne der Bot-Ergebnisse (stärkere Bots landen weiter oben)
    spielen(u){
      // Beispiel: 20 Sekunden lang so oft wie möglich tippen.
      let rest=20, punkte=0;
      u.buehne.innerHTML=`<div class="bfmini-hud"><span data-zeit>⏱ 20s</span><span data-pkt>⭐ 0</span></div>
        <div class="bfmini-mitte"><button class="bfmini-gross" data-tipp>TIPP!</button><div class="bfmini-meldung" data-msg></div></div>`;
      const $=s=>u.buehne.querySelector(s);
      const tipp=()=>{ if(u.vorbei) return; punkte++; u.ton.muenze(); $('[data-pkt]').textContent='⭐ '+punkte; };
      $('[data-tipp]').addEventListener('pointerdown',e=>{ e.preventDefault(); tipp(); });
      u.taste(e=>{ if(e.code==='Space'){ e.preventDefault(); tipp(); } });
      u.pad({ act:tipp });
      u.schleife(dt=>{ rest-=dt; $('[data-zeit]').textContent='⏱ '+Math.max(0,Math.ceil(rest))+'s';
        if(rest<=0){ u.ton.sieg(); u.ende(punkte); } });
    }
  });
})();
