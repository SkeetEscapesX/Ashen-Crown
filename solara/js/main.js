import { SolaraWorld } from './world.js';
import { ROLES, ROLE_ORDER, DISTRICT_MAP } from './data.js';
import { drawPortrait } from './art.js';

const $ = id => document.getElementById(id);
const canvas = $('world');

function start() {
  const hints = {
    role: $('cardKicker'), name: $('cardName'), where: $('cardWhere').querySelector('span'),
    doing: $('cardDoingText'), quote: $('cardQuote'), count: $('cardCount'), card: $('card'),
    about: $('about'), portrait: $('portrait'), tickerText: $('tickerText'), ticker: document.querySelector('.ticker p'),
    clock: $('clock'), phase: $('phase'), fill: $('trackFill'), hint: $('hint'), tip: $('hoverTip'),
  };
  let portraitTimer = 0;
  let lastResident = null;
  let tickerAt = 0;
  let tickerKey = '';

  let world;
  try {
    world = new SolaraWorld(canvas, {
      onReady(stats) {
        $('loading').classList.add('done');
        $('aboutRes').textContent = stats.residents;
        $('aboutDis').textContent = stats.districts;
        buildRolebar(world);
      },
      onPick(agent) {
        if (!agent) {
          hints.card.hidden = true;
          document.body.classList.remove('card-open');
          return;
        }
        lastResident = agent;
        fillCard(agent);
        hints.card.hidden = false;
        document.body.classList.add('card-open');
      },
      onHover(info, x, y) {
        if (!info) { hints.tip.hidden = true; return; }
        hints.tip.innerHTML = '';
        const dot = document.createElement('i'); dot.style.background = info.color;
        const nm = document.createElement('strong'); nm.textContent = info.name;
        const rl = document.createElement('span'); rl.textContent = info.role;
        hints.tip.append(dot, nm, rl);
        hints.tip.style.left = `${x + 14}px`;
        hints.tip.style.top = `${y - 8}px`;
        hints.tip.hidden = false;
      },
    });
    window.__solara = world;
  } catch (error) {
    console.error(error);
    const loading = $('loading');
    loading.classList.remove('done');
    loading.querySelector('p').textContent = 'The commons could not be painted in this browser.';
    const detail = document.createElement('small');
    detail.style.cssText = 'max-width:320px;text-align:center;font:11px/1.5 monospace;opacity:.7;padding:0 16px;';
    detail.textContent = String(error && error.stack ? error.stack.split('\n').slice(0, 4).join(' · ') : error);
    loading.appendChild(detail);
    return;
  }

  function fillCard(a) {
    const meta = ROLES[a.role];
    const dist = DISTRICT_MAP[a.district] || DISTRICT_MAP[a.targetDistrict];
    hints.role.textContent = `${meta.label.toUpperCase()}  ·  AGE ${a.age}`;
    hints.name.textContent = a.name;
    hints.where.textContent = `${dist.name} · ${a.home}`;
    hints.doing.textContent = a.activity.charAt(0).toUpperCase() + a.activity.slice(1);
    hints.quote.textContent = `“${a.quote}”`;
    hints.count.textContent = `${String(a.id + 1).padStart(2, '0')} / ${world.residents.length}`;
    drawPortrait(hints.portrait, a, world.animTime);
  }

  function buildRolebar(w) {
    const counts = w.getRoleCounts();
    const bar = $('rolebar');
    const items = [{ id: 'all', label: 'Everyone', color: '#3c6d4f', n: w.residents.length }]
      .concat(ROLE_ORDER.map(role => ({ id: role, label: ROLES[role].plural, color: ROLES[role].color, n: counts[role] })));
    bar.replaceChildren(...items.map(item => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'rolebtn'; btn.dataset.role = item.id;
      btn.style.setProperty('--c', item.color);
      btn.setAttribute('aria-pressed', item.id === 'all' ? 'true' : 'false');
      if (item.id === 'all') btn.classList.add('active');
      btn.innerHTML = `<i></i><span>${item.label}</span><b>${item.n}</b>`;
      btn.onclick = () => {
        world.setFilter(item.id);
        bar.querySelectorAll('.rolebtn').forEach(b => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });
        world.userInteract();
        dismissHint();
      };
      return btn;
    }));
  }

  $('cardClose').onclick = () => world.select(null);
  $('aboutClose').onclick = () => {
    hints.about.hidden = true;
    document.body.classList.remove('about-open');
  };
  $('aboutBtn').onclick = () => {
    hints.about.hidden = !hints.about.hidden;
    document.body.classList.toggle('about-open', !hints.about.hidden);
    if (!hints.about.hidden && window.innerWidth <= 760) world.select(null);
  };
  $('homeBtn').onclick = () => {
    hints.about.hidden = true;
    document.body.classList.remove('about-open');
    world.select(null);
    world.resetView(true);
  };
  $('findCard').onclick = () => {
    const a = world.getSelected();
    if (a) world.focusResident(a.id);
  };
  $('zoomIn').onclick = () => { world.zoomAt(world.size.w / 2, world.size.h / 2, 1.24); world.userInteract(); };
  $('zoomOut').onclick = () => { world.zoomAt(world.size.w / 2, world.size.h / 2, 0.8); world.userInteract(); };

  const pausedBtn = $('pausedBtn');
  const setPaused = (paused) => {
    world.setPaused(paused);
    pausedBtn.setAttribute('aria-pressed', String(paused));
    $('pausedLabel').textContent = paused ? 'Paused' : 'Live';
    pausedBtn.querySelector('.ic-pause').hidden = paused;
    pausedBtn.querySelector('.ic-play').hidden = !paused;
  };
  pausedBtn.onclick = () => setPaused(!world.paused);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);

  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) $('hintZoom').textContent = 'Pinch to zoom';
  function dismissHint() { hints.hint.classList.add('fade'); }
  window.addEventListener('pointerdown', () => { setTimeout(dismissHint, 250); }, { once: true });

  world.callbacks.onFrame = (dt) => {
    if (!hints.card.hidden && lastResident) {
      portraitTimer += dt;
      if (portraitTimer > 0.16) {
        portraitTimer = 0;
        drawPortrait(hints.portrait, lastResident, world.animTime);
        const dist = DISTRICT_MAP[lastResident.district] || DISTRICT_MAP[lastResident.targetDistrict];
        hints.where.textContent = `${dist.name} · ${lastResident.home}`;
        hints.doing.textContent = lastResident.activity.charAt(0).toUpperCase() + lastResident.activity.slice(1);
      }
      if (world.selectedId == null) { hints.card.hidden = true; document.body.classList.remove('card-open'); }
    }
    const clock = world.getClock();
    if (hints.clock.textContent !== clock.text) hints.clock.textContent = clock.text;
    if (hints.phase.textContent !== clock.phase) hints.phase.textContent = clock.phase;
    hints.fill.style.left = `${clock.progress * 100}%`;
    document.body.classList.toggle('is-night', world.night > 0.55);

    const now = performance.now();
    if (now - tickerAt > 4600) {
      tickerAt = now;
      const text = world.getHeadline();
      if (text !== tickerKey) {
        tickerKey = text;
        hints.tickerText.textContent = text;
        hints.ticker.classList.remove('swap');
        void hints.ticker.offsetWidth;
        hints.ticker.classList.add('swap');
      }
    }
  };
}

start();
