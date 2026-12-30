import {
  AshenSim, TECHS, TECH_ORDER, STRUCTURES, CLAN_DEFS, WEAPONS, ERA_NAMES, DAY_LENGTH,
  BRAIN_IN, BRAIN_HID, BRAIN_OUT, BRAIN_INPUTS, BRAIN_OUTPUTS, BRAIN_ACTIONS, SEASONS,
  ROYAL_BUILDINGS, ROYAL_UNITS, royalUpgradeCost, royalUpgradeTime, CAMPAIGN_CENTURIES,
} from './sim.js';
import { AshenRenderer } from './render.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IN_SHORT = ['Hunger', 'Cold', 'Tired', 'Fear', 'Pain', 'Domin.', 'Greed', 'Loyal', 'Food', 'Wood', 'Stone', 'Ore', 'Threat', 'Water', 'Home', 'Dark', 'Crowd', 'Curious'];
const OUT_SHORT = ['Forage', 'Gather', 'Rest', 'Social', 'Build', 'Craft', 'Attack', 'Flee'];
const ACTION_TEXT = {
  forage: 'foraging for food', gather: 'gathering raw materials', rest: 'resting and recovering',
  socialize: 'seeking company or ritual', build: 'raising a structure', craft: 'tinkering toward a discovery',
  attack: 'hunting, fighting or raiding', flee: 'fleeing danger', move: 'marching under orders', idle: 'standing idle', dead: 'deceased',
  tend: 'tending the herd and pen', moot: 'holding council at the moot', preach: 'preaching a doctrine abroad',
};
const STRUCT_DESC = {
  campfire: 'A ring of stones, dry tinder and stubborn flame. It is the first architecture of safety: warmth, cooked meat and a place to speak laws aloud.',
  workshop: 'A timber lean-to and hide awning over a stone anvil. Tools are knapped, repaired and improved beneath this roof.',
  farm: 'Dark tilled earth and rows of grain beside the river. A scarecrow keeps the first watch over a harvest nobody has to chase.',
  corral: 'A fenced pen of woven hurdles and a stone trough. Wild boars and oxen are kept and bred here; yoked oxen pull the plough and haul timber, while the herder shelters the herd from winter and famine.',
  kiln: 'River clay fired into a domed oven. The heat inside is fierce enough to bake pots — and later, to make iron weep.',
  forge: 'Stone furnace, charcoal heat and an iron anvil beneath a thatch roof. Blades are born here from red metal and patience.',
  wall: 'Sharpened logs, stone footings and a clan banner. The first boundary that says: this ground is ours.',
  shrine: 'A ring of standing stones, a carved pole and offerings of grain. Here the clans try to bargain with thunder and the dark.',
  keep: 'Mortared stone rising above the palisade, with arrow slits, banner and fire. The valley has found itself a throne.',
  market: 'A timber counter under a patched awning, heaped with grain sacks, iron ingots and rolled hides. On market day the kin-band gathers here to barter, gossip and load the pack-mules.',
};
const TRADE_LABELS = { food: 'grain', iron: 'iron', hide: 'hides' };
function goodsText(goods) {
  const parts = [];
  for (const g of ['food', 'iron', 'hide']) {
    const qty = goods[g] || 0;
    if (qty < 0.05) continue;
    const rounded = g === 'food' ? Math.round(qty) : Math.round(qty * 10) / 10;
    if (rounded <= 0) continue;
    parts.push(`${rounded} ${TRADE_LABELS[g]}`);
  }
  return parts.join(', ') || 'a light load';
}

function start() {
  const sim = new AshenSim(1379);
  const canvas = $('stage');
  let renderer;
  const state = {
    speed: 1, selected: null, followId: null, tab: 'mind', placeMode: null,
    lastEventId: 0, chronicleInit: false, toastTimer: 0, hintTimer: 0, uiAt: 0, brainAt: 0, inspectorAt: 0,
    notice: '',
    treeFocusId: null, treeData: null, treeView: null, treeRects: [], treeWorld: { w: 0, h: 0 }, treeAgentId: null,
    treePointers: new Map(), treeGestureMoved: false, treePinchStart: 0, treePinchZoom: 1, treePinchMid: null,
    selection: [], commandMode: null, groups: Array(10).fill(null), bindMode: false, boxSelect: false,
    overlay: true, economyTab: 'build', buildType: null,
    campaignSetupOpen: true, campaignEndScreenOpen: false, campaignHudOpen: window.innerWidth > 780,
    campaignSetupMode: 'initial', setupCentury: 'dawn', setupRulerId: null,
    campaignEndShown: false, campaignEndAcknowledged: false, campaignLegacySaved: false, campaignClaimAlert: 0,
  };
  try {
    renderer = new AshenRenderer(canvas, sim, {
      onPick(hit, gp, shiftKey) {
        closeMobilePanels();
        hideHint();
        handleCanvasPick(hit, gp, shiftKey === true);
      },
      onCommand(hit, gp) { handleRightCommand(hit, gp); },
      onBoxSelect(ids, additive) {
        setSelection(ids, { additive });
        if (state.boxSelect) setBoxSelectMode(false);
      },
      onPlace(x, z) {
        if (!state.placeMode) return;
        const kind = state.placeMode;
        if (kind === 'build') {
          const type = state.buildType;
          const res = sim.queueBuild(type, x, z);
          if (res.ok) {
            cancelPlacement();
            flashHint(res.msg);
            updateEconomyPanel(true);
          } else flashHint(res.msg);
          return;
        }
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
    locateBtn: $('locateBtn'), followBtn: $('followBtn'), placeBody: $('placeBody'), placeDesc: $('placeDesc'),
    placeMeta: $('placeMeta'), placeLocate: $('placeLocate'), hint: $('hint'), toast: $('toast'), godBar: $('godBar'),
    crownBlock: $('crownBlock'), treeBack: $('treeBack'), treeCrumb: $('treeCrumb'), treeZoomOut: $('treeZoomOut'), treeZoomIn: $('treeZoomIn'),
    treeFit: $('treeFit'), familyCanvas: $('familyCanvas'), traitInheritance: $('traitInheritance'),
    tradeLedger: $('tradeLedger'), holdingsPanel: $('holdingsPanel'), warbandsPanel: $('warbandsPanel'), lawsPanel: $('lawsPanel'), faithPanel: $('faithPanel'), economyPanel: $('economyPanel'),
    campaignHud: $('campaignHud'), campaignModal: $('campaignModal'), campaignEnd: $('campaignEnd'),
    rtsDock: $('rtsDock'), rtsUnits: $('rtsUnits'), rtsCard: $('rtsCard'), rtsGroups: $('rtsGroups'), rtsClose: $('rtsClose'),
    boxSelectBtn: $('boxSelectBtn'),
  };
  const coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (coarsePointer && el.boxSelectBtn) el.boxSelectBtn.style.display = 'inline-flex';
  const hintOriginal = (coarsePointer || window.innerWidth <= 780)
    ? 'Drag to pan <b>·</b> Tap a soul to select <b>·</b> Box or the command card commands groups'
    : 'Left-drag to select <b>·</b> Right-drag to pan <b>·</b> Scroll to zoom <b>·</b> Right-click to command';
  el.hint.innerHTML = hintOriginal;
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
    if (e.ctrlKey || e.metaKey) {
      if (/^[1-9]$/.test(e.key)) { e.preventDefault(); bindGroup(Number(e.key)); }
      return;
    }
    if (/^[1-9]$/.test(e.key) && state.groups[Number(e.key)] && state.groups[Number(e.key)].length) {
      e.preventDefault();
      recallGroup(Number(e.key));
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); setSpeed(state.speed === 0 ? 1 : 0); }
    else if (e.key === '1') setSpeed(1);
    else if (e.key === '2') setSpeed(2);
    else if (e.key === '4') setSpeed(4);
    else if (e.key === 'Escape') {
      if (state.placeMode) cancelPlacement();
      else if (state.selection.length) clearSelection();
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
    renderer.resetCamera(); deselect();
    if (state.boxSelect) setBoxSelectMode(false);
    closePanels(); hideHint();
  };
  $('camPreset').onclick = () => {
    const name = renderer.cycleCameraPreset();
    if (state.boxSelect) setBoxSelectMode(false);
    closePanels(); hideHint();
    flashHint(`Orbiting view: ${name}`);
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
    state.buildType = null;
    renderer.setPlacement(null);
    restoreHint();
    updateEconomyPanel(true);
  }

  // ---------------------------------------------------------------------------
  // Selection & inspector
  // ---------------------------------------------------------------------------
  function dropUnitSelection() {
    state.selection = [];
    state.commandMode = null;
    state.bindMode = false;
    renderer.setSelection([]);
    document.body.classList.remove('has-selection');
    syncRtsDock();
  }
  function clearSelection() {
    state.selected = null; state.followId = null;
    renderer.setSelected(null); renderer.setFollow(null);
    el.inspector.hidden = true;
    dropUnitSelection();
  }
  function deselect() { clearSelection(); }
  function selectAgent(a, keepGroup = false) {
    makeRoomForInspector();
    if (!keepGroup) {
      state.selection = [a.id];
      renderer.setSelection(state.selection);
      document.body.classList.add('has-selection');
    }
    state.selected = { type: 'agent', id: a.id }; state.followId = null; state.tab = 'mind';
    state.treeFocusId = a.id; state.treeView = null; state.treeData = null; state.treeAgentId = a.id;
    state.treePointers.clear();
    renderer.setFollow(null);
    renderer.setSelected({ type: 'agent', id: a.id });
    el.inspector.hidden = false;
    showTab('mind');
    updateInspector(true);
    syncRtsDock();
  }
  function selectStructure(s) {
    makeRoomForInspector();
    dropUnitSelection();
    state.selected = { type: 'structure', id: s.id }; state.followId = null;
    renderer.setSelected({ type: 'structure', id: s.id });
    el.inspector.hidden = false;
    updatePlaceInspector(s);
  }
  function selectMonolith(m) {
    makeRoomForInspector();
    dropUnitSelection();
    state.selected = { type: 'monolith', id: m.id }; state.followId = null;
    renderer.setSelected({ type: 'monolith', id: m.id });
    el.inspector.hidden = false;
    el.inspector.classList.remove('royal');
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

  // ---------------------------------------------------------------------------
  // RTS selection, orders, command card & control groups
  // ---------------------------------------------------------------------------
  function shortRole(a) {
    if (!a || a.dead) return 'Dead';
    const d = a.dignity || {};
    if (d.highKing) return 'King';
    if (d.crownHeir) return 'Crown Heir';
    if (d.chief) return 'Chief';
    if (d.regent) return 'Regent';
    if (d.heir) return 'Heir';
    if (d.claimant) return 'Claimant';
    if (a.warbandId && a.warbandRole) return a.warbandRole === 'archer' ? 'Archer' : a.warbandRole === 'leader' ? 'Banner' : 'Shield';
    if (a.missionary) return 'Missionary';
    if (a.clanRole === 'herder') return 'Herder';
    if (a.royalTroop && a.unitType && ROYAL_UNITS[a.unitType]) return ROYAL_UNITS[a.unitType].role;
    if (a.clan === 'outlaw') return 'Outlaw';
    if (a.age < 16) return 'Child';
    if (a.weapon) return 'Warrior';
    return 'Kin';
  }
  function flashHint(text) {
    showHint(text);
    clearTimeout(el.hintTimer);
    el.hintTimer = setTimeout(hideHint, 2400);
  }
  function setSelection(ids, opts = {}) {
    const merged = opts.additive ? [...state.selection, ...(ids || [])] : (ids || []);
    const alive = [];
    const seen = new Set();
    for (const id of merged) {
      if (seen.has(id)) continue;
      seen.add(id);
      const a = sim.agent(id);
      if (a && !a.dead) alive.push(id);
      if (alive.length >= 36) break;
    }
    if (!alive.length) {
      if (opts.additive) return;
      clearSelection();
      return;
    }
    state.selection = alive;
    renderer.setSelection(alive);
    document.body.classList.add('has-selection');
    if (alive.length === 1) {
      const a = sim.agent(alive[0]);
      if (a) selectAgent(a);
    } else {
      state.selected = null;
      renderer.setSelected(null);
      el.inspector.hidden = true;
      syncRtsDock();
    }
  }
  function syncRtsDock() {
    if (!el.rtsDock) return;
    if (!state.selection.length) {
      el.rtsDock.hidden = true;
      document.body.classList.remove('has-selection');
      state.commandMode = null;
      state.bindMode = false;
      if (el.rtsCard) el.rtsCard.querySelectorAll('.rts-cmd').forEach(b => b.classList.remove('armed'));
      return;
    }
    el.rtsDock.hidden = false;
    document.body.classList.add('has-selection');
    const chips = [];
    for (const id of state.selection) {
      const a = sim.agent(id);
      if (!a || a.dead) continue;
      const clan = sim.clanMap[a.clan] || { tint: '#888' };
      const hp = Math.max(0, Math.min(100, (a.health / a.maxHealth) * 100));
      const role = shortRole(a);
      chips.push(`<button type="button" class="rts-chip" data-id="${a.id}" title="${esc(a.name)} — ${esc(role)}"><i class="clan-swatch" style="--tint:${clan.tint}"></i><span class="rts-chip-name">${esc(a.name.split(' ')[0])}</span><span class="rts-chip-hp"><b style="width:${hp.toFixed(0)}%;background:${hp > 55 ? '#8fc46f' : hp > 28 ? '#e0b35a' : '#d8624f'}"></b></span></button>`);
    }
    el.rtsUnits.innerHTML = chips.join('');
    el.rtsCard.querySelectorAll('.rts-cmd').forEach(b => b.classList.toggle('armed', b.dataset.command === state.commandMode));
    const groupBtns = [];
    for (let i = 1; i <= 9; i++) {
      const bound = !!(state.groups[i] && state.groups[i].length);
      groupBtns.push(`<button type="button" class="rts-group ${bound ? 'bound' : ''} ${state.bindMode ? 'bind-armed' : ''}" data-group="${i}" title="${bound ? 'Recall group ' + i + ' · use Bind to overwrite' : 'Bind selected units to group ' + i}">${i}</button>`);
    }
    el.rtsGroups.innerHTML = `<button type="button" id="rtsBind" class="${state.bindMode ? 'armed' : ''}" title="Bind selected units to a group slot">Bind</button>${groupBtns.join('')}`;
  }
  function updateRtsLive() {
    if (!state.selection.length) return;
    const alive = state.selection.filter(id => { const a = sim.agent(id); return a && !a.dead; });
    if (alive.length !== state.selection.length) {
      const keepInspector = state.selected && state.selected.type === 'agent' && alive.includes(state.selected.id);
      if (!alive.length) { clearSelection(); return; }
      state.selection = alive;
      renderer.setSelection(alive);
      if (!keepInspector && alive.length > 1) { el.inspector.hidden = true; state.selected = null; renderer.setSelected(null); }
      syncRtsDock();
    }
    for (const id of state.selection) {
      const a = sim.agent(id);
      if (!a) continue;
      const bar = el.rtsUnits.querySelector(`.rts-chip[data-id="${id}"] .rts-chip-hp b`);
      if (!bar) continue;
      const hp = Math.max(0, Math.min(100, (a.health / a.maxHealth) * 100));
      bar.style.width = hp.toFixed(0) + '%';
      bar.style.background = hp > 55 ? '#8fc46f' : hp > 28 ? '#e0b35a' : '#d8624f';
    }
  }
  function setCommandMode(mode) {
    state.commandMode = mode || null;
    state.bindMode = false;
    if (el.rtsCard) el.rtsCard.querySelectorAll('.rts-cmd').forEach(b => b.classList.toggle('armed', b.dataset.command === state.commandMode));
    syncRtsDock();
    if (state.commandMode) {
      const hints = {
        move: 'Tap the ground to march the selected units',
        gather: 'Tap a resource, or the ground beside one, to gather',
        build: 'Tap a construction site, or the ground beside it, to help build',
        attack: 'Tap an enemy or open ground to attack-move',
      };
      showHint(hints[state.commandMode] || '');
    } else restoreHint();
  }
  function setBoxSelectMode(on) {
    state.boxSelect = !!on;
    renderer.setBoxSelect(state.boxSelect);
    if (el.boxSelectBtn) {
      el.boxSelectBtn.classList.toggle('active', state.boxSelect);
      el.boxSelectBtn.setAttribute('aria-pressed', String(state.boxSelect));
    }
    if (state.boxSelect) showHint('Drag a box around the clansfolk you want to select');
    else restoreHint();
  }
  function bindGroup(n) {
    if (!state.selection.length) { flashHint('Select some clansfolk first'); return; }
    state.groups[n] = state.selection.slice();
    state.bindMode = false;
    flashHint(`Group ${n} bound to ${state.groups[n].length} selected`);
    syncRtsDock();
  }
  function recallGroup(n) {
    const g = state.groups[n];
    if (!g || !g.length) return;
    const alive = g.filter(id => { const a = sim.agent(id); return a && !a.dead; });
    state.groups[n] = alive.length ? alive : null;
    if (!alive.length) { flashHint(`Group ${n} has fallen`); syncRtsDock(); return; }
    setSelection(alive);
  }
  function commonSelectionClans() {
    const clans = new Set();
    for (const id of state.selection) { const a = sim.agent(id); if (a) clans.add(a.clan); }
    return clans;
  }
  function executeCommandAt(hit, gp) {
    const mode = state.commandMode;
    if (!mode) return;
    if (!state.selection.length) { setCommandMode(null); return; }
    if (mode === 'move') {
      if (!gp) return;
      sim.commandUnits(state.selection, 'move', { x: gp.x, z: gp.z });
      setCommandMode(null);
      hideHint();
    } else if (mode === 'gather') {
      if (!gp) return;
      const res = sim.commandUnits(state.selection, 'gather', { x: gp.x, z: gp.z, radius: 3.4 });
      if (!res.ok) { flashHint('No harvestable resource there — tap a tree, rock, ore, clay or crop'); return; }
      setCommandMode(null);
      hideHint();
    } else if (mode === 'build') {
      let res;
      if (hit && hit.type === 'structure' && !hit.structure.built) res = sim.commandUnits(state.selection, 'build', { targetKind: 'structure', targetId: hit.structure.id });
      else res = sim.commandUnits(state.selection, 'build', gp ? { x: gp.x, z: gp.z, radius: 7 } : {});
      if (!res.ok) { flashHint('No construction site to build — wait until your clan lays one out'); return; }
      setCommandMode(null);
      hideHint();
    } else if (mode === 'attack') {
      if (hit && hit.type === 'agent' && hit.agent && !hit.agent.dead) {
        if (commonSelectionClans().has(hit.agent.clan)) { flashHint('Cannot attack your own kin — tap an enemy or open ground'); return; }
        sim.commandUnits(state.selection, 'attack', { targetKind: 'agent', targetId: hit.agent.id });
      } else if (hit && hit.type === 'structure' && hit.structure && hit.structure.built) {
        const s = hit.structure;
        if (s.royal || s.clan === 'crown') { flashHint('The Crown’s own works cannot be stormed'); return; }
        const res = sim.commandUnits(state.selection, 'attack', { targetKind: 'structure', targetId: s.id });
        if (!res.ok && res.msg) { flashHint(res.msg); return; }
        flashHint('Warband marches on the structure');
      } else if (gp) sim.commandUnits(state.selection, 'attack', { x: gp.x, z: gp.z });
      setCommandMode(null);
      hideHint();
    }
  }
  function handleCanvasPick(hit, gp, shiftKey) {
    if (state.commandMode) { executeCommandAt(hit, gp); return; }
    if (hit && hit.type === 'agent' && hit.agent) {
      const a = hit.agent;
      if (shiftKey && state.selection.length) {
        const ids = state.selection.includes(a.id) ? state.selection.filter(id => id !== a.id) : [...state.selection, a.id];
        setSelection(ids);
        return;
      }
      if (state.selection.length) {
        const clans = commonSelectionClans();
        if (clans.size && !clans.has(a.clan)) {
          sim.commandUnits(state.selection, 'attack', { targetKind: 'agent', targetId: a.id });
          flashHint('Attack order given');
          return;
        }
        selectAgent(a);
        return;
      }
      selectAgent(a);
      return;
    }
    if (hit && hit.type === 'structure' && hit.structure) {
      if (state.selection.length && !hit.structure.built) {
        sim.commandUnits(state.selection, 'build', { targetKind: 'structure', targetId: hit.structure.id });
        flashHint('Build order given');
        return;
      }
      selectStructure(hit.structure);
      return;
    }
    if (hit && hit.type === 'monolith' && hit.monolith) { selectMonolith(hit.monolith); return; }
    if (state.selection.length && gp) {
      sim.commandUnits(state.selection, 'move', { x: gp.x, z: gp.z });
      return;
    }
    deselect();
  }
  function handleRightCommand(hit, gp) {
    if (!state.selection.length) return;
    if (state.commandMode) setCommandMode(null);
    if (hit && hit.type === 'agent' && hit.agent && !hit.agent.dead) {
      const a = hit.agent;
      if (commonSelectionClans().has(a.clan)) sim.commandUnits(state.selection, 'move', { x: a.x, z: a.z });
      else sim.commandUnits(state.selection, 'attack', { targetKind: 'agent', targetId: a.id });
      return;
    }
    if (hit && hit.type === 'structure' && hit.structure) {
      const s = hit.structure;
      if (!s.built) { sim.commandUnits(state.selection, 'build', { targetKind: 'structure', targetId: s.id }); return; }
      const hasWb = state.selection.some(id => { const a = sim.agent(id); return a && a.warbandId; });
      if (hasWb && !s.royal && s.clan !== 'crown') {
        const res = sim.commandUnits(state.selection, 'attack', { targetKind: 'structure', targetId: s.id });
        flashHint(res.ok ? 'Warband marches on the structure' : (res.msg || 'Cannot storm that structure'));
        return;
      }
      sim.commandUnits(state.selection, 'move', { x: s.x, z: s.z });
      return;
    }
    if (gp) {
      const res = sim.nearestHarvestable(gp.x, gp.z, 1.8);
      if (res) { sim.commandUnits(state.selection, 'gather', { targetKind: 'resource', targetId: res.id }); return; }
      const site = sim.nearestUnbuiltSite(gp.x, gp.z, 2.2);
      if (site) { sim.commandUnits(state.selection, 'build', { targetKind: 'structure', targetId: site.id }); return; }
      sim.commandUnits(state.selection, 'move', { x: gp.x, z: gp.z });
    }
  }
  function bindRtsControls() {
    if (!el.rtsDock) return;
    el.rtsClose.onclick = () => clearSelection();
    el.rtsCard.addEventListener('click', (e) => {
      const btn = e.target.closest('.rts-cmd');
      if (!btn || !state.selection.length) return;
      const cmd = btn.dataset.command;
      if (cmd === 'stop') {
        sim.commandUnits(state.selection, 'stop');
        setCommandMode(null);
        flashHint('Orders cancelled — they return to their own work');
        return;
      }
      setCommandMode(state.commandMode === cmd ? null : cmd);
    });
    el.rtsUnits.addEventListener('click', (e) => {
      const chip = e.target.closest('.rts-chip');
      if (!chip) return;
      const a = sim.agent(Number(chip.dataset.id));
      if (!a || a.dead) return;
      if (state.selection.length > 1) selectAgent(a, true);
      else selectAgent(a);
    });
    el.rtsGroups.addEventListener('click', (e) => {
      const bindBtn = e.target.closest('#rtsBind');
      if (bindBtn) {
        if (!state.selection.length) { flashHint('Select some clansfolk first'); return; }
        state.bindMode = !state.bindMode;
        syncRtsDock();
        if (state.bindMode) flashHint('Tap a group slot to bind the selected units');
        return;
      }
      const gb = e.target.closest('.rts-group');
      if (!gb) return;
      const n = Number(gb.dataset.group);
      if (state.bindMode) { bindGroup(n); return; }
      if (state.groups[n] && state.groups[n].length) recallGroup(n);
      else bindGroup(n);
    });
    if (el.boxSelectBtn) el.boxSelectBtn.onclick = () => setBoxSelectMode(!state.boxSelect);
  }
  el.inspClose.onclick = () => {
    if (state.selection.length > 1) {
      el.inspector.hidden = true;
      state.selected = null;
      renderer.setSelected(null);
    } else deselect();
  };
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
    if (s.royal) {
      const def = ROYAL_BUILDINGS[s.type];
      const lvl = s.level || 1;
      const job = sim.royalBuildQueue.find(j => j.kind === 'build' && j.structureId === s.id);
      const pct = s.built ? 100 : Math.round((job ? Math.min(1, job.elapsed / job.duration) : (s.progress || 0)) * 100);
      el.inspector.classList.add('royal');
      el.tabs.hidden = true;
      document.querySelectorAll('.insp-panel').forEach(p => { p.hidden = true; });
      el.placeBody.hidden = false;
      el.inspTitle.textContent = s.built ? `CROWN STRUCTURE · LEVEL ${lvl}` : `CROWN WORKS · ${pct}% BUILT`;
      el.inspName.textContent = def ? def.name : (meta ? meta.name : 'Royal structure');
      el.inspDot.style.background = '#e3c174'; el.inspDot.style.color = '#e3c174';
      el.inspSub.textContent = s.built ? 'Raised by the royal economy' : (job && job.paused ? 'Construction paused' : 'Royal construction in progress');
      el.placeDesc.textContent = def ? def.desc : (STRUCT_DESC[s.type] || '');
      const ploughRow = s.type === 'farm' && s.built ? `<div><span>Plough</span><b>${s.plough ? 'Ploughed by ox team' : (sim.knows.has('husbandry') && sim.knows.has('masonry') ? 'Being upgraded' : 'Not yet ploughed')}</b></div>` : '';
      el.placeMeta.innerHTML = `
        <div><span>Level</span><b>${lvl} / ${def ? def.maxLevel : 1}</b></div>
        <div><span>Status</span><b>${s.built ? 'Complete' : (job && job.paused ? 'Paused' : pct + '% built')}</b></div>
        <div class="need"><span>Effect</span><b>${esc(def ? buildingEffectText(def, lvl) : 'Royal works')}</b></div>${ploughRow}`;
      el.placeLocate.onclick = () => { renderer.focusOn(s.x, s.z, 1.9); };
      return;
    }
    const clan = sim.clanMap[s.clan] || { name: 'Clanless', tint: '#888' };
    el.inspector.classList.remove('royal');
    el.tabs.hidden = true;
    document.querySelectorAll('.insp-panel').forEach(p => { p.hidden = true; });
    el.placeBody.hidden = false;
    el.inspTitle.textContent = s.built ? `STRUCTURE · ${clan.name.toUpperCase()}` : `CONSTRUCTION SITE · ${clan.name.toUpperCase()}`;
    el.inspName.textContent = meta.name.charAt(0).toUpperCase() + meta.name.slice(1);
    el.inspDot.style.background = clan.tint; el.inspDot.style.color = clan.tint;
    el.inspSub.textContent = s.built ? 'Erected by the labour of the kin-band' : `Laid out in Year ${sim.year} · awaiting timber, stone and hands`;
    el.placeDesc.textContent = STRUCT_DESC[s.type] || '';
    const needs = Object.keys(s.needs).length ? Object.keys(s.needs).map(k => {
      const done = s.have[k] >= s.needs[k] - 0.001;
      return `<span class="${done ? 'done' : ''}">${k} ${Math.floor(Math.min(s.have[k], s.needs[k]))} / ${s.needs[k]}</span>`;
    }).join('') : `<span class="done">${s.type === 'market' ? 'Trading post established' : s.type === 'corral' ? 'Hurdles raised · herd penned' : 'Built by clan labour'}</span>`;
    const near = s.near ? ` · facing ${s.near.kind === 'monolith' ? 'the Black Monolith' : 'an old runestone'}` : '';
    let extra = '';
    if (s.built && s.type === 'corral') {
      const h = s.herderId ? sim.agent(s.herderId) : null;
      extra = `<div><span>Herd</span><b>${s.oxen || 0} oxen · ${s.boars || 0} boars</b></div><div><span>Yoked oxen</span><b>${Math.min(2, s.oxen || 0)}</b></div><div><span>Herder</span><b>${h && !h.dead ? esc(h.name) : 'None'}${s.tended ? ' · tending' : ''}</b></div>`;
    } else if (s.built && s.type === 'farm') {
      extra = `<div><span>Plough</span><b>${s.plough ? 'Ploughed by ox team' : (sim.knows.has('husbandry') && sim.knows.has('masonry') ? 'Being upgraded' : 'Not yet ploughed')}</b></div>`;
    }
    el.placeMeta.innerHTML = `
      <div><span>Status</span><b>${s.built ? 'Complete' : Math.round(s.progress * 100) + '% built'}</b></div>
      <div><span>Clan</span><b>${esc(clan.name)}${near}</b></div>${extra}
      <div class="need"><span>${Object.keys(s.needs).length ? 'Materials delivered' : (s.type === 'market' ? 'Stall' : 'Works')}</span><div class="need-list">${needs}</div></div>`;
    el.placeLocate.onclick = () => { renderer.focusOn(s.x, s.z, 1.9); };
  }

  function royalRoles(a) {
    if (!a || a.dead) return [];
    const d = a.dignity || {};
    const out = [];
    if (d.highKing) out.push('High King');
    else if (d.crownHeir) out.push('Crown Heir');
    if (d.chief && !d.highKing) out.push('Chief');
    if (d.regent) out.push('Regent');
    if (d.heir && !d.crownHeir) out.push('Heir');
    if (d.claimant) out.push('Claimant');
    if (a.lordOf && !d.highKing && !d.chief) {
      const h = sim.holdingById ? sim.holdingById(a.lordOf) : null;
      if (h) out.push(`${a.sex === 'f' ? 'Lady' : 'Lord'} of ${h.name}`);
    }
    if (a.warbandId && a.warbandRole && !d.highKing && !d.chief) out.push(a.warbandRole === 'archer' ? 'Warband Archer' : a.warbandRole === 'leader' ? 'Warband Leader' : 'Warband Shield');
    if (a.missionary && !a.warbandId && !out.length) out.push('Missionary');
    if (a.clanRole === 'herder' && !a.warbandId && !out.length) out.push('Herder');
    if (a.royalTroop && a.unitType && ROYAL_UNITS[a.unitType] && !d.highKing && !d.chief) out.push(`Crown ${ROYAL_UNITS[a.unitType].role}`);
    if (a.clan === 'outlaw' && !out.length) out.push('Outlaw');
    return out;
  }
  function royalLabel(a) {
    if (!a) return '';
    if (a.dead) return a.deadTitle ? 'Late ' + a.deadTitle : 'Deceased';
    return royalRoles(a).join(' · ');
  }
  function roleText(a) {
    if (a.dead) return 'DECEASED';
    const d = a.dignity || {};
    if (d.highKing) return 'HIGH KING';
    if (d.crownHeir) return d.chief ? 'CROWN HEIR · CHIEF' : 'CROWN HEIR';
    if (d.chief) return 'CHIEFTAIN';
    if (d.regent) return 'REGENT';
    if (d.heir) return 'HEIR';
    if (d.claimant) return 'CLAIMANT';
    if (a.lordOf && !d.chief) {
      const h = sim.holdingById ? sim.holdingById(a.lordOf) : null;
      if (h) return (a.sex === 'f' ? 'LADY OF ' : 'LORD OF ') + h.name.toUpperCase();
    }
    if (a.warbandId && a.warbandRole) return a.warbandRole === 'archer' ? 'WARBAND ARCHER' : a.warbandRole === 'leader' ? 'WARBAND LEADER' : 'WARBAND SHIELD';
    if (a.missionary) return 'MISSIONARY';
    if (a.clanRole === 'herder' && !a.warbandId) return 'HERDER';
    if (a.royalTroop && a.unitType && ROYAL_UNITS[a.unitType]) return ROYAL_UNITS[a.unitType].name.toUpperCase();
    if (a.clan === 'outlaw') return 'OUTLAW';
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
    const dg = a.dignity || {};
    const royalAccent = a.dead ? null : (dg.highKing || dg.crownHeir) ? '#ecd08d' : (dg.chief || dg.heir) ? '#d8b36c' : dg.regent ? '#9ed8e4' : (dg.claimant ? '#ff8873' : null);
    el.inspDot.style.background = royalAccent || clan.tint; el.inspDot.style.color = royalAccent || clan.tint;
    el.inspector.classList.toggle('royal', !a.dead && !!(dg.highKing || dg.chief || dg.crownHeir));
    const sexWord = a.sex === 'f' ? 'Woman' : 'Man';
    const status = a.dead ? `Dead — ${a.deathCause}` : a.infection > 0 ? 'Fevered' : (royalLabel(a) || (a.age < 16 ? 'Child' : 'Clanfolk'));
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
      syncFamilyView(a);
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
  // Dynasty family-tree viewer
  // ---------------------------------------------------------------------------
  const TREE_SKIN = [[214, 164, 127], [192, 138, 99], [158, 111, 79], [224, 184, 150], [127, 90, 65], [242, 203, 164]];
  const TREE_HAIR = ['#2b211a', '#4a3020', '#191513', '#6f4526', '#b1814a', '#d3b380', '#7b7b7e', '#e5ddd0'];
  const TREE_TRAITS = [
    ['muscle', 'Muscle'], ['diseaseResist', 'Disease resistance'], ['height', 'Height'], ['longevity', 'Longevity'],
    ['aggression', 'Aggression'], ['curiosity', 'Curiosity'], ['coldResist', 'Cold resistance'],
  ];
  let familyBound = false;

  function hexRGB(hex) {
    let h = String(hex || '#8c8172').replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16) || 0x8c8172;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbStr(c, mul = 1, alpha = 1) {
    const r = Math.max(0, Math.min(255, Math.round(c[0] * mul)));
    const g = Math.max(0, Math.min(255, Math.round(c[1] * mul)));
    const b = Math.max(0, Math.min(255, Math.round(c[2] * mul)));
    return alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
  }
  function mixHex(hex, target, t) {
    const a = hexRGB(hex), b = hexRGB(target);
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
  }
  function treeRoundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function relationForGen(gen, sex) {
    const m = sex === 'm';
    if (gen === 0) return 'This life';
    if (gen > 0) {
      if (gen === 1) return m ? 'Son' : 'Daughter';
      if (gen === 2) return m ? 'Grandson' : 'Granddaughter';
      return m ? 'Great-grandson' : 'Great-granddaughter';
    }
    const k = -gen;
    if (k === 1) return m ? 'Father' : 'Mother';
    if (k === 2) return m ? 'Grandfather' : 'Grandmother';
    return m ? 'Great-grandfather' : 'Great-grandmother';
  }

  function buildDynastyTree(focusId) {
    const focus = sim.agent(focusId);
    if (!focus) return null;
    const nodes = new Map();
    nodes.set(focus.id, { a: focus, gen: 0 });
    // descendants (up to four generations)
    let frontier = [{ a: focus, depth: 0 }];
    while (frontier.length) {
      const next = [];
      for (const f of frontier) {
        if (f.depth >= 4) continue;
        for (const cid of f.a.children || []) {
          const c = sim.agent(cid);
          if (!c) continue;
          if (!nodes.has(c.id)) {
            nodes.set(c.id, { a: c, gen: f.depth + 1 });
            next.push({ a: c, depth: f.depth + 1 });
          }
        }
      }
      frontier = next;
    }
    // ancestors (up to four generations)
    frontier = [{ a: focus, depth: 0 }];
    while (frontier.length) {
      const next = [];
      for (const f of frontier) {
        if (f.depth >= 4) continue;
        for (const pid of f.a.parents || []) {
          const p = sim.agent(pid);
          if (!p) continue;
          if (!nodes.has(p.id)) {
            nodes.set(p.id, { a: p, gen: -(f.depth + 1) });
            next.push({ a: p, depth: f.depth + 1 });
          }
        }
      }
      frontier = next;
    }
    const nodeList = [...nodes.values()];
    const edges = [];
    const seen = new Set();
    for (const node of nodeList) {
      for (const pid of node.a.parents || []) {
        if (!nodes.has(pid)) continue;
        const key = pid + '>' + node.a.id;
        if (!seen.has(key)) { seen.add(key); edges.push({ from: pid, to: node.a.id }); }
      }
    }
    for (const node of nodeList) node.relation = node.a.id === focus.id ? 'This life' : relationForGen(node.gen, node.a.sex);
    return { focusId: focus.id, focus, nodes: nodeList, edges, nodeMap: nodes };
  }

  function layoutDynastyTree(data, width, height) {
    const rows = new Map();
    for (const n of data.nodes) {
      if (!rows.has(n.gen)) rows.set(n.gen, []);
      rows.get(n.gen).push(n);
    }
    const gens = [...rows.keys()].sort((a, b) => a - b);
    const indexOf = new Map();
    for (const gen of gens) {
      const row = rows.get(gen);
      row.sort((a, b) => a.a.id - b.a.id);
      row.forEach((n, i) => indexOf.set(n.a.id, i));
    }
    const adj = new Map();
    data.nodes.forEach(n => adj.set(n.a.id, []));
    for (const e of data.edges) { adj.get(e.from).push(e.to); adj.get(e.to).push(e.from); }
    for (let iter = 0; iter < 6; iter++) {
      const order = iter % 2 === 0 ? gens : gens.slice().reverse();
      for (const gen of order) {
        if (gen === 0) continue;
        const row = rows.get(gen);
        const bary = new Map();
        row.forEach((n, i) => {
          const neigh = adj.get(n.a.id).map(id => data.nodeMap.get(id)).filter(m => m && m.gen !== gen && indexOf.has(m.a.id));
          bary.set(n.a.id, neigh.length ? neigh.reduce((s, m) => s + indexOf.get(m.a.id), 0) / neigh.length : i);
        });
        row.sort((x, y) => (bary.get(x.a.id) - bary.get(y.a.id)) || (x.a.id - y.a.id));
        row.forEach((n, i) => indexOf.set(n.a.id, i));
      }
    }
    const CARD_W = 98, CARD_H = 116, H_GAP = 116, V_GAP = 146;
    for (const gen of gens) {
      const row = rows.get(gen);
      row.forEach((n, i) => { n.x = (i - (row.length - 1) / 2) * H_GAP; n.y = gen * V_GAP; });
    }
    // pull each row toward the barycenter of its connections, then restore gaps
    for (let iter = 0; iter < 40; iter++) {
      for (const gen of gens) {
        if (gen === 0) continue;
        const row = rows.get(gen);
        if (!row || !row.length) continue;
        const desired = new Map();
        for (const n of row) {
          const neigh = adj.get(n.a.id).map(id => data.nodeMap.get(id)).filter(m => m && m.gen !== gen);
          desired.set(n.a.id, neigh.length ? n.x + (neigh.reduce((s, m) => s + m.x, 0) / neigh.length - n.x) * 0.42 : n.x);
        }
        for (const n of row) n.x = desired.get(n.a.id);
        row.sort((a, b) => a.x - b.x);
        for (let i = 1; i < row.length; i++) if (row[i].x < row[i - 1].x + H_GAP) row[i].x = row[i - 1].x + H_GAP;
        const avg = row.reduce((s, n) => s + n.x, 0) / row.length;
        for (const n of row) n.x -= avg;
      }
    }
    for (const n of rows.get(0) || []) n.x = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of data.nodes) {
      minX = Math.min(minX, n.x - CARD_W / 2); maxX = Math.max(maxX, n.x + CARD_W / 2);
      minY = Math.min(minY, n.y - CARD_H / 2); maxY = Math.max(maxY, n.y + CARD_H / 2);
    }
    data.bounds = { w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY), cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, CARD_W, CARD_H };
    data.rows = rows;
    state.treeFit = { w: data.bounds.w, h: data.bounds.h, cx: data.bounds.cx, cy: data.bounds.cy, pad: 34, cardW: CARD_W, cardH: CARD_H };
    void width; void height;
  }

  function fitTreeView(cw, ch) {
    const f = state.treeFit;
    if (!f) { state.treeView = { scale: 1, tx: cw / 2, ty: ch / 2 }; return; }
    const s = Math.min(1.22, Math.max(0.4, Math.min((cw - f.pad * 2) / f.w, (ch - f.pad * 2) / f.h)));
    state.treeView = { scale: s, tx: cw / 2 - f.cx * s, ty: ch / 2 - f.cy * s };
  }

  function rebuildFamilyTree(keepView = false) {
    const focus = state.treeFocusId ? sim.agent(state.treeFocusId) : null;
    if (!focus) { state.treeData = null; return; }
    const data = buildDynastyTree(focus.id);
    if (!data) { state.treeData = null; return; }
    const cv = el.familyCanvas;
    const cw = cv.clientWidth || 330, ch = cv.clientHeight || 280;
    layoutDynastyTree(data, cw, ch);
    state.treeData = data;
    state.treeFocusId = focus.id;
    if (!keepView || !state.treeView || state.treeDims?.w !== cw || state.treeDims?.h !== ch) {
      state.treeView = null;
      fitTreeView(cw, ch);
    }
    state.treeDims = { w: cw, h: ch };
    drawFamilyCanvas();
  }

  function syncFamilyView(selectedAgent) {
    const changed = state.treeAgentId !== selectedAgent.id;
    if (changed) {
      state.treeAgentId = selectedAgent.id;
      state.treeFocusId = selectedAgent.id;
      state.treeView = null;
      state.treeData = null;
    }
    if (!state.treeFocusId || !sim.agent(state.treeFocusId)) state.treeFocusId = selectedAgent.id;
    rebuildFamilyTree(!!state.treeView);
    updateTreeControls(selectedAgent);
    renderTraitInheritance(sim.agent(state.treeFocusId) || selectedAgent);
  }

  function focusTreeOn(id) {
    const a = sim.agent(id);
    if (!a) return;
    state.treeFocusId = id;
    state.treeView = null;
    state.treeData = null;
    rebuildFamilyTree(false);
    const sel = state.selected && state.selected.type === 'agent' ? sim.agent(state.selected.id) : null;
    updateTreeControls(sel || a);
    renderTraitInheritance(a);
  }

  function updateTreeControls(selectedAgent) {
    const focus = state.treeFocusId ? sim.agent(state.treeFocusId) : null;
    if (!focus) return;
    const backToSel = selectedAgent && selectedAgent.id !== focus.id;
    el.treeBack.hidden = !backToSel;
    if (backToSel) {
      el.treeBack.textContent = 'Back to ' + selectedAgent.name.split(' ')[0];
      el.treeBack.onclick = () => focusTreeOn(selectedAgent.id);
    }
    const tag = royalLabel(focus);
    el.treeCrumb.textContent = selectedAgent && selectedAgent.id === focus.id
      ? `Line of ${focus.name}${tag ? ' · ' + tag : ''}`
      : `${focus.name}${tag ? ' · ' + tag : ''}`;
  }

  function drawTreeBust(ctx, cx, bottomY, a, dead, dg, scale = 1) {
    const skin = TREE_SKIN[a.id % TREE_SKIN.length];
    const hair = TREE_HAIR[(a.id * 3 + 1) % TREE_HAIR.length];
    const clan = clanOfA(a);
    const child = a.age < 16;
    const bs = scale * (child ? 0.86 : 1);
    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(bs, bs);
    const cloth = dead ? '#4b4f55' : clan.tint;
    const clothDark = dead ? '#2d3137' : (clan.dark || '#24202c');
    // shoulders
    ctx.fillStyle = clothDark;
    ctx.beginPath(); ctx.moveTo(-30, 0); ctx.quadraticCurveTo(-27, -26, -14, -30); ctx.lineTo(14, -30); ctx.quadraticCurveTo(27, -26, 30, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = cloth;
    ctx.beginPath(); ctx.moveTo(-22, 0); ctx.quadraticCurveTo(-18, -22, -9, -27); ctx.lineTo(9, -27); ctx.quadraticCurveTo(18, -22, 22, 0); ctx.closePath(); ctx.fill();
    // neck
    ctx.fillStyle = rgbStr(skin, dead ? 0.62 : 0.84);
    ctx.fillRect(-5, -42, 10, 14);
    // royal mantle
    if (!dead && (dg.highKing || dg.chief || dg.crownHeir || dg.heir || dg.regent || dg.claimant)) {
      let c1 = '#6a202b', c2 = '#c6a35a';
      if (dg.claimant) { c1 = '#5a1e1e'; c2 = '#e07363'; }
      else if (dg.regent) { c1 = '#1f4f5f'; c2 = '#a5dbe6'; }
      else if (dg.crownHeir || dg.heir) { c1 = '#6b5a34'; c2 = '#e9d6a4'; }
      else if (dg.chief) { c1 = clan.tint; c2 = '#e4c780'; }
      ctx.fillStyle = c1;
      ctx.beginPath(); ctx.moveTo(-29, 0); ctx.quadraticCurveTo(-28, -20, -16, -32); ctx.lineTo(-8, -36); ctx.lineTo(-6, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(29, 0); ctx.quadraticCurveTo(28, -20, 16, -32); ctx.lineTo(8, -36); ctx.lineTo(6, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = c2; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-27, -2); ctx.quadraticCurveTo(-25, -19, -15, -30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(27, -2); ctx.quadraticCurveTo(25, -19, 15, -30); ctx.stroke();
    }
    // head
    const headY = -62;
    ctx.fillStyle = dead ? 'rgb(150,142,130)' : rgbStr(skin, 1);
    ctx.beginPath(); ctx.ellipse(0, headY, 16, 19, 0, 0, Math.PI * 2); ctx.fill();
    // hair
    const hat = a.sex === 'f' ? (a.id % 3 === 0 ? 'long' : a.id % 2 === 0 ? 'bun' : 'short') : (a.id % 3 === 0 ? 'short' : a.id % 2 === 0 ? 'shaved' : 'short');
    ctx.fillStyle = dead ? '#62605d' : hair;
    if (hat === 'long') {
      ctx.beginPath(); ctx.ellipse(0, headY + 2, 18.5, 22, 0, Math.PI * 0.86, Math.PI * 2.14);
      ctx.lineTo(18, headY + 25); ctx.lineTo(10, headY + 8); ctx.lineTo(-10, headY + 8); ctx.lineTo(-18, headY + 25); ctx.closePath(); ctx.fill();
    } else if (hat === 'bun') {
      ctx.beginPath(); ctx.arc(0, headY - 1, 17.2, Math.PI * 0.95, Math.PI * 2.05); ctx.lineTo(15, headY - 8); ctx.lineTo(-15, headY - 8); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(0, headY - 22, 6, 0, 6.3); ctx.fill();
    } else if (hat === 'shaved') {
      ctx.beginPath(); ctx.ellipse(0, headY - 8, 15, 8, 0, Math.PI, 0); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, headY - 1.5, 16.7, Math.PI * 0.93, Math.PI * 2.07); ctx.quadraticCurveTo(10, headY - 13, 16, headY - 2); ctx.closePath(); ctx.fill();
    }
    // face
    if (!dead) {
      ctx.fillStyle = '#2e241e';
      ctx.beginPath(); ctx.arc(-5.8, headY - 0.5, 1.45, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(5.8, headY - 0.5, 1.45, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(75,50,36,0.75)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-8.2, headY - 4.2); ctx.lineTo(-3.8, headY - 5); ctx.moveTo(8.2, headY - 4.2); ctx.lineTo(3.8, headY - 5); ctx.stroke();
      ctx.strokeStyle = 'rgba(118,62,48,0.72)'; ctx.lineWidth = 0.95;
      ctx.beginPath(); ctx.moveTo(-3.5, headY + 8.5); ctx.quadraticCurveTo(0, headY + 10.5, 3.5, headY + 8.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,230,210,0.16)';
      ctx.beginPath(); ctx.ellipse(-8, headY + 4, 3, 4.7, -0.3, 0, 6.3); ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(40,40,45,0.72)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-8, headY); ctx.lineTo(-3.5, headY + 0.6); ctx.moveTo(8, headY); ctx.lineTo(3.5, headY + 0.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-3.5, headY + 8.5); ctx.lineTo(3.5, headY + 8.5); ctx.stroke();
    }
    if (a.scars > 0 && !dead) {
      ctx.strokeStyle = 'rgba(155,76,64,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(6, headY - 7); ctx.lineTo(11, headY + 2); ctx.stroke();
    }
    // crowns, circlets and claiming flames
    if (!dead) {
      if (dg.highKing) {
        ctx.fillStyle = '#e3b85a'; ctx.strokeStyle = '#8a6a2d'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(-15, headY - 13); ctx.lineTo(-17, headY - 28); ctx.lineTo(-8.5, headY - 21); ctx.lineTo(0, headY - 31); ctx.lineTo(8.5, headY - 21); ctx.lineTo(17, headY - 28); ctx.lineTo(15, headY - 13); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#b53b43'; ctx.beginPath(); ctx.arc(0, headY - 17.5, 1.7, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#6cd3d0'; ctx.beginPath(); ctx.arc(-8.5, headY - 18, 1.2, 0, 6.3); ctx.fill(); ctx.beginPath(); ctx.arc(8.5, headY - 18, 1.2, 0, 6.3); ctx.fill();
      } else if (dg.chief) {
        ctx.strokeStyle = '#d2a759'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.ellipse(0, headY - 8.5, 14.8, 4.2, 0, 0, 6.3); ctx.stroke();
        ctx.fillStyle = '#e9c675'; ctx.beginPath(); ctx.moveTo(0, headY - 16); ctx.lineTo(4.2, headY - 9.5); ctx.lineTo(0, headY - 5.5); ctx.lineTo(-4.2, headY - 9.5); ctx.closePath(); ctx.fill();
      } else if (dg.crownHeir || dg.heir) {
        ctx.strokeStyle = dg.crownHeir ? '#eddba7' : '#bfae8c'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.ellipse(0, headY - 8.2, 13.8, 4, 0, 0, 6.3); ctx.stroke();
        if (dg.crownHeir) { ctx.fillStyle = '#f2d78f'; ctx.beginPath(); ctx.arc(0, headY - 11.5, 2.2, 0, 6.3); ctx.fill(); }
      } else if (dg.regent) {
        ctx.strokeStyle = '#98d2e0'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.ellipse(0, headY - 8.5, 14.2, 4.1, 0, 0, 6.3); ctx.stroke();
        ctx.fillStyle = '#bde6ee'; ctx.beginPath(); ctx.moveTo(0, headY - 17); ctx.lineTo(3.8, headY - 11); ctx.lineTo(0, headY - 5.5); ctx.lineTo(-3.8, headY - 11); ctx.closePath(); ctx.fill();
      } else if (dg.claimant) {
        ctx.strokeStyle = '#ff8b75'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.ellipse(0, headY - 8.3, 14, 4, 0, 0, 6.3); ctx.stroke();
        ctx.fillStyle = '#ff6a55'; ctx.beginPath(); ctx.moveTo(-6, headY - 10); ctx.lineTo(-2, headY - 20); ctx.lineTo(1, headY - 11); ctx.lineTo(4, headY - 22); ctx.lineTo(8, headY - 10); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawFamilyCanvas() {
    const cv = el.familyCanvas;
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    const cw = cv.clientWidth || rect.width || 0, ch = cv.clientHeight || rect.height || 0;
    if (cw < 30 || ch < 30) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const data = state.treeData;
    state.treeRects = [];
    if (!data) return;
    if (!state.treeView) fitTreeView(cw, ch);
    const view = state.treeView;
    // faint star-dust on the field
    ctx.save();
    ctx.fillStyle = 'rgba(218,203,168,0.12)';
    for (let i = 0; i < 46; i++) {
      ctx.beginPath(); ctx.arc((i * 53.7 + 17) % cw, (i * 29.3 + 11) % ch, 0.7, 0, 6.3); ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(view.tx, view.ty);
    ctx.scale(view.scale, view.scale);
    const CARD_W = state.treeFit?.cardW || 98, CARD_H = state.treeFit?.cardH || 116;
    const byId = data.nodeMap;
    // lineage threads
    for (const e of data.edges) {
      const p = byId.get(e.from), c = byId.get(e.to);
      if (!p || !c) continue;
      const x1 = p.x, y1 = p.y + CARD_H / 2;
      const x2 = c.x, y2 = c.y - CARD_H / 2;
      const deadEdge = p.a.dead || c.a.dead;
      const crisisEdge = (p.a.dignity?.claimant) || (c.a.dignity?.claimant);
      ctx.strokeStyle = crisisEdge ? 'rgba(255,116,96,0.26)' : deadEdge ? 'rgba(160,150,132,0.14)' : 'rgba(226,190,120,0.2)';
      ctx.lineWidth = 4.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.bezierCurveTo(x1, y1 + (y2 - y1) * 0.42, x2, y2 - (y2 - y1) * 0.42, x2, y2); ctx.stroke();
      ctx.strokeStyle = crisisEdge ? 'rgba(255,136,118,0.8)' : deadEdge ? 'rgba(175,165,146,0.45)' : 'rgba(235,201,134,0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.bezierCurveTo(x1, y1 + (y2 - y1) * 0.42, x2, y2 - (y2 - y1) * 0.42, x2, y2); ctx.stroke();
      const my = (y1 + y2) / 2, mx = (x1 + x2) / 2;
      ctx.fillStyle = crisisEdge ? '#ff8772' : deadEdge ? '#8c8578' : '#d8b777';
      ctx.beginPath(); ctx.moveTo(mx, my - 3); ctx.lineTo(mx + 3, my); ctx.lineTo(mx, my + 3); ctx.lineTo(mx - 3, my); ctx.closePath(); ctx.fill();
    }
    // portrait cards
    for (const node of data.nodes) {
      const a = node.a;
      const x = node.x - CARD_W / 2, y = node.y - CARD_H / 2;
      const dead = !!a.dead;
      const dg = a.dignity || {};
      const clan = clanOfA(a);
      const isKing = dg.highKing, isChief = dg.chief, isCrown = dg.crownHeir, isHeir = dg.heir, isRegent = dg.regent, isClaimant = dg.claimant;
      const focusHere = a.id === data.focusId;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
      treeRoundRect(ctx, x, y, CARD_W, CARD_H, 10);
      const bg = ctx.createLinearGradient(0, y, 0, y + CARD_H);
      if (dead) { bg.addColorStop(0, 'rgba(35,39,45,0.97)'); bg.addColorStop(1, 'rgba(18,21,26,0.97)'); }
      else { bg.addColorStop(0, 'rgba(33,41,51,0.98)'); bg.addColorStop(1, 'rgba(14,18,24,0.98)'); }
      ctx.fillStyle = bg; ctx.fill();
      ctx.restore();
      // portrait panel
      ctx.save();
      treeRoundRect(ctx, x + 4, y + 4, CARD_W - 8, 72, 7);
      ctx.clip();
      const px = node.x, py = y + 76;
      const halo = ctx.createRadialGradient(px, y + 36, 3, px, y + 40, 58);
      halo.addColorStop(0, dead ? 'rgba(95,105,114,0.75)' : mixHex(clan.tint, '#f0dba8', 0.32));
      halo.addColorStop(0.56, dead ? 'rgba(55,63,72,0.8)' : mixHex(clan.tint, '#0e141b', 0.48));
      halo.addColorStop(1, 'rgba(9,12,17,0.98)');
      ctx.fillStyle = halo; ctx.fillRect(x + 4, y + 4, CARD_W - 8, 72);
      if (!dead && (isKing || isChief || isCrown || isRegent)) {
        ctx.strokeStyle = isKing ? 'rgba(244,204,111,0.32)' : isRegent ? 'rgba(140,210,228,0.26)' : 'rgba(230,196,130,0.24)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(px, py - 34, 27, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = dead ? 0.85 : 1;
      drawTreeBust(ctx, px, py, a, dead, dg, 0.94);
      ctx.restore();
      if (dead) {
        ctx.fillStyle = 'rgba(12,17,23,0.3)';
        treeRoundRect(ctx, x + 4, y + 4, CARD_W - 8, 72, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(205,196,174,0.5)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
        const cx = x + CARD_W - 16, cy = y + 15;
        ctx.beginPath(); ctx.moveTo(cx - 4, cy - 4); ctx.lineTo(cx + 4, cy + 4); ctx.moveTo(cx + 4, cy - 4); ctx.lineTo(cx - 4, cy + 4); ctx.stroke();
      }
      // border
      let border = 'rgba(196,183,158,0.28)', lw = 1.2;
      if (dead) border = 'rgba(118,116,110,0.42)';
      else if (isClaimant) { border = '#ff8b75'; lw = 2.1; }
      else if (isKing) { border = '#f1ca75'; lw = 2.2; }
      else if (isCrown || isHeir) { border = '#d8bb7e'; lw = 1.7; }
      else if (isChief) { border = '#caa15e'; lw = 1.7; }
      else if (isRegent) { border = '#8bc6d8'; lw = 1.7; }
      else if (focusHere) { border = 'rgba(242,220,166,0.8)'; lw = 1.6; }
      treeRoundRect(ctx, x, y, CARD_W, CARD_H, 10);
      ctx.strokeStyle = border; ctx.lineWidth = lw; ctx.stroke();
      if (focusHere) {
        treeRoundRect(ctx, x - 3, y - 3, CARD_W + 6, CARD_H + 6, 12);
        ctx.strokeStyle = 'rgba(241,218,164,0.32)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = 'rgba(241,218,164,0.9)';
        ctx.beginPath(); ctx.moveTo(node.x, y - 7); ctx.lineTo(node.x + 4, y - 2); ctx.lineTo(node.x, y + 3); ctx.lineTo(node.x - 4, y - 2); ctx.closePath(); ctx.fill();
      }
      // name (ellipsized to fit)
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = '600 10.4px "Spectral", Georgia, serif';
      let nm = a.name;
      while (ctx.measureText(nm).width > CARD_W - 9 && nm.length > 4) nm = nm.slice(0, -2);
      if (nm !== a.name) nm += '…';
      ctx.fillStyle = dead ? 'rgba(196,190,177,0.78)' : '#f1e8d7';
      ctx.fillText(nm, node.x, y + 91);
      // relation
      ctx.font = '500 6.4px ui-monospace, monospace';
      ctx.fillStyle = dead ? 'rgba(155,148,134,0.72)' : 'rgba(179,166,145,0.86)';
      ctx.fillText(node.relation.toUpperCase(), node.x, y + 101);
      // current title row
      let tline = '';
      if (dead) tline = a.deadTitle ? 'Late ' + a.deadTitle : 'Deceased';
      else { const rr = royalRoles(a); tline = rr.length ? rr.join(' · ') : (a.title || ''); }
      if (tline) {
        ctx.font = '600 6.8px "Cinzel", Georgia, serif';
        ctx.fillStyle = dead ? 'rgba(196,164,108,0.62)' : isClaimant ? '#ffab9c' : (isKing || isCrown || isHeir || isRegent || isChief) ? '#f1d08d' : '#9ecbd8';
        let tl = tline.toUpperCase();
        const original = tl;
        while (ctx.measureText(tl).width > CARD_W - 8 && tl.length > 4) tl = tl.slice(0, -2);
        if (tl !== original) tl += '…';
        ctx.fillText(tl, node.x, y + 110);
      }
      state.treeRects.push({ id: a.id, x: node.x, y: node.y, w: CARD_W, h: CARD_H });
    }
    ctx.restore();
    // canvas-space counters
    const anc = data.nodes.filter(n => n.gen < 0).length, desc = data.nodes.filter(n => n.gen > 0).length;
    ctx.font = '600 6.5px ui-monospace, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(200,184,152,0.58)';
    ctx.fillText(`${anc} ANCESTOR${anc === 1 ? '' : 'S'} · ${desc} DESCENDANT${desc === 1 ? '' : 'S'}`, 10, 16);
    ctx.textAlign = 'right';
    const zoomPct = Math.round(view.scale / Math.max(0.01, state.treeFit ? Math.min(1.22, Math.max(0.4, Math.min((cw - 68) / state.treeFit.w, (ch - 68) / state.treeFit.h))) : 1) * 100);
    ctx.fillStyle = 'rgba(200,184,152,0.45)';
    ctx.fillText(`${Math.max(25, zoomPct)}%`, cw - 10, 16);
    if (data.nodes.length === 1) {
      ctx.textAlign = 'center';
      ctx.font = 'italic 10px "Spectral", Georgia, serif';
      ctx.fillStyle = 'rgba(184,170,146,0.68)';
      ctx.fillText('No recorded ancestors or descendants yet. The line begins here.', cw / 2, ch - 16);
    }
  }

  function zoomTreeAt(factor, localX = null, localY = null) {
    const cv = el.familyCanvas;
    if (!state.treeView) return;
    const cw = cv.clientWidth || 330, ch = cv.clientHeight || 280;
    const px = localX == null ? cw / 2 : localX, py = localY == null ? ch / 2 : localY;
    const v = state.treeView;
    const newScale = Math.max(0.32, Math.min(3.2, v.scale * factor));
    const wx = (px - v.tx) / v.scale, wy = (py - v.ty) / v.scale;
    v.scale = newScale;
    v.tx = px - wx * newScale;
    v.ty = py - wy * newScale;
    drawFamilyCanvas();
  }

  function renderTraitInheritance(a) {
    if (!el.traitInheritance) return;
    const parents = (a.parents || []).map(id => sim.agent(id)).filter(Boolean);
    const clan = clanOfA(a);
    const roles = royalRoles(a);
    const tags = [];
    if (a.dead) tags.push(`<span class="family-tag">${a.deadTitle ? 'Late ' + esc(a.deadTitle) : 'Deceased'}</span>`);
    else if (roles.length) roles.forEach(r => tags.push(`<span class="family-tag ${r === 'Claimant' ? 'crisis' : 'royal'}">${esc(r)}</span>`));
    else tags.push(`<span class="family-tag">${esc(clan.name)}</span>`);
    tags.push(`<span class="family-tag">Generation ${a.generation}</span>`);
    tags.push(`<span class="family-tag">${a.sex === 'f' ? 'Woman' : 'Man'} · age ${Math.floor(a.age)}</span>`);
    if (a.dead && a.deathCause) tags.push(`<span class="family-tag">Died: ${esc(a.deathCause)}</span>`);
    const parentNames = parents.length ? parents.map(p => `${esc(p.name)}${p.dead ? ' (late)' : ''}`).join(' &amp; ') : '';
    let note;
    if (parents.length) note = `Inherited from ${parentNames}. The pale tick marks the parents’ average; bright is this life’s genome after mutation drift.`;
    else note = 'First of this recorded line — no parent genome survives to compare against.';
    const html = [];
    html.push(`<div class="family-tags">${tags.join('')}</div>`);
    html.push(`<p class="trait-note">${note}</p>`);
    for (const [key, label] of TREE_TRAITS) {
      const value = a.genome[key] ?? 0.5;
      const pVals = parents.map(p => p.genome[key]).filter(v => typeof v === 'number');
      const pAvg = pVals.length ? pVals.reduce((s, v) => s + v, 0) / pVals.length : null;
      const drift = pAvg != null ? value - pAvg : null;
      const driftHtml = drift == null ? '' : ` <em class="${drift >= 0 ? '' : 'down'}">${drift >= 0 ? '+' : ''}${Math.round(drift * 100)} drift</em>`;
      const tick = pAvg != null ? `<s style="left:${(Math.max(0, Math.min(1, pAvg)) * 100).toFixed(1)}%"></s>` : '';
      html.push(`<div class="trait-row"><div class="trait-top"><span>${label}</span><b>${Math.round(value * 100)}${driftHtml}</b></div><div class="trait-meter"><i style="width:${(Math.max(0, Math.min(1, value)) * 100).toFixed(1)}%"></i>${tick}</div></div>`);
    }
    const disc = a.discoveries.length ? a.discoveries.map(d => TECHS[d.id]?.name || d.id).join(', ') : '';
    if (disc) html.push(`<p class="trait-note" style="margin-top:3px">Discoveries: ${esc(disc)}</p>`);
    el.traitInheritance.innerHTML = html.join('');
  }

  function bindFamilyControls() {
    if (familyBound) return;
    familyBound = true;
    const cv = el.familyCanvas;
    if (!cv) return;
    el.treeZoomIn.onclick = () => zoomTreeAt(1.24);
    el.treeZoomOut.onclick = () => zoomTreeAt(0.8);
    el.treeFit.onclick = () => {
      const rect = cv.getBoundingClientRect();
      state.treeView = null;
      fitTreeView(cv.clientWidth || rect.width, cv.clientHeight || rect.height);
      drawFamilyCanvas();
    };
    const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const hitNode = (localX, localY) => {
      if (!state.treeView) return null;
      const wx = (localX - state.treeView.tx) / state.treeView.scale;
      const wy = (localY - state.treeView.ty) / state.treeView.scale;
      for (const r of state.treeRects) {
        if (Math.abs(wx - r.x) <= r.w / 2 + 4 && Math.abs(wy - r.y) <= r.h / 2 + 4) return r.id;
      }
      return null;
    };
    cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ }
      state.treePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, start: performance.now() });
      if (state.treePointers.size === 1) {
        state.treeGestureMoved = false;
        state.treePinchStart = 0;
      } else if (state.treePointers.size === 2) {
        state.treeGestureMoved = true;
        const pts = [...state.treePointers.values()];
        state.treePinchStart = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        state.treePinchZoom = state.treeView ? state.treeView.scale : 1;
        state.treePinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = state.treePointers.get(e.pointerId);
      if (!p) return;
      if (e.cancelable) e.preventDefault();
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (state.treePointers.size === 1) {
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) state.treeGestureMoved = true;
        if (state.treeGestureMoved && state.treeView) {
          state.treeView.tx += dx; state.treeView.ty += dy;
          drawFamilyCanvas();
        }
      } else if (state.treePointers.size >= 2 && state.treeView) {
        state.treeGestureMoved = true;
        const pts = [...state.treePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2, midY = (pts[0].y + pts[1].y) / 2;
        const locMid = local({ clientX: midX, clientY: midY });
        if (state.treePinchStart > 8) {
          const target = Math.max(0.32, Math.min(3.2, state.treePinchZoom * (dist / state.treePinchStart)));
          const v = state.treeView;
          // pan with the midpoint first
          if (state.treePinchMid) { v.tx += midX - state.treePinchMid.x; v.ty += midY - state.treePinchMid.y; }
          state.treePinchMid = { x: midX, y: midY };
          const wx2 = (locMid.x - v.tx) / v.scale, wy2 = (locMid.y - v.ty) / v.scale;
          v.scale = target;
          v.tx = locMid.x - wx2 * target;
          v.ty = locMid.y - wy2 * target;
          drawFamilyCanvas();
        }
      }
    });
    const end = (e) => {
      const p = state.treePointers.get(e.pointerId);
      if (!p) return;
      const wasSingle = state.treePointers.size === 1;
      const moved = state.treeGestureMoved;
      const elapsed = performance.now() - p.start;
      state.treePointers.delete(e.pointerId);
      if (state.treePointers.size < 2) state.treePinchStart = 0;
      if (state.treePointers.size === 1) {
        const rest = [...state.treePointers.values()][0];
        rest.sx = rest.x; rest.sy = rest.y;
        state.treeGestureMoved = true;
      }
      if (wasSingle && e.type === 'pointerup' && !moved && elapsed < 650) {
        const loc = local(e);
        const id = hitNode(loc.x, loc.y);
        if (id != null && id !== state.treeFocusId) focusTreeOn(id);
      }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const loc = local(e);
      zoomTreeAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012)), loc.x, loc.y);
    }, { passive: false });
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
    updateCrownHud();
    updateTradeLedger(sim.tradeReport());
    updateHoldingsPanel();
    updateEconomyPanel();
    updateCampaignHud();
    updateWarbandsPanel();
    updateLawsPanel();
    updateFaithPanel();
    el.statPop.textContent = sum.pop;
    el.statFood.textContent = sum.totalFood;
    el.statStructures.textContent = sum.structures + (sum.sites ? `+${sum.sites}` : '');
    el.statSick.textContent = sum.infected;
    el.statSick.style.color = sum.infected > 0 ? '#b7d37a' : '';

    const order = ['red', 'ash', 'stag', 'outlaw'];
    const rows = [];
    let openCrises = sim.kingCrisis ? 1 : 0;
    for (const id of order) {
      const c = sim.clanMap[id];
      if (!c || (id === 'outlaw' && c.pop === 0)) continue;
      const leader = c.leaderId ? sim.agent(c.leaderId) : null;
      const isKing = leader && sim.kingId === leader.id;
      const crisis = c.crisis || null;
      if (crisis) openCrises++;
      const heir = c.heirId ? sim.agent(c.heirId) : null;
      const regent = c.regentId ? sim.agent(c.regentId) : null;
      let rel = '';
      if (isKing) rel = 'High King';
      else if (leader) rel = leader.title || 'Chief';
      else rel = crisis ? 'Contested' : 'No chief';
      const feudCount = [...sim.clans].filter(o => o.id !== id && o.id !== 'outlaw' && !o.hidden && sim.feuds.has([id, o.id].sort().join('|'))).length;
      if (feudCount) rel += ` · ${feudCount} feud${feudCount > 1 ? 's' : ''}`;
      let sub = leader ? esc(leader.name) + (isKing ? ' · Crowned' : '') : (id === 'outlaw' ? 'No masters' : (crisis ? 'Throne contested' : 'Leaderless'));
      if (leader && leader.age < 16 && regent) sub += ` · Regent ${esc(regent.name)}`;
      let heirLine = '';
      if (id !== 'outlaw') {
        if (crisis) {
          const names = crisis.claimants.map(cl => { const a = sim.agent(cl.id); return a ? esc(a.name) : ''; }).filter(Boolean).slice(0, 3).join(' vs ');
          heirLine = `<em class="crisis">Succession crisis · ${names}</em>`;
        } else if (heir) {
          heirLine = `<em class="${heir.age < 16 ? 'royal' : ''}">Heir: ${esc(heir.name)} · age ${Math.floor(heir.age)}${heir.age < 16 ? ' · child' : ''} · ${esc(c.heirBasis || 'heir')}</em>`;
        } else {
          heirLine = `<em>No heir declared</em>`;
        }
      } else {
        heirLine = `<em>${c.pop} outlaw${c.pop === 1 ? '' : 's'} in the dark wood</em>`;
      }
      const crownHeirLeader = leader && leader.dignity && leader.dignity.crownHeir && !isKing;
      const chip = crisis ? '<span class="royal-chip crisis">Crisis</span>' : isKing ? '<span class="royal-chip">High King</span>' : (leader && leader.age < 16) ? '<span class="royal-chip">Regency</span>' : crownHeirLeader ? '<span class="royal-chip">Crown Heir</span>' : '';
      rows.push(`<div class="clan-row ${feudCount ? 'feud' : ''} ${crisis ? 'crisis' : ''}">
        <i class="clan-swatch" style="--tint:${c.tint}"></i>
        <div class="clan-info"><strong>${esc(c.name)}</strong><small>${sub} · ${rel}</small>${heirLine}</div>
        <div class="clan-meta"><b>${c.pop}</b>grain ${c.food} · ${c.structures} built${chip}</div>
      </div>`);
    }
    el.clanList.innerHTML = rows.join('');
    const faithRep = sim.faithReport();
    const doctrineCount = faithRep.clans.filter(c => c.doctrineName).length;
    const cultTxt = doctrineCount ? `Faith: ${doctrineCount} doctrine${doctrineCount > 1 ? 's' : ''}` : (sim.knows.has('faith') ? 'Rites forming' : 'No faith');
    const crownTxt = sim.kingCrisis ? 'Crown contested' : sim.kingId ? 'High King crowned' : 'No High King';
    el.omenLine.textContent = `${crownTxt} · ${openCrises ? openCrises + ' succession crisis' + (openCrises > 1 ? 'es' : '') : 'line of succession holds'} · ${sim.feuds.size} feud${sim.feuds.size === 1 ? '' : 's'} · ${cultTxt} · ${Math.floor(sim.religion.rites)} rites`;
  }

  const CROWN_SVG = '<svg viewBox="0 0 24 24"><path d="M4 17 2.8 7.5 8 11l4-6 4 6 5.2-3.5L20 17z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M5 20h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  function updateCrownHud() {
    const box = el.crownBlock;
    if (!box) return;
    const king = sim.kingId ? sim.agent(sim.kingId) : null;
    const crisis = sim.kingCrisis;
    if (crisis) {
      const names = crisis.claimants.map(cl => { const a = sim.agent(cl.id); return a ? esc(a.name) : ''; }).filter(Boolean);
      const heirA = sim.agent(crisis.heirId);
      const heirName = heirA ? esc(heirA.name) : '';
      const rivals = names.filter(n => n !== heirName).join(' & ') || 'rival claimants';
      box.className = 'crown-block crisis';
      box.innerHTML = `<span class="eyebrow">Succession Crisis</span>
        <div class="crown-row"><span class="crown-crest">${CROWN_SVG}</span><div><strong>The High Crown is contested</strong><small>Heir <b>${heirName || '—'}</b> against ${rivals}. The clans choose sides and settle it by will and blood.</small></div></div>`;
      return;
    }
    if (!king || king.dead) {
      box.className = 'crown-block';
      box.innerHTML = `<span class="eyebrow">The High Crown</span><div class="crown-empty">No High King sits above the clans. A chief with a shrine or keep and enough power may be crowned.</div>`;
      return;
    }
    const kingClan = sim.clanMap[king.clan];
    const heir = sim.kingHeirId ? sim.agent(sim.kingHeirId) : null;
    const regent = sim.kingRegentId ? sim.agent(sim.kingRegentId) : null;
    const underRegency = king.age < 16 && regent;
    let heirLine = 'No heir declared';
    if (heir) {
      const hc = sim.clanMap[heir.clan];
      const cross = hc && heir.clan !== king.clan ? ` of the ${esc(hc.name)}` : '';
      heirLine = `Heir: <b>${esc(heir.name)}</b>${cross} · age ${Math.floor(heir.age)}${heir.age < 16 ? ' · a child' : ''} · ${esc(sim.kingHeirBasis || 'heir')}`;
    }
    box.className = 'crown-block';
    box.innerHTML = `<span class="eyebrow">The High Crown</span>
      <div class="crown-row"><span class="crown-crest">${CROWN_SVG}</span><div><strong>High King ${esc(king.name)}${kingClan ? ` of the ${esc(kingClan.name)}` : ''}</strong><small>${underRegency ? `Child ruler · Regent <b>${esc(regent.name)}</b>` : 'Crowned above the clans'}<br>${heirLine}</small></div></div>`;
  }

  function updateTradeLedger(report) {
    if (!el.tradeLedger || !report) return;
    const m = report.marketDay;
    let when;
    if (m.active) {
      const left = Math.max(0, Math.ceil(m.endsAt - sim.time));
      when = `<span class="trade-live">Market day · live</span><em>${left}s left</em>`;
    } else {
      const remaining = Math.max(0, m.nextAt - sim.time);
      const d = Math.floor(remaining / DAY_LENGTH);
      const h = Math.floor(((remaining % DAY_LENGTH) / DAY_LENGTH) * 24);
      when = `<span>Next market day</span><em>${d > 0 ? d + 'd ' : ''}${h}h</em>`;
    }
    const label = { food: 'grain', iron: 'iron', hide: 'hides' };
    const fmt = (g, v) => g === 'food' ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
    const rows = report.clans.map(c => {
      const chips = [];
      for (const g of ['food', 'iron', 'hide']) {
        const s = c.surplus[g] || 0, df = c.deficit[g] || 0;
        if (s >= (g === 'food' ? 2 : 0.5)) chips.push(`<span class="trade-chip plus">+${fmt(g, s)} ${label[g]}</span>`);
        else if (df >= (g === 'food' ? 2 : 0.4)) chips.push(`<span class="trade-chip need">needs ${fmt(g, df)} ${label[g]}</span>`);
      }
      const flowParts = [];
      for (const g of ['food', 'iron', 'hide']) {
        const sent = c.sent[g] || 0, got = c.received[g] || 0;
        if (sent > 0.05) flowParts.push(`sent ${fmt(g, sent)} ${label[g]}`);
        if (got > 0.05) flowParts.push(`got ${fmt(g, got)} ${label[g]}`);
      }
      const flow = flowParts.length ? `<small class="trade-flow">${flowParts.slice(0, 3).join(' · ')}</small>` : '';
      return `<div class="trade-clan-row">
        <i class="clan-swatch" style="--tint:${c.tint}"></i>
        <div class="trade-clan-info"><strong>${esc(c.name)}</strong><div class="trade-chips">${chips.length ? chips.join('') : '<span class="trade-chip flat">balanced stores</span>'}</div>${flow}</div>
      </div>`;
    }).join('');
    const caravans = report.caravans.length
      ? report.caravans.map(c => `<div class="trade-road">${esc(c.from)} <b>→</b> ${esc(c.to)} · ${esc(goodsText(c.goods))}</div>`).join('')
      : '<div class="trade-road quiet">No caravans on the roads</div>';
    const pacts = report.pacts.length
      ? report.pacts.map(p => `<span class="trade-pact">${esc(p.a)} ⇄ ${esc(p.b)}</span>`).join('')
      : '<span class="trade-road quiet">No trade pacts sworn</span>';
    const history = report.history.slice(0, 2).map(h => `<div class="trade-hist ${h.type}">${esc(h.text)}</div>`).join('');
    el.tradeLedger.innerHTML = `
      <div class="trade-head"><span class="eyebrow">Trade &amp; Market</span><span class="trade-when">${when}</span></div>
      <div class="trade-clans">${rows}</div>
      <div class="trade-roads"><span class="trade-sub">Caravans</span>${caravans}</div>
      <div class="trade-roads"><span class="trade-sub">Pacts</span><div class="trade-pacts">${pacts}</div></div>
      ${history ? `<div class="trade-history">${history}</div>` : ''}`;
  }

  let holdingsSig = '';
  let holdingsCards = new Map();

  function holdingCardHtml(h) {
    const canRule = !!h.lordId && !!h.ownerId;
    const holder = h.lordName
      ? `${esc(h.lordName)}, ${esc(h.lordTitle)}${h.lordClan && h.lordClan !== h.ownerName ? ' · ' + esc(h.lordClan) : ''}`
      : 'No lord sits here';
    const candidates = h.candidates.map(c => `<option value="${c.id}">${esc(c.name)}${c.holding ? ' (' + esc(c.holding) + ')' : ''} · ${esc(c.clanName)}</option>`).join('');
    const levyDisabled = !canRule || h.statusKey === 'refusing' || h.statusKey === 'rebel' || h.statusKey === 'independent' || h.levyCalled;
    const levyLabel = h.levyCalled ? `Levy ${Math.ceil(h.levyOut)}s` : 'Call Levy';
    return `<div class="holding-card st-${h.statusKey}" data-holding="${esc(h.id)}">
      <div class="holding-head" data-act="locate" title="Focus the map on ${esc(h.name)}">
        <i class="holding-swatch" style="--tint:${h.tint}"></i>
        <div class="holding-title"><strong>${esc(h.name)}<span class="holding-kind">${h.kind === 'seat' ? 'Seat' : 'Town'}</span></strong><small>${holder}</small></div>
        <span class="holding-badge">${esc(h.statusLabel)}</span>
      </div>
      <div class="holding-stats">
        <span>Wealth <b class="h-wealth">${h.wealth}</b></span>
        <span>Garrison <b class="h-garrison">${h.garrison}${h.muster ? ' +' + h.muster : ''}</b></span>
        <span>Fort <b class="h-fort">${h.fort}</b></span>
        <span>Levy due <b class="h-levy">${h.levyDue}</b></span>
      </div>
      <div class="holding-bars">
        <span class="holding-bar"><em>Loyalty <b class="h-loyalty">${h.loyalty}</b></em><i><u class="h-loyalty-fill" style="width:${h.loyalty}%"></u></i></span>
        <span class="holding-bar"><em>Ambition <b class="h-ambition">${h.ambition}</b></em><i><u class="h-ambition-fill" style="width:${h.ambition}%"></u></i></span>
      </div>
      <div class="holding-note">${esc(h.note)}</div>
      <div class="holding-actions">
        <button type="button" class="hold-btn" data-act="charter" ${!canRule || h.charter ? 'disabled' : ''}>${h.charter ? 'Chartered' : 'Charter'}</button>
        <button type="button" class="hold-btn ${h.levyCalled ? 'waiting' : ''}" data-act="levy" ${levyDisabled ? 'disabled' : ''}>${levyLabel}</button>
        <button type="button" class="hold-btn" data-act="revoke" ${!canRule ? 'disabled' : ''}>Revoke</button>
      </div>
      <div class="holding-actions second">
        <div class="hold-tax" role="group" aria-label="Tax rate for ${esc(h.name)}">
          <button type="button" data-act="tax" data-rate="0.5" class="${h.taxRate === 0.5 ? 'active' : ''}" ${!canRule ? 'disabled' : ''}>Low</button>
          <button type="button" data-act="tax" data-rate="1" class="${h.taxRate === 1 ? 'active' : ''}" ${!canRule ? 'disabled' : ''}>Normal</button>
          <button type="button" data-act="tax" data-rate="1.75" class="${h.taxRate >= 1.5 ? 'active' : ''}" ${!canRule ? 'disabled' : ''}>Heavy</button>
        </div>
        <select class="hold-select" data-act="regrant" aria-label="Regrant ${esc(h.name)}" ${h.candidates.length ? '' : 'disabled'}>
          <option value="">Regrant…</option>${candidates}
        </select>
      </div>
    </div>`;
  }

  function renderHoldingsPanel(rep) {
    const cards = rep.holdings.map(h => holdingCardHtml(h)).join('');
    el.holdingsPanel.innerHTML = `
      <div class="holdings-head">
        <div class="holdings-title"><span class="eyebrow">Holdings &amp; Fealty</span><strong id="holdingsSummary"></strong></div>
        <button type="button" class="overlay-toggle ${state.overlay ? 'active' : ''}" data-act="overlay" aria-pressed="${state.overlay}" title="Toggle the realm overlay on the map">Overlay</button>
      </div>
      <div class="holdings-sub" id="holdingsSub"></div>
      <div class="holding-list">${cards}</div>`;
  }

  function updateHoldingsPanel() {
    if (!el.holdingsPanel) return;
    const rep = sim.holdingReport();
    const sig = JSON.stringify({
      k: rep.kingId || '',
      ids: rep.holdings.map(h => [h.id, h.ownerId, h.lordId, h.lordName, h.lordTitle, h.lordClan, h.fealty, h.charter ? 1 : 0, h.taxRate, h.statusKey, h.candidates.map(c => `${c.id}:${c.name}:${c.clanName}:${c.holding}`)]),
      ov: state.overlay ? 1 : 0,
    });
    if (sig !== holdingsSig) {
      holdingsSig = sig;
      renderHoldingsPanel(rep);
      holdingsCards = new Map();
      for (const h of rep.holdings) {
        const card = el.holdingsPanel.querySelector(`.holding-card[data-holding="${h.id}"]`);
        if (card) holdingsCards.set(h.id, card);
      }
    }
    const sum = rep.summary;
    const sumEl = el.holdingsPanel.querySelector('#holdingsSummary');
    if (sumEl) sumEl.textContent = `${sum.sworn} sworn · ${sum.chartered} chartered · ${sum.refusing} refusing · ${sum.rebellious} rebelling · ${sum.dues.toFixed(0)} dues`;
    const subEl = el.holdingsPanel.querySelector('#holdingsSub');
    if (subEl) subEl.textContent = rep.kingId
      ? `Lords swear fealty to ${rep.liege}. Charters confirm titles in exchange for dues, levies and military service.`
      : 'No High King is crowned — royal acts are issued in the name of the High Crown. Charters bind lords to dues, levies and service.';
    const ov = el.holdingsPanel.querySelector('.overlay-toggle');
    if (ov) { ov.classList.toggle('active', state.overlay); ov.setAttribute('aria-pressed', String(state.overlay)); }
    for (const h of rep.holdings) {
      const card = holdingsCards.get(h.id);
      if (!card) continue;
      const set = (sel, text) => { const node = card.querySelector(sel); if (node) node.textContent = text; };
      set('.h-wealth', h.wealth);
      set('.h-garrison', h.garrison + (h.muster ? ' +' + h.muster : ''));
      set('.h-fort', h.fort);
      set('.h-levy', h.levyDue);
      set('.h-loyalty', h.loyalty);
      set('.h-ambition', h.ambition);
      const lf = card.querySelector('.h-loyalty-fill'); if (lf) lf.style.width = `${Math.max(0, Math.min(100, h.loyalty))}%`;
      const af = card.querySelector('.h-ambition-fill'); if (af) af.style.width = `${Math.max(0, Math.min(100, h.ambition))}%`;
      set('.holding-note', h.note);
      const canRule = !!h.lordId && !!h.ownerId;
      const chBtn = card.querySelector('[data-act="charter"]');
      if (chBtn) { chBtn.disabled = !canRule || h.charter; chBtn.textContent = h.charter ? 'Chartered' : 'Charter'; }
      const levyBtn = card.querySelector('[data-act="levy"]');
      if (levyBtn) {
        levyBtn.disabled = !canRule || h.statusKey === 'refusing' || h.statusKey === 'rebel' || h.statusKey === 'independent' || h.levyCalled;
        levyBtn.textContent = h.levyCalled ? `Levy ${Math.ceil(h.levyOut)}s` : 'Call Levy';
        levyBtn.classList.toggle('waiting', h.levyCalled);
      }
      const revBtn = card.querySelector('[data-act="revoke"]');
      if (revBtn) revBtn.disabled = !canRule;
      card.querySelectorAll('.hold-tax button').forEach(b => {
        const r = Number(b.dataset.rate);
        b.classList.toggle('active', (r === 1.75 && h.taxRate >= 1.5) || Math.abs(h.taxRate - r) < 0.01);
        b.disabled = !canRule;
      });
      const sel = card.querySelector('select[data-act="regrant"]');
      if (sel) sel.disabled = !h.candidates.length;
    }
  }

  function bindHoldingsPanel() {
    if (!el.holdingsPanel) return;
    el.holdingsPanel.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (btn && btn.tagName !== 'SELECT') {
        if (btn.disabled) return;
        const act = btn.dataset.act;
        if (act === 'overlay') {
          state.overlay = !state.overlay;
          renderer.setRealmOverlay(state.overlay);
          const ov = el.holdingsPanel.querySelector('.overlay-toggle');
          if (ov) { ov.classList.toggle('active', state.overlay); ov.setAttribute('aria-pressed', String(state.overlay)); }
          flashHint(state.overlay ? 'Realm overlay shown' : 'Realm overlay hidden');
          return;
        }
        const card = btn.closest('.holding-card');
        if (!card) return;
        const id = card.dataset.holding;
        if (act === 'locate') {
          const h = sim.holdingById(id);
          if (h) { renderer.focusOn(h.x, h.z, Math.max(renderer.zoomGoal, 1.75)); if (isSmallScreen()) closePanels(); }
          return;
        }
        let res = null;
        if (act === 'charter') res = sim.grantHoldingCharter(id);
        else if (act === 'revoke') res = sim.revokeHolding(id);
        else if (act === 'levy') res = sim.callHoldingLevy(id);
        else if (act === 'tax') res = sim.setHoldingTax(id, Number(btn.dataset.rate));
        if (res) { flashHint(res.msg); if (res.ok) updateHoldingsPanel(); }
        return;
      }
      const head = e.target.closest('.holding-head');
      if (head) {
        const card = head.closest('.holding-card');
        if (!card) return;
        const h = sim.holdingById(card.dataset.holding);
        if (!h) return;
        renderer.focusOn(h.x, h.z, Math.max(renderer.zoomGoal, 1.75));
        if (isSmallScreen()) closePanels();
      }
    });
    el.holdingsPanel.addEventListener('change', (e) => {
      const sel = e.target.closest('select[data-act="regrant"]');
      if (!sel) return;
      const card = sel.closest('.holding-card');
      if (!card) return;
      const val = sel.value;
      if (!val) return;
      const res = sim.regrantHolding(card.dataset.holding, Number(val));
      sel.value = '';
      flashHint(res.msg);
      if (res.ok) updateHoldingsPanel();
    });
    renderer.setRealmOverlay(state.overlay);
  }

  // ---------------------------------------------------------------------------
  // Royal economy: treasury, stockpiles, build/recruit/upgrade & queues
  // ---------------------------------------------------------------------------
  const ECON_STOCKS = ['grain', 'wood', 'stone', 'iron'];
  const ECON_STOCK_LABELS = { grain: 'Grain', wood: 'Wood', stone: 'Stone', iron: 'Iron' };
  let econShellReady = false;
  let econMenuSig = '';
  let econQueueSig = '';

  function fmtEconRate(ratePerSec) {
    const v = ratePerSec * 60;
    if (v <= 0.001) return '0';
    return v >= 10 ? v.toFixed(0) : v.toFixed(1);
  }

  function buildingEffectText(def, level = 1) {
    const parts = [];
    if (def.produce) for (const [k, v] of Object.entries(def.produce)) parts.push(`+${fmtEconRate(v * level)} ${ECON_STOCK_LABELS[k].toLowerCase()}/min`);
    if (def.trade) parts.push(`+${fmtEconRate(def.trade * level)} coin/min trade`);
    if (def.toll) parts.push(`+${fmtEconRate(def.toll * level)} coin/min tolls`);
    if (def.buildSpeed) parts.push(`+${Math.round(def.buildSpeed * 100 * level)}% build speed`);
    if (def.trainSpeed) parts.push(`+${Math.round(def.trainSpeed * 100 * level)}% training speed`);
    if (def.storage) {
      const entries = Object.entries(def.storage);
      if (entries.length === 4 && entries.every(e => e[1] === entries[0][1])) parts.push(`all stores +${entries[0][1] * level}`);
      else parts.push(entries.map(([k, v]) => `${ECON_STOCK_LABELS[k]} store +${v * level}`).join(', '));
    }
    return parts.join(' · ') || def.desc;
  }

  function costChipsHtml(cost) {
    return ['coin', ...ECON_STOCKS].filter(k => cost && cost[k]).map(k =>
      `<span class="cost-chip" data-ck="${k}" data-need="${cost[k]}">${cost[k]} ${k === 'coin' ? 'coin' : ECON_STOCK_LABELS[k].toLowerCase()}</span>`
    ).join('');
  }

  function initEconomyPanel() {
    if (!el.economyPanel || econShellReady) return;
    el.economyPanel.innerHTML = `
      <div class="econ-head">
        <div><span class="eyebrow">Royal Economy</span><div class="econ-treasury"><span>Treasury</span><strong id="econTreasury">0</strong><em>coin</em></div></div>
      </div>
      <div class="econ-rates" id="econRates"></div>
      <div class="econ-stock" id="econStock">${ECON_STOCKS.map(k => `<div class="econ-stock-row" data-stock="${k}"><span>${ECON_STOCK_LABELS[k]}</span><div class="econ-stock-bar"><i></i></div><b><em class="st-cur">0</em>/<span class="st-cap">0</span></b></div>`).join('')}</div>
      <div class="econ-tabs" id="econTabs" role="tablist">
        <button type="button" data-etab="build">Build</button>
        <button type="button" data-etab="recruit">Recruit</button>
        <button type="button" data-etab="upgrade">Upgrades</button>
      </div>
      <div class="econ-menu" id="econMenu"></div>
      <div class="econ-queues" id="econQueues"></div>`;
    econShellReady = true;
    econMenuSig = '';
    econQueueSig = '';
  }

  function updateEconomyPanel(force = false) {
    if (!el.economyPanel) return;
    if (!econShellReady) initEconomyPanel();
    const rep = sim.royalReport();
    const treasuryEl = document.getElementById('econTreasury');
    if (treasuryEl) treasuryEl.textContent = Math.floor(rep.treasury).toLocaleString();
    const ratesEl = document.getElementById('econRates');
    if (ratesEl) {
      const txt = `Taxes +${fmtEconRate(rep.rates.tax)}/min · Tolls +${fmtEconRate(rep.rates.toll)}/min · Trade +${fmtEconRate(rep.rates.trade)}/min`;
      if (ratesEl.textContent !== txt) ratesEl.textContent = txt;
    }
    for (const k of ECON_STOCKS) {
      const row = el.economyPanel.querySelector(`.econ-stock-row[data-stock="${k}"]`);
      if (!row) continue;
      const cur = rep.stock[k] || 0;
      const cap = Math.max(1, rep.caps[k] || 0);
      const pct = Math.max(0, Math.min(100, (cur / cap) * 100));
      const fill = row.querySelector('.econ-stock-bar i'); if (fill) fill.style.width = pct.toFixed(1) + '%';
      const curEl = row.querySelector('.st-cur'); if (curEl) curEl.textContent = Math.floor(cur);
      const capEl = row.querySelector('.st-cap'); if (capEl) capEl.textContent = Math.floor(cap);
      row.classList.toggle('full', cur >= cap - 0.01);
      row.classList.toggle('low', cur < cap * 0.15);
    }
    el.economyPanel.querySelectorAll('[data-etab]').forEach(b => b.classList.toggle('active', b.dataset.etab === state.economyTab));
    const builtStructs = rep.structures.filter(s => s.built).map(s => [s.id, s.type, s.level]);
    const menuSig = JSON.stringify({
      tab: state.economyTab,
      armed: state.placeMode === 'build' ? state.buildType : null,
      structs: builtStructs,
      anyStructs: rep.structures.length,
    });
    if (force || menuSig !== econMenuSig) {
      econMenuSig = menuSig;
      renderEconomyMenu(rep);
    }
    updateEconomyMenuLive(rep);
    const queueSig = JSON.stringify([
      rep.buildQueue.map(j => [j.id, j.kind, j.type, j.level, j.paused]),
      rep.trainQueue.map(j => [j.id, j.kind, j.unitType, j.paused]),
    ]);
    if (force || queueSig !== econQueueSig) {
      econQueueSig = queueSig;
      renderEconomyQueues(rep);
    }
    updateEconomyQueuesLive(rep);
  }

  function renderEconomyMenu(rep) {
    const menu = document.getElementById('econMenu');
    if (!menu) return;
    let html = '';
    if (state.economyTab === 'build') {
      for (const def of Object.values(ROYAL_BUILDINGS)) {
        html += `<div class="econ-item" data-econ-item="build:${def.id}" title="${esc(def.desc)}">
          <div class="econ-info"><strong>${esc(def.name)}</strong><small>${esc(buildingEffectText(def, 1))}</small><div class="econ-cost">${costChipsHtml(def.cost)}<span class="econ-time">${def.time}s</span></div></div>
          <button type="button" class="econ-act" data-build="${def.id}">Place</button>
        </div>`;
      }
    } else if (state.economyTab === 'recruit') {
      for (const def of Object.values(ROYAL_UNITS)) {
        html += `<div class="econ-item" data-econ-item="unit:${def.id}" title="${esc(def.desc)}">
          <div class="econ-info"><strong>${esc(def.name)}</strong><small>${esc(def.desc)}</small><div class="econ-cost">${costChipsHtml(def.cost)}<span class="econ-time">${def.time}s</span></div></div>
          <button type="button" class="econ-act" data-unit="${def.id}">Train</button>
        </div>`;
      }
    } else {
      const built = rep.structures.filter(s => s.built);
      if (!built.length) {
        html = `<div class="econ-empty">No completed crown structures yet. Build one from the Build menu, then upgrade it here.</div>`;
      } else {
        for (const s of built) {
          const def = ROYAL_BUILDINGS[s.type];
          if (!def) continue;
          const lvl = s.level || 1;
          const max = lvl >= def.maxLevel;
          if (max) {
            html += `<div class="econ-item" data-econ-item="upgrade:${s.id}">
              <div class="econ-info"><strong>${esc(def.name)} <i class="econ-lvl">Lv ${lvl}/${def.maxLevel}</i></strong><small>${esc(buildingEffectText(def, lvl))}</small><div class="econ-cost"><span class="econ-time">Maximum level reached</span></div></div>
              <button type="button" class="econ-act" data-upgrade="${s.id}">Max</button>
            </div>`;
          } else {
            const cost = royalUpgradeCost(def, lvl);
            const time = royalUpgradeTime(def, lvl);
            html += `<div class="econ-item" data-econ-item="upgrade:${s.id}" title="${esc(def.desc)}">
              <div class="econ-info"><strong>${esc(def.name)} <i class="econ-lvl">Lv ${lvl}/${def.maxLevel}</i></strong><small>Next: ${esc(buildingEffectText(def, lvl + 1))}</small><div class="econ-cost">${costChipsHtml(cost)}<span class="econ-time">${Math.ceil(time)}s</span></div></div>
              <button type="button" class="econ-act" data-upgrade="${s.id}">Upgrade</button>
            </div>`;
          }
        }
      }
    }
    menu.innerHTML = html;
  }

  function updateEconomyMenuLive(rep) {
    const menu = document.getElementById('econMenu');
    if (!menu) return;
    const buildFull = rep.buildQueue.length >= rep.queueMax;
    const trainFull = rep.trainQueue.length >= rep.queueMax;
    menu.querySelectorAll('.econ-item').forEach(item => {
      const btn = item.querySelector('.econ-act');
      if (!btn) return;
      let cost = null, disabled = false, armed = false;
      if (btn.dataset.build) {
        const def = ROYAL_BUILDINGS[btn.dataset.build];
        if (!def) return;
        cost = def.cost;
        armed = state.placeMode === 'build' && state.buildType === def.id;
        disabled = !armed && (!sim.canAfford(def.cost) || buildFull);
        btn.textContent = armed ? 'Cancel' : (buildFull ? 'Queue full' : 'Place');
      } else if (btn.dataset.unit) {
        const def = ROYAL_UNITS[btn.dataset.unit];
        if (!def) return;
        cost = def.cost;
        disabled = !sim.canAfford(def.cost) || trainFull;
        btn.textContent = trainFull ? 'Queue full' : 'Train';
      } else if (btn.dataset.upgrade) {
        const s = rep.structures.find(x => x.id === Number(btn.dataset.upgrade));
        if (!s) return;
        const def = ROYAL_BUILDINGS[s.type];
        if (!def) return;
        const lvl = s.level || 1;
        const max = lvl >= def.maxLevel;
        const upgrading = rep.buildQueue.some(j => j.kind === 'upgrade' && j.structureId === s.id);
        cost = max ? null : royalUpgradeCost(def, lvl);
        disabled = max || upgrading || buildFull || (cost && !sim.canAfford(cost));
        btn.textContent = max ? 'Max' : upgrading ? 'Upgrading' : buildFull ? 'Queue full' : 'Upgrade';
      }
      btn.disabled = disabled;
      btn.classList.toggle('active', armed);
      item.classList.toggle('armed', armed);
      if (cost) {
        item.querySelectorAll('.cost-chip').forEach(ch => {
          const k = ch.dataset.ck;
          const need = Number(ch.dataset.need);
          const ok = k === 'coin' ? rep.treasury + 1e-6 >= need : (rep.stock[k] || 0) + 1e-6 >= need;
          ch.classList.toggle('short', !ok);
        });
      }
    });
  }

  function economyJobStatus(j) {
    if (j.paused) return 'Paused';
    if (!j.active) return 'Waiting';
    if (j.kind === 'train' && j.remaining != null && j.remaining <= 0.05) return 'Camp full';
    return `${Math.ceil(j.remaining)}s`;
  }

  function renderEconomyQueues(rep) {
    const qEl = document.getElementById('econQueues');
    if (!qEl) return;
    const jobHtml = (queueName, j) => {
      let title = '';
      if (j.kind === 'build') title = `Building ${j.name}`;
      else if (j.kind === 'upgrade') title = `Upgrade ${j.name} · Lv ${j.level}`;
      else title = `Muster ${j.name}`;
      const status = economyJobStatus(j);
      return `<div class="econ-job ${j.paused ? 'paused' : j.active ? 'active' : ''}" data-queue="${queueName}" data-job="${j.id}">
        <div class="econ-job-head"><strong>${esc(title)}</strong><em class="job-status">${esc(status)}</em><span class="econ-job-btns"><button type="button" data-pause-job="${j.id}" data-q="${queueName}" title="${j.paused ? 'Resume job' : 'Pause job'}">${j.paused ? 'Resume' : 'Pause'}</button><button type="button" data-cancel-job="${j.id}" data-q="${queueName}" title="Cancel job — half refunded">Cancel</button></span></div>
        <div class="econ-job-bar"><i style="width:${Math.round((j.active ? j.progress : 0) * 100)}%"></i></div>
      </div>`;
    };
    const rows = [];
    if (rep.buildQueue.length) rows.push(`<div class="econ-queue-head">Construction <b>${rep.buildQueue.length}/${rep.queueMax}</b></div>` + rep.buildQueue.map(j => jobHtml('build', j)).join(''));
    if (rep.trainQueue.length) rows.push(`<div class="econ-queue-head">Training <b>${rep.trainQueue.length}/${rep.queueMax}</b></div>` + rep.trainQueue.map(j => jobHtml('train', j)).join(''));
    qEl.innerHTML = rows.join('') || '<div class="econ-empty">Construction and training queues are idle.</div>';
  }

  function updateEconomyQueuesLive(rep) {
    const qEl = document.getElementById('econQueues');
    if (!qEl) return;
    for (const [qn, list] of [['build', rep.buildQueue], ['train', rep.trainQueue]]) {
      for (const j of list) {
        const row = qEl.querySelector(`.econ-job[data-queue="${qn}"][data-job="${j.id}"]`);
        if (!row) continue;
        const status = economyJobStatus(j);
        const em = row.querySelector('.job-status');
        if (em && em.textContent !== status) em.textContent = status;
        const fill = row.querySelector('.econ-job-bar i');
        if (fill) fill.style.width = Math.round((j.active ? j.progress : 0) * 100) + '%';
        row.classList.toggle('paused', !!j.paused);
        row.classList.toggle('active', !!j.active && !j.paused);
      }
    }
  }

  function startBuildPlacement(type) {
    const def = ROYAL_BUILDINGS[type];
    if (!def) return;
    if (state.placeMode === 'build' && state.buildType === type) { cancelPlacement(); return; }
    if (state.placeMode) cancelPlacement();
    if (sim.royalBuildQueue.length >= 3) { flashHint('Construction queue is full'); return; }
    if (!sim.canAfford(def.cost)) { flashHint('Not enough resources'); return; }
    state.placeMode = 'build';
    state.buildType = type;
    renderer.setBuildPlacement(def);
    if (state.selection.length) clearSelection();
    el.inspector.hidden = true;
    showHint(`Tap the valley floor to place a ${def.name}${isSmallScreen() ? '' : ' (Esc to cancel)'}`);
    if (isSmallScreen()) closePanels();
    updateEconomyPanel(true);
  }

  function bindEconomyPanel() {
    if (!el.economyPanel) return;
    initEconomyPanel();
    el.economyPanel.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-etab]');
      if (tab) { state.economyTab = tab.dataset.etab; updateEconomyPanel(true); return; }
      const build = e.target.closest('[data-build]');
      if (build) { if (build.disabled) return; startBuildPlacement(build.dataset.build); return; }
      const unit = e.target.closest('[data-unit]');
      if (unit) {
        if (unit.disabled) return;
        const res = sim.recruitUnit(unit.dataset.unit);
        flashHint(res.msg);
        updateEconomyPanel(true);
        return;
      }
      const upg = e.target.closest('[data-upgrade]');
      if (upg) {
        if (upg.disabled) return;
        const res = sim.upgradeStructure(Number(upg.dataset.upgrade));
        flashHint(res.msg);
        updateEconomyPanel(true);
        return;
      }
      const pause = e.target.closest('[data-pause-job]');
      if (pause) {
        const res = sim.toggleRoyalJob(pause.dataset.q, Number(pause.dataset.pauseJob));
        if (res.msg) flashHint(res.msg);
        updateEconomyPanel(true);
        return;
      }
      const cancel = e.target.closest('[data-cancel-job]');
      if (cancel) {
        const res = sim.cancelRoyalJob(cancel.dataset.q, Number(cancel.dataset.cancelJob));
        if (res.msg) flashHint(res.msg);
        updateEconomyPanel(true);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Crown Campaign: setup, objectives HUD, dynamic claims, outcome & legacy
  // ---------------------------------------------------------------------------
  const LEGACY_KEY = 'ashenCrownLegacyV1';
  const PENDING_KEY = 'ashenCrownPendingV1';
  let memoryLegacy = [];
  let memoryPending = null;
  let campaignClaimSig = null;
  let campaignEventSig = null;

  function loadLegacy() {
    try {
      const raw = localStorage.getItem(LEGACY_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (_) { return memoryLegacy.slice(); }
  }
  function saveLegacyRecord(rec) {
    let list = loadLegacy();
    list = list.filter(r => r && r.id !== rec.id);
    list.unshift(rec);
    list = list.slice(0, 12);
    try { localStorage.setItem(LEGACY_KEY, JSON.stringify(list)); } catch (_) { memoryLegacy = list; }
    return list;
  }
  function loadPending() {
    try {
      const raw = localStorage.getItem(PENDING_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return memoryPending; }
  }
  function savePending(pending) {
    try { localStorage.setItem(PENDING_KEY, JSON.stringify(pending)); } catch (_) { memoryPending = pending; }
  }
  function clearPending() {
    try { localStorage.removeItem(PENDING_KEY); } catch (_) { memoryPending = null; }
    memoryPending = null;
  }

  function initCampaignHudShell() {
    if (!el.campaignHud || el.campaignHud.dataset.ready) return;
    el.campaignHud.dataset.ready = '1';
    el.campaignHud.innerHTML = `
      <button type="button" class="ch-head" id="chHead" aria-expanded="false">
        <span class="ch-crest">${CROWN_SVG}</span>
        <span class="ch-title"><strong id="chReign">—</strong><small id="chSub">—</small></span>
        <span class="ch-alert" id="chAlert" hidden></span>
        <span class="ch-score" id="chScore">0/4</span>
        <span class="ch-chev" aria-hidden="true">▾</span>
      </button>
      <div class="ch-body">
        <div class="ch-objectives" id="chObjectives"></div>
        <div class="ch-claims" id="chClaims"></div>
        <div class="ch-event" id="chEvent"></div>
      </div>`;
  }

  function campaignRulerOptions() {
    const list = [];
    for (const cl of sim.clans) {
      if (cl.id === 'outlaw' || cl.hidden) continue;
      const l = cl.leaderId ? sim.agent(cl.leaderId) : null;
      if (!l || l.dead) continue;
      list.push({ id: l.id, name: l.name, clanId: cl.id, clan: cl.name, tint: cl.tint, title: l.title || 'Chief' });
    }
    return list;
  }

  function openCampaignSetup(mode = 'initial') {
    if (!el.campaignModal) return;
    state.campaignSetupMode = mode;
    state.campaignSetupOpen = true;
    if (mode === 'restart') state.campaignEndScreenOpen = false;
    const rulers = campaignRulerOptions();
    if (!rulers.some(r => r.id === state.setupRulerId)) state.setupRulerId = rulers.length ? rulers[0].id : null;
    if (!CAMPAIGN_CENTURIES[state.setupCentury]) state.setupCentury = 'dawn';
    const legacy = loadLegacy();
    const cHtml = Object.values(CAMPAIGN_CENTURIES).map(c => `
      <button type="button" class="cm-century ${state.setupCentury === c.id ? 'selected' : ''}" data-century="${c.id}">
        <span class="cm-c-name">${esc(c.name)}</span>
        <em>Year ${c.year} · ${esc(c.era)}</em>
        <p>${esc(c.desc)}</p>
        <small>${esc(c.bonus)}</small>
      </button>`).join('');
    const rHtml = rulers.map(r => `
      <button type="button" class="cm-ruler ${state.setupRulerId === r.id ? 'selected' : ''}" data-ruler="${r.id}">
        <i class="clan-swatch" style="--tint:${r.tint}"></i>
        <span><strong>${esc(r.name)}</strong><small>${esc(r.title)} · ${esc(r.clan)}</small></span>
      </button>`).join('');
    const legacyHtml = legacy.length
      ? legacy.slice(0, 4).map(r => `
        <div class="cm-legacy-row ${r.outcome === 'victory' ? 'win' : 'loss'}">
          <div><strong>${esc(r.rulerName || 'A nameless ruler')} of the ${esc(r.clanName || 'valley')}</strong><em>${r.outcome === 'victory' ? 'Victory' : 'Defeat'} · ${esc(r.centuryName || '')} · Year ${r.startYear}–${r.endYear}</em></div>
          <small>${esc(r.chronicle && r.chronicle[0] ? `${r.chronicle[0].title}: ${r.chronicle[0].text}` : (r.endReason || ''))}</small>
        </div>`).join('')
      : '<div class="cm-legacy-empty">No earlier reigns are remembered yet. This chronicle will be the first.</div>';
    el.campaignModal.className = `campaign-modal ${mode === 'restart' ? 'restart' : ''}`;
    el.campaignModal.innerHTML = `
      <div class="cm-card">
        <span class="eyebrow">The Crown Campaign</span>
        <h2>${mode === 'restart' ? 'Begin a New Reign' : 'Choose Your Century & Ruler'}</h2>
        <p class="cm-lead">Choose when your chronicle begins and which house will pursue the Crown. Victory and defeat are both remembered in the valley’s history.</p>
        <div class="cm-section">
          <span class="cm-label">Starting Century</span>
          <div class="cm-centuries">${cHtml}</div>
        </div>
        <div class="cm-section">
          <span class="cm-label">Starting Ruler</span>
          <div class="cm-rulers">${rHtml}</div>
        </div>
        <div class="cm-section cm-legacy">
          <span class="cm-label">The Valley Remembers</span>
          ${legacyHtml}
        </div>
        <div class="cm-actions">
          ${mode === 'restart' ? '<button type="button" class="cm-btn ghost" id="cmCancel">Back</button>' : ''}
          <button type="button" class="cm-btn primary" id="cmBegin">${mode === 'restart' ? 'Begin the New Reign' : 'Begin the Reign'}</button>
        </div>
      </div>`;
    el.campaignModal.hidden = false;
  }

  function beginCampaignFromModal() {
    const century = state.setupCentury;
    const rulerId = state.setupRulerId;
    if (!century || !rulerId) return;
    if (state.campaignSetupMode === 'restart') {
      const r = sim.agent(Number(rulerId));
      savePending({ century, rulerId, rulerClan: r ? r.clan : null });
      try { window.location.reload(); } catch (_) { flashHint('Reload to begin the new valley'); }
      return;
    }
    const started = sim.startCampaign({ century, rulerId, legacy: loadLegacy() });
    if (!started) { flashHint('Could not begin the reign'); return; }
    state.campaignSetupOpen = false;
    state.campaignEndScreenOpen = false;
    state.campaignEndShown = false;
    state.campaignEndAcknowledged = false;
    state.campaignLegacySaved = false;
    state.campaignClaimAlert = 0;
    state.campaignHudOpen = !isSmallScreen();
    campaignClaimSig = null;
    campaignEventSig = null;
    el.campaignModal.hidden = true;
    el.campaignEnd.hidden = true;
    updateCampaignHud();
    updateRealm(sim.getSummary());
    updateHoldingsPanel();
    updateEconomyPanel(true);
    setSpeed(state.speed === 0 ? 1 : state.speed);
  }

  function showCampaignEnd(st) {
    if (!el.campaignEnd) return;
    state.campaignEndShown = true;
    state.campaignEndScreenOpen = true;
    const c = sim.campaign;
    const events = ((c && c.chronicle) || []).slice().reverse();
    const objs = st.objectives || [];
    if (!state.campaignLegacySaved) {
      state.campaignLegacySaved = true;
      saveLegacyRecord({
        id: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
        rulerName: st.rulerName, clanName: st.rulerClanName,
        centuryName: st.centuryName, startYear: st.startYear, endYear: st.yearNow,
        outcome: st.outcome, endReason: st.endReason || '',
        objectives: objs.map(o => ({ label: o.label, value: o.value, done: o.done })),
        chronicle: events.slice(0, 10).map(e => ({ title: e.title, text: e.text })),
        savedAt: Date.now(),
      });
    }
    const objHtml = objs.map(o => `
      <div class="ce-obj ${o.done ? 'done' : ''}"><i></i><span><strong>${esc(o.label)}</strong><em>${esc(o.value)}</em></span></div>`).join('');
    const chronHtml = events.length
      ? events.map(e => `
        <div class="ce-chron ${e.important ? 'important' : ''}">
          <div class="ce-chron-meta">${esc(e.season || '')} · Year ${e.year || st.yearNow} · Day ${e.day || 1}</div>
          <strong>${esc(e.title)}</strong><p>${esc(e.text)}</p>
        </div>`).join('')
      : '<div class="ce-empty">No entries were recorded in the chronicle of this reign.</div>';
    el.campaignEnd.className = `campaign-end ${st.outcome}`;
    el.campaignEnd.innerHTML = `
      <div class="ce-card">
        <span class="eyebrow">${st.outcome === 'victory' ? 'The Chronicle Is Sealed in Gold' : 'The Chronicle Records a Fall'}</span>
        <h2>${st.outcome === 'victory' ? 'Victory' : 'Defeat'}</h2>
        <p class="ce-lead">${esc(st.endReason || '')}</p>
        <div class="ce-stats">
          <div><span>Ruler</span><b>${esc(st.rulerName)}${st.headName && st.headName !== st.rulerName ? ` → ${esc(st.headName)}` : ''}</b></div>
          <div><span>House</span><b>${esc(st.rulerClanName)}</b></div>
          <div><span>Century</span><b>${esc(st.centuryName)}</b></div>
          <div><span>Years</span><b>${st.startYear}–${st.yearNow}</b></div>
          <div><span>Objectives</span><b>${objs.filter(o => o.done).length}/${objs.length}</b></div>
          <div><span>Treasury</span><b>${st.treasury} coin</b></div>
        </div>
        <div class="ce-objectives">${objHtml}</div>
        <div class="ce-chron-head">Chronicle of the Reign <span>${events.length} ${events.length === 1 ? 'entry' : 'entries'}</span></div>
        <div class="ce-chronicle">${chronHtml}</div>
        <div class="ce-actions">
          <button type="button" class="ce-btn primary" id="ceRestart">Begin a New Reign</button>
          <button type="button" class="ce-btn ghost" id="ceStay">Stay in the Valley</button>
        </div>
      </div>`;
    el.campaignEnd.hidden = false;
  }

  function updateCampaignHud() {
    if (!el.campaignHud) return;
    if (!el.campaignHud.dataset.ready) initCampaignHudShell();
    const st = sim.campaignStatus();
    if (!st || (!st.active && !st.ended)) { el.campaignHud.hidden = true; return; }
    if (st.ended) {
      if (!state.campaignEndShown && !state.campaignEndAcknowledged) showCampaignEnd(st);
      el.campaignHud.hidden = true;
      return;
    }
    el.campaignHud.hidden = false;
    if (st.claims && st.claims.length) {
      const topId = st.claims[0].id;
      if (state.campaignClaimAlert !== topId) {
        state.campaignClaimAlert = topId;
        state.campaignHudOpen = true;
      }
    }
    el.campaignHud.classList.toggle('collapsed', !state.campaignHudOpen);
    const head = el.campaignHud.querySelector('#chHead');
    if (head) head.setAttribute('aria-expanded', String(!!state.campaignHudOpen));
    const title = st.headName && st.headName !== st.rulerName ? `Reign of ${st.rulerName} · ${st.headName}` : `Reign of ${st.rulerName}`;
    const reignEl = el.campaignHud.querySelector('#chReign'); if (reignEl) reignEl.textContent = title;
    const subEl = el.campaignHud.querySelector('#chSub'); if (subEl) subEl.textContent = `${st.centuryName} · Year ${st.yearNow} · House ${st.rulerClanName}`;
    const objs = st.objectives || [];
    const doneCount = objs.filter(o => o.done).length;
    const scoreEl = el.campaignHud.querySelector('#chScore'); if (scoreEl) scoreEl.textContent = `${doneCount}/${objs.length}`;
    const alertEl = el.campaignHud.querySelector('#chAlert');
    if (alertEl) {
      const hasClaim = st.claims && st.claims.length > 0;
      alertEl.hidden = !hasClaim;
      if (hasClaim) alertEl.textContent = st.claims.length > 1 ? `${st.claims.length} claims` : 'Rival claim';
    }
    const objEl = el.campaignHud.querySelector('#chObjectives');
    if (objEl) {
      objEl.innerHTML = objs.map(o => `
        <div class="ch-obj ${o.done ? 'done' : ''}">
          <i></i>
          <div><strong>${esc(o.label)}<em>${esc(o.value)}</em></strong><small>${esc(o.desc)}</small></div>
        </div>`).join('');
    }
    const claims = st.claims || [];
    const claimSig = claims.map(c => `${c.id}:${c.demand}:${c.lordName}:${c.holdingName}`).join('|');
    const claimEl = el.campaignHud.querySelector('#chClaims');
    if (claimEl && claimSig !== campaignClaimSig) {
      campaignClaimSig = claimSig;
      claimEl.innerHTML = claims.map(c => `
        <div class="ch-claim" data-claim="${c.id}">
          <div class="ch-claim-head"><strong>Rival Claim · ${esc(c.lordName)}</strong><em class="ch-claim-time">${Math.ceil(c.remaining)}s</em></div>
          <p class="ch-claim-desc">${esc(c.description)}</p>
          <div class="ch-claim-btns">
            <button type="button" class="ch-btn grant" data-claim-act="grant" data-claim-id="${c.id}" title="${esc(c.demandLabel)}">Grant</button>
            <button type="button" class="ch-btn defy" data-claim-act="defy" data-claim-id="${c.id}" title="Refuse the claim">Defy</button>
          </div>
        </div>`).join('');
    }
    if (claimEl) {
      claimEl.querySelectorAll('.ch-claim').forEach(row => {
        const id = Number(row.dataset.claim);
        const cl = claims.find(c => c.id === id);
        if (!cl) return;
        const t = row.querySelector('.ch-claim-time');
        if (t) t.textContent = `${Math.ceil(cl.remaining)}s`;
      });
    }
    const ev = st.lastEvent;
    const eventSig = ev ? `${ev.title}|${ev.text}` : '';
    const eventEl = el.campaignHud.querySelector('#chEvent');
    if (eventEl && eventSig !== campaignEventSig) {
      campaignEventSig = eventSig;
      eventEl.innerHTML = ev ? `<span>Latest in the valley</span><strong>${esc(ev.title)}</strong><p>${esc(ev.text)}</p>` : '';
    }
  }

  function bindCampaignUI() {
    initCampaignHudShell();
    if (el.campaignHud) {
      el.campaignHud.addEventListener('click', (e) => {
        const claimBtn = e.target.closest('[data-claim-act]');
        if (claimBtn) {
          const res = sim.resolveCampaignClaim(Number(claimBtn.dataset.claimId), claimBtn.dataset.claimAct);
          flashHint(res.msg || '');
          campaignClaimSig = null;
          updateCampaignHud();
          updateRealm(sim.getSummary());
          return;
        }
        if (e.target.closest('#chHead')) {
          state.campaignHudOpen = !state.campaignHudOpen;
          updateCampaignHud();
        }
      });
    }
    if (el.campaignModal) {
      el.campaignModal.addEventListener('click', (e) => {
        const cBtn = e.target.closest('[data-century]');
        if (cBtn) {
          state.setupCentury = cBtn.dataset.century;
          el.campaignModal.querySelectorAll('[data-century]').forEach(b => b.classList.toggle('selected', b === cBtn));
          return;
        }
        const rBtn = e.target.closest('[data-ruler]');
        if (rBtn) {
          state.setupRulerId = Number(rBtn.dataset.ruler);
          el.campaignModal.querySelectorAll('[data-ruler]').forEach(b => b.classList.toggle('selected', b === rBtn));
          return;
        }
        if (e.target.closest('#cmBegin')) { beginCampaignFromModal(); return; }
        if (e.target.closest('#cmCancel')) {
          el.campaignModal.hidden = true;
          state.campaignSetupOpen = false;
          state.campaignEndScreenOpen = true;
          el.campaignEnd.hidden = false;
          return;
        }
      });
    }
    if (el.campaignEnd) {
      el.campaignEnd.addEventListener('click', (e) => {
        if (e.target.closest('#ceRestart')) {
          el.campaignEnd.hidden = true;
          openCampaignSetup('restart');
          return;
        }
        if (e.target.closest('#ceStay')) {
          el.campaignEnd.hidden = true;
          state.campaignEndScreenOpen = false;
          state.campaignEndAcknowledged = true;
          updateCampaignHud();
          flashHint('The valley continues beyond the chronicle');
        }
      });
    }
  }

  function initCampaignFlow() {
    const pending = loadPending();
    if (pending && CAMPAIGN_CENTURIES[pending.century]) {
      clearPending();
      const started = sim.startCampaign({ century: pending.century, rulerId: pending.rulerId, rulerClan: pending.rulerClan, legacy: loadLegacy() });
      if (started) {
        state.campaignSetupOpen = false;
        state.campaignEndScreenOpen = false;
        state.campaignEndShown = false;
        state.campaignEndAcknowledged = false;
        state.campaignLegacySaved = false;
        state.campaignClaimAlert = 0;
        state.campaignHudOpen = !isSmallScreen();
        campaignClaimSig = null;
        campaignEventSig = null;
        el.campaignModal.hidden = true;
        el.campaignEnd.hidden = true;
        updateCampaignHud();
        updateRealm(sim.getSummary());
        updateHoldingsPanel();
        updateEconomyPanel(true);
        return;
      }
    }
    openCampaignSetup('initial');
  }

  // ---------------------------------------------------------------------------
  // Warbands & sieges panel
  // ---------------------------------------------------------------------------
  let warbandSig = null;

  function renderWarbandsPanel(rep) {
    const active = rep.warbands.length;
    const cards = rep.clans.map(c => {
      const wb = c.warband;
      if (wb) {
        const list = c.targets.slice();
        if (wb.targetStructureId && !list.some(t => t.id === wb.targetStructureId)) list.unshift({ id: wb.targetStructureId, label: wb.targetName || 'Current target' });
        const opts = (wb.targetStructureId ? '' : '<option value="" selected>Choose target…</option>') +
          list.map(t => `<option value="${t.id}" ${t.id === wb.targetStructureId ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
        return `<div class="wb-card active" data-wb-clan="${c.id}" data-wb-id="${wb.id}">
          <div class="wb-card-head"><i class="clan-swatch" style="--tint:${c.tint}"></i><strong>${esc(c.name)}</strong><span class="wb-state">${esc(wb.stateLabel)}</span></div>
          <div class="wb-info">Leader <b>${esc(wb.leaderName)}</b> · <span class="wb-strength">${wb.members}</span> warriors (<span class="wb-shield">${wb.shield}</span> shield · <span class="wb-arch">${wb.archers}</span> bow) · Losses <span class="wb-cas">${wb.casualties}</span></div>
          <div class="wb-target-line">${wb.targetName ? `Target: <b class="wb-target-name">${esc(wb.targetName)}</b>` : 'No target set'}${wb.playerControlled ? ' · <em class="wb-held">Under your command</em>' : ''}</div>
          <div class="wb-ram" ${wb.ramProgress > 0 || wb.state === 'siege' ? '' : 'hidden'}><span>Battering ram</span><i><b style="width:${Math.round((wb.ramProgress || 0) * 100)}%"></b></i><em class="wb-ram-state">${wb.ramBuilt ? 'Ready' : 'Building'}</em></div>
          <div class="wb-actions">
            <select class="wb-select" data-wb-target="${wb.id}" aria-label="Target for ${esc(c.name)} warband">${opts}</select>
            <button type="button" class="wb-btn ${wb.playerControlled ? 'active' : ''}" data-wb-control="${wb.id}">${wb.playerControlled ? 'Release' : 'Command'}</button>
            <button type="button" class="wb-btn" data-wb-select="${wb.id}">Select</button>
            <button type="button" class="wb-btn ghost" data-wb-disband="${wb.id}">Disband</button>
          </div>
        </div>`;
      }
      const opts = c.targets.length ? c.targets.map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join('') : '<option value="">No rival works</option>';
      return `<div class="wb-card" data-wb-clan="${c.id}">
        <div class="wb-card-head"><i class="clan-swatch" style="--tint:${c.tint}"></i><strong>${esc(c.name)}</strong><span class="wb-state muted">No host</span></div>
        <div class="wb-info">Chief <b>${esc(c.leaderName)}</b> · <span class="wb-pop">${c.pop}</span> folk · <span class="wb-ready">${c.cooldown > 0 ? `veterans resting ${Math.ceil(c.cooldown)}s` : (c.canMuster ? 'ready to march' : 'too few to muster')}</span></div>
        <div class="wb-actions">
          <select class="wb-select" data-wb-new-target="${c.id}" aria-label="Target for a new ${esc(c.name)} warband" ${c.targets.length ? '' : 'disabled'}>${opts}</select>
          <button type="button" class="wb-btn primary" data-wb-muster="${c.id}" ${c.canMuster ? '' : 'disabled'}>Muster</button>
        </div>
      </div>`;
    }).join('');
    el.warbandsPanel.innerHTML = `
      <div class="wb-head"><span class="eyebrow">Warbands &amp; Sieges</span><span class="wb-count">${active ? `${active} host${active > 1 ? 's' : ''} in the field` : 'No hosts in the field'}</span></div>
      <div class="wb-list">${cards}</div>`;
  }

  function updateWarbandsPanel(force = false) {
    if (!el.warbandsPanel) return;
    const rep = sim.warbandReport();
    const sig = JSON.stringify(rep.clans.map(c => [
      c.id, c.canMuster,
      c.warband ? [c.warband.id, c.warband.state, c.warband.targetStructureId, c.warband.playerControlled, c.warband.defending, c.warband.leaderName] : null,
      c.targets.map(t => `${t.id}:${t.label}`),
    ]));
    if (force || sig !== warbandSig) {
      warbandSig = sig;
      renderWarbandsPanel(rep);
    }
    for (const c of rep.clans) {
      const card = el.warbandsPanel.querySelector(`.wb-card[data-wb-clan="${c.id}"]`);
      if (!card) continue;
      const wb = c.warband;
      if (!wb) {
        const popEl = card.querySelector('.wb-pop'); if (popEl) popEl.textContent = c.pop;
        const ready = card.querySelector('.wb-ready');
        if (ready) ready.textContent = c.cooldown > 0 ? `veterans resting ${Math.ceil(c.cooldown)}s` : (c.canMuster ? 'ready to march' : 'too few to muster');
        const btn = card.querySelector('[data-wb-muster]'); if (btn) btn.disabled = !c.canMuster;
        continue;
      }
      const set = (sel, text) => { const n = card.querySelector(sel); if (n) n.textContent = text; };
      set('.wb-state', wb.stateLabel);
      set('.wb-strength', wb.members); set('.wb-shield', wb.shield); set('.wb-arch', wb.archers); set('.wb-cas', wb.casualties);
      const tn = card.querySelector('.wb-target-name'); if (tn && wb.targetName) tn.textContent = wb.targetName;
      const ram = card.querySelector('.wb-ram');
      if (ram) {
        const show = wb.ramProgress > 0 || wb.state === 'siege';
        ram.hidden = !show;
        if (show) {
          const f = ram.querySelector('b'); if (f) f.style.width = Math.round((wb.ramProgress || 0) * 100) + '%';
          const em = ram.querySelector('.wb-ram-state'); if (em) em.textContent = wb.ramAttacking ? 'At the gate' : wb.ramBuilt ? 'Ready' : 'Building';
        }
      }
      const btn = card.querySelector('[data-wb-control]');
      if (btn) { btn.classList.toggle('active', wb.playerControlled); btn.textContent = wb.playerControlled ? 'Release' : 'Command'; }
    }
  }

  function bindWarbandsPanel() {
    if (!el.warbandsPanel) return;
    el.warbandsPanel.addEventListener('click', (e) => {
      const m = e.target.closest('[data-wb-muster]');
      if (m) {
        if (m.disabled) return;
        const card = m.closest('.wb-card');
        const sel = card ? card.querySelector('[data-wb-new-target]') : null;
        const targetId = sel && sel.value ? Number(sel.value) : null;
        const res = sim.musterWarband(m.dataset.wbMuster, targetId);
        flashHint(res.msg || '');
        updateWarbandsPanel(true);
        return;
      }
      const ctr = e.target.closest('[data-wb-control]');
      if (ctr) {
        const id = Number(ctr.dataset.wbControl);
        const wb = sim.getWarband(id);
        if (!wb) return;
        const res = sim.setWarbandControl(id, !wb.playerControlled);
        flashHint(res.msg || '');
        updateWarbandsPanel(true);
        return;
      }
      const sl = e.target.closest('[data-wb-select]');
      if (sl) {
        const wb = sim.getWarband(Number(sl.dataset.wbSelect));
        if (!wb) return;
        const ids = wb.members.filter(id => { const a = sim.agent(id); return a && !a.dead; });
        if (!ids.length) return;
        setSelection(ids);
        renderer.focusOn(wb.x, wb.z, Math.max(renderer.zoomGoal, 1.55));
        if (isSmallScreen()) closePanels();
        flashHint(`${wb.name} selected — command them on the map`);
        updateWarbandsPanel(true);
        return;
      }
      const dis = e.target.closest('[data-wb-disband]');
      if (dis) {
        const res = sim.disbandWarband(Number(dis.dataset.wbDisband));
        flashHint(res.msg || '');
        updateWarbandsPanel(true);
      }
    });
    el.warbandsPanel.addEventListener('change', (e) => {
      const sel = e.target.closest('select[data-wb-target]');
      if (!sel) return;
      const stid = Number(sel.value);
      if (!stid) return;
      const res = sim.commandWarbandSiege(Number(sel.dataset.wbTarget), stid);
      flashHint(res.msg || '');
      updateWarbandsPanel(true);
    });
    updateWarbandsPanel(true);
  }

  // ---------------------------------------------------------------------------
  // Moots, laws & justice panel
  // ---------------------------------------------------------------------------
  let lawsSig = null;

  function renderLawsPanel(rep) {
    const active = rep.laws;
    const lawChips = active.length
      ? active.map(l => `<div class="law-chip"><strong>${esc(l.name)}</strong><span>${esc(l.effect)}</span></div>`).join('')
      : `<div class="law-empty">No laws have been proclaimed. ${rep.knowsLaw ? (rep.canMoot ? 'A moot will convene soon.' : 'A moot needs a keep, workshop or standing stones.') : 'Learn the Blood Law to hold a moot.'}</div>`;
    const cases = rep.pendingCases.length
      ? rep.pendingCases.slice(0, 4).map(c => `<div class="law-case"><span class="law-case-kind ${esc(c.kind)}">${esc(c.kindLabel)}</span><b>${esc(c.accusedName)}</b>${c.victimName ? `<em>— ${esc(c.victimName)}</em>` : ''}${c.detail ? `<small>${esc(c.detail)}</small>` : ''}</div>`).join('')
      : '<div class="law-empty muted">No accused await trial.</div>';
    const verdicts = rep.recentVerdicts.length
      ? rep.recentVerdicts.slice(0, 3).map(v => `<div class="law-verdict"><span>${esc(v.verdictLabel)}</span><b>${esc(v.accusedName)}</b><em>${esc(v.judgeName || 'the moot')}</em></div>`).join('')
      : '';
    el.lawsPanel.innerHTML = `
      <div class="law-head"><span class="eyebrow">Moots, Laws &amp; Justice</span><span class="law-status" id="lawStatus"></span></div>
      <div class="law-list">${lawChips}</div>
      <div class="law-sub"><span>Before the Moot</span><span class="law-case-count">${rep.pendingCases.length ? `${rep.pendingCases.length} awaiting trial` : ''}</span></div>
      <div class="law-cases">${cases}</div>
      ${verdicts ? `<div class="law-sub"><span>Recent Verdicts</span></div><div class="law-verdicts">${verdicts}</div>` : ''}`;
  }

  function updateLawsPanel(force = false) {
    if (!el.lawsPanel) return;
    const rep = sim.lawsReport();
    const sig = JSON.stringify([
      rep.knowsLaw, rep.canMoot,
      rep.laws.map(l => l.id),
      rep.pendingCases.map(c => [c.id, c.accusedName, c.kind, c.victimName, c.detail]),
      rep.recentVerdicts.map(v => [v.id, v.verdict]),
      rep.moot ? [rep.moot.phase, rep.moot.siteName, rep.moot.lawId, rep.moot.cases.join(',')] : null,
    ]);
    if (force || sig !== lawsSig) {
      lawsSig = sig;
      renderLawsPanel(rep);
    }
    const st = el.lawsPanel.querySelector('#lawStatus');
    if (st) {
      let txt = '';
      if (rep.moot) {
        const phase = rep.moot.phase === 'gather' ? 'gathering'
          : rep.moot.phase === 'speak' ? (rep.moot.speakerName ? `${rep.moot.speakerName} speaks` : 'debating')
          : rep.moot.phase === 'judge' ? 'passing judgment' : 'closing';
        txt = `Moot at ${rep.moot.siteName} · ${phase}${rep.moot.lawName && rep.moot.phase === 'speak' ? ` · ${rep.moot.lawName}` : ''}`;
      } else if (!rep.knowsLaw) {
        txt = 'The Blood Law is not yet known';
      } else if (!rep.canMoot) {
        txt = 'No moot ground — raise a keep, workshop or shrine';
      } else {
        txt = `Next moot in ${Math.max(0, Math.ceil(rep.nextMootIn != null ? rep.nextMootIn : 0))}s${rep.siteName ? ` at ${rep.siteName}` : ''}`;
      }
      if (st.textContent !== txt) st.textContent = txt;
    }
  }

  // ---------------------------------------------------------------------------
  // Faith, festivals & doctrines panel
  // ---------------------------------------------------------------------------
  let faithSig = null;

  function faithClanLine(c) {
    if (c.festivalName) return `Holy day: ${c.festivalName}`;
    if (c.missionaryName) return `${c.missionaryName} preaching to the ${c.missionaryTo || 'neighbours'}`;
    if (!c.doctrineName) return 'Awaits a shrine and the faith';
    const n = c.nextFestivalIn != null ? Math.max(0, Math.ceil(c.nextFestivalIn)) : 0;
    return `${c.cultName} · next holy day in ${n}s`;
  }

  function renderFaithPanel(rep) {
    const rows = rep.clans.map(c => {
      const badge = c.doctrineName
        ? `<span class="faith-doctrine">${esc(c.doctrineName)}</span>`
        : '<span class="faith-doctrine none">No doctrine yet</span>';
      return `<div class="faith-clan" data-faith-clan="${c.id}"><i class="clan-swatch" style="--tint:${c.tint}"></i><div class="faith-clan-body"><div class="faith-clan-top"><strong>${esc(c.name)}</strong>${badge}</div><small>${esc(faithClanLine(c))}</small></div></div>`;
    }).join('');
    el.faithPanel.innerHTML = `
      <div class="faith-head"><span class="eyebrow">Faith &amp; Festivals</span><span class="faith-status" id="faithStatus"></span></div>
      <div class="faith-list">${rows}</div>
      <div class="faith-notes" id="faithNotes"></div>`;
  }

  function updateFaithPanel(force = false) {
    if (!el.faithPanel) return;
    const rep = sim.faithReport();
    const sig = JSON.stringify([
      rep.faithKnown,
      rep.clans.map(c => [c.id, c.doctrineId, c.cultName, c.festivalName, c.missionaryName, c.missionaryTo]),
      rep.activeFestivals.map(f => [f.id, f.name, f.clan, f.participants]),
      rep.missionaries.map(m => [m.name, m.from, m.to, m.phase]),
    ]);
    if (force || sig !== faithSig) {
      faithSig = sig;
      renderFaithPanel(rep);
    }
    for (const c of rep.clans) {
      const row = el.faithPanel.querySelector(`[data-faith-clan="${c.id}"]`);
      if (!row) continue;
      const small = row.querySelector('small');
      if (small) { const txt = faithClanLine(c); if (small.textContent !== txt) small.textContent = txt; }
    }
    const status = el.faithPanel.querySelector('#faithStatus');
    if (status) {
      let txt;
      if (rep.activeFestivals.length) txt = `Festival: ${rep.activeFestivals.map(f => `${f.name} (${f.clanName})`).join(' · ')}`;
      else if (rep.missionaries.length) txt = `Missionary abroad: ${rep.missionaries.map(m => `${m.name} → ${m.to}`).join(' · ')}`;
      else if (!rep.faithKnown) txt = 'The old rites are not yet kept';
      else txt = `${rep.clans.filter(c => c.doctrineName).length}/${rep.clans.length} clans hold a doctrine`;
      if (status.textContent !== txt) status.textContent = txt;
    }
    const notes = el.faithPanel.querySelector('#faithNotes');
    if (notes) {
      const txt = `${rep.rites} rites · ${rep.festivalsHeld} festivals · ${rep.conversions} conversions · ${rep.holyWars} holy wars`;
      if (notes.textContent !== txt) notes.textContent = txt;
    }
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
    if (state.speed > 0 && !state.campaignSetupOpen && !state.campaignEndScreenOpen) sim.tick(raw * state.speed);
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
      updateRtsLive();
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

  bindFamilyControls();
  bindRtsControls();
  bindHoldingsPanel();
  bindEconomyPanel();
  bindWarbandsPanel();
  bindCampaignUI();
  initCampaignFlow();
  window.addEventListener('resize', () => {
    renderer.resize();
    closePanels();
    state.treeView = null;
    state.treeDims = null;
    setTimeout(() => { if (state.selected?.type === 'agent') updateInspector(true); }, 60);
  });
  // touchstart / pointerdown on canvas hides mobile panels & hint
  canvas.addEventListener('pointerdown', () => { closeMobilePanels(); hideHint(); });

  // Paint and evaluate the first frame immediately so the HUD is ready before
  // the browser animation loop begins; frame() schedules the next tick itself.
  frame(performance.now());
}

start();
