/* The dashboard on the phone. Used by the phone page (index.html) and by the mockup design/mockups/phone-dash.html,
 * so what you design is what you get. No libraries, nothing loaded from elsewhere but the two font files beside it.
 *
 *   const dash = Dash.mount(element, { page: 'drive' });   // 'drive' | 'race' | 'tyres'
 *   dash.show({ revs: .92, kmh: 143, gear: 4 });           // any part of the numbers; the rest stays as it was
 *   dash.state('live' | 'wait' | 'lost', 'words');         // wait and lost cover the numbers
 *
 * Numbers (all optional, null = the car or session has none):
 *   revs 0..1 of the limit · kmh · gear (-1 R, 0 N) · gears (1 = nothing to shift: the speed takes the big place)
 *   lap (number, 0 = out lap) · laps (race length) · time, last, best (s) · valid · delta (s to the best lap, minus = faster)
 *   place, cars · ahead, behind (s) · recent [s, newest first] · tc, abs (cutting in now)
 *   heat [FL FR RL RR] of [left, middle, right third of the tread seen from above, core] (deg C) · bar, tread [FL FR RL RR] (0..1 left)
 *   · window [cold, hot] deg C · fuel (kg) · fuelLaps · water (deg C)
 *   eyes: 'ok' | 'lost' (only while the eyes are tracked)
 *
 * Size: read from about 70 cm away, on a screen about 7 cm high. The layout is 390 units high (portrait: 390 wide), so
 * 1 mm is about 5.6 units; nothing you need while driving is under 24.
 */
window.Dash = (() => {
  'use strict';
  const PAGES = ['drive', 'race', 'tyres'];
  const LIGHTS = 14, FIRST = 0.80, FULL = 0.965, SHIFT = 0.985;   // shares of the rev limit; SHIFT as the wheel's own lights
  const here = document.currentScript ? document.currentScript.src : location.href;
  const font = (f) => new URL('fonts/' + f, here).href;

  const CSS = `
@font-face { font-family: 'Dash'; font-weight: 600; src: url('${font('BarlowCondensed-SemiBold.ttf')}'); font-display: swap; }
@font-face { font-family: 'Dash'; font-weight: 800; src: url('${font('BarlowCondensed-ExtraBold.ttf')}'); font-display: swap; }
.dash { --u: 1px; --ink: #f4f6f8; --dim: #98a2ae; --off: #191d23; --orange: #ff5a1f; --amber: #ffb020; --good: #2fe58b; --bad: #ff3b4e; --best: #b46bff; --cold: #39a0ff;
  position: absolute; inset: 0; overflow: hidden; background: #000; color: var(--ink); font-family: 'Dash', 'Arial Narrow', sans-serif; font-weight: 800;
  font-variant-numeric: tabular-nums; line-height: 1; user-select: none; -webkit-user-select: none; touch-action: pan-x; -webkit-tap-highlight-color: transparent; }
.dash * { box-sizing: border-box; }
.dash [hidden] { display: none !important; }
.dash .in { position: absolute; inset: calc(12 * var(--u)) max(calc(16 * var(--u)), env(safe-area-inset-right)) max(calc(10 * var(--u)), env(safe-area-inset-bottom)) max(calc(16 * var(--u)), env(safe-area-inset-left));
  display: grid; grid-template-rows: calc(44 * var(--u)) 1fr calc(18 * var(--u)); gap: calc(8 * var(--u)); }
.dash small { font-weight: 600; font-size: calc(26 * var(--u)); color: var(--dim); letter-spacing: .02em; }
.dash .cap { font-weight: 600; font-size: calc(24 * var(--u)); color: var(--dim); }

/* rev lights: slanted like the logo's mark */
.dash .lights { display: grid; grid-template-columns: repeat(${LIGHTS}, 1fr); gap: calc(6 * var(--u)); padding: 0 calc(5 * var(--u)); }
.dash .lights i { background: var(--off); transform: skewX(-14deg); border-radius: calc(4 * var(--u)); }
.dash .lights i.on { background: var(--c); box-shadow: 0 0 calc(18 * var(--u)) var(--c); }
.dash.shift .lights i { background: #fff; box-shadow: 0 0 calc(22 * var(--u)) var(--cold); animation: dash-blink .09s steps(1) infinite alternate; }
@keyframes dash-blink { to { background: var(--cold); } }

.dash .page { display: none; min-height: 0; min-width: 0; }
.dash[data-page=drive] .drive, .dash[data-page=race] .race, .dash[data-page=tyres] .tyres { display: grid; }

/* drive */
.dash .drive { grid-template: 1fr / 1fr calc(214 * var(--u)) 1fr; column-gap: calc(18 * var(--u)); }
.dash .col { display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
.dash .col.r { text-align: right; align-items: flex-end; }
.dash .big { position: relative; display: grid; place-items: center; border-radius: calc(18 * var(--u)); background: #0d1014; font-size: calc(262 * var(--u)); letter-spacing: -.02em; overflow: hidden; }
.dash .big b { font-weight: 800; transform: translateY(-2%); }
.dash.shift .big { background: var(--cold); color: #00101f; }
.dash .aids { position: absolute; left: 0; right: 0; bottom: calc(8 * var(--u)); display: flex; justify-content: center; gap: calc(8 * var(--u)); }
.dash .aids span { font-size: calc(26 * var(--u)); padding: calc(2 * var(--u)) calc(12 * var(--u)); border-radius: calc(6 * var(--u)); background: var(--amber); color: #1a1000; visibility: hidden; }
.dash .aids span.on { visibility: visible; }
.dash .speed { font-size: calc(106 * var(--u)); letter-spacing: -.02em; white-space: nowrap; }
.dash .pair { display: flex; gap: calc(26 * var(--u)); align-items: baseline; white-space: nowrap; }
.dash .pair span { font-size: calc(54 * var(--u)); }
.dash .delta { font-size: calc(106 * var(--u)); letter-spacing: -.02em; white-space: nowrap; color: var(--dim); }
.dash .good { color: var(--good); } .dash .bad { color: var(--bad); }
.dash .time { font-size: calc(54 * var(--u)); white-space: nowrap; }
.dash .time.void { color: var(--bad); }
.dash .rows { display: grid; grid-template-columns: auto auto; gap: calc(4 * var(--u)) calc(12 * var(--u)); align-items: baseline; font-size: calc(38 * var(--u)); }
.dash .rows .best { color: var(--best); }
.dash .solo .place { display: none; }
/* a car without gears: the speed is the big number */
.dash.direct .drive { grid-template-columns: 1fr calc(300 * var(--u)) 1fr; }
.dash.direct .big { font-size: calc(196 * var(--u)); }
.dash.direct .speed.kmh, .dash:not(.direct) .speed.hot, .dash:not(.direct) .unit { display: none; }
.dash .speed.hot { font-size: calc(72 * var(--u)); } .dash .speed.low { color: var(--bad); }
.dash .unit { position: absolute; left: 0; right: 0; bottom: calc(12 * var(--u)); text-align: center; font-size: calc(30 * var(--u)); line-height: 1; letter-spacing: 0; }

/* the difference to the best lap as a bar from the middle: readable without looking at it */
.dash .foot { display: grid; grid-template-columns: 1fr auto; gap: calc(16 * var(--u)); align-items: center; }
.dash .gain { position: relative; height: 100%; border-radius: calc(9 * var(--u)); background: var(--off); overflow: hidden; }
.dash .gain i { position: absolute; top: 0; bottom: 0; left: 50%; width: 50%; transform: scaleX(0); transform-origin: left; background: var(--bad); }
.dash .gain i.fast { background: var(--good); }
.dash .gain::after { content: ''; position: absolute; left: calc(50% - 1.5 * var(--u)); width: calc(3 * var(--u)); top: 0; bottom: 0; background: #000; }
.dash .dots { display: flex; gap: calc(8 * var(--u)); align-items: center; }
.dash .late { font-size: calc(17 * var(--u)); line-height: 1; letter-spacing: .02em; color: var(--dim); font-variant-numeric: tabular-nums; }
.dash .dots i { width: calc(10 * var(--u)); height: calc(10 * var(--u)); border-radius: 50%; background: #3a424d; }
.dash .dots i.on { background: var(--ink); }
.dash .eye { width: calc(30 * var(--u)); height: calc(18 * var(--u)); color: var(--good); }
.dash .eye.lost { color: var(--bad); animation: dash-pulse 1s infinite alternate; }
@keyframes dash-pulse { to { opacity: .3; } }

/* race */
.dash .race { grid-template: 1fr / auto 1fr auto; column-gap: calc(34 * var(--u)); align-items: stretch; }
.dash .where { display: flex; flex-direction: column; justify-content: space-between; }
.dash .where .p { font-size: calc(230 * var(--u)); letter-spacing: -.03em; margin-top: calc(-8 * var(--u)); }
.dash .where .p small { font-size: calc(60 * var(--u)); letter-spacing: 0; }
.dash .where .l { font-size: calc(44 * var(--u)); }
.dash .gaps { display: grid; grid-template-rows: 1fr 1fr; gap: calc(10 * var(--u)); }
.dash .gaps > div { background: #0d1014; border-radius: calc(14 * var(--u)); padding: 0 calc(18 * var(--u)); display: flex; justify-content: space-between; align-items: center; white-space: nowrap; }
.dash .gaps b { font-size: calc(92 * var(--u)); letter-spacing: -.02em; }
.dash .gaps .near b { color: var(--amber); }
.dash .laps { display: flex; flex-direction: column; justify-content: space-between; text-align: right; }
.dash .laps div { font-size: calc(38 * var(--u)); display: flex; gap: calc(14 * var(--u)); justify-content: space-between; align-items: baseline; }
.dash .laps .best { color: var(--best); }

/* tyres */
.dash .tyres { grid-template: 1fr / 1fr calc(180 * var(--u)); column-gap: calc(26 * var(--u)); }
.dash .four { display: grid; grid-template: 1fr 1fr / 1fr 1fr; gap: calc(12 * var(--u)) calc(34 * var(--u)); }
.dash .tyre { display: grid; grid-template-rows: 1fr calc(42 * var(--u)) auto; gap: calc(4 * var(--u)); min-width: 0; text-align: center; color: #05070a; }
.dash .tyre .skin { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(4 * var(--u)); }
.dash .tyre b { display: grid; place-items: center; background: var(--c, var(--off)); font-size: calc(46 * var(--u)); letter-spacing: -.01em; }
.dash .tyre .skin b:first-child { border-top-left-radius: calc(16 * var(--u)); } .dash .tyre .skin b:last-child { border-top-right-radius: calc(16 * var(--u)); }
.dash .tyre .core { font-size: calc(36 * var(--u)); border-radius: 0 0 calc(16 * var(--u)) calc(16 * var(--u)); display: flex; justify-content: center; align-items: center; gap: calc(8 * var(--u)); }
.dash .tyre .core small { color: inherit; font-size: calc(24 * var(--u)); }
.dash .tyre .cap { font-size: calc(25 * var(--u)); white-space: nowrap; }
.dash .tanks { display: flex; flex-direction: column; justify-content: space-between; }
.dash .tanks div { white-space: nowrap; } .dash .tanks b { font-size: calc(66 * var(--u)); }
.dash .tanks .cap { display: block; }
.dash .low b { color: var(--bad); }

/* nothing to show */
.dash .veil { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: calc(14 * var(--u)); text-align: center; background: #000; padding: calc(30 * var(--u)); }
.dash .veil b { font-size: calc(56 * var(--u)); } .dash .veil span { font-weight: 600; font-size: calc(30 * var(--u)); color: var(--dim); }
.dash[data-state=live] .veil { display: none; }
.dash[data-state=lost] .veil { background: rgba(0, 0, 0, .8); } .dash[data-state=lost] .veil b { color: var(--bad); }

/* standing phone */
.dash.tall .in { grid-template-rows: calc(40 * var(--u)) 1fr calc(18 * var(--u)); }
.dash.tall .lights { gap: calc(3 * var(--u)); }
.dash.tall .drive, .dash.tall.direct .drive { grid-template: auto 1fr auto / 1fr; row-gap: calc(18 * var(--u)); }
.dash.tall .big { order: 0; min-height: calc(230 * var(--u)); } .dash.tall .col { order: 1; } .dash.tall .col.r { order: 2; }
.dash.tall .drive { align-content: space-between; }
.dash.tall .col { flex-flow: row wrap; align-items: baseline; align-content: center; column-gap: calc(20 * var(--u)); }
.dash.tall .col.r { flex-flow: column; align-items: stretch; gap: calc(10 * var(--u)); text-align: left; }
.dash.tall .rows { justify-content: space-between; }
.dash.tall .race { grid-template: auto 1fr auto / 1fr; row-gap: calc(16 * var(--u)); } .dash.tall .where { flex-direction: row; align-items: flex-end; }
.dash.tall .laps { gap: calc(8 * var(--u)); }
.dash.tall .tyres { grid-template: 1fr auto / 1fr; row-gap: calc(24 * var(--u)); } .dash.tall .four { column-gap: calc(14 * var(--u)); }
.dash.tall .tyre { grid-template-rows: 1fr calc(52 * var(--u)) auto; }
.dash.tall .tanks { flex-direction: row; } .dash.tall .tanks b { font-size: calc(48 * var(--u)); }
@media (prefers-reduced-motion: reduce) { .dash.shift .lights i, .dash .eye.lost { animation: none; } }
`;

  const TYRE = `<div class="tyre"><div class="skin"><b></b><b></b><b></b></div><b class="core"><small>core</small><span></span></b><span class="cap"></span></div>`;
  const HTML = `<div class="in">
  <div class="lights">${'<i></i>'.repeat(LIGHTS)}</div>
  <div class="page drive">
    <div class="col"><div class="speed kmh"><span data-t="kmh"></span> <small>km/h</small></div><div class="speed hot"><span data-t="water2"></span><small></small></div>
      <div class="pair"><span class="place"><span data-t="place"></span><small data-t="cars"></small></span><span><small>Lap </small><span data-t="lap"></span><small data-t="laps"></small></span></div></div>
    <div class="big"><b data-t="big"></b><small class="unit">km/h</small><div class="aids"><span data-on="tc">TC</span><span data-on="abs">ABS</span></div></div>
    <div class="col r"><div class="delta" data-t="delta"></div><div class="time" data-t="time"></div>
      <div class="rows"><span class="cap">Last</span><span data-t="last"></span><span class="cap">Best</span><span class="best" data-t="best"></span></div></div>
  </div>
  <div class="page race">
    <div class="where"><div class="p"><span data-t="placeNo"></span><small data-t="cars2"></small></div><div class="l"><small>Lap </small><span data-t="lap2"></span><small data-t="laps2"></small></div></div>
    <div class="gaps"><div data-near="ahead"><span class="cap">Ahead</span><b data-t="ahead"></b></div><div data-near="behind"><span class="cap">Behind</span><b data-t="behind"></b></div></div>
    <div class="laps"></div>
  </div>
  <div class="page tyres">
    <div class="four">${TYRE.repeat(4)}</div>
    <div class="tanks"><div class="fuel"><span class="cap">Fuel for</span><b data-t="fuelLaps"></b><small> laps</small></div>
      <div class="tank"><span class="cap">In the tank</span><b data-t="fuel"></b><small> kg</small></div>
      <div class="water"><span class="cap">Water</span><b data-t="water"></b><small> °C</small></div></div>
  </div>
  <div class="foot"><div class="gain"><i></i></div><div class="dots">
    <span class="late" data-t="link"></span><svg class="eye" viewBox="0 0 30 18" hidden><path d="M1.500 9C6 3 10 1.500 15 1.500S24 3 28.500 9C24 15 20 16.500 15 16.500S6 15 1.500 9Z" fill="none" stroke="currentColor" stroke-width="2.500"/><circle cx="15" cy="9" r="4.500" fill="currentColor"/></svg>
    ${PAGES.map(() => '<i></i>').join('')}</div></div>
</div><div class="veil"><b></b><span></span></div>`;

  const pad = (n, w) => String(n).padStart(w, '0');
  /** 83.456 -> 1:23.456 */
  const time = (s, digits = 3) => {
    if (s == null || !isFinite(s)) return '–:––.' + '–'.repeat(digits);
    const k = 10 ** digits, n = Math.floor(s * k + 1e-6);
    return `${Math.floor(n / k / 60)}:${pad(Math.floor(n / k) % 60, 2)}.${pad(n % k, digits)}`;
  };
  const signed = (d) => (d == null ? '–.––' : (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2));
  const gear = (g) => (g == null ? '' : g < 0 ? 'R' : g === 0 ? 'N' : String(g));
  const gap = (s) => (s == null ? '–' : s >= 100 ? '99+' : s.toFixed(s < 10 ? 2 : 1));
  /** Cold blue, right green, hot red; the window is the car's own. */
  const heat = (c, [cold, hot]) => {
    const k = (c - cold) / (hot - cold);
    const hue = k < 0 ? 145 + Math.min(1, -k * 1.2) * 65 : k > 1 ? 145 - Math.min(1, (k - 1) * 2.500) * 145 : 145;
    return `hsl(${hue.toFixed(0)} 80% 52%)`;
  };

  let styled = false;
  function mount(host, opts = {}) {
    if (!styled) { styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.append(s); }
    const el = document.createElement('div');
    el.className = 'dash';
    el.innerHTML = HTML;
    host.append(el);
    const q = (s) => el.querySelector(s), all = (s) => [...el.querySelectorAll(s)];
    const out = Object.fromEntries(all('[data-t]').map((e) => [e.dataset.t, e]));
    const lights = all('.lights i'), dots = all('.dots i'), tyres = all('.tyre'), bar = q('.gain i');
    lights.forEach((l, i) => l.style.setProperty('--c', i < LIGHTS * .5 ? 'var(--good)' : i < LIGHTS * .8 ? 'var(--amber)' : 'var(--bad)'));
    const now = { window: [70, 100] };
    // Touch the page only where something changed: phones get warm.
    const was = new Map();
    const put = (key, v, set) => { if (was.get(key) !== v) { was.set(key, v); set(v); } };
    const text = (id, v) => put(id, v, (x) => { out[id].textContent = x; });
    const cls = (e, name, on, key = name) => put('c:' + key, !!on, (x) => e.classList.toggle(name, x));

    function draw() {
      const n = now, direct = n.gears === 1;
      const shift = !direct && n.revs >= SHIFT;
      const lit = n.revs == null ? 0 : direct ? Math.round(Math.min(1, n.revs) * LIGHTS)
        : Math.max(0, Math.min(LIGHTS, Math.ceil((n.revs - FIRST) / (FULL - FIRST) * LIGHTS)));
      put('lit', lit, (k) => lights.forEach((l, i) => l.classList.toggle('on', i < k)));
      cls(el, 'shift', shift); cls(el, 'direct', direct);
      const kmh = n.kmh == null ? '–' : String(Math.round(n.kmh));
      text('kmh', kmh); text('big', direct ? kmh : gear(n.gear));
      all('[data-on]').forEach((e) => cls(e, 'on', n[e.dataset.on], 'on' + e.dataset.on));
      cls(el, 'solo', n.place == null || n.cars < 2);
      put('hideplace', n.place == null || n.cars < 2, (x) => { q('.place').hidden = x; });
      text('place', n.place == null ? '' : 'P' + n.place); text('cars', n.cars ? '/' + n.cars : '');
      text('placeNo', n.place == null ? '–' : n.place); text('cars2', n.cars ? '/' + n.cars : '');
      const lap = n.lap == null ? '–' : n.lap === 0 ? 'Out' : String(n.lap), laps = n.laps && n.lap ? '/' + n.laps : '';
      text('lap', lap); text('laps', laps); text('lap2', lap); text('laps2', laps);
      text('time', time(n.time, 1)); cls(out.time, 'void', n.valid === false, 'void');
      text('last', time(n.last)); text('best', time(n.best));
      text('delta', signed(n.delta));
      cls(out.delta, 'good', n.delta != null && n.delta < 0, 'dg'); cls(out.delta, 'bad', n.delta != null && n.delta >= 0, 'db');
      // Full at one second; the root keeps a tenth visible.
      const g = n.delta == null ? 0 : Math.sqrt(Math.min(1, Math.abs(n.delta))) * (n.delta < 0 ? 1 : -1);
      put('gain', g.toFixed(3), (x) => { bar.style.transform = `scaleX(${x})`; }); cls(bar, 'fast', g > 0);
      for (const k of ['ahead', 'behind']) { text(k, gap(n[k])); cls(q(`[data-near=${k}]`), 'near', n[k] != null && n[k] < 1, 'near' + k); }
      put('recent', JSON.stringify([n.recent, n.best, n.lap]), () => {
        const best = n.best;
        q('.laps').innerHTML = [0, 1, 2, 3, 4].map((i) => {
          const s = (n.recent || [])[i];
          return `<div class="${s != null && best != null && Math.abs(s - best) < 5e-4 ? 'best' : ''}"><small>${s == null ? '' : 'L' + (n.lap - 1 - i)}</small>${s == null ? '&nbsp;' : time(s)}</div>`;
        }).join('');
      });
      tyres.forEach((t, i) => {
        const four = [...t.querySelectorAll('.skin b'), t.querySelector('.core')];
        four.forEach((e, k) => {
          const c = n.heat && n.heat[i] ? Math.round(n.heat[i][k]) : null;
          put(`th${i}${k}`, c, (x) => { (k === 3 ? e.lastChild : e).textContent = x == null ? '–' : x + (k === 3 ? '°' : ''); e.style.setProperty('--c', x == null ? '' : heat(x, n.window)); });
        });
        put('tb' + i, [n.bar && n.bar[i].toFixed(2) + ' bar', n.tread && Math.round(n.tread[i] * 100) + '%'].filter(Boolean).join(' · '), (x) => { t.querySelector('.cap').textContent = x; });
      });
      text('fuelLaps', n.fuelLaps == null ? '–' : n.fuelLaps.toFixed(1)); cls(q('.fuel'), 'low', n.fuelLaps != null && n.fuelLaps < 2, 'lowf');
      text('fuel', n.fuel == null ? '–' : n.fuel.toFixed(1));
      put('hidewater', !n.water, (x) => { q('.water').hidden = x; });
      text('water2', n.water ? Math.round(n.water) + '°' : ''); put('wlabel', !!n.water, (x) => { q('.hot small').textContent = x ? ' water' : ''; });
      cls(q('.speed.hot'), 'low', n.water > 105, 'lowh');
      put('hidefuel', n.fuel == null, (x) => { q('.fuel').hidden = q('.tank').hidden = x; });
      text('water', n.water ? String(Math.round(n.water)) : ''); cls(q('.water'), 'low', n.water > 105, 'loww');
      text('link', n.link || '');                                  // phone to PC
      put('eyes', n.eyes || '', (x) => { const e = q('.eye'); e.toggleAttribute('hidden', !x); e.classList.toggle('lost', x === 'lost'); });
    }

    let page = 0;
    function turn(to) {
      page = (to + PAGES.length) % PAGES.length;
      el.dataset.page = PAGES[page];
      dots.forEach((d, i) => d.classList.toggle('on', i === page));
      if (opts.onPage) opts.onPage(PAGES[page]);
    }
    let from = null;
    el.addEventListener('pointerdown', (e) => { from = e.clientX; });
    el.addEventListener('pointerup', (e) => {
      if (from == null) return;
      const d = e.clientX - from; from = null;
      const r = el.getBoundingClientRect();
      if (Math.abs(d) > 30) turn(page + (d < 0 ? 1 : -1));                         // swipe
      else turn(page + (e.clientX > r.left + r.width * .3 ? 1 : -1));              // tap: next, left edge: back
    });
    el.addEventListener('pointercancel', () => { from = null; });

    const fit = () => {
      const w = el.clientWidth, h = el.clientHeight, tall = h > w;
      el.classList.toggle('tall', tall);
      el.style.setProperty('--u', (tall ? Math.min(w / 390, h / 760) : Math.min(h / 390, w / 780)) + 'px');
    };
    new ResizeObserver(fit).observe(el);
    fit();

    const dash = {
      el,
      show(part) { Object.assign(now, part); draw(); },
      state(s, title = '', words = '') { el.dataset.state = s; q('.veil b').textContent = title; q('.veil span').textContent = words; },
      page(name) { turn(Math.max(0, PAGES.indexOf(name))); },
    };
    dash.page(opts.page || 'drive');
    dash.state('live');
    draw();
    return dash;
  }
  return { mount, PAGES, time };
})();
