/* Takt für den Host-Herzschlag (index.html, takt()): Worker-Timer werden in Hintergrund-Tabs
   kaum gedrosselt, setInterval der Seite schon. Nachricht = Abstand in ms. */
let id = 0;
onmessage = e => { clearInterval(id); id = setInterval(() => postMessage(0), Math.max(250, +e.data || 2000)); };
