
(function(){
'use strict';
const GAME='buchstabensturm';
const $=id=>document.getElementById(id);
// Wiedereinstieg (Neuladen; angemeldet auch nach Absturz in neuem Tab) über BFNetz — die alte ID kommt mit.
const _wieder=window.BFNetz.wiedereinstieg(GAME);
const clientId=(_wieder&&_wieder.id)||sessionStorage.getItem('slf.clientId') || (crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random()));
sessionStorage.setItem('slf.clientId',clientId);
let role='guest', ws=null, joinTimer=null, validationRun=0, hasCreatedRoom=false, reconnectTimer=null, menuMode='create';
let draft={}, draftRound=-1, lastSubmitRound=-1;
const params=new URLSearchParams(location.search);
const I18N=window.BFI18N||null;
const tr=(key,vars={},fallback='')=>I18N?.t(key,vars,fallback)??(fallback||key);
function playDrawSound(){window.BrettSounds?.play?.('draw')}
function saveSession(){window.BFNetz.merke(GAME,{raum:state.room,rolle:role,id:clientId});window.BFNetz.setzeAdresse(state.room)}
function clearSession(){window.BFNetz.vergiss(GAME)}
function getSavedSession(){return _wieder?{room:_wieder.raum,role:_wieder.rolle}:null}
const ALL_PREDEFINED=[
  {id:'city',group:'classic'},{id:'country',group:'classic'},{id:'river',group:'classic'},{id:'name',group:'classic'},{id:'animal',group:'classic'},{id:'job',group:'classic'},{id:'plant',group:'classic'},
  {id:'tree',group:'nature'},{id:'bird',group:'nature'},{id:'fish',group:'nature'},{id:'insect',group:'nature'},{id:'flower',group:'nature'},{id:'mountain',group:'nature'},{id:'lake',group:'nature'},
  {id:'movie',group:'culture'},{id:'book',group:'culture'},{id:'sport',group:'culture'},{id:'carbrand',group:'culture'},{id:'food',group:'culture'},{id:'drink',group:'culture'},{id:'band',group:'culture'},{id:'instrument',group:'culture'},{id:'subject',group:'culture'},{id:'language',group:'culture'},{id:'color',group:'culture'},{id:'clothing',group:'culture'},{id:'bodypart',group:'culture'},
  {id:'fridge',group:'silly'},{id:'excuse',group:'silly'},{id:'fantasy',group:'silly'},{id:'wifi',group:'silly'},{id:'boardgame',group:'silly'},{id:'superpower',group:'silly'},{id:'dragon',group:'silly'},{id:'invention',group:'silly'},
];
const DEFAULT_CATS=['city','country','river','name','animal','job','plant'];
const CAT_GROUPS={classic:'slf.cat.group.classic',nature:'slf.cat.group.nature',culture:'slf.cat.group.culture',silly:'slf.cat.group.silly'};
const customCat=(label)=>({id:'custom-'+Math.random().toString(36).slice(2,8),label:String(label||'').trim()});
function catId(cat){return typeof cat==='object'&&cat?cat.id:String(cat||'').toLowerCase().replace(/[^a-z0-9]+/g,'-')||'cat';}
function catLabel(cat){if(typeof cat==='object'&&cat)return cat.label||cat.id;return tr('slf.cat.'+cat,{},String(cat||''));}
function normalizeCats(cats){return (cats||[]).map(c=>typeof c==='string'&&['Stadt','Land','Fluss','Tier','Beruf','Pflanze','Name'].includes(c)?({Stadt:'city',Land:'country',Fluss:'river',Tier:'animal',Beruf:'job',Pflanze:'plant',Name:'name'}[c]):c);}

const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ'.replace(/[QXY]/g,'').split('');
// Buchstaben mischen zu Beginn jeder Runde (bei allen): läuft durch, wird langsamer, bleibt beim gezogenen
// stehen. Felder sind so lange gesperrt; der Host rechnet SHUFFLE_MS auf die Frist drauf.
const SHUFFLE_MS=2200; let shuffleTimer=null;
function shuffleLetter(){
  const el=document.querySelector('#stage .letter');if(!el)return;
  clearTimeout(shuffleTimer);const target=state.letter;const t0=Date.now();let last='';
  const lock=on=>{document.querySelectorAll('#stage [data-answer]').forEach(i=>{i.placeholder=on?'…':target+'…';if(!state.submissions[clientId])i.disabled=on;});const b=$('submitBtn');if(b&&!state.submissions[clientId])b.disabled=on;};
  lock(true);el.classList.add('mischt');el.classList.remove('steht');
  const step=()=>{
    if(!el.isConnected)return;
    const t=(Date.now()-t0)/(SHUFFLE_MS-200);
    if(t>=1){el.textContent=target;el.classList.remove('mischt');el.classList.add("steht");lock(false);playDrawSound();
      const first=document.querySelector('#stage [data-answer]:not(:disabled)');if(first&&matchMedia('(pointer:fine)').matches)first.focus();return;}
    let c;do{c=letters[Math.floor(Math.random()*letters.length)];}while(c===last);last=c;el.textContent=c;
    shuffleTimer=setTimeout(step,40+Math.pow(t,2.2)*260);   // erst schnell, dann immer langsamer
  };
  step();
}
let state={phase:'menu',room:'',players:[],categories:[...DEFAULT_CATS],seconds:90,rounds:8,round:0,letter:'',deadline:0,submissions:{},scores:{},history:[],review:null,publicRoom:false};
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function norm(v){return String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9äöüß\s-]/g,'').replace(/\s+/g,' ')}
function startsWithLetter(value,letter){return norm(value).replace(/^der |^die |^das |^the |^el |^la |^le |^les |^il |^lo |^l'/,'').toUpperCase().startsWith(letter)}
function toast(m){const t=$('toast');t.textContent=m;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show'),1700)}
function gameConfirm(msg,onYes,onNo){
  // Gemeinsames Bestätigen-Fenster der Menü-Bibliothek (assets/menu/menu.js).
  if(window.BFMenu&&window.BFMenu.frage){ window.BFMenu.frage(msg,{gefahr:true}).then(function(ok){ if(ok){ if(onYes) onYes(); } else if(onNo) onNo(); }); return; }
  if(window.confirm(msg)){ if(onYes) onYes(); } else if(onNo) onNo();
}
function makeRoom(){return window.BFNetz.neuerRaum()} function nameVal(){return ((menu&&menu.wahl().name)||tr('rollforge.player',{},'Spieler')).trim().slice(0,24)}
/* theme toggle handled by shared assets/game-chrome.js */
function wsUrl(){if(location.protocol==='file:')return 'ws://localhost:8787/ws';return (location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws'}
function send(msg){if(ws&&ws.readyState===1){const hostMeta=role==='host'?{public:!!state.publicRoom,hostName:nameVal()}:{};ws.send(JSON.stringify({game:GAME,room:state.room,clientId,name:nameVal(),...hostMeta,...msg}))}} function persist(){send({type:'snapshot',snapshot:state})}
function connect(room){state.room=window.BFNetz.norm(room);($('roomOut')||{}).textContent=window.BFNetz.zeige(state.room);localStorage.setItem('slf.room',state.room);saveSession(); if(ws)try{ws.close()}catch(e){}; ws=window.BFNetz.socket({spiel:GAME,raum:state.room,url:wsUrl()}); ws.onopen=()=>{if(role==='host'&&!hasCreatedRoom){hasCreatedRoom=true;send({type:'create',snapshot:state});}else{send({type:'join'});}if(role!=='host')repeatJoin()}; ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(_){return}handle(m)}}  // Wiederverbinden macht BFNetz
function repeatJoin(){clearInterval(joinTimer);send({type:'joinRequest'});joinTimer=setInterval(()=>{if(state.players.some(p=>p.id===clientId))clearInterval(joinTimer);else send({type:'joinRequest'})},1000)}
function handle(m){if(m.game&&m.game!==GAME)return;if(m.type==='sessionState'&&m.snapshot){clearTimeout(reconnectTimer);reconnectTimer=null;state={...state,...m.snapshot};state.categories=normalizeCats(state.categories);if(role==='host'){persist();if(state.phase==='review')runValidationChecks();}render();return} if(m.type==='snapshot'&&m.clientId!==clientId){state={...state,...m.snapshot};state.categories=normalizeCats(state.categories);render();return} if(role==='host'){if(m.type==='rename')renamePlayer(m.clientId,m.name);if(m.type==='ready')setReady(m.clientId,m.ready);if(m.type==='joinRequest')addPlayer(m.clientId,m.name||'Gast'); if(m.type==='submit'&&(m.roundId==null||m.roundId===state.roundId))addSubmission(m.clientId,m.name,m.answers); if(m.type==='judge')applyDecision(m.playerId,m.category,m.status,m.clientId);if(m.type==='reviewReady')setReviewReady(m.clientId,m.ready)}}
function addPlayer(id,name){if(!state.players.some(p=>p.id===id)){state.players.push({id,name});state.scores[id]=state.scores[id]||0;persist();render()}}
function hostRoom(){role='host';hasCreatedRoom=false;clearSession();state={phase:'lobby',room:makeRoom(),players:[],categories:[...DEFAULT_CATS],seconds:90,rounds:8,round:0,letter:'',deadline:0,submissions:{},scores:{},history:[],review:null,publicRoom:!!menu.wahl().oeffentlich}; addPlayer(clientId,nameVal()); connect(state.room); history.pushState({},'','?room='+state.room); render();}
function joinRoom(code){role='guest';clearSession();const room=window.BFNetz.norm(code||params.get('room')||''); if(!room)return toast(tr('menu.needCode',{},'Bitte einen Raumcode eingeben'));state.phase='lobby';connect(room);render()}
function updateLobbySettings(){const w=menu.wahl();state.seconds=Math.max(30,Math.min(240,Number(w.felder.seconds)||90));state.rounds=Math.max(1,Math.min(20,Number(w.felder.rounds)||8));state.categories=normalizeCats(state.categories).filter(c=>typeof c==='string'||c.label);if(!state.categories.length)state.categories=[...DEFAULT_CATS];}
function endGame(){if(role!=='host')return;gameConfirm(tr('slf.confirmEnd',{},'Spiel wirklich beenden?'),()=>{if(state.phase==='review')commitReview();state.phase='ended';persist();render();})}
function leaveToMenu(){
  if(ws){try{ws.close()}catch(e){}ws=null}
  clearInterval(joinTimer);clearTimeout(reconnectTimer);reconnectTimer=null;
  clearSession();role='guest';hasCreatedRoom=false;
  state={phase:'menu',room:'',players:[],categories:[...DEFAULT_CATS],seconds:90,rounds:8,round:0,letter:'',deadline:0,submissions:{},scores:{},history:[],review:null,publicRoom:false};
  history.replaceState({},'',location.pathname);
  render();
}
// Zurück mitten in der Partie: Spielmenü der Bibliothek (Weiter / Verlassen mit Rückfrage).
function imSpielMenue(msg,onYes){ if(window.BFMenu&&window.BFMenu.imSpiel){ window.BFMenu.imSpiel({frage:msg,verlassen:onYes}); return; } gameConfirm(msg,onYes); }
function backToMainMenu(){
  const inMatch=['playing','review'].includes(state.phase);
  const msg=(role==='host'&&inMatch)?tr('slf.confirmMenuHost',{},'Zum Hauptmenü zurück? Das Spiel wird damit für alle Mitspieler beendet.'):tr('slf.confirmMenu',{},'Wirklich zurück ins Hauptmenü?');
  (inMatch?imSpielMenue:gameConfirm)(msg,()=>{
    if(role==='host'&&inMatch){if(state.phase==='review')commitReview();state.phase='ended';persist()}
    leaveToMenu();
  });
}
// Shared back button (game-chrome.js): the 'menu' screen is the top level;
// from the lobby or a live match it returns here in-page (with confirm via
// backToMainMenu), and only from 'menu' does it leave to the site catalogue.
window.__brettBack={
  atTop:()=>state.phase==='menu'&&(!menu||menu.ansicht()==='start'),
  up:()=>{ if(state.phase==='menu'&&menu){ menu.zeige('start'); return; } backToMainMenu(); }
};
// Gäste müssen in der Lobby „Bereit“ drücken (assets/menu), der Host zählt als bereit.
function setReady(id,r){const p=state.players.find(x=>x.id===id);if(!p||state.phase!=='lobby'||!!p.ready===!!r)return;p.ready=!!r;persist();render();}
function startGame(){if(role!=='host')return;if(!state.players.every((p,i)=>i===0||p.ready))return toast(tr('menu.notAllReady',{},'Noch nicht alle sind bereit.'));updateLobbySettings();state.players.forEach(p=>{state.scores[p.id]=state.scores[p.id]||0;p.ready=false});state.round=0;state.history=[];state.publicRoom=false;nextRound()}
// Auswertung: JEDER (auch der Host) drückt „Bereit“, erst dann startet die nächste Runde.
function reviewReadyCount(){const rr=(state.review&&state.review.ready)||{};return state.players.filter(p=>rr[p.id]).length}
function setReviewReady(id,r){if(role!=='host'||state.phase!=='review'||!state.review||!state.players.some(p=>p.id===id))return;const rr=state.review.ready=state.review.ready||{};if(!!rr[id]===!!r)return;if(r)rr[id]=true;else delete rr[id];if(reviewReadyCount()>=state.players.length){nextRound();return}persist();render();}
function toggleReviewReady(){if(!state.review)return;const me=!!(state.review.ready&&state.review.ready[clientId]);if(role==='host')setReviewReady(clientId,!me);else send({type:'reviewReady',ready:!me});}
function commitReview(){if(!state.review||state.review.committed)return;recalcReview();for(const [id,pts] of Object.entries(state.review.roundScores||{}))state.scores[id]=(state.scores[id]||0)+pts;state.history.push(JSON.parse(JSON.stringify(state.review)));state.review.committed=true;state.review=null;}
// Kein Buchstabe doppelt in einer Partie (23 Buchstaben, höchstens 20 Runden); erst wenn alle dran waren, wieder von vorn.
function pickLetter(){let pool=letters.filter(l=>!state.usedLetters.includes(l));if(!pool.length){state.usedLetters=[];pool=letters.slice();}return pool[Math.floor(Math.random()*pool.length)]}
function nextRound(){playDrawSound();if(state.phase==='review')commitReview();if(state.round>=state.rounds){state.phase='ended';persist();render();return}if(!state.round||!Array.isArray(state.usedLetters))state.usedLetters=[];state.round++;state.phase='playing';state.letter=pickLetter();state.usedLetters.push(state.letter);state.deadline=Date.now()+state.seconds*1000+SHUFFLE_MS;state.submissions={};state.stopped=0;state.roundId=Math.random().toString(36).slice(2,10);state.review=null;persist();render()}
function submitAnswers(){const answers={...draft};document.querySelectorAll('[data-answer]').forEach(i=>answers[i.dataset.answer]=i.value);for(const k in answers)answers[k]=String(answers[k]||'').trim().slice(0,60);lastSubmitRound=state.round+'|'+(state.roundId||state.letter); if(role==='host')addSubmission(clientId,nameVal(),answers); else send({type:'submit',answers,round:state.round,roundId:state.roundId});toast(tr('slf.submitted',{},'Abgegeben'))}
function addSubmission(id,name,answers){if(state.phase==='review'&&state.review&&state.review.round===state.round)return addLateSubmission(id,name,answers);if(state.phase!=='playing')return;state.submissions[id]={name,answers};
  if(Object.keys(state.submissions).length>=state.players.length){finishRound();return}
  // Stopp-Regel (klassisch): Der erste Abgeber beendet die Runde für alle. Wir ziehen die
  // Deadline auf jetzt und setzen state.stopped — alle übrigen Clients geben daraufhin in maybeTime() automatisch ihre
  // aktuell getippten Antworten ab; der Host wertet aus, sobald alle da sind (spätestens nach STOP_WAIT).
  if(state.deadline>Date.now())state.deadline=Date.now();
  stopRound();persist();render();}
// Runde gestoppt (erste Abgabe oder Zeit um): Flag im Spielstand, damit die Gäste
// unabhängig von ihrer eigenen Uhr sofort abgeben. Der Host wartet bis alle da sind,
// höchstens STOP_WAIT ms (Host-Uhr) — vorher reichten 1,5 s nach der Frist nicht,
// wenn ein Handy nachging oder die Leitung langsam war.
const STOP_WAIT=6000; let stopSince=0, stopSinceRound=-1;
function stopRound(){if(state.stopped===state.round)return;state.stopped=state.round;stopSince=Date.now();stopSinceRound=state.round;}
function finishRound(){if(state.phase!=='playing')return;state.review={round:state.round,letter:state.letter,categories:[...state.categories],submissions:JSON.parse(JSON.stringify(state.submissions)),decisions:{},suggestions:{},roundScores:{}};state.phase='review';initDecisions();recalcReview();persist();render();runValidationChecks();}
function initDecisions(){const r=state.review;if(!r)return;for(const p of state.players){for(const cat of r.categories){const val=(r.submissions[p.id]?.answers?.[catId(cat)]||'').trim();const k=keyOf(p.id,cat);if(!val)r.decisions[k]='wrong';else if(!startsWithLetter(val,r.letter))r.decisions[k]='wrong';else r.decisions[k]='correct';}}markExactDuplicates();}
function markExactDuplicates(){const r=state.review;if(!r)return;for(const cat of r.categories){const buckets={};for(const p of state.players){const val=norm(r.submissions[p.id]?.answers?.[catId(cat)]||'');if(!val)continue;(buckets[val]=buckets[val]||[]).push(p.id)}for(const ids of Object.values(buckets)){if(ids.length>1)ids.forEach(id=>{const k=keyOf(id,cat);if(r.decisions[k]==='correct')r.decisions[k]='duplicate'})}}}
function keyOf(id,cat){return id+'::'+catId(cat)}
function recalcReview(){const r=state.review;if(!r)return;const scores={};state.players.forEach(p=>scores[p.id]=0);for(const p of state.players){for(const cat of r.categories){const status=r.decisions[keyOf(p.id,cat)]||'wrong';if(status==='correct')scores[p.id]+=10;else if(status==='duplicate')scores[p.id]+=5;}}r.roundScores=scores;}
// Abstimmen statt gemeinsamer Auswahl: jeder hat je Antwort EINE Stimme (nochmal tippen nimmt sie zurück),
// über die eigene Antwort stimmt man nicht ab (außer allein). Es gilt die Mehrheit; bei Gleichstand der
// automatische Vorschlag, falls er unter den Gleichauf-Liegenden ist, sonst „unsicher“. Ohne Stimmen gilt wieder
// der automatische Vorschlag (autoDec merkt ihn sich bei der ersten Stimme).
function canVote(voter,playerId){return state.players.length<2||voter!==playerId}
function voteResult(r,k){const v=(r.votes&&r.votes[k])||{};const cnt={};for(const st of Object.values(v))cnt[st]=(cnt[st]||0)+1;const max=Math.max(0,...Object.values(cnt));if(!max)return null;const top=Object.keys(cnt).filter(x=>cnt[x]===max);if(top.length===1)return top[0];const auto=r.autoDec&&r.autoDec[k];return top.includes(auto)?auto:'uncertain'}
function applyDecision(playerId,category,status,by){if(state.phase!=='review'||!state.review)return;if(!['correct','wrong','duplicate'].includes(status))return;if(!state.players.some(p=>p.id===by)||!canVote(by,playerId))return;const r=state.review;const k=keyOf(playerId,category);
  r.votes=r.votes||{};r.autoDec=r.autoDec||{};r.manualKeys=r.manualKeys||{};
  if(!r.manualKeys[k])r.autoDec[k]=r.decisions[k];
  const v=r.votes[k]=r.votes[k]||{};if(v[by]===status)delete v[by];else v[by]=status;
  const res=voteResult(r,k);
  if(res){r.decisions[k]=res;r.manualKeys[k]=true;}
  else{delete r.votes[k];delete r.manualKeys[k];if(r.autoDec[k])r.decisions[k]=r.autoDec[k];applySuggestion(k);}
  recalcReview();persist();render();}
/* Cross-language Duplikate: die KI/Wiki-Prüfung liefert pro Antwort eine
   sprachunabhängige "canonical"-Kennung (Wikidata-ID bzw. übersetzter Name) —
   "Frankreich" und "France" landen so im selben Bucket, obwohl der reine
   Text-Vergleich in markExactDuplicates() sie nicht erkennen würde. Läuft erst,
   nachdem die Vorschläge für eine Kategorie vollständig sind, und überspringt
   Felder, die der Judge bereits manuell entschieden hat. */
function markCanonicalDuplicates(cat){
  const r=state.review;if(!r)return;
  const buckets={};
  for(const p of state.players){
    const k=keyOf(p.id,cat);
    const canon=(r.suggestions[k]?.canonical||'').trim().toLowerCase();
    if(!canon)continue;
    (buckets[canon]=buckets[canon]||[]).push(p.id);
  }
  for(const ids of Object.values(buckets)){
    if(ids.length<2)continue;
    for(const id of ids){
      const k=keyOf(id,cat);
      if(r.manualKeys&&r.manualKeys[k])continue;
      if(r.decisions[k]==='correct')r.decisions[k]='duplicate';
    }
  }
}
async function validateTerm(category,value,letter){
  const raw=String(value||'').trim();
  if(!raw)return{status:'wrong',definition:''};
  if(!startsWithLetter(raw,letter))return{status:'wrong',definition:tr('slf.notStartingWith',{letter},'Beginnt nicht mit '+letter+'.')};
  const cat=catLabel(category);
  if(raw.replace(/[^\p{L}\p{N}]/gu,'').length<2)return{status:'wrong',definition:''};   // ein Buchstabe ist keine Antwort
  const lang=I18N?.getLanguage?.()??'de';
  const ck=[raw.toLowerCase(),cat.toLowerCase(),letter,lang].join('|');
  const hit=cacheGet(ck);if(hit)return hit;
  // Der Server lässt nur ~6 neue Prüfungen pro Minute zu und antwortet danach rund eine Minute
  // „Web-Prüfung nicht verfügbar“. Dann EINMAL für alle pausieren (checkPauseUntil), nicht je Wort hämmern —
  // jede Anfrage in der Sperre zählt mit.
  for(let attempt=0;attempt<4;attempt++){
    const wait=Math.max(0,checkPauseUntil-Date.now());if(wait)await new Promise(res=>setTimeout(res,wait));
    if(state.phase!=='review')break;
    const r=await askCheck(raw,cat,letter,lang);
    if(r&&!r.retry){cacheSet(ck,r);return r;}
    checkPauseUntil=Date.now()+30000;
  }
  return{status:'uncertain',definition:''};
}
// Ergebnisse bleiben im Browser (localStorage) — „Berlin“ als Stadt fragt so nur das erste Mal beim Server.
let checkPauseUntil=0;const CHECK_KEY='slf.pruefung.v1';let checkCache=null;
function cacheLoad(){if(checkCache)return checkCache;try{checkCache=JSON.parse(localStorage.getItem(CHECK_KEY)||'{}')||{}}catch(_){checkCache={}}return checkCache}
function cacheGet(k){const c=cacheLoad();return c[k]?{status:c[k][0],definition:c[k][1]||'',canonical:c[k][2]||''}:null}
function cacheSet(k,r){const c=cacheLoad();delete c[k];c[k]=[r.status,r.definition||'',r.canonical||''];const keys=Object.keys(c);if(keys.length>800)keys.slice(0,keys.length-800).forEach(x=>delete c[x]);try{localStorage.setItem(CHECK_KEY,JSON.stringify(c))}catch(_){}}
async function askCheck(raw,cat,letter,lang){
  try{
    const base=location.protocol==='file:'?'http://localhost:8787':'';
    const res=await fetch(base+'/api/ai-check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({term:raw,category:cat,letter,lang}),signal:AbortSignal.timeout(10000)});
    if(res.ok){const d=await res.json();if(d.ok){const unavail=d.status==='uncertain'&&/nicht verfügbar|not available|unavailable/i.test(d.definition||'');return{status:d.status,definition:d.definition||'',canonical:d.canonical||'',retry:unavail};}}
    return{retry:true};
  }catch(_){return{retry:true};}
}
// Prüft alle Antworten nacheinander. Merkt sich die Runde (nicht das Objekt): ein Snapshot nach
// Wiederverbinden ersetzt state.review — früher brach die Prüfung dann still ab (ab Kategorie 3 nichts mehr).
async function runValidationChecks(){if(role!=='host'||state.phase!=='review'||!state.review)return;const run=++validationRun;const round=state.review.round,rid=state.roundId;
  const cur=()=>(run===validationRun&&state.phase==='review'&&state.review&&state.review.round===round&&state.roundId===rid)?state.review:null;
  try{for(const cat of [...state.review.categories]){for(const p of [...state.players]){let r=cur();if(!r)return;const k=keyOf(p.id,cat);if(r.suggestions[k]||(r.manualKeys&&r.manualKeys[k]))continue;const val=r.submissions[p.id]?.answers?.[catId(cat)]||'';const sug=await validateTerm(cat,val,r.letter);r=cur();if(!r)return;if(r.suggestions[k])continue;r.suggestions[k]=sug;applySuggestion(k);recalcReview();persist();render();}if(!cur())return;markCanonicalDuplicates(cat);recalcReview();persist();render();}}catch(e){console.error('[SLF] Prüfung',e);}}
// Server-Prüfung übernehmen: passt nicht zur Kategorie → falsch; kein Treffer / Server weg → „unsicher“
// (0 Punkte, bis jemand ✓/≈/× drückt). Nur Antworten mit richtigem Buchstaben; von Hand Entschiedenes bleibt.
function applySuggestion(k){const r=state.review;const s=r&&r.suggestions[k];if(!s||(r.manualKeys&&r.manualKeys[k]))return;if(r.decisions[k]==='wrong')return;if(s.status==='wrong')r.decisions[k]='wrong';else if(s.status!=='correct')r.decisions[k]='uncertain';}
function addLateSubmission(id,name,answers){const r=state.review;const old=r.submissions[id];if(old&&Object.values(old.answers||{}).some(v=>String(v||'').trim()))return;
  r.submissions[id]={name,answers};state.submissions[id]={name,answers};
  for(const cat of r.categories){const k=keyOf(id,cat);if(r.manualKeys&&r.manualKeys[k])continue;const val=(answers?.[catId(cat)]||'').trim();r.decisions[k]=val&&startsWithLetter(val,r.letter)?'correct':'wrong';delete r.suggestions[k];}
  // Doppelte neu bestimmen (nur automatische Entscheidungen anfassen)
  for(const cat of r.categories)for(const p of state.players){const k=keyOf(p.id,cat);if(r.decisions[k]==='duplicate'&&!(r.manualKeys&&r.manualKeys[k]))r.decisions[k]='correct';}
  markExactDuplicates();recalcReview();persist();render();runValidationChecks();}
function maybeTime(){
  // Nur der Host entscheidet nach SEINER Uhr, wann die Zeit um ist; die Gäste reagieren
  // auf state.stopped und geben dann automatisch ihre bisherigen Eingaben ab.
  if(state.phase==='playing'&&role==='host'&&Date.now()>=state.deadline&&state.stopped!==state.round){stopRound();persist();}
  if(state.phase==='playing'&&state.stopped===state.round){
    if(lastSubmitRound!==state.round+'|'+(state.roundId||state.letter)&&!state.submissions[clientId])submitAnswers();
    if(role==='host'){if(stopSinceRound!==state.round){stopSince=Date.now();stopSinceRound=state.round;}
      if(state.players.every(p=>state.submissions[p.id])||Date.now()>=stopSince+STOP_WAIT)finishRound();}
  }
  renderTimer();
}
function renderTimer(){const left=state.phase==='playing'?Math.max(0,Math.ceil((state.deadline-Date.now())/1000)):null;$('timerOut').textContent=left==null?'—':Math.min(left,state.seconds||left)+'s';const mini=$('timerMini');if(mini)mini.textContent=left==null?'':Math.min(left,state.seconds||left)+'s'}
// ===== Menü: gemeinsame Bibliothek (assets/menu/) =====
// Name, Zeit/Runden, „öffentlich“ und die Raumliste macht BFMenu; der
// Kategorien-Editor (#catBox) hängt als eigener Baustein in der Lobby.
let menu=null, menuShown=null;
function createMenu(){
  menu=window.BFMenu.create($('menu'),{
    rahmen:'karte', spiel:GAME, oeffentlich:true, akzent:'#ffb020',
    felder:[
      {id:'seconds',typ:'zahl',label:{key:'slf.seconds',fallback:'Zeit pro Runde'},min:30,max:240,wert:90},
      {id:'rounds',typ:'zahl',label:{key:'slf.rounds',fallback:'Runden'},min:1,max:20,wert:8},
      {id:'cats',typ:'eigen',label:{key:'slf.categories',fallback:'Kategorien'},element:$('catBox')}
    ],
    on:{
      erstellen:()=>hostRoom(),
      beitreten:w=>joinRoom(w.code),
      start:()=>startGame(),
      aendern:w=>{
        if(state.phase!=='lobby') return;
        const me=state.players.find(p=>p.id===clientId);
        if(me&&w.name&&w.name!==me.name){ if(role==='host') renamePlayer(clientId,w.name); else send({type:'rename'}); }
        if(me&&role!=='host'&&!!w.bereit!==!!me.ready) send({type:'ready',ready:!!w.bereit});
        if(role==='host'){ updateLobbySettings(); state.publicRoom=!!w.oeffentlich; persist(); }
      },
      verlassen:()=>leaveToMenu()
    }
  });
}
function renderMenu(){
  const phase=state.phase==='lobby'?'lobby':state.phase==='menu'?'start':null;
  if(phase!==menuShown){ menuShown=phase; if(phase!=='start'||menu.ansicht()!=='beitreten') menu.zeige(phase); }
  if(phase==='lobby'){ const link=new URL(location.href); link.searchParams.set('room',state.room); menu.lobby({
    raum:state.room, link:link.toString(), istHost:role==='host', oeffentlich:!!state.publicRoom,
    felder:{seconds:state.seconds||90, rounds:state.rounds||8},
    hinweis:role==='host'?'':tr('slf.lobby.guestHint',{},'Du bist drin. Der Host sortiert noch die Zettel.'),
    spieler:state.players.map((p,i)=>({id:p.id,name:p.name,ich:p.id===clientId,host:i===0,bereit:!!p.ready}))
  }); }
}
// Name im gemeinsamen Menü geändert: der Host trägt ihn in den Spielstand ein.
function renamePlayer(id,name){const p=state.players.find(x=>x.id===id);const n=String(name||'').trim().slice(0,24);if(!p||!n||p.name===n)return;p.name=n;persist();render();}
function stopPublicRoomsPolling(){}   // Raumliste macht jetzt die Menü-Bibliothek
function render(){
  const inGame=['playing','ended'].includes(state.phase);
  const isReview=state.phase==='review';
  const ls=$('lobbyScreen');if(ls)ls.classList.toggle('hidden',inGame||isReview);
  const gs=$('gameScreen');if(gs)gs.classList.toggle('hidden',!inGame);
  const rs=$('reviewScreen');if(rs)rs.classList.toggle('hidden',!isReview);
  const rm=$('roundMini');if(rm){rm.textContent=state.round?tr('slf.roundOf',{round:state.round,rounds:state.rounds},'Runde '+state.round+'/'+state.rounds):'';rm.hidden=!state.round||!(inGame||isReview);}
  ($('roomOut')||{}).textContent=window.BFNetz.zeige(state.room)||'—';
  const gro=$('gameRoomOut');if(gro)gro.textContent=state.room||'—';
  const egb=$('endGameBtn');if(egb)egb.style.display=(role==='host'&&['playing','review'].includes(state.phase))?'':'none';document.body.classList.toggle('bs-endknopf',!!egb&&egb.style.display!=='none');
  if(menu) renderMenu();
  if(state.phase==='lobby') renderCatEditor();
  $('catBox').classList.toggle('nur-lesen',role!=='host');
  renderPlayers();renderStage();renderTimer();
  if(isReview)renderReview();
}
function renderCatEditor(){
  const box=$('catEditor');
  state.categories=normalizeCats(state.categories);
  const selIds=new Set(state.categories.map(c=>catId(c)));
  const custom=state.categories.filter(c=>typeof c==='object'&&c&&String(c.id).startsWith('custom-'));
  if(role!=='host'){
    // Mitspieler: nur die vom Host gewählten Kategorien anzeigen (Stand kommt per Snapshot)
    box.innerHTML='<div class="cat-picker"><div class="cat-chips">'+state.categories.map(c=>`<span class="cat-chip selected">${esc(catLabel(c))}</span>`).join('')+`</div><div class="cat-status">${state.categories.length} ${esc(tr('slf.cat.selected',{},'ausgewählt'))}</div></div>`;
    return;
  }
  const byGroup={};
  for(const c of ALL_PREDEFINED)(byGroup[c.group]=byGroup[c.group]||[]).push(c);
  let html='<div class="cat-picker">';
  for(const[g,cats]of Object.entries(byGroup)){
    html+=`<div class="cat-group"><div class="cat-group-label">${esc(tr(CAT_GROUPS[g],{},g))}</div><div class="cat-chips">`;
    for(const c of cats)html+=`<button type="button" class="cat-chip${selIds.has(c.id)?' selected':''}" data-cat-toggle="${esc(c.id)}">${esc(catLabel(c.id))}</button>`;
    html+='</div></div>';
  }
  if(custom.length){
    html+='<div class="cat-group"><div class="cat-group-label">'+esc(tr('slf.cat.group.custom',{},'Eigene'))+'</div><div class="cat-chips">';
    for(const c of custom)html+=`<span class="cat-chip selected">${esc(c.label)}<button type="button" class="cat-chip-remove" data-remove-cat="${esc(c.id)}">×</button></span>`;
    html+='</div></div>';
  }
  html+=`<div class="cat-status">${state.categories.length} ${esc(tr('slf.cat.selected',{},'ausgewählt'))}</div>`;
  html+=`<div class="cat-add-row"><input id="customCatInput" maxlength="32" placeholder="${esc(tr('slf.cat.custom.placeholder',{},'Eigene Kategorie…'))}"><button type="button" id="addCustomCatBtn">+</button></div>`;
  html+='</div>';
  box.innerHTML=html;
  box.querySelectorAll('[data-cat-toggle]').forEach(btn=>btn.addEventListener('click',()=>{
    const id=btn.dataset.catToggle;
    const idx=state.categories.indexOf(id);
    if(idx>=0){state.categories.splice(idx,1);}
    else{state.categories.push(id);}
    renderCatEditor();if(role==='host')persist();
  }));
  box.querySelectorAll('[data-remove-cat]').forEach(btn=>btn.addEventListener('click',()=>{
    state.categories=state.categories.filter(c=>catId(c)!==btn.dataset.removeCat);
    renderCatEditor();if(role==='host')persist();
  }));
  const addBtn=$('addCustomCatBtn');const customInput=$('customCatInput');
  if(addBtn&&customInput){
    const doAdd=()=>{
      const label=customInput.value.trim();if(!label)return;
      state.categories.push(customCat(label));customInput.value='';renderCatEditor();if(role==='host')persist();
    };
    addBtn.addEventListener('click',doAdd);
    customInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();doAdd();}});
  }
}
function renderPlayers(){
  const html=state.players.map(p=>`<div class="item ${p.id===clientId?'active':''}"><div style="display:flex;justify-content:space-between"><strong>${esc(p.name)}</strong><span class="score">${state.scores[p.id]||0}${state.phase==='review'&&state.review?` <small>+${state.review.roundScores?.[p.id]||0}</small>`:''}</span></div><div class="mini">${state.submissions[p.id]?tr('slf.status.submitted',{},'abgegeben'):tr('slf.status.waiting',{},'wartet')}</div></div>`).join('')||`<p class="muted">${esc(tr('slf.noPlayers',{},'Noch niemand beigetreten.'))}</p>`;
  const box=$('playersList');if(box)box.innerHTML=html;
  const lbox=$('lobbyPlayersList');if(lbox)lbox.innerHTML=html;
}
function statusLabel(s){return s==='correct'?tr('slf.judge.correct',{},'richtig'):s==='duplicate'?tr('slf.judge.duplicate',{},'doppelt'):s==='wrong'?tr('slf.judge.wrong',{},'falsch'):s==='uncertain'?tr('slf.judge.uncertain',{},'unsicher'):'?'}
function suggestionHtml(s){if(!s)return `<span class="check pending">${esc(tr('slf.ai.checking',{},'KI prüft…'))}</span>`;const cls=s.status==='correct'?'ok':s.status==='wrong'?'bad':'maybe';const label=esc(s.status==='correct'?tr('slf.ai.correct',{},'✓ korrekt'):s.status==='wrong'?tr('slf.ai.wrong',{},'✗ falsch'):tr('slf.ai.unsure',{},'? unsicher'));return `<span class="check ${cls}">${label}</span>${s.definition?`<span class="ai-def">${esc(s.definition)}</span>`:''}`}
function renderStage(){const s=$('stage');
  // ended phase shows tall content — disable vertical centering so content starts at top
  const scrollPhase=state.phase==='ended';
  s.style.display=scrollPhase?'block':'';
  s.style.minHeight=scrollPhase?'0':'';
  if(state.phase==='lobby'){s.innerHTML=`<div><div class="big">${esc(tr('slf.lobby',{},'Lobby'))}</div><p class="muted">${esc(reconnectTimer?tr('slf.reconnecting',{},'Verbinde erneut…'):role==='host'?tr('slf.lobby.hostHint',{},'Kategorien einstellen, Link teilen, Start drücken.'):tr('slf.lobby.guestHint',{},'Du bist drin. Der Host sortiert noch die Zettel.'))}</p></div>`;return} if(state.phase==='playing'){
    const mine=state.submissions[clientId];
    // Wenn die Spiel-Oberfläche für diese Runde bereits steht, NICHT neu aufbauen —
    // sonst würden eingehende Snapshots (z.B. wenn ein anderer Spieler abgibt) die
    // gerade getippten, noch nicht abgegebenen Eingaben löschen und den Fokus rauswerfen.
    const rk=state.round+'|'+(state.roundId||state.letter);
    const built=s.dataset.slfPlayRound===rk&&s.querySelector('[data-answer]');
    if(built){
      if(mine){
        s.querySelectorAll('[data-answer]').forEach(i=>{i.value=mine.answers?.[i.dataset.answer]||'';i.disabled=true;});
        const btn=$('submitBtn');if(btn){btn.disabled=true;btn.textContent=tr('slf.submitted',{},'Abgegeben');}
      }
      return;
    }
    if(rk!==draftRound){draft={};draftRound=rk;}
    s.dataset.slfPlayRound=rk;
    s.innerHTML=`<div style="width:100%"><div class="section-title"><div><span class="muted">${esc(tr('slf.roundOf',{round:state.round,rounds:state.rounds},'Runde '+state.round+'/'+state.rounds))}</span><div class="letter">${state.letter}</div></div><button id="submitBtn" ${mine?'disabled':''}>${esc(mine?tr('slf.submitted',{},'Abgegeben'):tr('slf.submitAnswers',{},'Antworten abgeben'))}</button></div><div class="categories">${state.categories.map(cat=>{const cid=catId(cat);const v=mine?(mine.answers?.[cid]||''):(draft[cid]||'');return `<label class="catInput"><strong>${esc(catLabel(cat))}</strong> <input data-answer="${esc(cid)}" autocomplete="off" ${mine?'disabled':''} value="${esc(v)}" placeholder="${state.letter}…"></label>`}).join('')}</div></div>`;
    $('submitBtn')?.addEventListener('click',submitAnswers);
    if(!mine)s.querySelectorAll('[data-answer]').forEach(i=>i.addEventListener('input',()=>{draft[i.dataset.answer]=i.value}));
    if(!mine)shuffleLetter();
    return} if(state.phase==='ended'){const r=[...state.players].sort((a,b)=>(state.scores[b.id]||0)-(state.scores[a.id]||0));const resetScores=()=>{state.round=0;state.history=[];state.scores={};state.players.forEach(p=>state.scores[p.id]=0)};s.innerHTML=`<div style="width:min(720px,100%)"><div class="big">${esc(tr('slf.ranking',{},'Ranking'))}</div><ol class="ranking">${r.map((p,i)=>`<li><span>${i+1}. ${esc(p.name)}</span><strong>${state.scores[p.id]||0}</strong></li>`).join('')}</ol>${role==='host'?`<div class="grid2" style="margin-top:14px"><button class="secondary" id="newSettingsBtn">${esc(tr('slf.adjustSettings',{},'⚙️ Einstellungen anpassen'))}</button><button id="rematchBtn">${esc(tr('slf.rematch',{},'🔁 Nochmal spielen'))}</button></div>`:`<p class="muted" style="margin-top:14px;text-align:center">${esc(tr('slf.hostStartsNext',{},'Der Host startet die nächste Partie.'))}</p>`}</div>`;$('rematchBtn')?.addEventListener('click',()=>{resetScores();nextRound()});$('newSettingsBtn')?.addEventListener('click',()=>{resetScores();state.phase='lobby';persist();render()});return} s.innerHTML=`<div><div class="big">${tr('slf.titleWords',{},'Stadt<br>Land<br>Fluss')}</div><p class="muted">${esc(tr('slf.hero',{},'Raum erstellen oder beitreten.'))}</p></div>`}
function renderReview(){
 try{
  const el=$('reviewContent');
  if(!el||!state.review)return;
  const r=state.review;
  const scoresHtml=[...state.players].sort((a,b)=>(state.scores[b.id]||0)-(state.scores[a.id]||0)).map(p=>`<div class="review-score-chip${p.id===clientId?' self':''}"><strong>${esc(p.name)}</strong><span>${state.scores[p.id]||0} <span class="delta">+${r.roundScores?.[p.id]||0}</span></span></div>`).join('');
  const catsHtml=r.categories.map(cat=>{
    const rows=state.players.map(p=>{
      const val=r.submissions[p.id]?.answers?.[catId(cat)]||'';
      const k=keyOf(p.id,cat);
      const dec=r.decisions[k]||'wrong';
      const isSelf=p.id===clientId;
      const votes=(r.votes&&r.votes[k])||{};const myVote=votes[clientId];const mayVote=canVote(clientId,p.id);
      return `<div class="review-row${isSelf?' review-row-self':''}"><div class="review-row-name">${esc(p.name)}${isSelf?` <span class="review-you">${esc(tr('slf.you',{},'du'))}</span>`:''}</div><div class="review-row-answer"><div class="review-answer-line"><strong>${esc(val||'—')}</strong>${val.trim()?`<a class="google-lupe" href="https://www.google.com/search?q=${encodeURIComponent(val.trim()+' '+catLabel(cat))}" target="_blank" rel="noopener noreferrer" title="${esc(tr('slf.googleIt',{},'Bei Google nachsehen'))}" aria-label="${esc(tr('slf.googleIt',{},'Bei Google nachsehen'))}">🔍</a>`:''}</div>${suggestionHtml(r.suggestions[k])}</div><div class="review-row-actions"><span class="statusTag ${dec}">${statusLabel(dec)}</span><div class="judgeBtns">${[['correct','good','✓'],['duplicate','secondary','≈'],['wrong','danger','×']].map(([st,cls,sym])=>{const n=Object.values(votes).filter(x=>x===st).length;return `<button data-status="${p.id}|${esc(catId(cat))}|${st}" class="${cls}${myVote===st?' vote-active':''}"${mayVote?'':' disabled'}>${sym}${n?` <span class="vote-n">${n}</span>`:''}</button>`}).join('')}</div>${mayVote?'':`<span class="mini vote-own">${esc(tr('slf.vote.own',{},'andere stimmen ab'))}</span>`}</div></div>`;
    }).join('');
    return `<div class="card review-cat-block"><div class="pad"><h3 class="review-cat-title">${esc(catLabel(cat))}</h3><div class="review-rows">${rows}</div></div></div>`;
  }).join('');
  const rr=r.ready||{};const meReady=!!rr[clientId];const waiting=state.players.filter(p=>!rr[p.id]).map(p=>p.name);
  const isLast=state.round>=state.rounds;
  const readyHtml=`<div class="review-ready card"><div class="pad"><button id="readyBtn" class="${meReady?'secondary':''}">${esc(meReady?tr('slf.ready.undo',{},'✓ Bereit — zurücknehmen'):(isLast?tr('slf.ready.toResult',{},'Bereit für das Ergebnis →'):tr('slf.ready.next',{},'Bereit für die nächste Runde →')))}</button><div class="muted review-ready-status">${esc(tr('slf.ready.count',{n:reviewReadyCount(),total:state.players.length},reviewReadyCount()+'/'+state.players.length+' bereit'))}${waiting.length?' · '+esc(tr('menu.waitReady',{namen:waiting.join(', ')},'Warte auf: '+waiting.join(', '))):''}</div></div></div>`;
  el.innerHTML=`<div class="review-runde"><span class="pill">${esc(tr('slf.roundOf',{round:r.round,rounds:state.rounds},'Runde '+r.round+'/'+state.rounds))}</span><span class="letterBubble">${esc(r.letter)}</span></div><div class="review-header"><div><h2>${esc(tr('slf.review',{},'Auswertung'))} · <span class="letterBubble">${esc(r.letter)}</span></h2><p class="muted" style="margin:4px 0 0">${esc(tr('slf.review.hint',{},'Vorschlag der Web-Prüfung — stimmt ab: ✓ richtig, ≈ doppelt, × falsch. Es zählt die Mehrheit.'))}</p></div></div><div class="review-scores">${scoresHtml}</div><div class="review-cats">${catsHtml}</div>${readyHtml}`;
  $('readyBtn')?.addEventListener('click',toggleReviewReady);
  el.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{const[pid,cat,status]=b.dataset.status.split('|');if(role==='host')applyDecision(pid,cat,status,clientId);else send({type:'judge',playerId:pid,category:cat,status});});
 }catch(e){console.error('[SLF] Auswertung',e);}
}
$('addCatBtn').onclick=()=>{playDrawSound();state.categories=[...DEFAULT_CATS];renderCatEditor();if(role==='host')persist();};$('endGameBtn')?.addEventListener('click',endGame);$('randomCatsBtn').onclick=()=>{playDrawSound();const byG={};for(const c of ALL_PREDEFINED)(byG[c.group]=byG[c.group]||[]).push(c);const pick=(arr,n)=>arr.sort(()=>Math.random()-.5).slice(0,n);state.categories=[...pick(byG.classic||[],3).map(c=>c.id),...pick(byG.nature||[],2).map(c=>c.id),...pick(byG.culture||[],3).map(c=>c.id),...pick(byG.silly||[],2).map(c=>c.id)];renderCatEditor();if(role==='host')persist()};
// Name (auch der Kontoname) kommt aus der gemeinsamen Menü-Bibliothek.
const _savedSession=getSavedSession();
const _urlRoom=window.BFNetz.raumAusAdresse();
const _resumable=!!(_savedSession&&_savedSession.room&&(_savedSession.role==='host'||_savedSession.role==='guest')&&(!_urlRoom||_urlRoom===_savedSession.room));
if(_resumable){role=_savedSession.role;state.room=_savedSession.room;state.phase='lobby';($('roomOut')||{}).textContent=state.room;menuMode=role==='host'?'create':'join';}
// Regel 11 (../../assets/SPIELFLAECHE.md): im Spiel nicht scrollen — Raum immer und
// am Handy/Tablet die Spielerliste liegen in der Ausklapp-Leiste (assets/menu/klapp.js).
const klapp=window.BFKlapp&&BFKlapp.leiste($('klappLeiste'),{eintraege:[
  {id:'raum',symbol:'🏠',titel:()=>tr('slf.room',{},'Raum')+' '+($('gameRoomOut').textContent||''),inhalt:document.querySelector('#gameScreen .layout > aside.card:first-child'),wann:'immer'},
  {id:'spieler',symbol:'👥',titel:{key:'slf.players',fallback:'Spieler'},inhalt:document.querySelector('#gameScreen .rightbar'),wann:'schmal'}
]});
if(klapp) new MutationObserver(()=>klapp.aktualisiere()).observe($('gameRoomOut'),{childList:true,characterData:true,subtree:true});
createMenu();   // Hauptmenü bzw. mit ?room= gleich „Beitreten“
setInterval(maybeTime,500);render();
if(_resumable){connect(state.room);history.pushState({},'','?room='+state.room);}
window.addEventListener('brettspiele-language-change',()=>{render();});

})();

/* Regel 7: Karten scrollen in sich — beim Phasenwechsel wieder oben beginnen. */
(function(){
  const main=document.querySelector('#gameScreen .layout > main.card');
  let last='';
  setInterval(()=>{ const ph=(typeof state!=='undefined'&&state&&state.phase)||''; if(ph!==last){ last=ph; if(main) main.scrollTop=0; } },400);
})();
