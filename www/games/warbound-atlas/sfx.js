/* Lightweight Web-Audio cues for events that aren't dice/card sounds
   (conquering, losing, winning the game). Gentle synth tones; honours the
   shared BrettSounds mute state so a single mute silences everything. */
(function(){
  'use strict';

  var ctx = null;
  var masterGain = null;
  var VOL_KEY = 'brettspiele.volumes';

  function loadSfxVol(){
    try{ var v = JSON.parse(localStorage.getItem(VOL_KEY)||'{}'); return typeof v.sfx==='number' ? v.sfx : 100; }
    catch(_){ return 100; }
  }
  function loadClickVol(){
    try{ var v = JSON.parse(localStorage.getItem(VOL_KEY)||'{}'); return typeof v.click==='number' ? v.click : 75; }
    catch(_){ return 75; }
  }
  var sfxVolPct   = loadSfxVol();
  var clickVolPct = loadClickVol();

  function ac(){
    if (window.BrettSounds && typeof window.BrettSounds.isMuted === 'function' && window.BrettSounds.isMuted()) return null;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch(e){ return null; }
  }

  function getDestination(c){
    if (!masterGain || masterGain.context !== c){
      masterGain = c.createGain();
      masterGain.gain.value = sfxVolPct / 100;
      masterGain.connect(c.destination);
    }
    return masterGain;
  }

  function tone(freq, t0, dur, gain, type){
    var c = ac(); if (!c) return;
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, c.currentTime + t0);
    g.gain.setValueAtTime(0.0001, c.currentTime + t0);
    g.gain.exponentialRampToValueAtTime(gain, c.currentTime + t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
    o.connect(g); g.connect(getDestination(c));
    o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.02);
  }
  function chord(freqs, t0, dur, gain, type){ freqs.forEach(function(f){ tone(f, t0, dur, gain, type); }); }

  // Der Klick-Ton liegt jetzt geteilt in assets/sounds/klick.js (game-chrome.js
  // lädt ihn); er klingt dort bei jedem Klick (<body data-bf-klick="alle">).
  function click(variant){ if(window.BFKlick) window.BFKlick.play(variant); }

  /* Angriff: Klingen-Schlag — zwei kurz aufeinander folgende metallische
     Schläge (unharmonische Teiltöne, schnell abklingend) mit hartem Anschlag,
     kurzem Schleifgeräusch und dumpfem Aufprall darunter. Grundton je Aufruf
     leicht zufällig, damit Schlagfolgen nicht maschinell klingen. */
  function attack(){
    var c = ac(); if(!c) return;
    function schedule(){
      var t = c.currentTime;
      var dest = getDestination(c);
      function noise(len){
        var n = Math.ceil(c.sampleRate * len);
        var buf = c.createBuffer(1, n, c.sampleRate);
        var d = buf.getChannelData(0);
        for(var i=0; i<n; i++) d[i] = Math.random()*2-1;
        var src = c.createBufferSource(); src.buffer = buf;
        return src;
      }
      function clang(t0, base, amp){
        // harter Anschlag
        var hit = noise(0.006);
        var hp = c.createBiquadFilter(); hp.type='highpass'; hp.frequency.value=3000;
        var hg = c.createGain();
        hg.gain.setValueAtTime(0.5*amp, t0);
        hg.gain.exponentialRampToValueAtTime(0.001, t0+0.006);
        hit.connect(hp); hp.connect(hg); hg.connect(dest);
        hit.start(t0); hit.stop(t0+0.008);
        // Klingen-Nachklang: unharmonische Teiltöne, hohe klingen kürzer
        [[1,0.16,0.34],[1.47,0.12,0.28],[2.09,0.09,0.22],[2.56,0.06,0.17],[3.41,0.04,0.12]].forEach(function(p){
          var o = c.createOscillator(); o.type='triangle';
          o.frequency.value = base * p[0] * (1 + (Math.random()-0.5)*0.01);
          var g = c.createGain();
          g.gain.setValueAtTime(p[1]*amp, t0);
          g.gain.exponentialRampToValueAtTime(0.0001, t0+p[2]);
          o.connect(g); g.connect(dest);
          o.start(t0); o.stop(t0+p[2]+0.01);
        });
      }
      var base = 1700 + Math.random()*400;
      clang(t, base, 1);
      clang(t+0.07, base*1.12, 0.6);
      // Schleifen der Klingen
      var scr = noise(0.12);
      var bp = c.createBiquadFilter(); bp.type='bandpass'; bp.Q.value=3;
      bp.frequency.setValueAtTime(2500, t);
      bp.frequency.exponentialRampToValueAtTime(5000, t+0.12);
      var sg = c.createGain();
      sg.gain.setValueAtTime(0.12, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t+0.12);
      scr.connect(bp); bp.connect(sg); sg.connect(dest);
      scr.start(t); scr.stop(t+0.13);
      // dumpfer Aufprall
      var th = c.createOscillator(); th.type='sine';
      th.frequency.setValueAtTime(110, t);
      th.frequency.exponentialRampToValueAtTime(55, t+0.18);
      var tg = c.createGain();
      tg.gain.setValueAtTime(0.5, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t+0.18);
      th.connect(tg); tg.connect(dest);
      th.start(t); th.stop(t+0.19);
    }
    if(c.state !== 'running'){ c.resume().then(schedule); } else { schedule(); }
  }

  function deploy(){
    var c = ac(); if(!c) return;
    function schedule(){
      var t = c.currentTime;
      var dest = getDestination(c);
      [0, 0.042, 0.080].forEach(function(dt, idx){
        var bLen = Math.ceil(c.sampleRate * 0.070);
        var bBuf = c.createBuffer(1, bLen, c.sampleRate);
        var bd = bBuf.getChannelData(0);
        for(var i=0;i<bLen;i++) bd[i] = Math.random()*2-1;
        var bSrc = c.createBufferSource(); bSrc.buffer = bBuf;
        var bbp = c.createBiquadFilter(); bbp.type='bandpass';
        bbp.frequency.value = 480 + idx*110 + Math.random()*80;
        bbp.Q.value = 1.7;
        var bg = c.createGain();
        bg.gain.setValueAtTime(0.82 - idx*0.12, t+dt);
        bg.gain.exponentialRampToValueAtTime(0.001, t+dt+0.070);
        bSrc.connect(bbp); bbp.connect(bg); bg.connect(dest);
        bSrc.start(t+dt); bSrc.stop(t+dt+0.075);
        var aLen = Math.ceil(c.sampleRate * 0.005);
        var aBuf = c.createBuffer(1, aLen, c.sampleRate);
        var ad = aBuf.getChannelData(0);
        for(var j=0;j<aLen;j++) ad[j] = Math.random()*2-1;
        var aSrc = c.createBufferSource(); aSrc.buffer = aBuf;
        var ahp = c.createBiquadFilter(); ahp.type='highpass'; ahp.frequency.value=3500;
        var ag = c.createGain();
        ag.gain.setValueAtTime(0.65 - idx*0.10, t+dt);
        ag.gain.exponentialRampToValueAtTime(0.001, t+dt+0.005);
        aSrc.connect(ahp); ahp.connect(ag); ag.connect(dest);
        aSrc.start(t+dt); aSrc.stop(t+dt+0.006);
      });
    }
    if(c.state !== 'running'){ c.resume().then(schedule); } else { schedule(); }
  }

  function diceRoll(durationMs){
    var c = ac(); if(!c) return;
    var dur = (durationMs || 1392) / 1000;
    function schedule(){
      var t = c.currentTime;
      var dest = getDestination(c);
      var rumLen = Math.ceil(c.sampleRate * dur);
      var rumBuf = c.createBuffer(1, rumLen, c.sampleRate);
      var rd = rumBuf.getChannelData(0);
      for(var ri=0; ri<rumLen; ri++) rd[ri] = Math.random()*2-1;
      var rum = c.createBufferSource(); rum.buffer = rumBuf;
      var rlp = c.createBiquadFilter(); rlp.type='lowpass'; rlp.frequency.value=260;
      var rg = c.createGain();
      rg.gain.setValueAtTime(0.30, t);
      rg.gain.linearRampToValueAtTime(0.001, t+dur);
      rum.connect(rlp); rlp.connect(rg); rg.connect(dest);
      rum.start(t); rum.stop(t+dur+0.01);
      var N = 26;
      for(var k=0; k<N; k++){
        var progress = k / (N - 1);
        var dt = Math.pow(progress, 1.85) * dur * 0.90 + (Math.random() - 0.5) * 0.030;
        dt = Math.max(0.003, Math.min(dt, dur - 0.05));
        var earlyness = 1 - progress;
        var tapLen = 0.012 + Math.random() * 0.024;
        var tapSamples = Math.ceil(c.sampleRate * tapLen);
        var tapBuf = c.createBuffer(1, tapSamples, c.sampleRate);
        var td2 = tapBuf.getChannelData(0);
        for(var j=0; j<tapSamples; j++) td2[j] = Math.random()*2-1;
        var tap = c.createBufferSource(); tap.buffer = tapBuf;
        var bpf = c.createBiquadFilter(); bpf.type='bandpass';
        bpf.frequency.value = 600 + earlyness*400 + Math.random()*700;
        bpf.Q.value = 1.6 + Math.random()*2.2;
        var amp = earlyness * 0.56 + 0.09 + Math.random() * 0.15;
        var tg2 = c.createGain();
        tg2.gain.setValueAtTime(amp, t+dt);
        tg2.gain.exponentialRampToValueAtTime(0.001, t+dt+tapLen);
        tap.connect(bpf); bpf.connect(tg2); tg2.connect(dest);
        tap.start(t+dt); tap.stop(t+dt+tapLen+0.004);
      }
      [dur-0.130, dur-0.065, dur-0.018].forEach(function(dt){
        if(dt < 0.005) return;
        var sLen = Math.ceil(c.sampleRate * 0.016);
        var sBuf = c.createBuffer(1, sLen, c.sampleRate);
        var sd = sBuf.getChannelData(0);
        for(var si=0;si<sLen;si++) sd[si] = Math.random()*2-1;
        var settl = c.createBufferSource(); settl.buffer = sBuf;
        var sbp = c.createBiquadFilter(); sbp.type='bandpass';
        sbp.frequency.value = 1100 + Math.random()*600;
        sbp.Q.value = 3.5;
        var sg = c.createGain();
        sg.gain.setValueAtTime(0.28, t+dt);
        sg.gain.exponentialRampToValueAtTime(0.001, t+dt+0.016);
        settl.connect(sbp); sbp.connect(sg); sg.connect(dest);
        settl.start(t+dt); settl.stop(t+dt+0.020);
      });
    }
    if(c.state !== 'running'){ c.resume().then(schedule); } else { schedule(); }
  }

  function diceReveal(){
    var c = ac(); if(!c) return;
    function schedule(){
      var t = c.currentTime;
      var dest = getDestination(c);
      [0, 0.055, 0.105].forEach(function(dt, idx){
        var len = Math.ceil(c.sampleRate * 0.028);
        var buf = c.createBuffer(1, len, c.sampleRate);
        var d = buf.getChannelData(0);
        for(var i=0;i<len;i++) d[i] = Math.random()*2-1;
        var src = c.createBufferSource(); src.buffer = buf;
        var bp = c.createBiquadFilter(); bp.type='bandpass';
        bp.frequency.value = 950 + idx * 350;
        bp.Q.value = 2.0;
        var g = c.createGain();
        g.gain.setValueAtTime(0.42 - idx*0.05, t+dt);
        g.gain.exponentialRampToValueAtTime(0.001, t+dt+0.028);
        src.connect(bp); bp.connect(g); g.connect(dest);
        src.start(t+dt); src.stop(t+dt+0.032);
      });
    }
    if(c.state !== 'running'){ c.resume().then(schedule); } else { schedule(); }
  }

  /* Stück aus dem Ton-Studio (sounds/<name>.json) abspielen; fehlt
     studio-sound.js oder lädt das Stück nicht, läuft der bisherige Ton. */
  var _studioCache = {};
  function studioLoad(name){
    var S = window.BrettStudioSound;
    if (!S || typeof S.load !== 'function') return null;
    if (!_studioCache[name]) _studioCache[name] = Promise.resolve(S.load('sounds/' + name));
    return _studioCache[name];
  }
  /* Gleicher Weg wie die Hintergrundmusik (laden, dann m.play) — der hat sich
     im Spiel bewährt; fade:0, damit ein kurzer Ton nicht im Einblenden
     untergeht. */
  function studio(name, fallback){
    var p;
    try { p = studioLoad(name); } catch(e){ p = null; }
    if (!p) { fallback(); return; }
    p.then(function(m){
      if (!m || typeof m.play !== 'function') throw new Error('kein abspielbares Stück');
      var r = m.play({ fade: 0, loop: false });
      console.info('[sfx] Studio-Stück gestartet:', name);
      return r;
    }).catch(function(e){
      console.warn('[sfx] Studio-Stück nicht abspielbar, Ersatzton:', name, e);
      _studioCache[name] = null;
      fallback();
    });
  }

  window.WBSfx = {
    conquer: function(){
      var c = ac(); if(!c) return;
      function schedule(){
        var t = c.currentTime;
        var dest = getDestination(c);
        var len = Math.ceil(c.sampleRate * 0.10);
        var buf = c.createBuffer(1, len, c.sampleRate);
        var d = buf.getChannelData(0);
        for(var i=0;i<len;i++) d[i] = Math.random()*2-1;
        var src = c.createBufferSource(); src.buffer = buf;
        var bp = c.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value=340; bp.Q.value=1.0;
        var g = c.createGain();
        g.gain.setValueAtTime(0.45, t);
        g.gain.exponentialRampToValueAtTime(0.001, t+0.10);
        src.connect(bp); bp.connect(g); g.connect(dest);
        src.start(t); src.stop(t+0.11);
        [[523.25,0,0.18,0.20],[783.99,0.10,0.22,0.17]].forEach(function(p){
          var o = c.createOscillator(); o.type='sine'; o.frequency.value=p[0];
          var og = c.createGain();
          og.gain.setValueAtTime(0.0001, t+p[1]);
          og.gain.exponentialRampToValueAtTime(p[3], t+p[1]+0.015);
          og.gain.exponentialRampToValueAtTime(0.0001, t+p[1]+p[2]);
          o.connect(og); og.connect(dest);
          o.start(t+p[1]); o.stop(t+p[1]+p[2]+0.01);
        });
      }
      if(c.state !== 'running'){ c.resume().then(schedule); } else { schedule(); }
    },
    click: click,
    attack: attack,
    deploy: deploy,
    diceRoll: diceRoll,
    diceReveal: diceReveal,
    defeat: function(){
      studio('niederlage', function(){ tone(220.00,0,0.20,0.18,'sine'); tone(174.61,0.12,0.26,0.16,'sine'); });
    },
    victory: function(){
      studio('sieg-fanfare', function(){
        tone(523.25,0,0.18,0.22,'triangle'); tone(659.25,0.14,0.18,0.22,'triangle'); tone(783.99,0.28,0.20,0.22,'triangle'); chord([523.25,783.99,1046.5],0.46,0.55,0.20,'triangle');
      });
    },
    setVolume: function(pct){
      sfxVolPct = Math.max(0, Math.min(100, Math.round(pct)));
      if(masterGain) masterGain.gain.value = sfxVolPct / 100;
      try{
        var stored = JSON.parse(localStorage.getItem(VOL_KEY) || '{}');
        stored.sfx = sfxVolPct;
        localStorage.setItem(VOL_KEY, JSON.stringify(stored));
      }catch(_){}
    },
    getVolume: function(){ return sfxVolPct; },
    setClickVolume: function(pct){
      clickVolPct = Math.max(0, Math.min(100, Math.round(pct)));
      if(window.BFKlick) window.BFKlick.setVolume(clickVolPct);
      else try{
        var stored = JSON.parse(localStorage.getItem(VOL_KEY) || '{}');
        stored.click = clickVolPct;
        localStorage.setItem(VOL_KEY, JSON.stringify(stored));
      }catch(_){}
    },
    getClickVolume: function(){ return window.BFKlick ? window.BFKlick.getVolume() : clickVolPct; }
  };

  // Klick-Ton selbst: assets/sounds/klick.js. Hier nur noch das Vorladen.
  document.addEventListener('click', function(){
    // Sieg-/Niederlage-Stück beim ersten Klick vorladen → später ohne Verzögerung
    if(!_studioCache._warm){ _studioCache._warm = true; try{ ['sieg-fanfare','niederlage'].forEach(function(n){ var p = studioLoad(n); if(p) p.catch(function(){ _studioCache[n] = null; }); }); }catch(_){} }
  }, { passive: true });
})();
