// HUD: Rundenanzeige, Status („Qualifiziert x/12“), Zeit, Countdown, Hinweise, Karten
// (Ansage / Ergebnis / Sieger) und die Zuschauerleiste. Alles innerhalb der Freihaltezonen.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createHud() {
  const $ = id => document.getElementById(id);
  const root = $('krHud'), centerEl = $('krCenter'), toastEl = $('krToast'), card = $('krCard'), spec = $('krSpec');
  const roundEl = root.querySelector('.kr-round'), statusEl = root.querySelector('.kr-status'), timerEl = root.querySelector('.kr-timer');
  const fpsEl = root.querySelector('.kr-fps');
  const bumpBtn = document.querySelector('.kr-btn[data-act=bump]');
  let toastT = 0, fpsAcc = 0, fpsN = 0, cardDone = null;

  card.addEventListener('click', e => { const b = e.target.closest('[data-card]'); if (b && cardDone) { const f = cardDone; cardDone = null; f(); } });

  return {
    show(on) { root.hidden = !on; $('krTouch').hidden = !on; if (!on) { centerEl.textContent = ''; card.hidden = true; spec.hidden = true; } },
    touch(on) { $('krTouch').hidden = !on; },
    round(html) { roundEl.innerHTML = html; },
    status(html, cls) { statusEl.innerHTML = html; statusEl.className = 'kr-pill kr-status' + (cls ? ' ' + cls : ''); },
    timer(s, down) {
      s = Math.max(0, s);
      const m = Math.floor(s / 60), r = s - m * 60;
      timerEl.textContent = m + ':' + (down ? String(Math.ceil(r)).padStart(2, '0') : r.toFixed(1).padStart(4, '0'));
      timerEl.parentNode.classList.toggle('warn', !!down && s < 10);
    },
    center(text, cls) {
      centerEl.textContent = text;
      centerEl.className = 'kr-center' + (cls ? ' ' + cls : '');
      void centerEl.offsetWidth; if (text) centerEl.classList.add('pop');
    },
    toast(text, cls, ms = 1600) {
      toastEl.textContent = text; toastEl.className = 'kr-toast on' + (cls ? ' ' + cls : '');
      clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), ms);
    },
    // Karte: {icon, kicker, title, text, rows:[{name, cls, tag}], button}
    card(o, done) {
      if (!o) { card.hidden = true; cardDone = null; return; }
      card.innerHTML = `<div class="kr-cardbox ${o.cls || ''}">
        ${o.icon ? `<div class="kr-cardicon">${o.icon}</div>` : ''}
        ${o.kicker ? `<div class="kr-kicker">${esc(o.kicker)}</div>` : ''}
        <h2>${esc(o.title)}</h2>
        ${o.text ? `<p>${o.text}</p>` : ''}
        ${o.howto ? `<div class="kr-howto"><b>${esc(o.howto.head)}</b><span>${esc(o.howto.text)}</span></div>` : ''}
        ${o.rows ? `<ol class="kr-rows">${o.rows.map(r => `<li class="${r.cls || ''}"><span>${esc(r.name)}</span>${r.tag ? `<em>${esc(r.tag)}</em>` : ''}</li>`).join('')}</ol>` : ''}
        ${o.button ? `<button type="button" class="kr-cardbtn" data-card>${esc(o.button)}</button>` : ''}
        ${o.status ? `<div class="kr-cardstat">${esc(o.status)}</div>` : ''}
        ${o.bar ? `<div class="kr-cardbar"><i style="animation-duration:${o.bar}s"></i></div>` : ''}
      </div>`;
      card.hidden = false;
      cardDone = done || null;
    },
    // Zeile unter dem Knopf ändern, ohne die Karte neu aufzubauen (keine Einflug-Animation)
    cardStatus(text) { const el = card.querySelector('.kr-cardstat'); if (el) el.textContent = text || ' '; },
    cardReady(on) { const b = card.querySelector('[data-card]'); if (b) { b.classList.toggle('done', !!on); b.disabled = !!on; b.textContent = on ? '✓ ' + b.textContent : b.textContent; } },
    cardNext() { if (cardDone) { const f = cardDone; cardDone = null; f(); } },
    spectate(on, name, fast, canFast = true) {
      spec.hidden = !on;
      if (on) { spec.querySelector('.kr-specname').textContent = name || ''; const f = spec.querySelector('[data-spec=fast]'); f.classList.toggle('on', !!fast); f.hidden = !canFast; }
    },
    bump(frac) { if (bumpBtn) bumpBtn.style.setProperty('--cd', Math.max(0, frac).toFixed(3)); },
    fps(dt) {
      fpsAcc += dt; fpsN++;
      if (fpsAcc > 0.5) { if (fpsEl) fpsEl.textContent = Math.round(fpsN / fpsAcc) + ' fps'; fpsAcc = 0; fpsN = 0; }
    }
  };
}
