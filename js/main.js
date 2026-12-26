import {
  AshenSim, TECHS, TECH_ORDER, STRUCTURES, CLAN_DEFS, WEAPONS, ERA_NAMES,
  BRAIN_IN, BRAIN_HID, BRAIN_OUT, BRAIN_INPUTS, BRAIN_OUTPUTS, BRAIN_ACTIONS, SEASONS,
} from './sim.js';
import { AshenRenderer } from './render.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IN_SHORT = ['Hunger', 'Cold', 'Tired', 'Fear', 'Pain', 'Domin.', 'Greed', 'Loyal', 'Food', 'Wood', 'Stone', 'Ore', 'Threat', 'Water', 'Home', 'Dark', 'Crowd', 'Curious'];
const OUT_SHORT = ['Forage', 'Gather', 'Rest', 'Social', 'Build', 'Craft', 'Attack', 'Flee'];
const ACTION_TEXT = {
  forage: 'foraging for food', gather: 'gathering raw materials', rest: 'resting and recovering',
  socialize: 'seeking company or ritual', build: 'raising a structure', craft: 'tinkering toward a discovery',
  attack: 'hunting, fighting or raiding', flee: 'fleeing danger', idle: 'standing idle', dead: 'deceased',
};
const STRUCT_DESC = {
  campfire: 'A ring of stones, dry tinder and stubborn flame. It is the first architecture of safety: warmth, cooked meat and a place to speak laws aloud.',
  workshop: 'A timber lean-to and hide awning over a stone anvil. Tools are knapped, repaired and improved beneath this roof.',
  farm: 'Dark tilled earth and rows of grain beside the river. A scarecrow keeps the first watch over a harvest nobody has to chase.',
  kiln: 'River clay fired into a domed oven. The heat inside is fierce enough to bake pots — and later, to make iron weep.',
  forge: 'Stone furnace, charcoal heat and an iron anvil beneath a thatch roof. Blades are born here from red metal and patience.',
  wall: 'Sharpened logs, stone footings and a clan banner. The first boundary that says: this ground is ours.',
  shrine: 'A ring of standing stones, a carved pole and offerings of grain. Here the clans try to bargain with thunder and the dark.',
  keep: 'Mortared stone rising above the palisade, with arrow slits, banner and fire. The valley has found itself a throne.',
};

function start() {
  const sim = new AshenSim(1379);
  const canvas = $('stage');
  let renderer;
  const state = {
    speed: 1, selected: null, followId: null, tab: 'mind', placeMode: null,
    lastEventId: 0, chronicleInit: false, toastTimer: 0, hintTimer: 0, uiAt: 0, brainAt: 0, inspectorAt: 0,
    notice: '',
  };
  try {
    renderer = new AshenRenderer(canvas, sim, {
      onPick(hit) {
        closeMobilePanels();
        hideHint();
        if (!hit) { deselect(); return; }
        if (hit.type === 'agent') selectAgent(hit.agent);
        else if (hit.type === 'structure') selectStructure(hit.structure);
        else if (hit.type === 'monolith') selectMonolith(hit.monolith);
      },
      onPlace(x, z) {
        if (!state.placeMode) return;
        const kind = state.placeMode;
        if (kind === 'monolith') sim.placeMonolith(x, z);
        else if (kind === 'smite') sim.powerSmite(x, z);
        cancelPlacement();
      },
      onInteract() { hideHint(); },
    });
  } catch (err) {
    console.error(err);
    const loading = $('loading');
    loading.querySelector('strong').textContent = 'The valley could not be drawn';
    loading.querySelector('span').textContent = '';
    const small = document.createElement('small');
    small.textContent = String(err && err.stack ? err.stack.split('\n').slice(0, 4).join(' · ') : err);
    loading.appendChild(small);
    return;
  }
  window.__sim = sim; window.__render = renderer;

  // ---------------------------------------------------------------------------
  // DOM refs
  // ---------------------------------------------------------------------------
  const el = {
    loading: $('loading'), season: $('seasonLabel'), clock: $('clockLabel'), eraName: $('eraName'), eraBar: $('eraBar'), eraSub: $('eraSub'),
    statPop: $('statPop'), statFood: $('statFood'), statStructures: $('statStructures'), statSick: $('statSick'),
    clanList: $('clanList'), omenLine: $('omenLine'), chronicleList: $('chronicleList'), chroniclePanel: $('chroniclePanel'),
    realmPanel: $('realmPanel'), inspector: $('inspector'), inspClose: $('inspClose'), inspTitle: $('inspTitle'), inspName: $('inspName'),
    inspSub: $('inspSub'), inspDot: $('inspDot'), tabs: $('inspTabs'), brainCanvas: $('brainCanvas'), brainAction: $('brainAction'),
    brainReward: $('brainReward'), drivesGrid: $('drivesGrid'), vitalsBars: $('vitalsBars'), genomeBars: $('genomeBars'), gearList: $('gearList'),
    lineageBody: $('lineageBody'), locateBtn: $('locateBtn'), followBtn: $('followBtn'), placeBody: $('placeBody'), placeDesc: $('placeDesc'),
    placeMeta: $('placeMeta'), placeLocate: $('placeLocate'), hint: $('hint'), toast: $('toast'), godBar: $('godBar'),
  };
  const hintOriginal = el.hint.innerHTML;
  const panels = { realm: el.realmPanel, chronicle: el.chroniclePanel };
  const powerButtons = {};
  el.godBar.querySelectorAll('.power').forEach(btn => { powerButtons[btn.dataset.power] = btn; });
  const powerLabels = {};
  for (const k of Object.keys(powerButtons)) powerLabels[k] = powerButtons[k].querySelector('span').textContent;

  // ---------------------------------------------------------------------------
  // Speed & interactions
  // ---------------------------------------------------------------------------
  const speedButtons = [...document.querySelectorAll('.speed-group button')];
  function setSpeed(v) {
    state.speed = v;
    speedButtons.forEach(b => b.classList.toggle('active', Number(b.dataset.speed) === v));
  }
  speedButtons.forEach(b => b.onclick = () => setSpeed(Number(b.dataset.speed)));

  window.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); setSpeed(state.speed === 0 ? 1 : 0); }
    else if (e.key === '1') setSpeed(1);
    else if (e.key === '2') setSpeed(2);
    else if (e.key === '4') setSpeed(4);
    else if (e.key === 'Escape') {
      if (state.placeMode) cancelPlacement();
      else if (!el.inspector.hidden) deselect();
      else closePanels();
    }
  });

  function isSmallScreen() { return window.innerWidth <= 780; }
  function isPanelOpen(name) {
    if (isSmallScreen()) return document.body.classList.contains('show-' + name);
    return !panels[name].classList.contains('collapsed');
  }
  function syncPanelButtons() {
    const r = isPanelOpen('realm'), c = isPanelOpen('chronicle');
    const rb = $('toggleRealm'), cb = $('toggleChronicle');
    rb.classList.toggle('active', r); rb.setAttribute('aria-pressed', String(r));
    cb.classList.toggle('active', c); cb.setAttribute('aria-pressed', String(c));
    panels.realm.querySelector('.collapse-btn').textContent = r ? '–' : '+';
    panels.chronicle.querySelector('.collapse-btn').textContent = c ? '–' : '+';
  }
  function setPanel(name, open) {
    const other = name === 'realm' ? 'chronicle' : 'realm';
    if (open) {
      if (isSmallScreen() || name === 'chronicle') { if (!el.inspector.hidden) deselect(); }
    }
    if (isSmallScreen()) {
      panels[name].classList.toggle('collapsed', !open);
      panels[other].classList.add('collapsed');
      document.body.classList.toggle('show-' + name, open);
      document.body.classList.remove('show-' + other);
      if (open) panels[name].classList.remove('collapsed');
    } else {
      panels[name].classList.toggle('collapsed', !open);
      if (open) panels[other].classList.add('collapsed');
      document.body.classList.remove('show-realm', 'show-chronicle');
    }
    syncPanelButtons();
  }
  function closePanels() {
    panels.realm.classList.add('collapsed');
    panels.chronicle.classList.add('collapsed');
    document.body.classList.remove('show-realm', 'show-chronicle');
    syncPanelButtons();
  }
  function closeMobilePanels() { if (isSmallScreen()) closePanels(); }
  function makeRoomForInspector() { if (isSmallScreen()) closePanels(); else setPanel('chronicle', false); }

  $('resetCam').onclick = () => {
    renderer.resetCamera(); deselect(); closePanels(); hideHint();
  };
  $('toggleRealm').onclick = () => setPanel('realm', !isPanelOpen('realm'));
  $('toggleChronicle').onclick = () => setPanel('chronicle', !isPanelOpen('chronicle'));
  document.querySelectorAll('.collapse-btn').forEach(btn => btn.onclick = () => {
    const name = btn.dataset.collapse;
    setPanel(name, !isPanelOpen(name));
  });
  closePanels();
  el.hintTimer = setTimeout(hideHint, 14000);
  function hideHint() { clearTimeout(el.hintTimer); el.hint.classList.add('gone'); }
  function showHint(text) { clearTimeout(el.hintTimer); el.hint.classList.remove('gone'); el.hint.textContent = text; }
  function restoreHint() { el.hint.innerHTML = hintOriginal; el.hint.classList.add('gone'); }

  // God powers
  for (const key of Object.keys(powerButtons)) {
    powerButtons[key].onclick = () => {
      if (state.placeMode) {
        const same = state.placeMode === key;
        cancelPlacement();
        if (same) return;
      }
      if (key === 'plague') { sim.powerPlague(); }
      else if (key === 'drought') { sim.powerDrought(); }
      else if (key === 'bounty') { sim.powerBounty(); }
      else if (key === 'monolith' || key === 'smite') {
        state.placeMode = key;
        renderer.setPlacement(key);
        powerButtons[key].classList.add('armed');
        powerButtons[key].querySelector('span').textContent = key === 'monolith' ? 'Place…' : 'Strike…';
        showHint(key === 'monolith' ? 'Tap the valley floor to plant the Black Obelisk' : 'Tap a patch of ground to call down lightning');
        el.inspector.hidden = true; state.selected = null; renderer.setSelected(null);
        closePanels();
        return;
      }
      hideHint();
    };
  }
  function cancelPlacement() {
    if (!state.placeMode) return;
    const btn = powerButtons[state.placeMode];
    if (btn) { btn.classList.remove('armed'); btn.querySelector('span').textContent = powerLabels[state.placeMode]; }
    state.placeMode = null;
    renderer.setPlacement(null);
    restoreHint();
  }

  // ---------------------------------------------------------------------------
  // Selection & inspector
  // ---------------------------------------------------------------------------
  function deselect() {
    state.selected = null; state.followId = null;
    renderer.setSelected(null); renderer.setFollow(null);
    el.inspector.hidden = true;
  }
  function selectAgent(a) {
    makeRoomForInspector();
    state.selected = { type: 'agent', id: a.id }; state.followId = null; state.tab = 'mind';
    renderer.setFollow(null);
    renderer.setSelected({ type: 'agent', id: a.id });
    el.inspector.hidden = false;
    showTab('mind');
    updateInspector(true);
  }
  function selectStructure(s) {
    makeRoomForInspector();
    state.selected = { type: 'structure', id: s.id }; state.followId = null;
    renderer.setSelected({ type: 'structure', id: s.id });
    el.inspector.hidden = false;
    updatePlaceInspector(s);
  }
  function selectMonolith(m) {
    makeRoomForInspector();
    state.selected = { type: 'monolith', id: m.id }; state.followId = null;
    renderer.setSelected({ type: 'monolith', id: m.id });
    el.inspector.hidden = false;
    el.tabs.hidden = true;
    document.querySelectorAll('.insp-panel').forEach(p => { p.hidden = true; });
    el.placeBody.hidden = false;
    el.inspTitle.textContent = 'OMEN · UNBREAKABLE';
    el.inspName.textContent = 'The Black Monolith';
    el.inspDot.style.background = '#a986dc'; el.inspDot.style.color = '#a986dc';
    el.inspSub.textContent = 'A seamless stone from nowhere';
    el.placeDesc.textContent = 'It fell from a clear sky and planted itself in the earth. No tool scratches it. No clan owns it — yet every clan believes it is theirs by right. Faith and war gather around it like moths.';
    el.placeMeta.innerHTML = `
      <div><span>Position</span><b>${Math.round(m.x)}, ${Math.round(m.z)}</b></div>
      <div><span>Nature</span><b>Indestructible</b></div>
      <div class="need"><span>Effect</span><b>Faith unlocked · Shrines sought · Rivalry kindled</b></div>`;
    el.placeLocate.onclick = () => { renderer.focusOn(m.x, m.z, 1.8); };
  }
  el.inspClose.onclick = deselect;
  el.tabs.querySelectorAll('button').forEach(btn => btn.onclick = () => showTab(btn.dataset.tab));
  function showTab(tab) {
    state.tab = tab;
    el.tabs.hidden = false;
    el.tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.insp-panel').forEach(p => { p.hidden = p.dataset.panel !== tab; });
    el.placeBody.hidden = true;
    if (state.selected?.type === 'agent') updateInspector(true);
  }
  function updatePlaceInspector(s) {
    const meta = STRUCTURES[s.type];
    const clan = sim.clanMap[s.clan] || { name: 'Clanless', tint: '#888' };
    el.tabs.hidden = true;
    document.querySelectorAll('.insp-panel').forEach(p => { p.hidden = true; });
    el.placeBody.hidden = false;
    el.inspTitle.textContent = s.built ? `STRUCTURE · ${clan.name.toUpperCase()}` : `CONSTRUCTION SITE · ${clan.name.toUpperCase()}`;
    el.inspName.textContent = meta.name.charAt(0).toUpperCase() + meta.name.slice(1);
    el.inspDot.style.background = clan.tint; el.inspDot.style.color = clan.tint;
    el.inspSub.textContent = s.built ? 'Erected by the labour of the kin-band' : `Laid out in Year ${sim.year} · awaiting timber, stone and hands`;
    el.placeDesc.textContent = STRUCT_DESC[s.type] || '';
    const needs = Object.keys(s.needs).map(k => {
      const done = s.have[k] >= s.needs[k] - 0.001;
      return `<span class="${done ? 'done' : ''}">${k} ${Math.floor(Math.min(s.have[k], s.needs[k]))} / ${s.needs[k]}</span>`;
    }).join('');
    const near = s.near ? ` · facing ${s.near.kind === 'monolith' ? 'the Black Monolith' : 'an old runestone'}` : '';
    el.placeMeta.innerHTML = `
      <div><span>Status</span><b>${s.built ? 'Complete' : Math.round(s.progress * 100) + '% built'}</b></div>
      <div><span>Clan</span><b>${esc(clan.name)}${near}</b></div>
      <div class="need"><span>Materials delivered</span><div class="need-list">${needs}</div></div>`;
    el.placeLocate.onclick = () => { renderer.focusOn(s.x, s.z, 1.9); };
  }

  function roleText(a) {
    const clan = sim.clanMap[a.clan];
    if (a.dead) return 'DECEASED';
    if (a.title === 'High King') return 'HIGH KING';
    if (a.title === 'Chief') return 'CHIEFTAIN';
    if (a.title === 'Bandit') return 'OUTLAW';
    if (a.age < 16) return 'CHILD';
    const parts = [];
    if (a.weapon) parts.push(WEAPONS[a.weapon].name + ' Bearer');
    if (a.knows && a.knows.size) parts.push('Initiate');
    if (a.discoveries.length) parts.push(a.discoveries.length > 1 ? 'Loremaster' : 'Discoverer');
    if (!parts.length) parts.push('Clanfolk');
    return parts[0];
  }
  function clanOfA(a) { return sim.clanMap[a.clan] || sim.clanMap.outlaw || { name: 'Clanless', tint: '#7c7a72' }; }

  function barRow(label, value, color, display = null) {
    const pct = Math.max(0, Math.min(100, value * 100));
    return `<div class="bar-row"><span>${esc(label)}</span><div class="meter"><i style="width:${pct.toFixed(1)}%;background:${color}"></i></div><b>${display != null ? display : Math.round(pct)}</b></div>`;
  }
  function drive(label, value, color) {
    const pct = Math.max(0, Math.min(100, value * 100));
    return `<div class="drive"><div class="drive-top"><span>${esc(label)}</span><b>${Math.round(pct)}</b></div><div class="meter"><i style="width:${pct.toFixed(1)}%;background:${color}"></i></div></div>`;
  }

  function updateInspector(force = false) {
    if (!state.selected) return;
    if (state.selected.type === 'structure') {
      const s = sim.structures.find(s => s.id === state.selected.id);
      if (!s) { deselect(); return; }
      updatePlaceInspector(s);
      return;
    }
    if (state.selected.type !== 'agent') return;
    const a = sim.agent(state.selected.id);
    if (!a) { deselect(); return; }
    const clan = clanOfA(a);
    el.tabs.hidden = false;
    if (!force && state.inspectorAt && performance.now() - state.inspectorAt < 230) return;
    state.inspectorAt = performance.now();
    el.inspTitle.textContent = `${roleText(a)} · ${a.dead ? 'AGE ' + Math.floor(a.age) : 'AGE ' + Math.floor(a.age)}`;
    el.inspName.textContent = a.name;
    el.inspDot.style.background = a.title === 'High King' ? '#ecd08d' : clan.tint; el.inspDot.style.color = a.title === 'High King' ? '#ecd08d' : clan.tint;
    const sexWord = a.sex === 'f' ? 'Woman' : 'Man';
    const status = a.dead ? `Dead — ${a.deathCause}` : a.infection > 0 ? 'Fevered' : a.title || (a.age < 16 ? 'Child' : 'Clanfolk');
    el.inspSub.textContent = `${clan.name} · ${sexWord} · ${status} · ${a.weapon ? WEAPONS[a.weapon].name : 'bare hands'}`;
    // --- Mind tab
    if (state.tab === 'mind') {
      const d = [
        ['Health', a.health / 100, '#7fa36e'], ['Hunger', a.hunger / 100, '#c98545'],
        ['Cold', a.cold / 100, '#7fa6c9'], ['Stamina', a.stamina / 100, '#b8a565'],
        ['Fear', a.fear / 100, '#a06a8e'], ['Dominance', a.dominance / 100, '#c9a25c'],
        ['Greed', a.greed / 100, '#a9875a'], ['Loyalty', a.loyalty / 100, '#6f9c8c'],
        ['Disease', a.infection > 0 ? 1 : 0, '#8aa657'], ['Curiosity', a.genome.curiosity, '#c1a5dc'],
      ];
      el.drivesGrid.innerHTML = d.map(([l, v, c]) => drive(l, v, c)).join('');
      const chosen = BRAIN_ACTIONS[a.lastChoice] || a.action;
      el.brainAction.textContent = a.dead ? 'The mind is still' : `Impulse: ${chosen[0].toUpperCase() + chosen.slice(1)} — ${ACTION_TEXT[chosen] || ''}`;
      el.brainReward.textContent = a.dopamine > 0.06 ? `Dopamine surge · +${(a.lastReward > 0 ? a.lastReward : 0).toFixed(1)}` : (Math.abs(a.lastReward) > 0.03 ? `Reward pulse ${a.lastReward > 0 ? '+' : ''}${a.lastReward.toFixed(1)}` : 'No reward pulse');
      el.brainReward.style.color = a.dopamine > 0.06 ? '#f1cf81' : '#a7c7a0';
    } else if (state.tab === 'body') {
      el.vitalsBars.innerHTML = [
        barRow('Health', a.health / 100, '#7fa36e', Math.round(a.health)),
        barRow('Hunger', a.hunger / 100, '#c98545', Math.round(a.hunger)),
        barRow('Cold', a.cold / 100, '#7fa6c9', Math.round(a.cold)),
        barRow('Stamina', a.stamina / 100, '#b8a565', Math.round(a.stamina)),
        barRow('Fear', a.fear / 100, '#a06a8e', Math.round(a.fear)),
        barRow('Dominance', a.dominance / 100, '#c9a25c', Math.round(a.dominance)),
        barRow('Greed', a.greed / 100, '#a9875a', Math.round(a.greed)),
        barRow('Loyalty', a.loyalty / 100, '#6f9c8c', Math.round(a.loyalty)),
      ].join('');
      const g = a.genome;
      const gn = [['Muscle', g.muscle], ['Height', g.height], ['Disease res.', g.diseaseResist], ['Metabolism', g.metabolism], ['Fertility', g.fertility], ['Longevity', g.longevity], ['Aggression', g.aggression], ['Curiosity', g.curiosity], ['Sociability', g.sociability], ['Cold resist.', g.coldResist]];
      el.genomeBars.innerHTML = gn.map(([l, v]) => barRow(l, v, '#9a8a6f', Math.round(v * 100))).join('');
      const inv = a.inv;
      el.gearList.innerHTML = `
        <strong>${a.weapon ? WEAPONS[a.weapon].name : 'Bare hands'}</strong>${a.armor ? ' · iron chest-plate' : ''}${a.cloak ? ' · hide cloak' : ''}<br>
        Scars: <strong>${a.scars}</strong> · Kills: <strong>${a.kills}</strong> · Children: <strong>${a.children.length}</strong><br>
        Larder: <strong>${inv.food.toFixed(1)}</strong> grain · <strong>${inv.wood.toFixed(1)}</strong> wood · <strong>${inv.stone.toFixed(1)}</strong> stone<br>
        <strong>${inv.iron.toFixed(1)}</strong> iron · <strong>${inv.clay.toFixed(1)}</strong> clay · <strong>${inv.hide.toFixed(1)}</strong> hide
        <span class="tagline">${a.dead ? 'Died of ' + esc(a.deathCause) + ' · ' : ''}Generation ${a.generation}${a.isFounder ? ' · First Waking' : ''}</span>`;
    } else if (state.tab === 'lineage') {
      const parents = a.parents.map(id => sim.agent(id)).filter(Boolean);
      const kids = a.children.map(id => sim.agent(id)).filter(Boolean);
      const clan = clanOfA(a);
      const leader = clan.leaderId ? sim.agent(clan.leaderId) : null;
      const anc = [];
      let cur = a;
      for (let depth = 0; depth < 4; depth++) {
        const p = cur.parents && cur.parents[0] ? sim.agent(cur.parents[0]) : null;
        if (!p) break;
        anc.push(p.name); cur = p;
      }
      const disc = a.discoveries.length ? a.discoveries.map(d => TECHS[d.id]?.name || d.id).join(', ') : 'nothing yet';
      el.lineageBody.innerHTML = `
        <div class="lineage-block"><span>Bloodline</span><p>${parents.length ? parents.map(p => `<em>${esc(p.name)}</em>${p.dead ? ' (dead)' : ''}`).join(' &amp; ') : '<em>One of the first waking souls</em> — no parents are remembered.'}</p></div>
        <div class="lineage-block"><span>Children</span><p>${kids.length ? kids.map(k => `${esc(k.name)} (${k.dead ? 'dead' : 'age ' + Math.floor(k.age)})`).join(' · ') : 'No children yet.'}</p></div>
        <div class="lineage-block"><span>Ancestors</span><p>${anc.length ? anc.map(esc).join(' ← ') : 'The line begins here.'}</p></div>
        <div class="lineage-block"><span>Standing</span><p>${esc(clan.name)} · Generation <em>${a.generation}</em> · Age <em>${Math.floor(a.age)}</em> / ${Math.floor(a.lifespan)}${a.title ? ' · <em>' + esc(a.title) + '</em>' : ''}${leader && leader.id === a.id ? ' (leader)' : leader ? ` · under ${esc(leader.name)}` : ''}</p></div>
        <div class="lineage-block"><span>Discoveries</span><p>${esc(disc)}</p></div>`;
    }
    const follow = state.followId === a.id;
    el.followBtn.classList.toggle('active', follow);
    el.followBtn.textContent = follow ? 'Following' : 'Follow';
    el.locateBtn.onclick = () => { renderer.focusOn(a.x, a.z, Math.max(renderer.zoomGoal, 1.65)); if (window.innerWidth <= 780) el.inspector.hidden = true; };
    el.followBtn.onclick = () => {
      if (state.followId === a.id) { state.followId = null; renderer.setFollow(null); }
      else if (!a.dead) { state.followId = a.id; renderer.setFollow(a.id); renderer.zoomGoal = Math.max(renderer.zoomGoal, 1.55); }
      updateInspector(true);
    };
  }

  // ---------------------------------------------------------------------------
  // HUD updates
  // ---------------------------------------------------------------------------
  function updateRealm(sum) {
    el.season.textContent = `${sim.getWeatherLabel()}${state.speed === 0 ? ' · Paused' : ''}`;
    const hh = String(Math.floor(sim.hour)).padStart(2, '0'), mm = String(Math.floor((sim.hour % 1) * 60)).padStart(2, '0');
    el.clock.textContent = `Year ${sim.year} · Day ${sum.day} · ${hh}:${mm}`;
    el.eraName.textContent = ERA_NAMES[sum.era.era];
    el.eraBar.style.width = `${(sum.techs / sum.techTotal) * 100}%`;
    el.eraSub.textContent = sum.techs ? `${sum.techs} of ${sum.techTotal} discoveries · ${sum.structures} structures` : 'Nothing yet discovered';
    el.statPop.textContent = sum.pop;
    el.statFood.textContent = sum.totalFood;
    el.statStructures.textContent = sum.structures + (sum.sites ? `+${sum.sites}` : '');
    el.statSick.textContent = sum.infected;
    el.statSick.style.color = sum.infected > 0 ? '#b7d37a' : '';

    const order = ['red', 'ash', 'stag', 'outlaw'];
    const rows = [];
    for (const id of order) {
      const c = sim.clanMap[id];
      if (!c || (id === 'outlaw' && c.pop === 0)) continue;
      const leader = c.leaderId ? sim.agent(c.leaderId) : null;
      const isKing = leader && sim.kingId === leader.id;
      let rel = '';
      if (isKing) rel = 'High King';
      else if (leader) rel = leader.title || 'Chief';
      else rel = 'No chief';
      const feudCount = [...sim.clans].filter(o => o.id !== id && o.id !== 'outlaw' && !o.hidden && sim.feuds.has([id, o.id].sort().join('|'))).length;
      if (feudCount) rel += ` · ${feudCount} feud${feudCount > 1 ? 's' : ''}`;
      rows.push(`<div class="clan-row ${feudCount ? 'feud' : ''}">
        <i class="clan-swatch" style="--tint:${c.tint}"></i>
        <div class="clan-info"><strong>${esc(c.name)}</strong><small>${leader ? esc(leader.name) + (isKing ? ' · Crowned' : '') : (id === 'outlaw' ? 'No masters' : 'Leaderless')} · ${rel}</small></div>
        <div class="clan-meta"><b>${c.pop}</b>grain ${c.food} · ${c.structures} built</div>
      </div>`);
    }
    el.clanList.innerHTML = rows.join('');
    const cultTxt = sim.religion.cult ? `Cult: ${sim.religion.cult}` : (sim.knows.has('faith') ? 'Rites forming' : 'No faith');
    el.omenLine.textContent = `${sim.feuds.size} feud${sim.feuds.size === 1 ? '' : 's'} · ${cultTxt} · ${Math.floor(sim.religion.rites)} rites · ${sim.blood.length ? sim.blood.length + ' bloodstains' : 'No blood spilled'}`;
  }

  function updateChronicle() {
    const events = sim.events;
    const newOnes = events.filter(e => e.id > state.lastEventId);
    if (!newOnes.length) { if (!state.chronicleInit) state.chronicleInit = true; return; }
    state.lastEventId = events[events.length - 1].id;
    const wasInit = state.chronicleInit;
    for (const ev of newOnes) {
      const div = document.createElement('div');
      div.className = `chron-item ${ev.type} ${ev.important ? 'important' : ''}`;
      div.innerHTML = `<div class="chron-meta"><i></i>${esc(ev.season)} · Year ${ev.year} · Day ${ev.day}</div>
        <strong class="chron-title">${esc(ev.title)}</strong><p class="chron-text">${esc(ev.text)}</p>`;
      el.chronicleList.prepend(div);
      if (ev.important && wasInit) showToast(ev.title, ev.text);
    }
    while (el.chronicleList.children.length > 70) el.chronicleList.removeChild(el.chronicleList.lastChild);
    state.chronicleInit = true;
  }
  function showToast(title, text) {
    clearTimeout(state.toastTimer);
    el.toast.classList.remove('out');
    el.toast.innerHTML = `<strong>${esc(title)}</strong><span>${esc(text)}</span>`;
    el.toast.hidden = false;
    state.toastTimer = setTimeout(() => {
      el.toast.classList.add('out');
      state.toastTimer = setTimeout(() => { el.toast.hidden = true; }, 480);
    }, 4800);
  }

  function updatePowers() {
    for (const key of Object.keys(powerButtons)) {
      const btn = powerButtons[key];
      const cd = sim.cooldowns[key] || 0;
      const armed = state.placeMode === key;
      btn.classList.toggle('armed', armed);
      btn.classList.toggle('cooling', !armed && cd > 0.05);
      const cool = btn.querySelector('.cool');
      cool.textContent = !armed && cd > 0.05 ? Math.ceil(cd) + 's' : '';
      if (!armed) btn.querySelector('span').textContent = powerLabels[key];
    }
  }

  // ---------------------------------------------------------------------------
  // Brain visualiser
  // ---------------------------------------------------------------------------
  function drawBrain(a, now) {
    const cv = el.brainCanvas;
    const cw = cv.clientWidth || 0, ch = cv.clientHeight || 0;
    if (cw < 20 || ch < 20) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    // background radial
    const bg = ctx.createRadialGradient(cw * 0.5, ch * 0.45, 8, cw * 0.5, ch * 0.45, Math.max(cw, ch) * 0.62);
    bg.addColorStop(0, 'rgba(34,44,54,0.55)'); bg.addColorStop(1, 'rgba(6,9,13,0.15)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, cw, ch);
    const padTop = 24, padBot = 12;
    const inX = 54, hidX = cw * 0.5, outX = cw - 58;
    const inPos = [], hidPos = [], outPos = [];
    for (let i = 0; i < BRAIN_IN; i++) inPos.push({ x: inX, y: padTop + (i / (BRAIN_IN - 1)) * (ch - padTop - padBot) });
    for (let i = 0; i < BRAIN_HID; i++) hidPos.push({ x: hidX, y: padTop + 10 + (i / (BRAIN_HID - 1)) * (ch - padTop - padBot - 20) });
    for (let i = 0; i < BRAIN_OUT; i++) outPos.push({ x: outX, y: padTop + 4 + (i / (BRAIN_OUT - 1)) * (ch - padTop - padBot - 8) });
    // headers
    ctx.font = '600 6.5px ui-monospace, monospace'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(201,162,92,0.62)'; ctx.textAlign = 'center';
    ctx.fillText('SENSES', inX, 10); ctx.fillText('RECURRENT', hidX, 10); ctx.fillText('IMPULSE', outX, 10);
    const b = a.brain;
    const hidden = b.hidden, inputs = b.inputs, outputs = b.outputs, scores = b.scores && b.scores.length === BRAIN_OUT ? b.scores : outputs;
    // connection drawing helper
    const lines = [];
    const pushLine = (x1, y1, x2, y2, w, act, kind, idx) => {
      const mag = Math.min(1, Math.abs(w) * 0.5 + Math.abs(act) * 0.7);
      if (Math.abs(w) < 0.13) return;
      lines.push({ x1, y1, x2, y2, w, act, mag, kind, idx });
    };
    for (let h = 0; h < BRAIN_HID; h++) for (let i = 0; i < BRAIN_IN; i++) {
      const idx = h * BRAIN_IN + i;
      if (!b.m1[idx]) continue;
      pushLine(inPos[i].x, inPos[i].y, hidPos[h].x, hidPos[h].y, b.w1[idx], inputs[i] * hidden[h], 1, idx);
    }
    for (let h = 0; h < BRAIN_HID; h++) for (let k = 0; k < BRAIN_HID; k++) {
      const idx = h * BRAIN_HID + k;
      if (!b.m2[idx] || Math.abs(b.w2[idx]) < 0.22) continue;
      pushLine(hidPos[k].x, hidPos[k].y, hidPos[h].x, hidPos[h].y, b.w2[idx] * 0.6, hidden[h] * hidden[k], 2, idx);
    }
    for (let o = 0; o < BRAIN_OUT; o++) for (let h = 0; h < BRAIN_HID; h++) {
      const idx = o * BRAIN_HID + h;
      if (!b.m3[idx]) continue;
      pushLine(hidPos[h].x, hidPos[h].y, outPos[o].x, outPos[o].y, b.w3[idx], outputs[o] * hidden[h], 3, idx);
    }
    // draw coarse lines
    ctx.lineWidth = 0.7;
    for (const L of lines) {
      if (L.mag < 0.06) continue;
      ctx.strokeStyle = L.w > 0 ? `rgba(224,170,94,${(0.045 + L.mag * 0.25).toFixed(3)})` : `rgba(106,150,190,${(0.05 + L.mag * 0.25).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(L.x1, L.y1); ctx.lineTo(L.x2, L.y2); ctx.stroke();
    }
    // firing pulses along the strongest active paths
    lines.sort((p, q) => (Math.abs(q.w) * (0.3 + q.mag)) - (Math.abs(p.w) * (0.3 + p.mag)));
    const top = lines.slice(0, 16);
    for (let i = 0; i < top.length; i++) {
      const L = top[i];
      if (L.mag < 0.1) continue;
      const ph = ((now * 0.75 + i * 0.173 + (L.kind === 2 ? 0.4 : 0)) % 1);
      const t = L.kind === 3 ? ph : 1 - ph;
      // line highlight
      ctx.strokeStyle = L.w > 0 ? `rgba(246,204,128,${0.25 + L.mag * 0.35})` : `rgba(150,195,235,${0.22 + L.mag * 0.32})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath(); ctx.moveTo(L.x1, L.y1); ctx.lineTo(L.x2, L.y2); ctx.stroke();
      const px = L.x1 + (L.x2 - L.x1) * t, py = L.y1 + (L.y2 - L.y1) * t;
      ctx.beginPath(); ctx.arc(px, py, 2.0, 0, 6.3); ctx.fillStyle = L.w > 0 ? '#ffe3a6' : '#b0d2ef'; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, 4.4, 0, 6.3); ctx.fillStyle = L.w > 0 ? 'rgba(255,196,100,0.18)' : 'rgba(120,170,220,0.16)'; ctx.fill();
    }
    // nodes
    const nodeFill = (val, bias = 0) => {
      const v = Math.max(-1, Math.min(1, val + bias));
      if (v >= 0) return `rgba(${Math.round(90 + v * 150)},${Math.round(70 + v * 125)},${Math.round(46 + v * 58)},1)`;
      return `rgba(${Math.round(58 + v * 18)},${Math.round(76 + v * 38)},${Math.round(102 + v * 72)},1)`;
    };
    // inputs
    ctx.font = '5.8px ui-monospace, monospace';
    for (let i = 0; i < BRAIN_IN; i++) {
      const v = Math.max(0, Math.min(1, inputs[i]));
      const p = inPos[i];
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.6 + v * 2.0, 0, 6.3);
      ctx.fillStyle = nodeFill(v, 0.05); ctx.fill();
      ctx.strokeStyle = v > 0.55 ? 'rgba(255,214,137,0.8)' : 'rgba(150,165,168,0.35)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillStyle = v > 0.5 ? 'rgba(236,221,191,0.92)' : 'rgba(170,158,139,0.62)';
      ctx.fillText(IN_SHORT[i] || BRAIN_INPUTS[i], p.x - 8, p.y);
    }
    // hidden
    for (let h = 0; h < BRAIN_HID; h++) {
      const v = hidden[h], p = hidPos[h];
      const r = 4.2 + Math.abs(v) * 2.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.3); ctx.fillStyle = nodeFill(v); ctx.fill();
      if (Math.abs(v) > 0.35) { ctx.beginPath(); ctx.arc(p.x, p.y, r + 3.2, 0, 6.3); ctx.fillStyle = v > 0 ? 'rgba(240,170,80,0.12)' : 'rgba(90,145,200,0.12)'; ctx.fill(); }
      ctx.strokeStyle = 'rgba(201,190,165,0.4)'; ctx.lineWidth = 0.8; ctx.stroke();
    }
    // outputs
    ctx.font = '6px ui-monospace, monospace';
    for (let o = 0; o < BRAIN_OUT; o++) {
      const v = Math.max(-1, Math.min(1, outputs[o]));
      const sc = scores[o] || 0;
      const chosen = o === a.lastChoice && !a.dead;
      const p = outPos[o];
      const r = 4.5 + Math.min(2.8, Math.max(0, sc) * 1.2);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.3);
      ctx.fillStyle = chosen ? '#f4c66e' : nodeFill(v, 0.02); ctx.fill();
      ctx.strokeStyle = chosen ? '#fff0c2' : 'rgba(201,190,165,0.36)'; ctx.lineWidth = chosen ? 1.5 : 0.8; ctx.stroke();
      if (chosen) {
        const pulse = 1 + 0.14 * Math.sin(now * 5);
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 4.2 * pulse, 0, 6.3);
        ctx.strokeStyle = 'rgba(247,211,137,0.7)'; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.textAlign = 'left'; ctx.fillStyle = chosen ? '#f4d797' : 'rgba(178,164,142,0.7)';
      ctx.fillText(OUT_SHORT[o], p.x + 10, p.y);
    }
  }

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  let lastFrame = performance.now();
  let hudTimer = 0, brainTimer = 0;
  let started = false;
  function frame(now) {
    const raw = Math.min(0.06, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    if (state.speed > 0) sim.tick(raw * state.speed);
    renderer.sync(raw, !started);
    renderer.render();
    if (!started) {
      started = true;
      el.loading.classList.add('done');
      const sum = sim.getSummary();
      updateRealm(sum);
      updateChronicle();
      updatePowers();
    }
    hudTimer += raw; brainTimer += raw;
    if (hudTimer >= 0.24) {
      hudTimer = 0;
      updateRealm(sim.getSummary());
      updateChronicle();
      updatePowers();
      if (!el.inspector.hidden && state.selected) updateInspector(false);
      if (state.followId != null) {
        const a = sim.agent(state.followId);
        if (!a || a.dead) { state.followId = null; renderer.setFollow(null); }
      }
    }
    if (brainTimer >= 0.075) {
      brainTimer = 0;
      if (!el.inspector.hidden && state.selected && state.selected.type === 'agent' && state.tab === 'mind') {
        const a = sim.agent(state.selected.id);
        if (a) { drawBrain(a, now / 1000); updateMindCaption(a); }
      }
    }
    requestAnimationFrame(frame);
  }
  function updateMindCaption(a) {
    const chosen = BRAIN_ACTIONS[a.lastChoice] || a.action;
    el.brainAction.textContent = a.dead ? 'The mind is still' : `Impulse: ${chosen[0].toUpperCase() + chosen.slice(1)} — ${ACTION_TEXT[chosen] || ''}`;
    el.brainReward.textContent = a.dopamine > 0.06 ? `Dopamine surge · +${(a.lastReward > 0 ? a.lastReward : 0).toFixed(1)}` : (Math.abs(a.lastReward) > 0.03 ? `Reward pulse ${a.lastReward > 0 ? '+' : ''}${a.lastReward.toFixed(1)}` : 'No reward pulse');
    el.brainReward.style.color = a.dopamine > 0.06 ? '#f1cf81' : '#a7c7a0';
  }

  window.addEventListener('resize', () => {
    renderer.resize();
    closePanels();
    setTimeout(() => { if (state.selected?.type === 'agent') updateInspector(true); }, 60);
  });
  // touchstart / pointerdown on canvas hides mobile panels & hint
  canvas.addEventListener('pointerdown', () => { closeMobilePanels(); hideHint(); });

  // Paint and evaluate the first frame immediately so the HUD is ready before
  // the browser animation loop begins; frame() schedules the next tick itself.
  frame(performance.now());
}

start();
