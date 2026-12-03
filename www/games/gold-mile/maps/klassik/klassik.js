/* Klassische Goldmeile — die ausgelieferte Standard-Karte für „Goldmeile".
   Registriert sich selbst in window.GM_MAPS und wird VOR dem Hauptskript geladen
   (siehe <script> in index.html). Feldzahl ist beliebig; das Spiel verteilt die
   Felder gleichmäßig auf den Rundkurs. Feldformat siehe README unten.

   Straße:   {type:'street', k, name, group, price, rent:[Grund,H1,H2,H3,H4,Hotel], house, mort, ico?}
   Bahnhof:  {type:'station', k, name, price, mort, ico}
   Werk:     {type:'utility', k, name, price, mort, ico}
   Sonder:   {type:'go'|'jail'|'parking'|'gotojail'|'tax'|'ereignis'|'gemeinschaft', k, name, ico, amount?}
   `k` = i18n-Schlüssel (Feldname je Sprache, aus i18n/<lang>.js); `name` = deutscher Fallback.
   `house` = Haus-/Hotelpreis der Gruppe (braun/hellblau 50, magenta/orange 100,
   rot/gelb 150, gruen/blau 200). */
(function (g) {
  g.GM_MAPS = g.GM_MAPS || {};
  g.GM_MAPS["klassik"] = {
    id: "klassik",
    builtin: true,
    name: { de: "Klassische Goldmeile", en: "Classic Gold Mile", fr: "Mille d'Or classique",
            es: "Milla de Oro clásica", it: "Miglio d'Oro classico", ru: "Классическая Золотая миля",
            zh: "经典黄金大道", ja: "クラシック・ゴールドマイル" },
    board: [
      { type:'go', name:'START', ico:'⭐', k:'gm.field.start' },
      { type:'street', name:'Kupfergasse', group:'braun', price:60, rent:[2,10,30,90,160,250], house:50, mort:30, k:'gm.field.kupfergasse' },
      { type:'gemeinschaft', name:'Gemeinschaft', ico:'🎁', k:'gm.field.gemeinschaft' },
      { type:'street', name:'Rußweg', group:'braun', price:60, rent:[4,20,60,180,320,450], house:50, mort:30, k:'gm.field.russweg' },
      { type:'tax', name:'Einkommensteuer', amount:200, ico:'💰', k:'gm.field.est' },
      { type:'station', name:'Nordbahnhof', price:200, mort:100, ico:'🚉', k:'gm.field.bhfNord' },
      { type:'street', name:'Nebelallee', group:'hellblau', price:100, rent:[6,30,90,270,400,550], house:50, mort:50, k:'gm.field.nebelallee' },
      { type:'ereignis', name:'Ereignis', ico:'❓', k:'gm.field.ereignis' },
      { type:'street', name:'Möwenplatz', group:'hellblau', price:100, rent:[6,30,90,270,400,550], house:50, mort:50, k:'gm.field.moewenplatz' },
      { type:'street', name:'Tauweg', group:'hellblau', price:120, rent:[8,40,100,300,450,600], house:50, mort:60, k:'gm.field.tauweg' },
      { type:'jail', name:'Gefängnis', ico:'🚔', k:'gm.field.gefaengnis' },
      { type:'street', name:'Rosenhof', group:'magenta', price:140, rent:[10,50,150,450,625,750], house:100, mort:70, k:'gm.field.rosenhof' },
      { type:'utility', name:'Elektrizitätswerk', price:150, mort:75, ico:'💡', k:'gm.field.ework' },
      { type:'street', name:'Malvenstraße', group:'magenta', price:140, rent:[10,50,150,450,625,750], house:100, mort:70, k:'gm.field.malvenstrasse' },
      { type:'street', name:'Fliederring', group:'magenta', price:160, rent:[12,60,180,500,700,900], house:100, mort:80, k:'gm.field.fliederring' },
      { type:'station', name:'Ostbahnhof', price:200, mort:100, ico:'🚉', k:'gm.field.bhfOst' },
      { type:'street', name:'Ambergasse', group:'orange', price:180, rent:[14,70,200,550,750,950], house:100, mort:90, k:'gm.field.ambergasse' },
      { type:'gemeinschaft', name:'Gemeinschaft', ico:'🎁', k:'gm.field.gemeinschaft' },
      { type:'street', name:'Kupferberg', group:'orange', price:180, rent:[14,70,200,550,750,950], house:100, mort:90, k:'gm.field.kupferberg' },
      { type:'street', name:'Bernsteinweg', group:'orange', price:200, rent:[16,80,220,600,800,1000], house:100, mort:100, k:'gm.field.bernsteinweg' },
      { type:'parking', name:'Park and Ride', ico:'🅿️', k:'gm.field.parken' },
      { type:'street', name:'Rubinstraße', group:'rot', price:220, rent:[18,90,250,700,875,1050], house:150, mort:110, k:'gm.field.rubinstrasse' },
      { type:'ereignis', name:'Ereignis', ico:'❓', k:'gm.field.ereignis' },
      { type:'street', name:'Karminplatz', group:'rot', price:220, rent:[18,90,250,700,875,1050], house:150, mort:110, k:'gm.field.karminplatz' },
      { type:'street', name:'Zinnoberweg', group:'rot', price:240, rent:[20,100,300,750,925,1100], house:150, mort:120, k:'gm.field.zinnoberweg' },
      { type:'station', name:'Südbahnhof', price:200, mort:100, ico:'🚉', k:'gm.field.bhfSued' },
      { type:'street', name:'Safranweg', group:'gelb', price:260, rent:[22,110,330,800,975,1150], house:150, mort:130, k:'gm.field.safranweg' },
      { type:'street', name:'Honigplatz', group:'gelb', price:260, rent:[22,110,330,800,975,1150], house:150, mort:130, k:'gm.field.honigplatz' },
      { type:'utility', name:'Wasserwerk', price:150, mort:75, ico:'🚰', k:'gm.field.wwork' },
      { type:'street', name:'Ockerstraße', group:'gelb', price:280, rent:[24,120,360,850,1025,1200], house:150, mort:140, k:'gm.field.ockerstrasse' },
      { type:'gotojail', name:'Ab ins Gefängnis', ico:'👮', k:'gm.field.gotojail' },
      { type:'street', name:'Smaragdstraße', group:'gruen', price:300, rent:[26,130,390,900,1100,1275], house:200, mort:150, k:'gm.field.smaragdstrasse' },
      { type:'street', name:'Jadeallee', group:'gruen', price:300, rent:[26,130,390,900,1100,1275], house:200, mort:150, k:'gm.field.jadeallee' },
      { type:'gemeinschaft', name:'Gemeinschaft', ico:'🎁', k:'gm.field.gemeinschaft' },
      { type:'street', name:'Malachitweg', group:'gruen', price:320, rent:[28,150,450,1000,1200,1400], house:200, mort:160, k:'gm.field.malachitweg' },
      { type:'station', name:'Westbahnhof', price:200, mort:100, ico:'🚉', k:'gm.field.bhfWest' },
      { type:'ereignis', name:'Ereignis', ico:'❓', k:'gm.field.ereignis' },
      { type:'street', name:'Diamantboulevard', group:'blau', price:350, rent:[35,175,500,1100,1300,1500], house:200, mort:175, k:'gm.field.diamantboulevard' },
      { type:'tax', name:'Zusatzsteuer', amount:100, ico:'💎', k:'gm.field.zusatzsteuer' },
      { type:'street', name:'Platinplatz', group:'blau', price:400, rent:[50,200,600,1400,1700,2000], house:200, mort:200, k:'gm.field.platinplatz' }
    ]
  };
})(typeof window !== "undefined" ? window : globalThis);
