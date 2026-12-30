// ASHEN CROWN — Chronicle and diplomacy UI.
// Owns the Royal Chronicle event log and the live Diplomatic Relations Meter.

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class ChronicleUI {
  constructor({ sim, listEl, meterEl, toastFn = null }) {
    this.sim = sim;
    this.listEl = listEl;
    this.meterEl = meterEl;
    this.toastFn = toastFn;
    this.lastEventId = 0;
    this.chronicleInit = false;
    this.meterSig = '';
  }

  update() {
    this.updateDiplomacy();
    this.updateEvents();
  }

  updateDiplomacy() {
    if (!this.meterEl || !this.sim || typeof this.sim.diplomacyReport !== 'function') return;
    const rep = this.sim.diplomacyReport();
    const sig = JSON.stringify([
      rep.truce, rep.day, rep.truceDaysLeft,
      (rep.marriages || []).map(m => [m.id, m.aName, m.bName, m.aClan, m.bClan, m.weddingNow]),
      rep.pairs.map(p => [p.key, p.stance, p.score, p.borderFriction, p.resourceCompetition, p.marriageTies || 0, p.note]),
    ]);
    if (sig === this.meterSig) return;
    this.meterSig = sig;
    const truceHtml = rep.truce
      ? `<div class="dip-truce"><span>Truce of Years · Day ${rep.day}</span><em>${rep.truceDaysLeft} day${rep.truceDaysLeft === 1 ? '' : 's'} left</em></div>`
      : '';
    const marriages = rep.marriages || [];
    const marriagesHtml = marriages.length
      ? `<div class="dip-marriages"><span class="eyebrow">Marriage Ties · ${marriages.length}</span>${marriages.map(m => `<div class="dip-marriage"${m.weddingNow ? ' title="Wedding feast underway"' : ''}><i class="clan-swatch" style="--tint:${m.aTint}"></i><span><b>${esc(m.aName)}</b> &amp; <b>${esc(m.bName)}</b></span><em>${esc(m.aClanName)} — ${esc(m.bClanName)}</em><i class="clan-swatch" style="--tint:${m.bTint}"></i></div>`).join('')}</div>`
      : '';
    const rows = rep.pairs.map(p => {
      const st = String(p.stance || 'Neutral');
      const cls = st.toLowerCase();
      return `<div class="dip-row dip-${cls}">
        <div class="dip-top">
          <span class="dip-clans"><i class="clan-swatch" style="--tint:${p.aTint}"></i>${esc(p.aName)} <b>·</b> ${esc(p.bName)}<i class="clan-swatch" style="--tint:${p.bTint}"></i></span>
          <span class="dip-stance ${cls}">${esc(st)}</span>
        </div>
        <div class="dip-bar" aria-label="${esc(p.aName)} and ${esc(p.bName)}: ${esc(st)} ${p.score} of 100"><i style="width:${p.score}%"></i><u style="left:${p.score}%"></u></div>
        <div class="dip-sub"><span>Border ${p.borderFriction}%</span><span>Resources ${p.resourceCompetition}%</span>${p.marriageTies ? `<span class="dip-tie">Marriage ×${p.marriageTies}</span>` : ''}<em>${esc(p.note)}</em></div>
      </div>`;
    }).join('');
    this.meterEl.innerHTML = `<div class="dip-head"><span class="eyebrow">Diplomatic Relations</span><span class="dip-legend">Allied · Neutral · Hostile</span></div>${truceHtml}${marriagesHtml}${rows || '<div class="dip-empty">No rival clans stand to measure.</div>'}`;
  }

  updateEvents() {
    if (!this.listEl || !this.sim) return;
    const events = this.sim.events || [];
    const newOnes = events.filter(e => e.id > this.lastEventId);
    if (!newOnes.length) {
      if (!this.chronicleInit) this.chronicleInit = true;
      return;
    }
    this.lastEventId = events[events.length - 1].id;
    const wasInit = this.chronicleInit;
    for (const ev of newOnes) {
      const div = document.createElement('div');
      div.className = `chron-item ${ev.type} ${ev.important ? 'important' : ''}`;
      div.innerHTML = `<div class="chron-meta"><i></i>${esc(ev.season)} · Year ${ev.year} · Day ${ev.day}</div>
        <strong class="chron-title">${esc(ev.title)}</strong><p class="chron-text">${esc(ev.text)}</p>`;
      this.listEl.prepend(div);
      if (ev.important && wasInit && this.toastFn) this.toastFn(ev.title, ev.text);
    }
    while (this.listEl.children.length > 70) this.listEl.removeChild(this.listEl.lastChild);
    this.chronicleInit = true;
  }

  reset() {
    this.lastEventId = 0;
    this.chronicleInit = false;
    this.meterSig = '';
    if (this.listEl) this.listEl.innerHTML = '';
  }
}
