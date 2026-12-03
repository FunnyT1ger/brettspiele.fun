/* Stimmen verfremden und verschönern — vollständig im Browser.
   Eine Mikrofon-Aufnahme verlässt das Gerät nie im Original: hochgeladen wird
   nur, was hier herauskommt.

   Verfremden heißt: Tonhöhe UND Klangfarbe (Formanten) werden gemeinsam
   verschoben, so als spräche ein größerer oder kleinerer Mensch. Technisch:
   erst die Aufnahme ohne Tonhöhenänderung dehnen bzw. stauchen (WSOLA), dann
   schneller bzw. langsamer abspielen — die Länge bleibt, die Stimme ändert
   sich. Der genaue Faktor wird bei jeder Anwendung leicht gewürfelt und
   nirgends gespeichert, damit sich die Änderung nicht einfach zurückrechnen
   lässt. Das senkt die Wiedererkennbarkeit deutlich, ist aber keine Garantie:
   Sprechweise, Dialekt und Inhalt bleiben, wie sie sind.

   Verschönern heißt: Rumpeln wegfiltern, Rauschen in den Pausen absenken,
   Sprachverständlichkeit anheben, Lautstärke ausgleichen und aussteuern. */

export const VOICE_RATE = 24000;
export const VOICES = [
  { id: "tief", label: "🧔 Tiefe Stimme", shift: 0.8 },
  { id: "hoch", label: "🧒 Hohe Stimme", shift: 1.25 },
  { id: "riese", label: "🗿 Riese", shift: 0.66 },
  { id: "kobold", label: "🧝 Kobold", shift: 1.5 },
  { id: "roboter", label: "🤖 Roboter", shift: 0.88, ring: 58 },
  { id: "funk", label: "📻 Funkspruch", shift: 0.84, band: true },
];
const JITTER = 0.035;      // ± Anteil, um den der Faktor je Anwendung schwankt

const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;

/* Zeitdehnung ohne Tonhöhenänderung (WSOLA): überlappende Fenster werden in
   anderem Abstand wieder zusammengesetzt; jedes Fenster wird dort entnommen,
   wo es am besten an das vorige anschließt. */
export function stretch(x, rate, factor) {
  const N = Math.round(rate * 0.04) & ~1, hop = N / 2, tol = Math.round(rate * 0.012);
  const outLen = Math.round(x.length * factor), y = new Float32Array(outLen + N);
  const pad = tol + N, xp = new Float32Array(x.length + 2 * pad + N);
  xp.set(x, pad);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  let prev = 0;
  for (let k = 0; k * hop < outLen; k++) {
    const nominal = Math.min(x.length, Math.round(k * hop / factor));
    let pos = nominal;
    if (k > 0) {
      // Was natürlich auf das vorige Fenster folgen würde …
      const want = Math.min(x.length, prev + hop) + pad;
      let best = -Infinity;
      // … und die Stelle in der Nähe des Sollwerts, die dem am ähnlichsten ist.
      for (let d = -tol; d <= tol; d++) {
        const at = nominal + d + pad;
        let dot = 0, energy = 1e-9;
        for (let i = 0; i < N; i += 3) { const v = xp[at + i]; dot += v * xp[want + i]; energy += v * v; }
        const score = dot / Math.sqrt(energy);
        if (score > best) { best = score; pos = nominal + d; }
      }
    }
    const from = pos + pad, to = k * hop;
    for (let i = 0; i < N; i++) y[to + i] += xp[from + i] * win[i];
    prev = pos;
  }
  return y.subarray(0, outLen);
}

/* Rauschen in Sprechpausen absenken: leiser als die Schwelle → weich abblenden. */
function gate(x, rate) {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const limit = Math.max(0.004, peak * 0.035);
  const up = Math.exp(-1 / (rate * 0.004)), down = Math.exp(-1 / (rate * 0.15));
  let env = 0, gain = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    env = a > env ? a + (env - a) * up : a + (env - a) * down;
    const want = env >= limit ? 1 : Math.pow(env / limit, 2);
    gain += (want - gain) * 0.004;
    x[i] *= gain;
  }
}

async function toMono(buffer) {
  const ctx = new Offline(1, Math.max(1, Math.ceil(buffer.duration * VOICE_RATE)), VOICE_RATE);
  const src = ctx.createBufferSource(), high = ctx.createBiquadFilter();
  src.buffer = buffer;
  high.type = "highpass"; high.frequency.value = 90; high.Q.value = 0.7;
  src.connect(high); high.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/* Liefert die verfremdete und verschönerte Fassung (Mono, 24 kHz, gleiche Länge).
   voiceId "" = nur verschönern. */
export async function disguise(buffer, voiceId) {
  const voice = VOICES.find((v) => v.id === voiceId);
  const x = await toMono(buffer);
  gate(x, VOICE_RATE);
  const factor = voice ? voice.shift * (1 + (Math.random() * 2 - 1) * JITTER) : 1;
  const long = voice ? stretch(x, VOICE_RATE, factor) : x;

  const ctx = new Offline(1, x.length, VOICE_RATE);
  const inBuf = ctx.createBuffer(1, long.length, VOICE_RATE);
  inBuf.copyToChannel(long, 0);
  const src = ctx.createBufferSource();
  src.buffer = inBuf; src.playbackRate.value = factor;
  let node = src;
  const chain = (n) => { node.connect(n); node = n; return n; };
  if (voice && voice.ring) {
    // Ringmodulation: die Stimme wird im Takt eines tiefen Tons an- und abgeschwollen.
    const am = chain(ctx.createGain()), osc = ctx.createOscillator(), depth = ctx.createGain();
    am.gain.value = 0.45; osc.frequency.value = voice.ring; depth.gain.value = 0.55;
    osc.connect(depth); depth.connect(am.gain); osc.start();
  }
  if (voice && voice.band) {
    const hp = chain(ctx.createBiquadFilter()), lp = chain(ctx.createBiquadFilter());
    hp.type = "highpass"; hp.frequency.value = 450; lp.type = "lowpass"; lp.frequency.value = 2800;
  }
  const presence = chain(ctx.createBiquadFilter());
  presence.type = "peaking"; presence.frequency.value = 3200; presence.Q.value = 0.9; presence.gain.value = 3.5;
  const soft = chain(ctx.createBiquadFilter());
  soft.type = "lowpass"; soft.frequency.value = 9500;
  const comp = chain(ctx.createDynamicsCompressor());
  comp.threshold.value = -24; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = 0.005; comp.release.value = 0.18;
  node.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering(), d = out.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0.0005) { const g = 0.9 / peak; for (let i = 0; i < d.length; i++) d[i] *= g; }
  return out;
}
