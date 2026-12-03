
(function(){
'use strict';
const GAME='blank-frech';
const $=id=>document.getElementById(id);
// Wiedereinstieg (Neuladen; angemeldet auch nach Absturz in neuem Tab) über BFNetz — die alte ID kommt mit.
const _wieder=window.BFNetz.wiedereinstieg(GAME);
const clientId=(_wieder&&_wieder.id)||sessionStorage.getItem('bf.clientId') || (crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random()));
sessionStorage.setItem('bf.clientId',clientId);
let role='guest', ws=null, connected=false, joinTimer=null, hasCreatedRoom=false, reconnectTimer=null, _botTimer=null;
const params=new URLSearchParams(location.search);
const I18N=window.BFI18N||null;
const tr=(key,vars={},fallback='')=>I18N?.t(key,vars,fallback)??(fallback||key);
function playDrawSound(){window.BrettSounds?.play?.('draw')}

// ===== Card decks =====
// Card content lives in per-language files (decks/<lang>.js) that register into
// window.BFDECKS. The HOST draws every card and ships the resulting TEXT to
// guests via the shared state, so one game always uses a single card language
// (the host's pick) and cross-language play keeps working no matter which UI
// language each guest has. Missing/partial decks fall back to German, then English.
function _decks(){return (typeof window!=='undefined'&&window.BFDECKS)||{};}
function deckLangs(){return Object.keys(_decks());}
function deckLabel(l){return (_decks()[l]&&_decks()[l].label)||l;}
function resolveDeckLang(l){const d=_decks();if(l&&d[l])return l;if(d.de)return 'de';const k=Object.keys(d);return k.length?k[0]:'de';}
function catData(lang,cat){const d=_decks();const pick=o=>(o&&o[cat])?o[cat]:null;return pick(d[lang])||pick(d.de)||pick(d.en)||{prompts:[],answers:[]};}
// Card sets the host can mix & match in the lobby (multi-select).
const DECK_META=[{id:'funny',label:'😄 Lustig & harmlos'},{id:'spicy',label:'🌶️ Frech & anzüglich (18+)'},{id:'dark',label:'🖤 Schwarzer Humor (18+)'}];

// ===== Avatare: Emoji je Spieler, in der Lobby wählbar (p.avatar; sonst fest aus der ID) =====
const AVATARS=['🦊','🐸','🐙','🦄','🐼','🐯','🦝','🐔','🐷','🦖','👽','🤡','👻','🐵','🦉','🐨','🐳','🍑','🌵','💀','🦩','🐌','🥨','🧛'];
function _hashStr(s){let h=0;s=String(s||'');for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h;}
function avatarOf(p){return (p&&AVATARS.includes(p.avatar))?p.avatar:AVATARS[_hashStr(p&&p.id)%AVATARS.length];}
let myAvatar=(()=>{try{const a=localStorage.getItem('bf.avatar');if(AVATARS.includes(a))return a;}catch(e){}return AVATARS[Math.floor(Math.random()*AVATARS.length)];})();
// ===== Kategorie je Karte (Eck-Symbol + Bühnenfarbe) — jeder Client schlägt den Text in den Decks nach =====
const CAT_ICO={funny:'😄',spicy:'🌶️',dark:'🖤'};
let _catMap=null,_catMapLang='';
function cardCat(text){const lang=resolveDeckLang(state.deckLang);if(!_catMap||_catMapLang!==lang){_catMap=new Map();_catMapLang=lang;for(const id of ['funny','spicy','dark']){const d=catData(lang,id);for(const t of [...(d.prompts||[]),...(d.answers||[])])if(!_catMap.has(t))_catMap.set(t,id);}}return _catMap.get(text)||'funny';}
function catIco(text){const c=cardCat(text);return `<span class="cat-ico cat-${c}" aria-hidden="true">${CAT_ICO[c]}</span>`;}
function reduceMotion(){try{return matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){return false}}

const initialState=()=>({phase:'menu',room:'',target:7,round:0,judgeIndex:0,judgeStart:0,prompt:'',players:[],answers:[],winner:null,hands:{},redrawUsed:{},drawPile:[],promptPile:[],usedAnswers:[],usedPrompts:[],rankingOpen:false,publicRoom:false,nextVotes:{},rematchVotes:{},categories:['funny'],deckLang:'de',wins:{},timer:0,deadline:0});
let state=initialState();

function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
// A prompt may contain more than one ____ blank; count them so the player has
// to lay one card per blank (see #pickCard) instead of a single answer.
function blankCount(p){return (String(p||'').match(/____/g)||[]).length||1}
function promptHtml(p){return esc(p).replace(/____/g,'<span class="blank"></span>')}
function fillBlanks(p,cards){let i=0;return esc(p).replace(/____/g,()=>{const c=cards[i++];return c?`<span class="blank filled">${esc(c)}</span>`:'<span class="blank"></span>';})}
// One answer can now be several cards (one per blank); render them joined.
function ansText(a){const c=Array.isArray(a.cards)?a.cards:(a.answer!=null?[a.answer]:[]);return c.map(esc).join(' <span class="ans-sep">·</span> ')}
function toast(m){const t=$('toast');t.textContent=m;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show'),1700)}
function makeRoom(){return window.BFNetz.neuerRaum()}
function nameVal(){return ((menu&&menu.wahl().name)||tr('rollforge.player',{},'Spieler')).trim().slice(0,24)}
/* theme toggle handled by shared assets/game-chrome.js */
function saveSession(){window.BFNetz.merke(GAME,{raum:state.room,rolle:role,id:clientId});window.BFNetz.setzeAdresse(state.room)}
function clearSession(){window.BFNetz.vergiss(GAME)}
function getSavedSession(){return _wieder?{room:_wieder.raum,role:_wieder.rolle}:null}

function wsUrl(){if(location.protocol==='file:')return 'ws://localhost:8787/ws';return (location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws'}
function send(msg){if(ws&&ws.readyState===1){const hostMeta=role==='host'?{public:!!state.publicRoom,hostName:nameVal()}:{};ws.send(JSON.stringify({game:GAME,room:state.room,clientId,name:nameVal(),avatar:myAvatar,...hostMeta,...msg}))}}
function persist(){send({type:'snapshot',snapshot:state})}
function connect(room){state.room=window.BFNetz.norm(room);$('roomOut').textContent=window.BFNetz.zeige(state.room);localStorage.setItem('bf.room',state.room);saveSession();if(ws)try{ws.close()}catch(e){};ws=window.BFNetz.socket({spiel:GAME,raum:state.room,url:wsUrl()});ws.onopen=()=>{connected=true;if(role==='host'&&!hasCreatedRoom){hasCreatedRoom=true;send({type:'create',snapshot:state});}else{send({type:'join'});}if(role!=='host') repeatJoin();};ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(_){return}handle(m)};ws.onstatus=i=>{connected=i.verbunden}}  // Wiederverbinden macht BFNetz
function repeatJoin(){clearInterval(joinTimer);send({type:'joinRequest'});joinTimer=setInterval(()=>{if(state.players.some(p=>p.id===clientId))clearInterval(joinTimer);else send({type:'joinRequest'})},1100)}
function handle(m){if(m.game&&m.game!==GAME)return;if(m.type==='sessionState'&&m.snapshot){clearTimeout(reconnectTimer);reconnectTimer=null;state={...initialState(),...m.snapshot};if(role==='host')persist();render();return} if(m.type==='snapshot'&&m.clientId!==clientId){state={...initialState(),...m.snapshot};render();return} if(role==='host'){ if(m.type==='joinRequest') addPlayer(m.clientId,m.name||'Gast',m.avatar); if(m.type==='avatar') setAvatar(m.clientId,m.avatar); if(m.type==='rename') renamePlayer(m.clientId,m.name); if(m.type==='ready') setReady(m.clientId,m.ready); if(m.type==='playCard') playCard(m.clientId,m.name,m.cardIndexes??m.cardIndex,m.cardTexts??m.cardText); if(m.type==='redrawHand') redrawHand(m.clientId); if(m.type==='choose') chooseWinner(m.answerId); if(m.type==='continueReady') markContinue(m.clientId); if(m.type==='rematchReady') markRematch(m.clientId); }}
function shuffle(arr){for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]]}return arr}
// Which card sets are in play (host choice). Falls back to "funny" so a game
// is never left without cards, and drops unknown ids defensively.
function activeCats(){const ids=DECK_META.map(d=>d.id);const c=(Array.isArray(state.categories)&&state.categories.length?state.categories:['funny']).filter(id=>ids.includes(id));return c.length?c:['funny'];}
function activeAnswers(){const lang=resolveDeckLang(state.deckLang);const out=[];for(const id of activeCats())out.push(...(catData(lang,id).answers||[]));return out.length?out:(catData(lang,'funny').answers||[]);}
function activePrompts(){const lang=resolveDeckLang(state.deckLang);const out=[];for(const id of activeCats())out.push(...(catData(lang,id).prompts||[]));return out.length?out:(catData(lang,'funny').prompts||[]);}
// Piles now hold the actual card/prompt strings (not indices) so they stay
// valid no matter which decks the host mixed together.
// Deck-Zustand: gezogene Karten/Prompts werden in usedAnswers/usedPrompts
// gemerkt, damit im selben Spiel keine Karte/kein Prompt doppelt vorkommt.
// Erst wenn der ganze Stapel einmal durch ist, wird recycelt — Karten, die
// gerade auf einer Hand liegen, bleiben dabei ausgeschlossen (keine Dubletten).
function ensurePiles(){state.drawPile=Array.isArray(state.drawPile)?state.drawPile:[];state.promptPile=Array.isArray(state.promptPile)?state.promptPile:[];state.usedAnswers=Array.isArray(state.usedAnswers)?state.usedAnswers:[];state.usedPrompts=Array.isArray(state.usedPrompts)?state.usedPrompts:[];}
function _cardsInHands(){const s=new Set();for(const id in state.hands){for(const c of state.hands[id]||[])s.add(c);}return s;}
function drawCards(count){ensurePiles();const A=activeAnswers();const out=[];for(let i=0;i<count;i++){if(!state.drawPile.length){const used=new Set(state.usedAnswers),held=_cardsInHands();let pool=A.filter(c=>!used.has(c)&&!held.has(c));if(!pool.length)pool=(state.usedAnswers=[],A.filter(c=>!held.has(c)));if(!pool.length)pool=[...A];state.drawPile=shuffle(pool);}const c=state.drawPile.pop();if(c==null)continue;out.push(c);if(!state.usedAnswers.includes(c))state.usedAnswers.push(c);}return out;}
function drawPrompt(){ensurePiles();const P=activePrompts();if(!state.promptPile.length){const used=new Set(state.usedPrompts);let pool=P.filter(p=>!used.has(p));if(!pool.length)pool=(state.usedPrompts=[],[...P]);state.promptPile=shuffle(pool);}const p=state.promptPile.pop();if(p!=null&&!state.usedPrompts.includes(p))state.usedPrompts.push(p);return p;}
function dealTo(id,count=10){state.hands[id]=drawCards(count)}
function fillHand(id){state.hands[id]=state.hands[id]||[];while(state.hands[id].length<10)state.hands[id].push(...drawCards(1));}
function refillPlayedCards(){const counts={};for(const a of state.answers||[]){const n=Array.isArray(a.cards)?a.cards.length:1;counts[a.playerId]=(counts[a.playerId]||0)+n;}for(const [id,n] of Object.entries(counts)){state.hands[id]=state.hands[id]||[];state.hands[id].push(...drawCards(n));while(state.hands[id].length>10)state.hands[id].shift();}}
function setAvatar(id,a){const p=state.players.find(x=>x.id===id);if(!p||!AVATARS.includes(a)||p.avatar===a)return;p.avatar=a;persist();render();}
function addPlayer(id,name,avatar){if(!state.players.some(p=>p.id===id)){state.players.push({id,name,score:0,...(AVATARS.includes(avatar)?{avatar}:{})});state.redrawUsed[id]=false;dealTo(id,10);persist();render()}}
function currentJudge(){return state.players[state.judgeIndex%Math.max(1,state.players.length)]}
function amJudge(){return currentJudge()?.id===clientId}
function myPlayer(){return state.players.find(p=>p.id===clientId)}
function startHost(){role='host';hasCreatedRoom=false;clearSession();state=initialState();state.deckLang=resolveDeckLang($('deckLangSelect')?.value||document.documentElement.dataset.language||'de');state.target=Math.max(3,Math.min(20,Number(menu.wahl().felder.target)||7));state.categories=selectedCats();state.publicRoom=!!menu.wahl().oeffentlich;state.timer=Number(menu.wahl().felder.timer)||0;state.room=makeRoom();state.phase='lobby';stopPublicRoomsPolling();ensurePiles();addPlayer(clientId,nameVal(),myAvatar);connect(state.room);render();}
function joinRoom(code){role='guest';clearSession();const room=window.BFNetz.norm(code||params.get('room')||'');if(!room)return toast(tr('blank.msg.enterRoom',{},'Raumcode fehlt'));state.phase='lobby';connect(room);render();}
// Return to this game's own menu in-page (instead of leaving the whole site).
// Wired into the shared back button (assets/game-chrome.js) via the hooks
// below. state.room is cleared first (via initialState) so the ws.onclose
// auto-reconnect — setTimeout(()=>state.room&&connect(state.room)) — sees an
// empty room and does not silently rejoin the match we are leaving.
// In-page confirm dialog. The native window.confirm() can be silently
// suppressed (sandboxed iframe without allow-modals, "block dialogs"), which
// returned false and left the back button doing nothing during a live match.
// Falls back to confirm() only when the overlay markup is unavailable.
function gameConfirm(msg,onYes,onNo){
  // Gemeinsames Bestätigen-Fenster der Menü-Bibliothek (assets/menu/menu.js).
  if(window.BFMenu&&window.BFMenu.frage){ window.BFMenu.frage(msg,{gefahr:true}).then(function(ok){ if(ok){ if(onYes) onYes(); } else if(onNo) onNo(); }); return; }
  if(window.confirm(msg)){ if(onYes) onYes(); } else if(onNo) onNo();
}

/* ── Jugendschutz: Sets ab 18 erst nach Altersbestätigung ──────────────────
   Die Einstufung der Seite steht maschinenlesbar in /age-de.xml. Die
   Bestätigung gilt je Browser, nicht je Konto — zum Spielen ist kein Konto
   nötig. Sie wird gemerkt, damit sie nicht jede Runde erneut abgefragt wird. */
const ADULT_DECKS=['spicy','dark'];
const ADULT_KEY='bf.adult.v1';
function adultConfirmed(){try{return localStorage.getItem(ADULT_KEY)==='1'}catch(e){return false}}
function askAdult(onYes,onNo){
  gameConfirm(tr('blank.adult.ask',{},'Diese Kartensets enthalten anzügliche Inhalte und schwarzen Humor und sind für Erwachsene bestimmt. Bist du mindestens 18 Jahre alt?'),
    ()=>{try{localStorage.setItem(ADULT_KEY,'1')}catch(e){}onYes&&onYes();}, onNo);
}
/* Gäste bekommen die Sets des Hosts vorgesetzt, treffen die Auswahl also nie
   selbst — deshalb greift die Abfrage auch hier, einmal je Sitzung und bevor
   die erste Karte zu sehen ist. Wer verneint, landet wieder im Menü. */
let _adultAsked=false;
function adultContentAllowed(){
  if(adultConfirmed())return true;
  const cats=Array.isArray(state.categories)?state.categories:[];
  if(!cats.some(c=>ADULT_DECKS.includes(c)))return true;
  if(state.phase==='menu'||state.phase==='lobby')return true;   // noch keine Karte sichtbar
  if(!_adultAsked){
    _adultAsked=true;
    askAdult(()=>render(),()=>{_adultAsked=false;toast(tr('blank.adult.left',{},'Ohne Bestätigung geht es hier nicht weiter.'));leaveToMenu();});
  }
  return false;
}
function leaveToMenu(){
  state=initialState();
  if(ws){try{ws.close()}catch(e){}ws=null}
  connected=false;hasCreatedRoom=false;role='guest';
  clearInterval(joinTimer);joinTimer=null;
  clearTimeout(reconnectTimer);reconnectTimer=null;
  clearTimeout(_botTimer);_botTimer=null;
  try{clearSession()}catch(e){}
  if(typeof stopPublicRoomsPolling==='function')stopPublicRoomsPolling();
  try{history.replaceState({},'',location.pathname)}catch(e){}
  render();
}
// Shared back button entry point: from a live match, confirm first (via the
// in-page dialog) before discarding the round; from the lobby/ended just go.
// Zurück mitten in der Partie: Spielmenü der Bibliothek (Weiter / Verlassen mit Rückfrage).
function imSpielMenue(msg,onYes){ if(window.BFMenu&&window.BFMenu.imSpiel){ window.BFMenu.imSpiel({frage:msg,verlassen:onYes}); return; } gameConfirm(msg,onYes); }
function backToMainMenu(){
  const live=['answering','judging','reveal'].includes(state.phase);
  if(live) imSpielMenue(tr('blank.confirmMenu',{},'Zurück ins Hauptmenü? Die laufende Partie geht für dich verloren.'),leaveToMenu);
  else leaveToMenu();
}
// Shared back button: from the lobby or a live match it returns to this
// game's own menu (backToMainMenu); only the 'menu' screen counts as the top,
// from which game-chrome then leaves to the site catalogue.
window.__brettBack={
  atTop:()=>state.phase==='menu'&&(!menu||menu.ansicht()==='start'),
  up:()=>{ if(state.phase==='menu'&&menu){ menu.zeige('start'); return; } backToMainMenu(); }
};

// ===== Menü: gemeinsame Bibliothek (assets/menu/) =====
// Name, Bots, Siegpunkte, „öffentlich“ und die Raumliste macht BFMenu; Kartensprache
// und Kartensets (#deckBox) hängen als eigener Baustein in der Lobby.
let menu=null, menuShown=null;
// Avatar-Wahl: eigener Baustein in der Lobby (für Host und Gäste).
const avatarBox=document.createElement('div');avatarBox.className='avatar-picker';
function renderAvatarPicker(){const taken=new Set(state.players.filter(p=>p.id!==clientId).map(avatarOf));const html=AVATARS.map(a=>`<button type="button" class="av-opt${a===myAvatar?' on':''}${taken.has(a)?' taken':''}" data-av="${a}" aria-pressed="${a===myAvatar}">${a}</button>`).join('');if(avatarBox.innerHTML!==html)avatarBox.innerHTML=html;}
avatarBox.addEventListener('click',e=>{const b=e.target.closest('[data-av]');if(!b)return;myAvatar=b.dataset.av;try{localStorage.setItem('bf.avatar',myAvatar)}catch(_e){}if(role==='host')setAvatar(clientId,myAvatar);else{send({type:'avatar',avatar:myAvatar});render();}renderAvatarPicker();});
function createMenu(){
  menu=window.BFMenu.create($('menu'),{
    rahmen:'karte', spiel:GAME, oeffentlich:true,
    titel:'Blank & Frech', untertitel:{key:'blank.lobbyHelp',fallback:'Host erstellt Raum, Gäste treten bei, der Judge wählt die frechste Antwort.'},
    akzent:'#ff5a7a', bots:{min:0,max:5,wert:0},
    felder:[
      {id:'target',typ:'zahl',label:{key:'blank.target',fallback:'Siegpunkte (erster mit so vielen Punkten gewinnt)'},min:3,max:20,wert:7},
      {id:'timer',typ:'auswahl',label:{key:'blank.timer',fallback:'Zeitlimit pro Runde'},optionen:[{wert:'0',text:{key:'blank.timer.off',fallback:'Aus'}},{wert:'45',text:'45 s'},{wert:'60',text:'60 s'},{wert:'90',text:'90 s'}]},
      {id:'decks',typ:'eigen',element:$('deckBox')},   // bringt eigene Beschriftungen mit
      {id:'avatar',typ:'eigen',label:{key:'blank.avatar',fallback:'Dein Avatar'},element:avatarBox}
    ],
    on:{
      erstellen:()=>startHost(),
      beitreten:w=>joinRoom(w.code),
      start:()=>startGame(),
      aendern:w=>{
        if(state.phase!=='lobby') return;
        const me=state.players.find(p=>p.id===clientId);
        if(me&&w.name&&w.name!==me.name){ if(role==='host') renamePlayer(clientId,w.name); else send({type:'rename'}); }
        if(me&&role!=='host'&&!!w.bereit!==!!me.ready) send({type:'ready',ready:!!w.bereit});
        if(role==='host'){
          const t=Math.max(3,Math.min(20,Number(w.felder.target)||7));
          const bn=JSON.stringify(w.botNamen||[]);
          const tm=Number(w.felder.timer)||0;
          if(t!==state.target||tm!==(state.timer||0)||!!w.oeffentlich!==!!state.publicRoom||w.bots!==state.lobbyBots||bn!==JSON.stringify(state.botNames||[])){ state.target=t; state.timer=tm; state.publicRoom=!!w.oeffentlich; state.lobbyBots=w.bots; state.botNames=w.botNamen||[]; persist(); }
        }
      },
      verlassen:()=>leaveToMenu()
    }
  });
}
function renderMenu(){
  const phase=state.phase==='lobby'?'lobby':state.phase==='menu'?'start':null;
  if(phase!==menuShown){ menuShown=phase; if(phase!=='start'||menu.ansicht()!=='beitreten') menu.zeige(phase); }
  $('stage').hidden=!!phase;
  if(phase==='lobby'){ const link=new URL(location.href); link.searchParams.set('room',state.room); menu.lobby({
    raum:state.room, link:link.toString(), istHost:role==='host', oeffentlich:!!state.publicRoom, felder:{target:state.target||7,timer:String(state.timer||0)},
    bots:state.lobbyBots, botNamen:state.botNames,
    hinweis:role==='host'?'Teile den Link. Ab drei Leuten darf die soziale Selbstachtung sinken.':'',
    spieler:state.players.map((p,i)=>({id:p.id,name:p.name,symbol:p.id===clientId?myAvatar:avatarOf(p),bot:p.isBot,ich:p.id===clientId,host:i===0&&!p.isBot,bereit:!!p.ready}))
  }); renderAvatarPicker(); }
}
// Regel 11 (../../assets/SPIELFLAECHE.md): im Spiel nicht scrollen — Raum immer und
// am Handy/Tablet die Spielerliste liegen in der Ausklapp-Leiste (assets/menu/klapp.js).
const klapp=window.BFKlapp&&BFKlapp.leiste($('klappLeiste'),{eintraege:[
  {id:'raum',symbol:'🏠',titel:()=>tr('blank.room',{},'Raum')+' '+($('roomOut').textContent||''),inhalt:document.querySelector('.leftbar'),wann:'immer'},
  {id:'spieler',symbol:'👥',titel:{key:'blank.players',fallback:'Spieler'},inhalt:document.querySelector('.rightbar'),wann:'schmal'}
]});
if(klapp) new MutationObserver(()=>klapp.aktualisiere()).observe($('roomOut'),{childList:true,characterData:true,subtree:true});
// Name im gemeinsamen Menü geändert: der Host trägt ihn in den Spielstand ein.
// Gast drückt „Bereit“ in der Lobby (assets/menu: erst wenn alle bereit sind, kann der Host starten).
function setReady(id,r){const p=state.players.find(x=>x.id===id);if(!p||state.phase!=='lobby'||!!p.ready===!!r)return;p.ready=!!r;persist();render();}
function allReady(){return state.players.every(p=>p.isBot||p.id===clientId||p.ready);}
function renamePlayer(id,name){const p=state.players.find(x=>x.id===id);const n=String(name||'').trim().slice(0,24);if(!p||!n||p.name===n)return;p.name=n;persist();render();}
function stopPublicRoomsPolling(){}   // Raumliste macht jetzt die Menü-Bibliothek
// ===== Card-set (deck) selection in the lobby =====
function selectedCats(){const ids=DECK_META.map(d=>d.id).filter(id=>$('deck-'+id)?.checked);return ids.length?ids:['funny'];}
function syncDeckChecks(){const cats=(Array.isArray(state.categories)&&state.categories.length?state.categories:['funny']);DECK_META.forEach(d=>{const el=$('deck-'+d.id);if(el)el.checked=cats.includes(d.id);});}
function commitDecks(){if(!selectedCats().length){/* never allow zero sets */const f=$('deck-funny');if(f)f.checked=true;}state.categories=selectedCats();if(role==='host')persist();}
function onDeckChange(ev){
  const el=ev&&ev.target;
  const id=el&&el.checked?String(el.id||'').replace(/^deck-/,''):'';
  if(id&&ADULT_DECKS.includes(id)&&!adultConfirmed()){
    // Zustand erst nach der Antwort übernehmen — sonst wäre das Set schon
    // aktiv, während der Dialog noch offen steht.
    askAdult(commitDecks,()=>{el.checked=false;commitDecks();});
    return;
  }
  commitDecks();
}
// Card language selector (host picks; cards then reach every guest via state).
function populateDeckLangSelect(){const sel=$('deckLangSelect');if(!sel)return;const langs=deckLangs();if(!langs.length)return;const cur=sel.value;sel.innerHTML=langs.map(l=>`<option value="${esc(l)}">${esc(deckLabel(l))}</option>`).join('');if(cur)sel.value=cur;}
function syncDeckLangSelect(){const sel=$('deckLangSelect');if(sel)sel.value=resolveDeckLang(state.deckLang);}
function onDeckLangChange(){const sel=$('deckLangSelect');if(!sel)return;state.deckLang=resolveDeckLang(sel.value);if(role==='host')persist();}
function startGame(){if(role!=='host'||!allReady())return;const w=menu.wahl();state.target=Math.max(3,Math.min(20,Number(w.felder.target)||7));state.deckLang=resolveDeckLang($('deckLangSelect')?.value||state.deckLang);state.categories=selectedCats();const botCount=Math.max(0,Math.min(5,Number(w.bots)||0));state.timer=Number(w.felder.timer)||0;state.wins={};state.players=state.players.filter(p=>!p.isBot);const usedAv=new Set(state.players.map(avatarOf));const freeAv=shuffle(AVATARS.filter(a=>!usedAv.has(a)));for(let i=0;i<botCount;i++){const bid='bot-'+(i+1);state.players.push({id:bid,name:(w.botNamen&&w.botNamen[i])||'Bot '+(i+1),score:0,isBot:true,avatar:freeAv[i]||AVATARS[i]});state.redrawUsed[bid]=false;}if(state.players.length<3)return toast(tr('blank.msg.needPlayers',{},'Mindestens 3 Spieler wären weniger traurig'));state.publicRoom=false;/* rebuild the piles + re-deal so the chosen card sets actually apply */state.drawPile=[];state.promptPile=[];state.usedAnswers=[];state.usedPrompts=[];shuffle(state.players);/* Zugreihenfolge zu Spielbeginn zufällig festlegen */state.judgeStart=Math.floor(Math.random()*state.players.length);/* erster Judge immer zufällig */state.players.forEach(p=>{dealTo(p.id,10);state.redrawUsed[p.id]=!!state.redrawUsed[p.id];p.ready=false});nextRound();}
function scheduleBotActions(){clearTimeout(_botTimer);if(role!=='host')return;if(state.phase==='answering'){const judgeId=currentJudge()?.id;const pendingBots=state.players.filter(p=>p.isBot&&p.id!==judgeId&&!state.answers.some(a=>a.playerId===p.id));if(!pendingBots.length)return;const blanks=blankCount(state.prompt);_botTimer=setTimeout(()=>{for(const bot of pendingBots){const hand=state.hands[bot.id]||[];if(hand.length<blanks)continue;const idxs=shuffle([...hand.keys()]).slice(0,blanks);playCard(bot.id,bot.name,idxs,idxs.map(i=>hand[i]));}},800+Math.random()*1200);}else if(state.phase==='judging'){if(currentJudge()?.isBot&&state.answers.length>0){_botTimer=setTimeout(()=>{const pick=state.answers[Math.floor(Math.random()*state.answers.length)];if(pick)chooseWinner(pick.id);},1500);}}}
function nextRound(){pending=[];refillPlayedCards();state.round++; if(state.players.some(p=>p.score>=state.target)){state.phase='ended';state.rematchVotes={};persist();render();return;} state.phase='answering';state.deadline=state.timer>0?Date.now()+state.timer*1000:0;state.answers=[];state.winner=null;state.nextVotes={};state.judgeIndex=((state.judgeStart||0)+state.round-1)%state.players.length;state.prompt=drawPrompt();state.players.forEach(p=>fillHand(p.id));persist();render();}
// Lay one or more cards (one per ____ blank in the prompt). `indexes`/`texts`
// may be a single value (legacy / bots) or arrays for multi-blank prompts.
function playCard(id,name,indexes,texts){if(state.phase!=='answering'||currentJudge()?.id===id)return;if(state.answers.some(a=>a.playerId===id))return;const idxArr=Array.isArray(indexes)?indexes:[indexes];const txtArr=Array.isArray(texts)?texts:[texts];const blanks=blankCount(state.prompt);const hand=state.hands[id]||[];const cards=[],used=[];for(let k=0;k<txtArr.length;k++){const wantText=String(txtArr[k]??'');const wantIdx=Number(idxArr[k]);let pos=-1;if(Number.isInteger(wantIdx)&&hand[wantIdx]===wantText&&!used.includes(wantIdx))pos=wantIdx;else pos=hand.findIndex((c,i)=>c===wantText&&!used.includes(i));if(pos<0)continue;used.push(pos);cards.push(hand[pos]);}
  if(cards.length<blanks)return; // wait for the full set of cards before locking the answer in
  used.sort((a,b)=>b-a).forEach(i=>hand.splice(i,1));state.hands[id]=hand;
  state.answers.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random()),playerId:id,name,cards}); if(state.answers.length>=Math.max(0,state.players.length-1)){shuffle(state.answers);/* Antworten in zufälliger Reihenfolge zeigen */state.phase='judging';} persist();render();}
// Zeitlimit (Lobby-Einstellung): läuft die Uhr ab, legt der Host für alle Säumigen zufällige Karten.
function timeUp(){state.deadline=0;const judgeId=currentJudge()?.id;const blanks=blankCount(state.prompt);for(const p of [...state.players]){if(state.phase!=='answering')break;if(p.id===judgeId||state.answers.some(a=>a.playerId===p.id))continue;const hand=state.hands[p.id]||[];if(hand.length<blanks)continue;const idxs=shuffle([...hand.keys()]).slice(0,blanks);playCard(p.id,p.name,idxs,idxs.map(i=>hand[i]));}if(state.phase==='answering'){persist();render();}}
function updateTimerRing(){const el=$('timerRing');if(!el)return;const total=(state.timer||0)*1000;const left=Math.max(0,(state.deadline||0)-Date.now());const fg=el.querySelector('.tr-fg');if(fg)fg.style.strokeDashoffset=String(100*(1-Math.min(1,total?left/total:0)));el.querySelector('.tr-n').textContent=String(Math.ceil(left/1000));el.classList.toggle('low',left<10000);}
setInterval(()=>{updateTimerRing();if(role==='host'&&state.phase==='answering'&&state.deadline&&Date.now()>state.deadline)timeUp();},250);
function redrawHand(id){if(state.phase!=='answering')return;if(currentJudge()?.id===id)return;if(state.answers.some(a=>a.playerId===id))return;if(state.redrawUsed[id])return;state.hands[id]=drawCards(10);state.redrawUsed[id]=true;persist();render();}
// The reveal no longer auto-advances after a few seconds — the winning card
// used to vanish before everyone could read it. Instead every human player
// clicks "gelesen – weiter" and nextRound() only fires once all have (see
// markContinue/maybeAdvance).
function chooseWinner(answerId){if(state.phase!=='judging')return;const ans=state.answers.find(a=>a.id===answerId);if(!ans)return;const p=state.players.find(p=>p.id===ans.playerId);if(p)p.score++;state.wins=state.wins||{};(state.wins[ans.playerId]=state.wins[ans.playerId]||[]).push({p:state.prompt,c:Array.isArray(ans.cards)?ans.cards:[]});state.winner=answerId;state.deadline=0;state.phase='reveal';state.nextVotes={};persist();render();}

// ===== Multi-card selection (one card per blank) =====
// pending holds the cards the local player has tapped so far this round. Once
// it reaches the prompt's blank count the whole set is submitted at once.
let pending=[],_wobble=-1;
function pickCard(index){if(state.phase!=='answering'||amJudge())return;if(state.answers.some(a=>a.playerId===clientId))return;const hand=state.hands[clientId]||[];const card=hand[index];if(card==null)return;if(pending.some(p=>p.index===index)){pending=pending.filter(p=>p.index!==index);render();return;} // tap again to deselect
  _wobble=index;pending.push({index,text:card});if(pending.length>=blankCount(state.prompt))submitPending();else render();}
function submitPending(){if(!pending.length)return;const from=pending.map(p=>{const el=document.querySelector('#stage [data-card="'+p.index+'"]');return el?{r:el.getBoundingClientRect(),t:p.text}:null}).filter(Boolean);const idx=pending.map(p=>p.index),txt=pending.map(p=>p.text);pending=[];if(role==='host')playCard(clientId,nameVal(),idx,txt);else{send({type:'playCard',cardIndexes:idx,cardTexts:txt});render();}flyCards(from,document.querySelector('#subPile')||document.querySelector('#stage .black-card'));}
function requestRedraw(){if(state.redrawUsed[clientId])return toast(tr('blank.msg.redrawUsed',{},'Handtausch bereits verbraten'));pending=[];if(role==='host')redrawHand(clientId);else send({type:'redrawHand'});}

// ===== "Everyone ready" gates: continue after reveal / rematch after end =====
// Bots never block — only human players have to click. The host is the source
// of truth and advances once all humans have voted.
function humanPlayers(){return state.players.filter(p=>!p.isBot)}
function voteContinue(){if(state.phase!=='reveal')return;state.nextVotes=state.nextVotes||{};state.nextVotes[clientId]=true;if(role==='host')markContinue(clientId);else send({type:'continueReady'});render()}
function markContinue(id){if(state.phase!=='reveal')return;state.nextVotes=state.nextVotes||{};state.nextVotes[id]=true;persist();render();maybeAdvance()}
function maybeAdvance(){if(role!=='host'||state.phase!=='reveal')return;if(humanPlayers().every(p=>state.nextVotes&&state.nextVotes[p.id]))nextRound()}
function voteRematch(){if(state.phase!=='ended')return;state.rematchVotes=state.rematchVotes||{};state.rematchVotes[clientId]=true;if(role==='host')markRematch(clientId);else send({type:'rematchReady'});render()}
function markRematch(id){if(state.phase!=='ended')return;state.rematchVotes=state.rematchVotes||{};state.rematchVotes[id]=true;persist();render();maybeRestart()}
function maybeRestart(){if(role!=='host'||state.phase!=='ended')return;if(humanPlayers().every(p=>state.rematchVotes&&state.rematchVotes[p.id]))doRematch()}
function doRematch(){state.players.forEach(p=>p.score=0);state.wins={};state.round=0;state.answers=[];state.winner=null;state.hands={};state.drawPile=[];state.promptPile=[];state.usedAnswers=[];state.usedPrompts=[];shuffle(state.players);/* neues Spiel → Zugreihenfolge & Deck frisch */state.judgeStart=Math.floor(Math.random()*state.players.length);/* erster Judge immer zufällig */state.redrawUsed={};state.rematchVotes={};state.nextVotes={};state.players.forEach(p=>{state.redrawUsed[p.id]=false;dealTo(p.id,10)});nextRound()}
function copyInvite(){const v=$('inviteInput').value; if(navigator.clipboard)navigator.clipboard.writeText(v).then(()=>toast(tr('blank.msg.linkCopied',{},'Link kopiert'))).catch(fallback); else fallback(); function fallback(){const i=$('inviteInput');i.focus();i.select();document.execCommand('copy');toast(tr('blank.msg.linkCopied',{},'Link kopiert'))}}
// Zieh-Sound zentral & zustandsbasiert: genau EINMAL, wenn eine neue schwarze
// Karte gelegt wird (prompt wechselt) und EINMAL je gelegter Antwort
// (answers wächst). Ersetzt die verstreuten playDrawSound()-Aufrufe, die den
// Ton pro Karten-Tipp UND beim Sperren doppelt auslösten.
let _sndPrompt=null,_sndAnswers=0,_sndInit=false;
function checkDrawSounds(){
  const p=state.prompt||'', a=(state.answers||[]).length;
  if(!_sndInit){_sndInit=true;_sndPrompt=p;_sndAnswers=a;return;}   // Erstzustand/Reconnect ohne Ton
  if(p&&p!==_sndPrompt) playDrawSound();       // neue schwarze Karte
  else if(a>_sndAnswers) playDrawSound();       // eine Antwort wurde gelegt
  _sndPrompt=p;_sndAnswers=a;
}
function render(){ checkDrawSounds(); $('roomOut').textContent=window.BFNetz.zeige(state.room)||'—';$('phaseOut').textContent=phaseLabel(state.phase); if(menu) renderMenu(); syncDeckChecks(); syncDeckLangSelect(); renderPlayers(); renderStage(); updateTimerRing(); scheduleBotActions(); maybeSpeak(); _vNoteUpdate();}
function phaseLabel(p){return ({menu:'Menü',lobby:'Lobby',answering:'Antworten',judging:'Judge',reveal:'Auflösung',ended:'Ende'}[p]||p)}
// Status am Avatar: Denkblase (überlegt), ✔ (fertig), Richter-Perücke, Pokal (Rundensieger).
function playerStatus(p){const ph=state.phase,judge=currentJudge()?.id===p.id;
  if(ph==='lobby')return (p.isBot||p.ready||state.players[0]?.id===p.id)?'ok':'think';
  if(ph==='answering')return judge?'':(state.answers.some(a=>a.playerId===p.id)?'ok':'think');
  if(ph==='judging')return judge?'judge':'';
  if(ph==='reveal'){const w=(state.answers||[]).find(a=>a.id===state.winner);if(w&&w.playerId===p.id)return 'win';return (p.isBot||(state.nextVotes&&state.nextVotes[p.id]))?'ok':'';}
  return '';}
const STATUS_ICO={ok:'✔',judge:'🤔',win:'🏆',think:'<b></b><b></b><b></b>'};
function renderPlayers(){const box=$('playersList');const live=['answering','judging','reveal'].includes(state.phase);const jid=live?currentJudge()?.id:null;
  box.innerHTML=state.players.map(p=>{const st=playerStatus(p);const isJ=jid===p.id;const n=Math.min(p.score||0,7);const stack=Array.from({length:n},(_,k)=>`<i style="--k:${k}"></i>`).join('');
    return `<div class="item pl${p.id===clientId?' active':''}${isJ?' is-judge':''}" data-pid="${esc(p.id)}"><div class="pl-av" aria-hidden="true"><span class="pl-emo">${p.id===clientId&&state.phase==='lobby'?myAvatar:avatarOf(p)}</span>${isJ?'<span class="pl-hat">👨‍⚖️</span>':''}${st?`<span class="pl-st st-${st}">${STATUS_ICO[st]}</span>`:''}</div><div class="pl-main"><strong>${esc(p.name)}${isJ?' <span class="judge">Judge</span>':''}</strong><div class="mini">${(state.hands[p.id]||[]).length} Karten · ${state.redrawUsed[p.id]?'Handtausch weg':'Handtausch offen'}</div></div><div class="pl-score" title="${p.score||0}"><span class="pl-stack">${stack}</span><span class="score">${p.score||0}</span></div></div>`}).join('')||'<p class="muted">Noch niemand am Tisch. Typisch.</p>'}
// Kartendesign: schwarze Fragekarte + weiße Spielkarten mit Marken-Fußzeile.
// render() baut das DOM bei jedem Update neu → Animationsklassen (enter/deal/
// just-won) nur setzen, wenn sich die Signatur wirklich geändert hat.
const _animSig={};
function _animChanged(key,sig){const old=_animSig[key];_animSig[key]=sig;return !!sig&&sig!==old;}
const CARD_TILT=[-1.4,.9,-.6,1.2,-1,.5,-1.2,1.4,-.4,.8];
function cardTilt(i){return CARD_TILT[i%CARD_TILT.length]+'deg'}
function cardBrand(){return `<span class="card-brand"><span aria-hidden="true">★</span> ${esc(String(tr('blank.pageTitle',{},'Blank & Frech')).split(' – ')[0])}</span>`}
function blackCard(html){const enter=_animChanged('p',state.round+'|'+state.prompt);const cat=cardCat(state.prompt);
  let extra='';
  if(state.phase==='answering'){
    // Ablage: je Mitspieler ein Platz, gelegte Antworten liegen verdeckt drauf.
    const need=Math.max(0,state.players.length-1),n=(state.answers||[]).length;const drop=_animChanged('s',state.round+'|'+n)&&n>0;
    extra+=`<div class="sub-pile" id="subPile" title="${n}/${need}">${Array.from({length:need},(_,k)=>`<i class="${k<n?'in':''}${drop&&k===n-1?' drop':''}"></i>`).join('')}<span>${n}/${need}</span></div>`;
    if(state.deadline&&state.timer)extra+=`<div class="timer-ring" id="timerRing" role="timer"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="tr-bg" cx="18" cy="18" r="15.5"/><circle class="tr-fg" cx="18" cy="18" r="15.5" pathLength="100"/></svg><span class="tr-n"></span></div>`;
  }
  return `<div class="black-card cat-${cat}${enter?' enter':''}"><span class="cat-ico cat-${cat}" aria-hidden="true">${CAT_ICO[cat]}</span><div class="prompt">${html}</div>${cardBrand()}${extra}</div>`}
// ===== Effekte: fliegende Karten, Konfetti, Gewinnerkarte zum Punktestapel =====
function flyCards(from,target){if(!from.length||!target||reduceMotion())return;const t=target.getBoundingClientRect();if(!t.width)return;
  from.forEach((f,i)=>{const d=document.createElement('div');d.className='fly-card';d.textContent=f.t;Object.assign(d.style,{left:f.r.left+'px',top:f.r.top+'px',width:f.r.width+'px',height:f.r.height+'px'});document.body.appendChild(d);
    const dx=t.left+t.width/2-(f.r.left+f.r.width/2),dy=t.top+t.height/2-(f.r.top+f.r.height/2);
    const a=d.animate([{transform:'none',opacity:1},{transform:`translate(${dx*.55}px,${dy*.55-40}px) rotate(${(i%2?1:-1)*10}deg) scale(.6)`,opacity:1,offset:.55},{transform:`translate(${dx}px,${dy}px) rotate(${(i%2?1:-1)*20}deg) scale(.12)`,opacity:.15}],{duration:650,delay:i*110,easing:'cubic-bezier(.45,0,.4,1)',fill:'both'});a.onfinish=()=>d.remove();});}
function confetti(x,y,n){if(reduceMotion())return;n=n||90;const box=document.createElement('div');box.className='confetti';box.setAttribute('aria-hidden','true');const cols=['#ff5b65','#ffd166','#57d68d','#65a8ff','#c084fc','#fff7ea','#ff9e57'];
  for(let i=0;i<n;i++){const c=document.createElement('i');const a=Math.random()*Math.PI*2,v=90+Math.random()*300;c.style.cssText=`left:${x}px;top:${y}px;background:${cols[i%cols.length]};--dx:${(Math.cos(a)*v).toFixed(0)}px;--dy:${(Math.sin(a)*v*.8-170).toFixed(0)}px;--rot:${(Math.random()*900-450).toFixed(0)}deg;--t:${(1.2+Math.random()*.9).toFixed(2)}s;width:${(6+Math.random()*6).toFixed(0)}px;height:${(8+Math.random()*9).toFixed(0)}px;border-radius:${Math.random()<.3?'50%':'2px'}`;box.appendChild(c);}
  document.body.appendChild(box);setTimeout(()=>box.remove(),2600);}
function confettiAt(el,n){if(!el)return;const r=el.getBoundingClientRect();if(r.width)confetti(r.left+r.width/2,r.top+r.height/3,n);}
function flyPromptTo(pid){if(reduceMotion())return;const bc=document.querySelector('#stage .black-card');if(!bc)return;
  let tgt=document.querySelector('#playersList [data-pid="'+(window.CSS&&CSS.escape?CSS.escape(pid):pid)+'"] .pl-av');let r=tgt&&tgt.getBoundingClientRect();
  if(!r||!r.width){tgt=document.querySelector('#klappLeiste .bfk-knopf:last-child')||$('klappLeiste');r=tgt&&tgt.getBoundingClientRect();}
  if(!r||!r.width)return;const b=bc.getBoundingClientRect();const d=bc.cloneNode(true);d.removeAttribute('id');d.classList.remove('enter');d.classList.add('fly-black');
  Object.assign(d.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px'});document.body.appendChild(d);
  const dx=r.left+r.width/2-(b.left+b.width/2),dy=r.top+r.height/2-(b.top+b.height/2),sc=Math.max(.05,r.width/b.width);
  const a=d.animate([{transform:'rotate(-.5deg)',opacity:1},{transform:`translate(${dx*.4}px,${dy*.4-70}px) rotate(-14deg) scale(${(.55+sc)/2})`,opacity:1,offset:.45},{transform:`translate(${dx}px,${dy}px) rotate(10deg) scale(${sc})`,opacity:.25}],{duration:950,easing:'cubic-bezier(.45,0,.3,1)',fill:'both'});
  a.onfinish=()=>{d.remove();const av=document.querySelector('#playersList [data-pid="'+(window.CSS&&CSS.escape?CSS.escape(pid):pid)+'"] .pl-av');if(av){av.classList.remove('got-card');void av.offsetWidth;av.classList.add('got-card');}};}
// Bühnenfarbe nach Kategorie der aktuellen Frage (😄 gelb, 🌶️ rot, 🖤 violett).
function setStageCat(){const m=document.querySelector('.layout > main.card');if(!m)return;const live=['answering','judging','reveal'].includes(state.phase)&&state.prompt;if(live)m.dataset.cat=cardCat(state.prompt);else delete m.dataset.cat;}
function renderStage(){const s=$('stage');setStageCat();
  if(!adultContentAllowed()){s.innerHTML=`<div class="center"><div><div class="big">18+</div><p class="muted">${esc(tr('blank.adult.blocked',{},'Dieser Raum spielt mit Kartensets für Erwachsene. Bitte bestätige dein Alter.'))}</p></div></div>`;return}
  if(state.phase==='lobby'){s.innerHTML=`<div><div class="big">Lobby</div><p class="muted">${reconnectTimer?'Verbinde erneut…':role==='host'?'Teile den Link. Ab drei Leuten darf die soziale Selbstachtung sinken.':'Du bist im Raum. Warte auf den Host.'}</p></div>`;return}
  if(state.phase==='answering'){
    const submitted=state.answers.some(a=>a.playerId===clientId);const judge=amJudge();const hand=state.hands[clientId]||[];
    const blanks=blankCount(state.prompt);const picked=pending.map(p=>p.text);
    const promptShow=pending.length?fillBlanks(state.prompt,picked):promptHtml(state.prompt);
    let body;
    if(judge)body='<p class="muted">Du bist Judge. Keine Karte legen, nur später gnadenlos urteilen.</p>';
    else if(submitted)body='<p class="muted">Karte liegt. Jetzt so tun, als wäre das genau die richtige Entscheidung gewesen.</p>';
    else{
      const hint=blanks>1?`<div class="pick-hint">Diese Karte hat ${blanks} Lücken – wähle ${blanks} Karten nacheinander. ${pending.length}/${blanks} gewählt.</div>`:'';
      const deal=_animChanged('h',state.round+'|'+hand.join('|'));
      const cards=hand.map((c,i)=>{const no=pending.findIndex(p=>p.index===i)+1;return `<button class="white-card ${no?'chosen':''}${_wobble===i?' wobble':''}" data-card="${i}" style="--i:${i};--r:${cardTilt(i)}"><span class="wc-t">${esc(c)}</span>${no&&blanks>1?`<span class="pick-no">${no}</span>`:catIco(c)}${cardBrand()}</button>`}).join('');_wobble=-1;
      body=`${hint}<div class="hand-actions"><button class="secondary" id="redrawBtn" ${state.redrawUsed[clientId]?'disabled':''}>Hand abwerfen & neu ziehen</button><span class="muted">Einmal pro Partie. Danach ist Schluss mit Karten-Wellness.</span></div><div class="hand-grid${deal?' deal':''}">${cards}</div>`;
    }
    s.innerHTML=`<div style="width:100%"><div class="phase-tag">Runde ${state.round} · ${esc(currentJudge()?.name||'Judge')} urteilt · erster mit ${state.target} Punkten gewinnt</div>${blackCard(promptShow)}${body}</div>`;
    s.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>pickCard(Number(b.dataset.card)));
    $('redrawBtn')?.addEventListener('click',requestRedraw);
    return;
  }
  if(state.phase==='judging'||state.phase==='reveal'){
    const judge=amJudge();
    const flip=_animChanged('a',state.round+'|'+state.answers.map(a=>a.id).join('|'));
    const won=state.phase==='reveal'&&state.winner?_animChanged('w',state.round+'|'+state.winner):false;
    const answersHtml=state.answers.map((a,i)=>{const w=state.winner===a.id;const c0=(Array.isArray(a.cards)?a.cards[0]:a.answer)||'';return `<div class="answer-card ${w?'winner':''}${w&&won?' just-won':''}${flip?' flip':''}" style="--i:${i};--r:${cardTilt(i+3)}">${flip?'<div class="card-back" aria-hidden="true"><span>★</span></div>':''}${w?'<span class="win-badge" aria-hidden="true">👑</span>':''}${w?`<span class="stamp${won?' slam':''}">${esc(tr('blank.stamp',{},'Frechste Antwort!'))}</span>`:''}${w?'':catIco(c0)}<span class="wc-t">${ansText(a)}</span><div class="card-foot">${cardBrand()}${state.phase==='judging'&&judge?`<button class="good" data-pick="${a.id}">Gewinnt</button>`:''}${state.phase==='reveal'?`<span class="card-by">${esc(a.name)}</span>`:''}</div></div>`}).join('');
    let footer='';
    if(state.phase==='reveal'){
      const humans=humanPlayers();const ready=humans.filter(p=>state.nextVotes&&state.nextVotes[p.id]).length;const iReady=!!(state.nextVotes&&state.nextVotes[clientId]);
      footer=`<div class="continue-box"><button class="good" id="continueBtn" ${iReady?'disabled':''}>${iReady?'Warte auf die anderen…':'Gelesen – weiter'}</button><span class="muted">${ready}/${humans.length} bereit</span></div>`;
    }
    s.innerHTML=`<div style="width:100%"><div class="phase-tag">Judge-Zeit</div>${blackCard(promptHtml(state.prompt))}<div class="list${state.phase==='reveal'?' revealed':''}" style="margin-top:18px">${answersHtml}</div>${footer}</div>`;
    s.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>role==='host'?chooseWinner(b.dataset.pick):send({type:'choose',answerId:b.dataset.pick}));
    if(won){const wa=state.answers.find(a=>a.id===state.winner);const el=s.querySelector('.answer-card.winner');setTimeout(()=>confettiAt(el,110),380);if(wa)setTimeout(()=>flyPromptTo(wa.playerId),1300);}
    $('continueBtn')?.addEventListener('click',voteContinue);
    return;
  }
  if(state.phase==='ended'){
    const ranking=[...state.players].sort((a,b)=>b.score-a.score);
    const champ=ranking[0];const iWon=!!(champ&&champ.id===clientId);
    const humans=humanPlayers();const ready=humans.filter(p=>state.rematchVotes&&state.rematchVotes[p.id]).length;const iReady=!!(state.rematchVotes&&state.rematchVotes[clientId]);
    const medals=['🥇','🥈','🥉'];
    const pod=[1,0,2].filter(i=>ranking[i]).map(i=>{const p=ranking[i];const w=(state.wins&&state.wins[p.id])||[];const best=w[w.length-1];return `<div class="pod pod-${i+1}${p.id===clientId?' me':''}" style="--d:${[2,0,1][i]}"><div class="pod-av">${avatarOf(p)}${i===0?'<span class="pod-crown">👑</span>':''}</div><div class="pod-name">${esc(p.name)}</div>${best?`<div class="pod-card" title="${esc(tr('blank.lastWin',{},'Letzte Siegerkarte'))}">${fillBlanks(best.p,best.c)}</div>`:''}<div class="pod-block"><span>${medals[i]}</span><b>${p.score}</b></div></div>`}).join('');
    const rest=ranking.slice(3);const party=_animChanged('e',state.round+'|'+(champ?champ.id:''));
    s.innerHTML=`<div class="victory" style="width:min(820px,100%)"><div class="phase-tag" style="font-size:15px">Siegerehrung</div><div class="champ-sub">${esc(champ?champ.name:'—')} ${iWon?'– du gewinnst':'gewinnt'} mit ${champ?champ.score:0} Punkten!</div><div class="podium${party?' rise':''}">${pod}</div>${rest.length?`<ol class="ranking" start="4">${rest.map((p,i)=>`<li><span>${i+4}. ${avatarOf(p)} ${esc(p.name)}</span><strong>${p.score}</strong></li>`).join('')}</ol>`:''}<div class="continue-box"><button class="good" id="againBtn" ${iReady?'disabled':''}>${iReady?'Warte auf die anderen…':'Neue Runde spielen'}</button><span class="muted">${ready}/${humans.length} wollen nochmal – alle müssen zustimmen</span></div><div class="endmenu"><button class="secondary" id="toMenuBtn">Zurück ins Hauptmenü</button></div></div>`;
    if(party)setTimeout(()=>confettiAt(s.querySelector('.pod-1'),160),700);
    $('againBtn')?.addEventListener('click',voteRematch);
    $('toMenuBtn')?.addEventListener('click',backToMainMenu);
    return;
  }
  s.innerHTML='<div><div class="big">Blank<br>& Frech</div><p class="muted">Raum erstellen oder beitreten.</p></div>';}

// ===== Humorvolle Sprachausgabe ==========================================
// Liest den Lückentext (Setup) und die Gewinnerkarte (Pointe) laut vor — in
// der Kartensprache des Hosts (state.deckLang), also automatisch in allen acht
// Deck-Sprachen. Komödiantisches Timing: Kunstpause an der Lücke, höhere
// Tonlage + langsameres Tempo für die Pointe, rotierende freche Ansagen und
// eine kurze Reaktion hinterher. Jeder Client liest für sich vor; per 🔊 im
// Header abschaltbar (Einstellung wird gemerkt).
const _synth = window.speechSynthesis || null;
let voiceOn = (()=>{try{return (localStorage.getItem('bf.voice')||'1')==='1'}catch(e){return true}})();
// Lautstärke der Sprachausgabe (0..1), pro Gerät gespeichert.
let _voiceVol = (()=>{try{const v=parseFloat(localStorage.getItem('bf.voiceVol'));return isNaN(v)?1:Math.min(1,Math.max(0,v))}catch(e){return 1}})();
// Manuell gewählte Stimme je Vorlese-Sprache (lokal pro Gerät, {lang: voiceURI})
let _voiceSel=(()=>{try{return JSON.parse(localStorage.getItem('bf.voiceSel')||'{}')||{}}catch(e){return {}}})();
// Grund-Tempo der Sprachausgabe: >1 = schneller. Standard-TTS bei 1.0 klingt langsam/roboterhaft;
// ein leicht erhöhtes Tempo wirkt natürlicher. Skaliert alle Teil-Raten (deren Variation bleibt erhalten).
const VOICE_RATE=1.2;
const _voicePhrases={
  de:{set:["Neue Runde. Füll die Lücke:","Achtung, Denksport:","Bitte ergänzen:"],win:["Und die Gewinnerkarte:","Die frechste Antwort:","Der Sieger des schlechten Geschmacks:"],react:["Autsch.","Grenzwertig.","Haha, gnadenlos.","Na dann Prost."]},
  en:{set:["New round. Fill the blank:","Brain time, complete this:","Please fill in:"],win:["And the winning card:","The cheekiest answer:","Champion of bad taste:"],react:["Ouch.","Bold move.","Ha, merciless.","Cheers to that."]},
  fr:{set:["Nouvelle manche. Complétez :","Attention, à trous :","À vous de compléter :"],win:["Et la carte gagnante :","La réponse la plus culottée :","Le champion du mauvais goût :"],react:["Aïe.","Audacieux.","Ha, sans pitié.","Santé."]},
  es:{set:["Nueva ronda. Rellena el hueco:","Atención, completa esto:","A rellenar:"],win:["Y la carta ganadora:","La respuesta más descarada:","Campeón del mal gusto:"],react:["Ay.","Qué atrevido.","Ja, sin piedad.","Salud."]},
  it:{set:["Nuovo round. Riempi lo spazio:","Attenzione, completa:","Da completare:"],win:["E la carta vincente:","La risposta più sfacciata:","Campione del cattivo gusto:"],react:["Ahia.","Che coraggio.","Ah, senza pietà.","Salute."]},
  ru:{set:["Новый раунд. Заполни пропуск:","Внимание, дополни:","Заполните:"],win:["И карта-победитель:","Самый дерзкий ответ:","Чемпион дурного вкуса:"],react:["Ай.","Смело.","Ха, беспощадно.","Ну за это."]},
  zh:{set:["新一轮，填空：","注意，请补全：","请填空："],win:["获胜卡牌：","最毒舌的答案：","低级趣味冠军："],react:["哎哟。","够大胆。","哈，毫不留情。","干杯。"]},
  ja:{set:["新しいラウンド。穴を埋めて：","さあ、埋めましょう：","空欄を埋めて："],win:["優勝カードは：","一番きわどい答え：","悪趣味チャンピオン："],react:["いてっ。","攻めるね。","容赦ないね。","乾杯。"]}
};
function _phr(lang,kind){const t=_voicePhrases[lang]||_voicePhrases.en;const a=t[kind]||[];return a.length?a[Math.floor(Math.random()*a.length)]:'';}
function _bcp(lang){return ({de:'de-DE',en:'en-US',fr:'fr-FR',es:'es-ES',it:'it-IT',ru:'ru-RU',zh:'zh-CN',ja:'ja-JP'})[lang]||lang;}
function _voiceScore(v,lang){let s=0;const n=(v.name||'').toLowerCase();if(new RegExp('^'+lang,'i').test(v.lang||''))s+=5;if(/natural|neural|online|premium|enhanced/.test(n))s+=6;if(/google/.test(n))s+=3;if(v.localService===false)s+=2;return s;}
let _voiceFor={};
function pickVoice(lang){if(!_synth)return null;const all=_synth.getVoices()||[];if(!all.length)return null;/* Stimmen noch nicht geladen → nicht cachen */const sel=_voiceSel[lang];if(sel){const v=all.find(x=>x.voiceURI===sel);if(v)return v;}if(lang in _voiceFor)return _voiceFor[lang];const match=all.filter(v=>new RegExp('^'+lang,'i').test(v.lang||''));const pool=(match.length?match:all).slice().sort((a,b)=>_voiceScore(b,lang)-_voiceScore(a,lang));return (_voiceFor[lang]=pool[0]||null);}
if(_synth){try{_synth.addEventListener('voiceschanged',()=>{_voiceFor={};});}catch(e){}}
// Chrome/Safari-Bug: ein speak() direkt nach cancel() beginnt oft mitten im Satz,
// weil die Sprach-Queue noch nicht geleert ist. Eine kurze Pause nach dem Abbruch behebt das.
let _speakTimer=null;
function _afterCancel(fn){if(_speakTimer){clearTimeout(_speakTimer);_speakTimer=null;}try{_synth&&_synth.cancel()}catch(e){}_speakTimer=setTimeout(()=>{_speakTimer=null;fn();},180);}
function speakSeq(parts,lang){if(!_synth||!voiceOn)return;const voice=pickVoice(lang);_afterCancel(()=>{let i=0;const next=()=>{if(i>=parts.length)return;const p=parts[i++];if(!p||!p.text){next();return;}const u=new SpeechSynthesisUtterance(p.text);u.lang=(voice&&voice.lang)||_bcp(lang);if(voice)u.voice=voice;u.rate=Math.min(2,(p.rate||1)*VOICE_RATE);u.pitch=p.pitch||1;u.volume=_voiceVol;u.onend=next;u.onerror=next;try{_synth.speak(u)}catch(e){next()}};try{_synth.resume()}catch(e){}next();});}
function cancelSpeech(){_vStop();if(_speakTimer){clearTimeout(_speakTimer);_speakTimer=null;}if(_synth){try{_synth.cancel()}catch(e){}}}
/* Server-Stimme (2026-10-20): vorab auf dem Server erzeugte MP3s (Piper) unter
   voice/<lang>/<hash>.mp3, Liste in voice/<lang>/index.json. Erzeugt mit
   .uploads/sprache/erzeugen.mjs — dessen vHash() MUSS gleich _vHash() sein.
   Fehlt die Sprache oder eine Datei, liest wie bisher der Browser vor (speakSeq).
   Abgespielt über WebAudio: nach dem ersten Tippen freigeschaltet, spätere Ansagen
   (vom Netz ausgelöst, ohne Geste) laufen dann auch am iPhone. */
function _vNorm(t){return String(t||'').replace(/\s+/g,' ').trim();}
function _vHash(t){t=_vNorm(t);let h=0x811c9dc5;for(let i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}return h.toString(16).padStart(8,'0');}
const _vIdx={};
function _vIndex(lang){return _vIdx[lang]||(_vIdx[lang]=fetch('voice/'+lang+'/index.json?v='+VOICE_FILES_V).then(r=>r.ok?r.json():null).then(a=>Array.isArray(a)?new Set(a):null).catch(()=>null));}
const VOICE_FILES_V='20261020';
let _vAc=null,_vGain=null,_vRun=0,_vSrcs=[];
function _vCtx(){if(!_vAc){const C=window.AudioContext||window.webkitAudioContext;if(!C)return null;try{_vAc=new C();_vGain=_vAc.createGain();_vGain.gain.value=_voiceVol;_vGain.connect(_vAc.destination);}catch(e){_vAc=null;return null;}}return _vAc;}
['pointerdown','touchend','keydown'].forEach(ev=>document.addEventListener(ev,()=>{const c=_vCtx();if(c&&c.state!=='running')c.resume().catch(()=>{});},{capture:true,passive:true}));
function _vLoad(lang,h){return fetch('voice/'+lang+'/'+h+'.mp3?v='+VOICE_FILES_V).then(r=>{if(!r.ok)throw new Error(r.status);return r.arrayBuffer();}).then(b=>new Promise((ok,no)=>_vCtx().decodeAudioData(b,ok,no)));}
function _vStop(){_vRun++;_vSrcs.forEach(x=>{try{x.stop()}catch(e){}});_vSrcs=[];}
/* parts: [{text, gap}] — true, wenn alle Teile als Datei vorliegen und abgespielt werden. */
async function _vSpeak(parts,lang){
  const idx=await _vIndex(lang);if(!idx)return false;
  const hs=parts.map(p=>_vHash(p.text));if(hs.some(h=>!idx.has(h)))return false;
  const c=_vCtx();if(!c)return false;
  const run=_vRun;
  let bufs;try{bufs=await Promise.all(hs.map(h=>_vLoad(lang,h)));}catch(e){return false;}
  if(run!==_vRun)return true;
  if(c.state!=='running'){try{await c.resume()}catch(e){}}
  _vGain.gain.value=_voiceVol;let t=c.currentTime+0.05;
  _vSrcs=bufs.map((b,i)=>{const x=c.createBufferSource();x.buffer=b;x.connect(_vGain);x.start(t);t+=b.duration+(parts[i].gap!=null?parts[i].gap:0.15);return x;});
  return true;
}
/* Server-Datei, sonst Browser-Stimme. srv: [{text,gap}], fallback: Teile für speakSeq. */
function speakBest(srv,fallback,lang){
  if(!voiceOn)return;
  cancelSpeech();const run=_vRun;
  _vSpeak(srv,lang).then(ok=>{if(!ok&&run===_vRun)speakSeq(fallback,lang);});
}
const _vHatText=/[\p{L}\p{N}]/u;
/* Hinweis „KI-generiert“ nur zeigen, wenn die Kartensprache Server-Dateien hat (sonst liest der Browser vor). */
function _vNoteUpdate(){const lang=_bfCurLang();_vIndex(lang).then(idx=>{const on=!!(idx&&idx.size)&&lang===_bfCurLang();document.querySelectorAll('.ai-note').forEach(el=>{el.hidden=!on;});});}
// Lücke → gesprochene Kunstpause; bei der Pointe → die tatsächlichen Karten.
function _speakBlanks(p){return String(p||'').replace(/____/g,' … ')}
function _speakFill(p,cards){let i=0;return String(p||'').replace(/____/g,()=>{const c=cards[i++];return c?('„'+c+'“'):' … ';})}
let _spokeSig='';
function maybeSpeak(){
  if(!voiceOn)return;
  const lang=resolveDeckLang(state.deckLang);
  if(state.phase==='answering'&&state.prompt){
    const sig='a'+state.round;
    if(sig!==_spokeSig){_spokeSig=sig;
      const set=_phr(lang,'set');
      speakBest([{text:set,gap:0.3},{text:_speakBlanks(state.prompt)}],
        [{text:set,rate:1.02,pitch:1.06},{text:_speakBlanks(state.prompt),rate:0.98,pitch:1.0}],lang);
    }
  }else if(state.phase==='reveal'&&state.winner){
    const sig='r'+state.round+':'+state.winner;
    if(sig!==_spokeSig){_spokeSig=sig;
      const ans=(state.answers||[]).find(a=>a.id===state.winner);
      const cards=ans?(Array.isArray(ans.cards)?ans.cards:(ans.answer!=null?[ans.answer]:[])):[];
      const win=_phr(lang,'win'),react=_phr(lang,'react');
      // Server-Fassung: Frageteile und Antwortkarten sind eigene Dateien, abwechselnd abgespielt.
      const srv=[{text:win,gap:0.35}];
      String(state.prompt||'').split('____').forEach((seg,i)=>{if(_vHatText.test(seg))srv.push({text:seg,gap:0.12});if(cards[i]!=null&&_vNorm(cards[i]))srv.push({text:cards[i],gap:0.12});});
      srv[srv.length-1].gap=0.45;srv.push({text:react});
      speakBest(srv,[{text:win,rate:0.98,pitch:1.16},{text:_speakFill(state.prompt,cards),rate:0.95,pitch:1.24},{text:react,rate:1.0,pitch:1.12}],lang);
    }
  }else if(state.phase==='menu'||state.phase==='lobby'||state.phase==='ended'){
    _spokeSig='';   // zurücksetzen, damit die nächste Partie wieder vorgelesen wird
  }
}
/* Sprachausgabe-Einstellungen (⚙): jeder Client steuert seine eigene Ausgabe —
   An/Aus + Stimmenauswahl je Vorlese-Sprache, lokal pro Gerät gemerkt. */
function _bfVoicesFor(lang){
  if(!_synth)return [];
  const all=_synth.getVoices()||[];
  const match=all.filter(v=>new RegExp('^'+lang,'i').test(v.lang||''));
  return (match.length?match:all).slice().sort((a,b)=>_voiceScore(b,lang)-_voiceScore(a,lang));
}
function _bfCurLang(){try{return resolveDeckLang(state&&state.deckLang);}catch(e){return 'de';}}
function populateVoiceSelectBF(){
  const sel=$('voiceSelectBF');if(!sel)return;
  const lang=_bfCurLang();
  const list=_bfVoicesFor(lang);
  sel.innerHTML='';
  const auto=document.createElement('option');
  auto.value='';auto.textContent=tr('blank.voice.auto',{},'Automatisch');
  sel.appendChild(auto);
  list.forEach(v=>{const o=document.createElement('option');o.value=v.voiceURI;o.textContent=v.name+' ('+v.lang+')';sel.appendChild(o);});
  const chosen=_voiceSel[lang]||'';
  sel.value=(chosen&&list.some(v=>v.voiceURI===chosen))?chosen:'';
  const lab=document.querySelector('label[for="voiceSelectBF"]');
  _vIndex(lang).then(idx=>{const srv=!!(idx&&idx.size);sel.style.display=srv?'none':'';if(lab)lab.style.display=srv?'none':'';});
}
function _bfSoundBtn(){const s=document.querySelector('.bs-ico');return s?(s.closest('button')||s.parentElement):null;}
function updateVoiceButtonBF(){const ico=voiceOn?'🔊':'🔇';const b=$('voiceSettingsBtn');if(b)b.textContent=ico;const s=document.querySelector('.bs-ico');if(s)s.textContent=ico;}
function openVoiceSettings(){
  const ov=$('voiceSettingsOverlay');if(!ov)return;
  const chk=$('voiceOnChk');if(chk)chk.checked=voiceOn;
  const vol=$('voiceVolBF');if(vol)vol.value=_voiceVol;
  populateVoiceSelectBF();
  ov.removeAttribute('hidden');
}
function closeVoiceSettings(){$('voiceSettingsOverlay')?.setAttribute('hidden','');}
/* Sound-/Sprach-Menü über den geteilten Chrome-Sound-Button (.bs-ico) öffnen statt über einen eigenen Button.
   Klick wird in der Capture-Phase abgefangen und gestoppt, damit die ursprüngliche Mute-Funktion nicht zusätzlich auslöst. */
document.addEventListener('click',function(e){const t=e.target;const b=t&&t.closest?t.closest('button'):null;if(b&&b.querySelector&&b.querySelector('.bs-ico')){e.stopImmediatePropagation();e.preventDefault();openVoiceSettings();}},true);
function _bfLabelSoundBtn(){const b=_bfSoundBtn();if(!b)return;const l=tr('blank.voice.settings',{},'Sprachausgabe');try{b.setAttribute('aria-label',l);b.setAttribute('title',l);}catch(_e){}}
_bfLabelSoundBtn();
$('voiceSettingsBtn')?.addEventListener('click',openVoiceSettings);
$('voiceCloseBtn')?.addEventListener('click',closeVoiceSettings);
$('voiceSettingsOverlay')?.addEventListener('click',e=>{if(e.target.id==='voiceSettingsOverlay')closeVoiceSettings();});
$('voiceOnChk')?.addEventListener('change',e=>{voiceOn=!!e.target.checked;try{localStorage.setItem('bf.voice',voiceOn?'1':'0')}catch(_e){}updateVoiceButtonBF();if(!voiceOn)cancelSpeech();else{_spokeSig='';maybeSpeak();}});
$('voiceVolBF')?.addEventListener('input',e=>{_voiceVol=Math.min(1,Math.max(0,parseFloat(e.target.value)||0));if(_vGain)_vGain.gain.value=_voiceVol;try{localStorage.setItem('bf.voiceVol',String(_voiceVol))}catch(_e){}});
$('voiceVolBF')?.addEventListener('change',()=>{if(voiceOn)_voiceTestBF();});
updateVoiceButtonBF();
$('voiceSelectBF')?.addEventListener('change',e=>{const lang=_bfCurLang();const uri=e.target.value;if(uri)_voiceSel[lang]=uri;else delete _voiceSel[lang];delete _voiceFor[lang];try{localStorage.setItem('bf.voiceSel',JSON.stringify(_voiceSel))}catch(_e){}});
function _voiceTestBF(){const lang=_bfCurLang();const t=_phr(lang,'set')||'Test';cancelSpeech();const run=_vRun;
  _vSpeak([{text:t}],lang).then(ok=>{if(ok||run!==_vRun||!_synth)return;const v=pickVoice(lang);_afterCancel(()=>{const u=new SpeechSynthesisUtterance(t);u.lang=(v&&v.lang)||_bcp(lang);if(v)u.voice=v;u.rate=VOICE_RATE;u.volume=_voiceVol;try{_synth.resume()}catch(_e){}try{_synth.speak(u)}catch(_e){}});});}
$('voiceTestBF')?.addEventListener('click',_voiceTestBF);

DECK_META.forEach(d=>{const el=$('deck-'+d.id);if(el)el.onchange=onDeckChange;});populateDeckLangSelect();{const dl=$('deckLangSelect');if(dl)dl.onchange=onDeckLangChange;}
/* Name (auch der Kontoname) kommt aus der gemeinsamen Menü-Bibliothek. */
createMenu();(function(){const sess=getSavedSession();if(sess&&sess.room){role=sess.role||'guest';hasCreatedRoom=true;state.phase='lobby';reconnectTimer=setTimeout(()=>{reconnectTimer=null;state=initialState();clearSession();render();},15000);connect(sess.room);}render();}());
window.addEventListener('brettspiele-language-change',()=>{if($('voiceSettingsOverlay')&&!$('voiceSettingsOverlay').hasAttribute('hidden'))populateVoiceSelectBF();_bfLabelSoundBtn();render();});

})();

/* Regel 7: Die Karten scrollen in sich. Beim Phasenwechsel (Lobby → Runde →
   Wertung …) wieder oben beginnen, sonst bleibt die Scrollposition der Lobby
   stehen und die neue Karte erscheint halb abgeschnitten. */
(function () {
  const out = document.getElementById('phaseOut');
  const main = document.querySelector('.layout > main.card');
  if (!out || !main) return;
  let last = out.textContent;
  new MutationObserver(() => {
    if (out.textContent === last) return;
    last = out.textContent;
    main.scrollTop = 0;
  }).observe(out, { childList: true, characterData: true, subtree: true });
})();
