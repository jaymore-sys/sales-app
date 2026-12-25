'use strict';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const BRANDS = ['Valencia', 'Bounce', 'Crunzzo'];
const CLAIM_TYPES = ['Travel', 'Fuel', 'Food', 'Stay', 'Phone', 'Other'];
const ROLE_NAMES = { admin: 'Admin', sales: 'Sales person', inventory: 'Inventory manager' };
const STATUS = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', paid: 'Paid' };
const PAY = { paid: 'Paid', 'part paid': 'Part paid', unpaid: 'Unpaid', overdue: 'Overdue' };

// html`` escapes every value unless it is itself html``.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length
  ? [values[i]].flat().map(v => v instanceof Safe ? v.s : v === false || v == null ? '' : esc(v)).join('') : ''), ''));
const raw = s => new Safe(s);

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const money = paise => inr.format(paise / 100);
// Axis labels in Indian units: thousand, lakh, crore.
const shortMoney = paise => {
  const r = paise / 100, [size, unit] = [[1e7, 'Cr'], [1e5, 'L'], [1e3, 'K']].find(([s]) => r >= s) || [1, ''];
  return '₹' + +(r / size).toFixed(1) + unit;
};
const toPaise = rupees => /^\d+(\.\d{1,2})?$/.test(String(rupees).trim()) ? Math.round(Number(rupees) * 100) : 0;
const day = ts => new Date(ts * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const shortDay = date => date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const when = ts => new Date(ts * 1000).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const isoDay = s => day(new Date(s + 'T00:00:00') / 1000);
const today = () => new Date().toLocaleDateString('en-CA');
const sleep = ms => new Promise(r => setTimeout(r, calm.matches ? 0 : ms));
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const total = (list, key) => list.reduce((t, x) => t + x[key], 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lineTotal = l => { const a = l.qty * l.rate; return a + Math.round(a * l.gst_bp / 10000); };
// Products are made to order. A stock figure below zero is what production still owes.
const owed = i => Math.max(0, -i.stock);
const isLow = i => i.active && i.low_level > 0 && i.stock <= i.low_level;
const stockText = i => i.stock < 0 ? `${owed(i)} ${i.unit} to produce` : i.stock > 0 ? `${i.stock} ${i.unit} in stock` : 'Made to order';

const ICONS = {
  home: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z',
  requests: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  sell: 'M12 5v14M5 12h14',
  stock: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10',
  claims: 'M3 7a2 2 0 0 1 2-2h12v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14.5h.01',
  team: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 4a3.5 3.5 0 0 1 0 7M19 15c2 1 3 3 3 6',
  company: 'M4 21V4h10v17M14 9h6v12M8 8h2M8 12h2M8 16h2M3 21h18',
  rupee: 'M7 5h10M7 9h10M7 5c7 0 7 9 0 9l7 6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  alert: 'M12 4 2.5 20h19zM12 10v4M12 17h.01',
  check: 'M5 12.5 10 17l9-10',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5',
  upload: 'M12 16V5M7 10l5-5 5 5M5 19h14',
  out: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
};
const icon = name => raw(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`);

const TABS = {
  admin: [['home', 'Dashboard'], ['requests', 'Sales'], ['claims', 'Claims'], ['stock', 'Products'], ['team', 'Team'], ['company', 'Company']],
  sales: [['home', 'Dashboard'], ['requests', 'My sales'], ['sell', 'New sale'], ['claims', 'Expenses']],
  inventory: [['home', 'Dashboard'], ['requests', 'Requests'], ['stock', 'Products']],
};

const emptyDraft = () => ({ customer_name: '', phone: '', address: '', gstin: '', due_date: '', lines: [] });
let S;
function reset() {
  S = { user: null, tab: '', requests: [], claims: [], items: [], users: [], log: [], settings: {},
    filter: 'pending', claimFilter: 'all', brand: 'All', q: '', stockView: 'items', pickBrand: 'All', period: 30,
    draft: emptyDraft(), status: null, shown: new Set(), open: null, sig: '' };
}
reset();

async function api(action, body) {
  const res = await fetch('api.php?a=' + action, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {}).catch(() => { throw new Error('No connection. Check your internet and try again.'); });
  const data = await res.json().catch(() => ({ error: 'The server did not answer properly. Try again.' }));
  if (res.status === 401 && S.user) showLogin(data.error);
  if (!res.ok || data.error) throw new Error(data.error || 'Request failed.');
  return data;
}

function transition(change) {
  if (!document.startViewTransition || calm.matches) return change();
  document.startViewTransition(change);
}

function toast(message, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = message;
  $('#toasts').append(el);
  while ($('#toasts').children.length > 2) $('#toasts').firstChild.remove();
  setTimeout(() => el.classList.add('leaving'), 3600);
  setTimeout(() => el.remove(), 4000);
}

function burst(from) {
  if (calm.matches || !from) return;
  const r = from.getBoundingClientRect();
  const colors = ['#e8660f', '#f4b23e', '#1f8a4c', '#1b8fc7', '#b81d4f'];
  for (let i = 0; i < 34; i++) {
    const bit = document.createElement('i');
    bit.className = 'confetti';
    bit.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${colors[i % 5]}`;
    document.body.append(bit);
    const angle = Math.random() * Math.PI * 2, far = 60 + Math.random() * 150;
    bit.animate([
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * far}px,${Math.sin(angle) * far - 50}px) rotate(${Math.random() * 500}deg)`, opacity: 1, offset: .6 },
      { transform: `translate(${Math.cos(angle) * far * 1.1}px,${Math.sin(angle) * far + 80}px) rotate(${Math.random() * 900}deg)`, opacity: 0 },
    ], { duration: 800 + Math.random() * 400, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => bit.remove();
  }
}

// Numbers roll from what was on screen to the new value.
const counted = {};
function countUp(root) {
  for (const el of $$('[data-count]', root)) {
    const to = Number(el.dataset.count), key = el.dataset.key, from = counted[key] ?? 0;
    const show = v => el.textContent = el.dataset.money !== undefined ? money(v) : v.toLocaleString('en-IN');
    counted[key] = to;
    if (calm.matches || from === to) { show(to); continue; }
    show(from);
    const start = performance.now();
    const step = now => {
      const p = Math.min(1, (now - start) / 800);
      show(Math.round(from + (to - from) * (1 - (1 - p) ** 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// ---------- building blocks ----------
const kpi = ({ key, label, value, isMoney, glyph, tone = '', note = '' }) => html`
  <article class="kpi ${tone}"><i>${icon(glyph)}</i><span>${label}</span>
    <b data-key="${key}" data-count="${value}" ${isMoney ? raw('data-money') : ''}></b><small>${note}</small></article>`;
const card = (title, body, extra = '', cls = '') => html`<section class="card ${cls}"><header><h2>${title}</h2>${extra}</header>${body}</section>`;
const badge = (status, label) => html`<span class="badge ${status.replace(' ', '-')}">${label}</span>`;
const chips = (act, options, on) => html`<div class="chips">${options.map(([v, t]) =>
  html`<button type="button" data-act="${act}" data-v="${v}" class="${String(v) === String(on) ? 'on' : ''}" aria-pressed="${String(String(v) === String(on))}">${t}</button>`)}</div>`;
const empty = text => html`<p class="empty">${text}</p>`;
const person = (name, sub) => html`<div class="person"><i class="avatar">${initials(name)}</i><div><b>${name}</b><small>${sub}</small></div></div>`;
// One table; on phones each row turns into a card (see app.css).
const table = (heads, rows, none) => rows.length ? html`<div class="table-wrap"><table class="data"><thead><tr>${heads.map(h => html`<th>${h}</th>`)}</tr></thead>
  <tbody>${rows}</tbody></table></div>` : empty(none);
const cell = (label, body, cls = '') => html`<td data-label="${label}" class="${cls}">${body}</td>`;
const fresh = key => { const isNew = !S.shown.has(key); S.shown.add(key); return isNew ? 'fresh' : ''; };

// ---------- sheets and drawer ----------
const sheet = () => $('#sheet');
function openSheet({ title, body, action, tone = '', onSubmit }) {
  const d = sheet();
  d.innerHTML = html`<form>
    <h2>${title}</h2>${body || ''}
    <p class="error" hidden></p>
    <div class="row end"><button type="button" class="btn ghost" data-act="close">Close</button>
    <button class="btn ${tone}">${action}</button></div></form>`;
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const button = e.submitter || $('button:not([type])', d);
    button.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(e.target)));
    } catch (err) {
      const p = $('.error', d);
      p.textContent = err.message; p.hidden = false; button.disabled = false;
    }
  };
  d.showModal();
}
const closeSheet = () => sheet().close();
const field = (label, name, value = '', attrs = '') => html`<label>${label}<input name="${name}" value="${value}" ${raw(attrs)}></label>`;
const select = (label, name, options, value) => html`<label>${label}<select name="${name}">
  ${options.map(([v, t]) => html`<option value="${v}" ${v === value ? raw('selected') : ''}>${t}</option>`)}</select></label>`;

function paintDrawer() {
  const d = $('#drawer');
  if (!S.open) return;
  const record = (S.open.kind === 'sale' ? S.requests : S.claims).find(x => x.id === S.open.id);
  if (!record) return closeDrawer();
  const scroll = d.scrollTop;
  d.innerHTML = S.open.kind === 'sale' ? saleDetail(record) : claimDetail(record);
  d.scrollTop = scroll;
}
function openDrawer(kind, id) { S.open = { kind, id }; paintDrawer(); $('#drawer').showModal(); }
function closeDrawer() { S.open = null; $('#drawer').close(); }

// ---------- sign in ----------
function showLogin(message = '', setup = false) {
  reset();
  if (sheet().open) closeSheet();
  if ($('#drawer').open) $('#drawer').close();
  $('#invoice')?.remove();
  $('#app').innerHTML = html`
  <main class="signin">
    <section class="art">
      <img class="logo" src="assets/valencia-nutrition.webp" alt="Valencia Nutrition">
      <img class="hero" src="assets/hero.webp" alt="">
      <div class="brands">${[['valencia', 'Valencia'], ['bounce', 'Bounce'], ['crunzzo', 'Crunzzo']].map(([f, n]) => html`<img src="assets/${f}.webp" alt="${n}">`)}</div>
    </section>
    <form class="panel">
      <h1>${setup ? 'Create the admin account' : 'Sign in'}</h1>
      <p class="muted">${setup ? 'This is done once. The setup key is in sales-config.php on your server.' : 'Sales, stock and reimbursements in one place.'}</p>
      ${setup ? [field('Setup key', 'key', '', 'required autocomplete="off"'), field('Your name', 'name', '', 'required')] : ''}
      ${field('Username or email', 'username', '', 'required autocomplete="username" autocapitalize="none"')}
      ${field(setup ? 'Password (8 or more characters)' : 'Password', 'password', '', `required type="password" autocomplete="${setup ? 'new' : 'current'}-password"`)}
      <p class="error" ${message ? '' : raw('hidden')}>${message}</p>
      <button class="btn wide">${setup ? 'Create account' : 'Sign in'}</button>
    </form>
  </main>`;
  $('.signin form').onsubmit = async e => {
    e.preventDefault();
    const button = $('button', e.target), p = $('.error', e.target);
    button.disabled = true; p.hidden = true;
    try {
      const { user } = await api(setup ? 'setup' : 'login', Object.fromEntries(new FormData(e.target)));
      start(user);
    } catch (err) {
      p.textContent = err.message; p.hidden = false; button.disabled = false;
      e.target.classList.remove('shake'); void e.target.offsetWidth; e.target.classList.add('shake');
    }
  };
}

// ---------- shell and navigation ----------
function start(user) {
  reset();
  S.user = user;
  $('#app').innerHTML = html`
  <aside class="side">
    <div class="logo"><img src="assets/valencia-nutrition.webp" alt="Valencia Nutrition"></div>
    <nav style="--n:${TABS[user.role].length}">
      ${TABS[user.role].map(([id, label]) => html`<button data-act="tab" data-tab="${id}">${icon(id)}<span>${label}</span><em hidden></em></button>`)}
    </nav>
    <div class="account">${person(user.name, ROLE_NAMES[user.role])}
      <button data-act="logout" aria-label="Sign out" title="Sign out">${icon('out')}</button></div>
  </aside>
  <div class="page">
    <header class="top"><div><h1 id="title"></h1><p id="sub"></p></div><div id="actions"></div>
      <button class="avatar mobile" data-act="me" aria-label="Your account">${initials(user.name)}</button></header>
    <main id="view"></main>
  </div>`;
  go('home');
  poll();
}

async function go(tab) {
  S.tab = tab; S.shown.clear(); S.q = '';
  $$('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  try {
    await load();
    announce();
    transition(() => {
      const view = $('#view'), screen = SCREENS[S.tab];
      view.innerHTML = screen.shell();
      view.dataset.screen = S.tab;
      $('#title').textContent = screen.title();
      $('#sub').textContent = screen.sub?.() ?? '';
      $('#actions').innerHTML = screen.actions?.() ?? '';
      paint();
    });
    window.scrollTo(0, 0);
  } catch (err) { toast(err.message, 'bad'); }
}

async function load() {
  const tab = S.tab, user = S.user;
  const wanted = [api('requests'), api('items')];
  if (user.role !== 'inventory') wanted.push(api('claims'));
  if (tab === 'team') wanted.push(api('users'));
  if (tab === 'company' || !S.settings.company) wanted.push(api('settings'));
  if ((tab === 'stock' && S.stockView === 'history') || (tab === 'home' && user.role === 'inventory')) wanted.push(api('stock_log'));
  const answers = await Promise.all(wanted);
  if (S.user !== user) return;
  for (const a of answers) Object.assign(S, a);
}

function paint() {
  if ($('#view')?.dataset.screen !== S.tab) return; // the next screen is not on the page yet
  SCREENS[S.tab].paint?.();
  const waiting = {
    requests: S.requests.filter(r => r.status === 'pending').length,
    claims: S.claims.filter(c => c.status === 'pending').length,
  };
  for (const [tab, n] of Object.entries(waiting)) {
    const em = $(`nav button[data-tab="${tab}"] em`);
    if (em) { em.hidden = !n; if (em.textContent !== String(n)) em.textContent = n; }
  }
  countUp($('#view'));
}

// Tell people what changed since the last look.
function announce() {
  const before = S.status;
  const now = new Map([...S.requests.map(r => ['r' + r.id, r.status]), ...S.claims.map(c => ['c' + c.id, c.status])]);
  S.status = now;
  if (!before) return;
  const me = S.user;
  for (const r of S.requests) {
    const was = before.get('r' + r.id);
    if (!was && r.status === 'pending' && r.sales_id !== me.id && me.role !== 'sales') {
      toast(`New sale request from ${r.sales_name}: ${r.customer_name}`, 'new');
    } else if (was === 'pending' && r.status !== 'pending' && r.decided_name !== me.name) {
      toast(`Request #${r.id} ${r.status}${r.reason ? ': ' + r.reason : ''}`, r.status === 'approved' ? 'good' : 'bad');
      if (r.status === 'approved' && r.sales_id === me.id) burst($('nav button[data-tab="requests"]'));
      S.shown.delete('r' + r.id);
    }
  }
  for (const c of S.claims) {
    const was = before.get('c' + c.id);
    if (!was && c.status === 'pending' && me.role === 'admin') toast(`New reimbursement from ${c.who}: ${money(c.amount)}`, 'new');
    else if (was && was !== c.status && me.role === 'sales' && c.status !== 'cancelled') {
      toast(`Reimbursement #${c.id} ${STATUS[c.status].toLowerCase()}${c.reason ? ': ' + c.reason : ''}`, c.status === 'rejected' ? 'bad' : 'good');
      S.shown.delete('c' + c.id);
    }
  }
}

async function refresh() {
  await load();
  announce();
  const sig = JSON.stringify([S.requests, S.claims, S.items, S.users, S.log]);
  if (sig !== S.sig) { S.sig = sig; paint(); paintDrawer(); }
}
const changed = async () => { S.sig = ''; await refresh(); };

let timer;
function poll() {
  clearTimeout(timer);
  if (!S.user) return;
  timer = setTimeout(async () => {
    if (!document.hidden && !$('.deciding')) await refresh().catch(() => {});
    poll();
  }, 5000);
}

// ---------- dashboard ----------
// Approved sales per day for the chosen period, and the total of the period before it.
function series(list) {
  const end = new Date(); end.setHours(24, 0, 0, 0);
  const points = [], index = new Map();
  for (let i = S.period - 1; i >= 0; i--) {
    const d = new Date(end); d.setDate(d.getDate() - i - 1);
    index.set(d.toDateString(), points.length);
    points.push({ label: shortDay(d), value: 0, count: 0, units: 0 });
  }
  const from = new Date(end); from.setDate(from.getDate() - S.period);
  const before = new Date(from); before.setDate(before.getDate() - S.period);
  let previous = 0;
  const inside = [];
  for (const r of list.filter(x => x.status === 'approved')) {
    const at = new Date(r.decided * 1000);
    const i = index.get(at.toDateString());
    if (i !== undefined) {
      points[i].value += r.total; points[i].count++; points[i].units += total(r.lines, 'qty');
      inside.push(r);
    } else if (at >= before && at < from) previous += r.total;
  }
  return { points, inside, sum: total(points, 'value'), previous };
}
const trend = (now, before) => !before ? 'No earlier sales to compare' : `${now >= before ? '▲' : '▼'} ${Math.abs(Math.round((now - before) / before * 100))}% on the ${S.period} days before`;

function drawChart(el, points, { value = 'value', format = money, short = shortMoney, unit = 100000 } = {}) {
  const W = Math.max(260, el.clientWidth), H = 230, L = 52, R = 12, T = 12, B = 26;
  const peak = Math.max(...points.map(p => p[value]), unit);
  const step = 10 ** Math.floor(Math.log10(peak / 4));
  const tick = [1, 2, 2.5, 5, 10].map(m => m * step).find(s => s * 4 >= peak);
  const max = tick * 4;
  const x = i => L + i * (W - L - R) / Math.max(1, points.length - 1), y = v => T + (H - T - B) * (1 - v / max);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[value]).toFixed(1)}`).join('');
  const every = Math.max(1, Math.ceil(points.length / (W < 460 ? 4 : 7)));
  const drawn = el.dataset.drawn === 'yes';
  el.dataset.drawn = 'yes';
  el.innerHTML = html`<svg width="${W}" height="${H}" role="img" aria-label="Line chart by day">
    ${[0, 1, 2, 3, 4].map(n => html`<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(n * tick)}" y2="${y(n * tick)}"/><text x="${L - 8}" y="${y(n * tick) + 4}" text-anchor="end">${short(n * tick)}</text>`)}
    ${points.map((p, i) => (points.length - 1 - i) % every ? '' : html`<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}">${p.label}</text>`)}
    <path class="area ${drawn ? '' : 'draw'}" d="${line}L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z"/>
    <path class="trace ${drawn ? '' : 'draw'}" d="${line}" pathLength="1"/>
    <line class="cross" y1="${T}" y2="${H - B}" hidden/><circle class="spot" r="4.5" hidden/>
  </svg><div class="tip" hidden></div>`;
  const svg = $('svg', el), cross = $('.cross', el), spot = $('.spot', el), tip = $('.tip', el);
  const show = on => [cross, spot, tip].forEach(n => n.toggleAttribute('hidden', !on));
  svg.onpointerleave = () => show(false);
  svg.onpointermove = svg.onpointerdown = e => {
    const box = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(points.length - 1, Math.round((e.clientX - box.left - L) / (W - L - R) * (points.length - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
    spot.setAttribute('cx', x(i)); spot.setAttribute('cy', y(points[i][value]));
    tip.innerHTML = html`<span>${points[i].label}</span><b>${format(points[i][value])}</b>`;
    show(true);
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(i) - tip.offsetWidth / 2)) + 'px';
    tip.style.top = Math.max(0, y(points[i][value]) - tip.offsetHeight - 12) + 'px';
  };
}
const chartCard = (title) => card(title, html`<div class="chart" id="chart"></div><details><summary>Show as table</summary><div id="chart-table"></div></details>`,
  chips('period', [[7, '7 days'], [30, '30 days'], [90, '90 days']], S.period), 'wide');
function paintChart(points, options = {}) {
  const value = options.value || 'value', format = options.format || money;
  drawChart($('#chart'), points, options);
  $('#chart-table').innerHTML = html`<table><tbody>${points.filter(p => p[value]).map(p => html`<tr><td>${p.label}</td><td>${format(p[value])}</td></tr>`)}</tbody></table>`;
}
function brandBars(list) {
  const sums = Object.fromEntries(BRANDS.map(b => [b, 0]));
  for (const r of list) for (const l of r.lines) sums[l.brand] += lineTotal(l);
  const top = Math.max(1, ...Object.values(sums));
  return html`${BRANDS.map(b => html`<div class="bar"><span><i class="dot ${b}"></i>${b}</span><b>${money(sums[b])}</b>
    <div><i class="${b}" style="width:${sums[b] / top * 100}%"></i></div></div>`)}`;
}
const saleLine = r => html`<button class="item-row" data-act="open-sale" data-id="${r.id}">
  <div><b>${r.customer_name}</b><small>#${r.id} · ${when(r.created)}${S.user.role === 'sales' ? '' : ' · ' + r.sales_name}</small></div>
  <div class="end"><b>${money(r.total)}</b>${badge(r.status, STATUS[r.status])}</div></button>`;
const attention = list => html`${list.filter(a => a[0]).map(([n, text, tab, tone]) => html`
  <button class="todo ${tone}" data-act="tab" data-tab="${tab}"><b>${n}</b><span>${text}</span></button>`)}`;

function home() {
  const role = S.user.role;
  const pending = S.requests.filter(r => r.status === 'pending');
  const low = S.items.filter(isLow);
  const make = S.items.filter(i => owed(i)).sort((a, b) => a.stock - b.stock);
  if (role === 'inventory') {
    const s = series(S.requests), now = s.points.at(-1);
    return {
      kpis: [
        { key: 'i-wait', label: 'Waiting for your approval', value: pending.length, glyph: 'clock', tone: 'accent', note: pending.length ? 'Oldest: ' + when(pending.at(-1).created) : 'All clear' },
        { key: 'i-make', label: 'Units to produce', value: make.reduce((t, i) => t + owed(i), 0), glyph: 'alert', note: make.length ? plural(make.length, 'product') : 'Nothing to make' },
        { key: 'i-units', label: 'Units in stock', value: S.items.reduce((t, i) => t + (i.active ? Math.max(0, i.stock) : 0), 0), glyph: 'stock', note: plural(S.items.filter(i => i.active).length, 'product') },
        { key: 'i-today', label: 'Sales approved today', value: now.count, glyph: 'check', note: plural(now.units, 'unit') + ' sent out' },
      ],
      chart: () => paintChart(s.points, { value: 'units', format: v => plural(v, 'unit'), short: v => String(v), unit: 4 }),
      chartTitle: 'Units sent out',
      side: card('Waiting for approval', html`<div class="stack">${pending.slice(0, 5).map(saleLine)}${pending.length ? '' : empty('Nothing waiting.')}</div>`),
      lower: [
        card('To produce', html`<div class="stack">${make.slice(0, 8).map(i => html`<div class="item-row"><div><b><i class="dot ${i.brand}"></i>${i.name}</b><small>${owed(i)} ${i.unit} ordered and not yet made</small></div><div class="end"><button class="btn small" data-act="adjust" data-id="${i.id}">Record production</button></div></div>`)}${make.length ? '' : empty('Approved orders that need making appear here.')}</div>`),
        card('Latest stock changes', html`<div class="stack">${S.log.slice(0, 6).map(l => html`<div class="item-row"><div><b>${l.item}</b><small>${l.who} · ${l.reason}</small></div><div class="end"><b class="${l.delta < 0 ? 'short' : 'up'}">${l.delta > 0 ? '+' : ''}${l.delta}</b></div></div>`)}${S.log.length ? '' : empty('No stock changes yet.')}</div>`),
      ],
    };
  }

  const s = series(S.requests);
  const approved = S.requests.filter(r => r.status === 'approved');
  const overdue = approved.filter(r => r.pay_status === 'overdue');
  const claimsOpen = S.claims.filter(c => c.status === 'pending');
  const claimsDue = S.claims.filter(c => c.status === 'approved');
  const admin = role === 'admin';
  const people = {};
  for (const r of s.inside) people[r.sales_name] = (people[r.sales_name] || 0) + r.total;
  const ranking = Object.entries(people).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return {
    kpis: [
      { key: role + 'sales', label: admin ? 'Approved sales' : 'My approved sales', value: s.sum, isMoney: true, glyph: 'rupee', tone: 'accent', note: trend(s.sum, s.previous) },
      { key: role + 'due', label: 'Money still to collect', value: total(approved, 'balance'), isMoney: true, glyph: 'clock', note: overdue.length ? plural(overdue.length, 'payment') + ' overdue' : 'Nothing overdue' },
      { key: role + 'wait', label: 'Sales waiting for approval', value: pending.length, glyph: 'requests', note: money(total(pending, 'total')) },
      admin
        ? { key: 'a-claims', label: 'Reimbursements to pay', value: total(claimsDue, 'amount'), isMoney: true, glyph: 'claims', note: claimsOpen.length ? plural(claimsOpen.length, 'claim') + ' to review' : 'No claims to review' }
        : { key: 's-claims', label: 'Reimbursements due to me', value: total([...claimsOpen, ...claimsDue], 'amount'), isMoney: true, glyph: 'claims', note: plural(claimsOpen.length, 'claim') + ' waiting' },
    ],
    chart: () => paintChart(s.points),
    chartTitle: 'Sales by day',
    side: card(`Brands, last ${S.period} days`, brandBars(s.inside)),
    lower: [
      card('Recent sales', html`<div class="stack">${S.requests.slice(0, 6).map(saleLine)}${S.requests.length ? '' : empty('No sales yet.')}</div>`,
        html`<button class="link" data-act="tab" data-tab="requests">View all</button>`),
      admin ? card('Needs attention', html`<div class="stack">${attention([
        [pending.length, 'sale requests waiting for approval', 'requests', 'warn'],
        [claimsOpen.length, 'reimbursements to review', 'claims', 'warn'],
        [claimsDue.length, 'approved reimbursements to pay', 'claims', ''],
        [overdue.length, 'payments overdue', 'requests', 'bad'],
        [make.length, 'products to produce', 'stock', 'warn'],
        [low.length, 'items running low', 'stock', 'bad'],
      ])}${pending.length + claimsOpen.length + claimsDue.length + overdue.length + make.length + low.length ? '' : empty('Nothing needs you right now.')}</div>`)
        : card('My reimbursements', html`<div class="stack">${S.claims.slice(0, 5).map(c => html`<button class="item-row" data-act="open-claim" data-id="${c.id}"><div><b>${c.category}</b><small>${isoDay(c.spent_on)}</small></div><div class="end"><b>${money(c.amount)}</b>${badge(c.status, STATUS[c.status])}</div></button>`)}${S.claims.length ? '' : empty('No claims yet.')}</div>`,
          html`<button class="link" data-act="claim-new">New claim</button>`),
      admin ? card(`Top sales people, last ${S.period} days`, html`<div class="stack">${ranking.map(([name, sum]) => html`<div class="item-row">${person(name, plural(s.inside.filter(r => r.sales_name === name).length, 'sale'))}<div class="end"><b>${money(sum)}</b></div></div>`)}${ranking.length ? '' : empty('No approved sales in this period.')}</div>`) : '',
    ],
  };
}

// ---------- sales ----------
const FILTERS = [['pending', 'Waiting'], ['approved', 'Approved'], ['dues', 'Money due'], ['rejected', 'Rejected'], ['all', 'All']];
const matches = r => (S.filter === 'all' || (S.filter === 'dues' ? r.balance > 0 : r.status === S.filter))
  && (S.brand === 'All' || r.lines.some(l => l.brand === S.brand))
  && (!S.q || `${r.customer_name} ${r.phone} ${r.sales_name} #${r.id}`.toLowerCase().includes(S.q));

function asked(r) {
  const sums = {};
  r.lines.forEach(l => sums[l.item_id] = (sums[l.item_id] || 0) + l.qty);
  return sums;
}
function shortage(r, l) {
  if (r.status !== 'pending' || S.user.role === 'sales') return null;
  const item = S.items.find(i => i.id === l.item_id);
  const short = item ? asked(r)[l.item_id] - Math.max(0, item.stock) : 0;
  return short > 0 ? short : null;
}
function saleButtons(r, full) {
  const role = S.user.role, b = (act, text, cls) => html`<button class="btn small ${cls}" data-act="${act}" data-id="${r.id}">${text}</button>`;
  return html`
    ${r.status === 'pending' && role !== 'sales' ? [b('approve', 'Approve', 'good'), b('reject', 'Reject', 'ghost')] : ''}
    ${full && r.status === 'pending' && r.sales_id === S.user.id ? b('cancel', 'Cancel request', 'ghost') : ''}
    ${full && r.status === 'approved' ? b('invoice', 'Invoice', 'ghost') : ''}
    ${r.balance > 0 && role !== 'inventory' ? b('pay', 'Record payment', full ? '' : 'ghost') : ''}
    ${full ? '' : b('open-sale', 'View', 'ghost')}`;
}
function saleRow(r) {
  const short = r.lines.some(l => shortage(r, l) !== null);
  return html`<tr class="${fresh('r' + r.id)}" data-row="r${r.id}" data-act="open-sale" data-id="${r.id}">
    ${cell('Customer', html`<b>${r.customer_name}</b><small>#${r.id} · ${when(r.created)}</small>`, 'lead')}
    ${S.user.role === 'sales' ? '' : cell('Sales person', r.sales_name)}
    ${cell('Items', html`<span><i class="dot ${r.lines[0]?.brand}"></i>${r.lines[0]?.item_name} × ${r.lines[0]?.qty}</span>
      <small>${r.lines.length > 1 ? `+ ${r.lines.length - 1} more` : ''} ${short ? html`<span class="make">Needs production</span>` : ''}</small>`)}
    ${cell('Amount', html`<b>${money(r.total)}</b>`, 'num')}
    ${cell('Status', html`${badge(r.status, STATUS[r.status])}${r.pay_status ? badge(r.pay_status, PAY[r.pay_status]) : ''}`)}
    ${cell('', html`<div class="row">${saleButtons(r, false)}</div>`, 'actions')}</tr>`;
}
function saleDetail(r) {
  return html`<header><div><h2>${r.customer_name}</h2><p class="muted">Request #${r.id} · ${when(r.created)}</p></div>
      <button class="x" data-act="close-drawer" aria-label="Close">×</button></header>
    <div class="row">${badge(r.status, STATUS[r.status])}${r.pay_status ? badge(r.pay_status, PAY[r.pay_status]) : ''}</div>
    <dl><dt>Sales person</dt><dd>${r.sales_name}</dd><dt>Phone</dt><dd>${r.phone}</dd><dt>Address</dt><dd>${r.address}</dd>
      ${r.gstin ? html`<dt>GSTIN</dt><dd>${r.gstin}</dd>` : ''}${r.due_date ? html`<dt>Due date</dt><dd>${isoDay(r.due_date)}</dd>` : ''}
      ${r.decided_name ? html`<dt>${STATUS[r.status]} by</dt><dd>${r.decided_name}, ${when(r.decided)}</dd>` : ''}
      ${r.reason ? html`<dt>Reason</dt><dd>${r.reason}</dd>` : ''}</dl>
    <h3>Items</h3><div class="stack">${r.lines.map(l => {
      const toProduce = shortage(r, l);
      return html`<div class="item-row"><div><b><i class="dot ${l.brand}"></i>${l.item_name}</b><small>${l.qty} ${l.unit} at ${money(l.rate)}, GST ${l.gst_bp / 100}%</small>
        ${toProduce !== null ? html`<small class="make">${toProduce} ${l.unit} to produce</small>` : ''}</div><div class="end"><b>${money(l.qty * l.rate)}</b></div></div>`;
    })}</div>
    <dl class="sums"><dt>Subtotal</dt><dd>${money(r.subtotal)}</dd><dt>GST</dt><dd>${money(r.tax)}</dd><dt class="big">Total</dt><dd class="big">${money(r.total)}</dd>
      ${r.status === 'approved' ? html`<dt>Paid</dt><dd>${money(r.paid)}</dd><dt>Balance</dt><dd>${money(r.balance)}</dd>` : ''}</dl>
    ${r.payments.length ? html`<h3>Payments</h3><div class="stack">${r.payments.map(p => html`<div class="item-row"><div><b>${p.method.toUpperCase()}</b><small>${when(p.at)}</small></div><div class="end"><b>${money(p.amount)}</b></div></div>`)}</div>` : ''}
    <footer class="row">${saleButtons(r, true)}</footer>`;
}

// ---------- reimbursements ----------
const CLAIM_FILTERS = [['all', 'All'], ['pending', 'Waiting'], ['approved', 'To be paid'], ['paid', 'Paid'], ['rejected', 'Rejected']];
function claimButtons(c, full) {
  const b = (act, text, cls) => html`<button class="btn small ${cls}" data-act="${act}" data-id="${c.id}">${text}</button>`;
  const admin = S.user.role === 'admin';
  return html`
    ${admin && c.status === 'pending' ? [b('claim-approve', 'Approve', 'good'), b('claim-reject', 'Reject', 'ghost')] : ''}
    ${admin && c.status === 'approved' ? b('claim-paid', 'Mark as paid', '') : ''}
    ${full && c.status === 'pending' && c.user_id === S.user.id ? b('claim-cancel', 'Cancel claim', 'ghost') : ''}
    ${full ? '' : b('open-claim', 'View', 'ghost')}`;
}
const claimRow = c => html`<tr class="${fresh('c' + c.id)}" data-row="c${c.id}" data-act="open-claim" data-id="${c.id}">
  ${cell('Expense', html`<b>${c.category}</b><small>${c.note}</small>`, 'lead')}
  ${S.user.role === 'sales' ? '' : cell('Sales person', c.who)}
  ${cell('Spent on', isoDay(c.spent_on))}
  ${cell('Bills', html`<span class="clip">${icon('file')}${c.files.length}</span>`)}
  ${cell('Amount', html`<b>${money(c.amount)}</b>`, 'num')}
  ${cell('Status', badge(c.status, c.status === 'approved' ? 'To be paid' : STATUS[c.status]))}
  ${cell('', html`<div class="row">${claimButtons(c, false)}</div>`, 'actions')}</tr>`;
function claimDetail(c) {
  return html`<header><div><h2>${c.category}: ${money(c.amount)}</h2><p class="muted">Claim #${c.id} · ${c.who}</p></div>
      <button class="x" data-act="close-drawer" aria-label="Close">×</button></header>
    <div class="row">${badge(c.status, c.status === 'approved' ? 'To be paid' : STATUS[c.status])}</div>
    <dl><dt>Spent on</dt><dd>${isoDay(c.spent_on)}</dd><dt>Sent</dt><dd>${when(c.created)}</dd><dt>Details</dt><dd>${c.note}</dd>
      ${c.reason ? html`<dt>Reason</dt><dd>${c.reason}</dd>` : ''}</dl>
    <h3>Bills</h3><div class="bills">${c.files.map(f => html`<a href="api.php?a=claim_file&id=${f.id}" target="_blank" rel="noopener">
      ${f.mime === 'application/pdf' ? html`<span class="pdf">${icon('file')}PDF</span>` : html`<img src="api.php?a=claim_file&id=${f.id}" alt="${f.name}" loading="lazy">`}<small>${f.name}</small></a>`)}</div>
    <footer class="row">${claimButtons(c, true)}</footer>`;
}

// Photos from a phone are large; shrink them before sending.
let picked = [], reading = false;
const asDataUrl = blob => new Promise((resolve, reject) => {
  const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob);
});
async function readBill(file) {
  if (file.type === 'application/pdf') {
    if (file.size > 3 * 1024 * 1024) throw new Error(`${file.name} is over 3 MB.`);
    return { name: file.name, data: (await asDataUrl(file)).split(',')[1], preview: '' };
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} cannot be read. Use a JPG, PNG or PDF.`); });
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', .85);
  return { name: file.name.replace(/\.\w+$/, '') + '.jpg', data: url.split(',')[1], preview: url };
}
const paintPicked = () => $('#picked').innerHTML = html`${picked.map((f, n) => html`<figure>
  ${f.preview ? html`<img src="${f.preview}" alt="">` : html`<span class="pdf">${icon('file')}PDF</span>`}
  <figcaption>${f.name}</figcaption><button type="button" class="x" data-act="unpick" data-n="${n}" aria-label="Remove ${f.name}">×</button></figure>`)}`;

// ---------- new sale ----------
function draftTotal() {
  let sum = 0;
  for (const l of S.draft.lines) {
    const item = S.items.find(i => i.id === l.item_id);
    sum += lineTotal({ qty: Number(l.qty) || 0, rate: toPaise(l.rate), gst_bp: item?.gst_bp || 0 });
  }
  return sum;
}
function paintPicker() {
  const list = S.items.filter(i => i.active && (S.pickBrand === 'All' || i.brand === S.pickBrand));
  $('#picker').innerHTML = html`${chips('pickBrand', ['All', ...BRANDS].map(b => [b, b]), S.pickBrand)}
    <div class="tiles">${list.length ? list.map(i => html`<button type="button" class="tile" data-act="add" data-id="${i.id}">
      <b><i class="dot ${i.brand}"></i>${i.name}</b><small class="${isLow(i) ? 'short' : ''}">${i.stock > 0 ? stockText(i) : 'Made to order'}</small></button>`)
      : empty('No products yet. The inventory manager adds them under Products.')}</div>`;
}
function paintLines(added) {
  $('#lines').innerHTML = html`${S.draft.lines.map((l, n) => {
    const item = S.items.find(i => i.id === l.item_id);
    return html`<div class="line ${n === added ? 'fresh' : ''}" data-n="${n}">
      <div><i class="dot ${item?.brand}"></i><b>${item?.name ?? 'Removed item'}</b><small>GST ${(item?.gst_bp ?? 0) / 100}%</small></div>
      <label>Quantity<input data-line="qty" type="number" min="1" step="1" inputmode="numeric" value="${l.qty}" required></label>
      <label>Your rate (₹)<input data-line="rate" inputmode="decimal" value="${l.rate}" placeholder="0.00" pattern="\\d+(\\.\\d{1,2})?" required></label>
      <button type="button" class="x" data-act="remove" data-n="${n}" aria-label="Remove item">×</button></div>`;
  })}${S.draft.lines.length ? '' : empty('Choose items above.')}`;
  paintDraftTotal();
}
function paintDraftTotal() { $('#draft-total').textContent = money(draftTotal()); }

// ---------- screens ----------
const searchBox = hint => html`<input type="search" data-input="q" value="${S.q}" placeholder="${hint}" aria-label="Search">`;
const SCREENS = {
  home: {
    title: () => 'Dashboard',
    sub: () => `Hello ${S.user.name.split(' ')[0]}, ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`,
    actions: () => S.user.role === 'inventory' ? html`<button class="btn" data-act="item">Add product</button>`
      : html`<button class="btn" data-act="tab" data-tab="sell">New sale</button>`,
    shell: () => html`<div class="kpis" id="kpis"></div><div class="cols" id="upper"></div><div class="trio" id="lower"></div>`,
    paint() {
      const d = home();
      $('#kpis').innerHTML = html`${d.kpis.map(kpi)}`;
      const scroll = window.scrollY;
      // The chart keeps its "already drawn" mark so a refresh does not replay the animation.
      const drawn = $('#chart')?.dataset.drawn;
      $('#upper').innerHTML = html`${chartCard(d.chartTitle)}${d.side}`;
      if (drawn) $('#chart').dataset.drawn = drawn;
      $('#lower').innerHTML = html`${d.lower}`;
      d.chart();
      window.scrollTo(0, scroll);
    },
  },

  requests: {
    title: () => S.user.role === 'sales' ? 'My sales' : 'Sales',
    sub: () => S.user.role === 'inventory' ? 'Approve or reject what the sales team sends' : 'Every request, its status and payment',
    actions: () => S.user.role === 'inventory' ? '' : html`<button class="btn" data-act="tab" data-tab="sell">New sale</button>`,
    shell: () => html`<section class="card flush"><div class="tools"><div id="filters"></div>${searchBox('Search customer or number')}</div><div id="list"></div></section>`,
    paint() {
      $('#filters').innerHTML = html`${chips('filter', FILTERS, S.filter)}${chips('brand', [['All', 'All brands'], ...BRANDS.map(b => [b, b])], S.brand)}`;
      const list = S.requests.filter(matches);
      $('#list').innerHTML = table(['Customer', ...(S.user.role === 'sales' ? [] : ['Sales person']), 'Items', 'Amount', 'Status', ''], list.map(saleRow),
        S.filter === 'pending' ? (S.user.role === 'sales' ? 'Nothing waiting. Start a new sale.' : 'Nothing waiting for you. New requests appear here by themselves.') : 'Nothing here yet.');
    },
  },

  claims: {
    title: () => 'Reimbursements',
    sub: () => S.user.role === 'admin' ? 'Check the bills, approve, then mark as paid' : 'Claim back what you spent for work',
    actions: () => S.user.role === 'sales' ? html`<button class="btn" data-act="claim-new">New claim</button>` : '',
    shell: () => html`<div class="kpis three" id="claim-kpis"></div><section class="card flush"><div class="tools"><div id="filters"></div>${searchBox('Search name or details')}</div><div id="list"></div></section>`,
    paint() {
      const of = s => S.claims.filter(c => c.status === s);
      $('#claim-kpis').innerHTML = html`${[['pending', 'Waiting for approval', 'clock'], ['approved', 'Approved, to be paid', 'claims'], ['paid', 'Paid so far', 'check']]
        .map(([s, label, glyph]) => kpi({ key: 'c-' + s, label, value: total(of(s), 'amount'), isMoney: true, glyph, note: plural(of(s).length, 'claim') }))}`;
      $('#filters').innerHTML = chips('claimFilter', CLAIM_FILTERS, S.claimFilter);
      const list = S.claims.filter(c => (S.claimFilter === 'all' || c.status === S.claimFilter)
        && (!S.q || `${c.who} ${c.category} ${c.note} #${c.id}`.toLowerCase().includes(S.q)));
      $('#list').innerHTML = table(['Expense', ...(S.user.role === 'sales' ? [] : ['Sales person']), 'Spent on', 'Bills', 'Amount', 'Status', ''], list.map(claimRow), 'No claims here.');
    },
  },

  sell: {
    title: () => 'New sale',
    sub: () => 'Set your rate and send it for approval',
    shell: () => {
      const d = S.draft;
      return html`<form id="sale" class="sale">
        ${card('Customer', html`<div class="grid">
          ${field('Shop or customer name', 'customer_name', d.customer_name, 'required maxlength="150"')}
          ${field('Phone', 'phone', d.phone, 'required type="tel" maxlength="20"')}
          ${field('Address', 'address', d.address, 'required maxlength="300"')}
          ${field('GSTIN (optional)', 'gstin', d.gstin, 'maxlength="20"')}
          ${field('Payment due date (optional)', 'due_date', d.due_date, 'type="date"')}
        </div>`)}
        ${card('Items', html`<div id="picker"></div><div id="lines"></div>`)}
        <p class="error" hidden></p>
        <div class="sendbar"><div><span>Total with GST</span><b id="draft-total"></b></div><button class="btn">Send for approval</button></div>
      </form>`;
    },
    // Only on entry: a poll must never wipe what is being typed.
    paint() { if (!$('#picker').childElementCount) { paintPicker(); paintLines(); } },
  },

  stock: {
    title: () => 'Products',
    sub: () => `${plural(S.items.filter(i => i.active).length, 'product')}, made to order`,
    actions: () => html`<button class="btn" data-act="item">Add product</button>`,
    shell: () => html`<section class="card flush"><div class="tools"><div id="filters"></div>${searchBox('Search product or code')}</div><div id="list"></div></section>`,
    paint() {
      $('#filters').innerHTML = chips('stockView', [['items', 'Products'], ['history', 'History']], S.stockView);
      if (S.stockView === 'history') {
        const log = S.log.filter(l => !S.q || `${l.item} ${l.who} ${l.reason}`.toLowerCase().includes(S.q));
        $('#list').innerHTML = table(['Item', 'By', 'When', 'Note', 'Change'], log.map(l => html`<tr>
          ${cell('Item', html`<b>${l.item}</b>`, 'lead')}${cell('By', l.who)}${cell('When', when(l.at))}${cell('Note', l.reason)}
          ${cell('Change', html`<b class="${l.delta < 0 ? 'short' : 'up'}">${l.delta > 0 ? '+' : ''}${l.delta}</b>`, 'num')}</tr>`), 'No stock changes yet.');
        return;
      }
      const items = S.items.filter(i => !S.q || `${i.name} ${i.sku} ${i.brand}`.toLowerCase().includes(S.q));
      $('#list').innerHTML = table(['Product', 'Brand', 'Stock', 'GST', 'Status', ''], items.map(i => {
        const low = isLow(i);
        return html`<tr class="${fresh('i' + i.id)} ${i.active ? '' : 'off'}" data-item="${i.id}">
          ${cell('Product', html`<b>${i.name}</b><small>${i.sku}</small>`, 'lead')}
          ${cell('Brand', html`<span><i class="dot ${i.brand}"></i>${i.brand}</span>`)}
          ${cell('Stock', i.stock ? html`<span><b class="count">${Math.abs(i.stock)}</b> ${i.unit}${i.stock < 0 ? ' to produce' : ''}</span>` : html`<span class="muted">None held</span>`)}
          ${cell('GST', `${i.gst_bp / 100}%`)}
          ${cell('Status', !i.active ? badge('cancelled', 'Hidden') : i.stock < 0 ? badge('pending', 'To produce') : low ? badge('overdue', 'Low') : i.stock ? badge('approved', 'In stock') : badge('made', 'Made to order'))}
          ${cell('', html`<div class="row"><button class="btn small" data-act="adjust" data-id="${i.id}">${i.stock < 0 ? 'Record production' : 'Update stock'}</button><button class="btn small ghost" data-act="item" data-id="${i.id}">Edit</button></div>`, 'actions')}</tr>`;
      }), 'No products yet. Add your first product to start selling.');
    },
  },

  team: {
    title: () => 'Team',
    sub: () => 'Who can sign in, and what they can do',
    actions: () => html`<button class="btn" data-act="person">Add employee</button>`,
    shell: () => html`<section class="card flush"><div id="team"></div></section>`,
    paint() {
      $('#team').innerHTML = table(['Name', 'Role', 'Access', ''], S.users.map(u => html`<tr class="${u.active ? '' : 'off'}">
        ${cell('Name', person(u.name, u.username), 'lead')}${cell('Role', ROLE_NAMES[u.role])}
        ${cell('Access', badge(u.active ? 'approved' : 'cancelled', u.active ? 'Active' : 'Disabled'))}
        ${cell('', html`<div class="row"><button class="btn small ghost" data-act="person" data-id="${u.id}">Edit</button></div>`, 'actions')}</tr>`), 'No employees yet.');
    },
  },

  company: {
    title: () => 'Company',
    sub: () => 'Printed at the top of every invoice',
    shell: () => html`<form id="company" class="card grid narrow">
      ${field('Company name', 'company', S.settings.company, 'required maxlength="150"')}
      ${field('Address', 'address', S.settings.address, 'maxlength="300"')}
      ${field('GSTIN', 'gstin', S.settings.gstin, 'maxlength="20"')}
      <button class="btn">Save details</button></form>`,
  },
};

// ---------- invoice ----------
function showInvoice(r) {
  const c = S.settings, el = document.createElement('div');
  el.id = 'invoice';
  el.innerHTML = html`<div class="bar-top"><button class="btn ghost" data-act="close-invoice">Back</button><button class="btn" data-act="print">Print or save PDF</button></div>
  <article class="paper">
    <header><div><h2>${c.company || 'Valencia Nutrition'}</h2><p>${c.address}</p>${c.gstin ? html`<p>GSTIN ${c.gstin}</p>` : ''}</div>
      <div class="right"><h1>Tax invoice</h1><p>INV-${String(r.invoice_no).padStart(5, '0')}</p><p>${day(r.decided)}</p></div></header>
    <section><h3>Bill to</h3><p>${r.customer_name}</p><p>${r.address}</p><p>${r.phone}</p>${r.gstin ? html`<p>GSTIN ${r.gstin}</p>` : ''}</section>
    <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>GST</th><th>Amount</th></tr></thead><tbody>
      ${r.lines.map(l => html`<tr><td>${l.item_name}</td><td>${l.qty} ${l.unit}</td><td>${money(l.rate)}</td><td>${l.gst_bp / 100}%</td><td>${money(l.qty * l.rate)}</td></tr>`)}
    </tbody></table>
    <dl><dt>Subtotal</dt><dd>${money(r.subtotal)}</dd><dt>GST</dt><dd>${money(r.tax)}</dd><dt class="big">Total</dt><dd class="big">${money(r.total)}</dd>
      <dt>Paid</dt><dd>${money(r.paid)}</dd><dt>Balance</dt><dd>${money(r.balance)}</dd></dl>
    <p class="muted">Sales person: ${r.sales_name}. Approved by ${r.decided_name}.</p>
  </article>`;
  document.body.append(el);
}

// ---------- actions ----------
const byId = (list, id) => list.find(x => x.id === Number(id));
const settled = [];
// Show the new status on the row, celebrate an approval, then reload.
async function decided(kind, id, status, message) {
  closeSheet();
  if ($('#drawer').open) closeDrawer();
  const rows = $$(`[data-row="${kind}${id}"]`);
  S.status?.set(kind + id, status);
  rows.forEach(row => row.classList.add('deciding', 'to-' + status));
  if (rows[0]) {
    const tag = $('.badge', rows[0]);
    if (tag) { tag.className = 'badge stamped ' + status; tag.textContent = STATUS[status]; }
    if (status === 'approved' || status === 'paid') burst(tag || rows[0]);
    await sleep(900);
    rows.forEach(row => row.classList.remove('deciding'));
  }
  toast(message, status === 'approved' || status === 'paid' ? 'good' : '');
  await changed();
}
async function decide(id, status, reason = '') {
  await api('request_decide', { id, status, reason });
  await decided('r', id, status, `Request #${id} ${status}`);
}
async function decideClaim(id, status, reason = '') {
  await api('claim_decide', { id, status, reason });
  await decided('c', id, status, `Claim #${id} ${status === 'paid' ? 'marked as paid' : status}`);
}
const confirmClaim = (b, status, title, action, tone, note = '') => {
  const id = Number(b.dataset.id), c = byId(S.claims, id);
  openSheet({ title: `${title} ${money(c.amount)} for ${c.who}?`, action, tone, body: note ? html`<p class="muted">${note}</p>` : '', onSubmit: () => decideClaim(id, status) });
};

const ACTIONS = {
  tab: b => go(b.dataset.tab),
  close: closeSheet,
  'close-drawer': closeDrawer,
  async logout() { await api('logout', {}).catch(() => {}); showLogin(); },
  me: () => openSheet({ title: S.user.name, action: 'Sign out', body: html`<p class="muted">${ROLE_NAMES[S.user.role]} · ${S.user.username}</p>`,
    async onSubmit() { closeSheet(); await ACTIONS.logout(); } }),
  filter: b => { S.filter = b.dataset.v; S.shown.clear(); paint(); },
  brand: b => { S.brand = b.dataset.v; S.shown.clear(); paint(); },
  claimFilter: b => { S.claimFilter = b.dataset.v; S.shown.clear(); paint(); },
  period: b => { S.period = Number(b.dataset.v); delete $('#chart').dataset.drawn; paint(); },
  stockView: async b => { S.stockView = b.dataset.v; await load(); paint(); },
  pickBrand: b => { S.pickBrand = b.dataset.v; paintPicker(); },
  add(b) {
    S.draft.lines.push({ item_id: Number(b.dataset.id), qty: 1, rate: '' });
    paintLines(S.draft.lines.length - 1);
    $('#lines .line:last-child input[data-line="rate"]').focus({ preventScroll: true });
  },
  remove: b => { S.draft.lines.splice(Number(b.dataset.n), 1); paintLines(); },

  'open-sale': b => openDrawer('sale', Number(b.dataset.id)),
  'open-claim': b => openDrawer('claim', Number(b.dataset.id)),

  approve(b) {
    const r = byId(S.requests, b.dataset.id);
    openSheet({ title: `Approve ${money(r.total)} for ${r.customer_name}?`, action: 'Approve sale', tone: 'good',
      body: [html`<div class="stack">${r.lines.map(l => html`<div class="item-row"><div><b>${l.item_name}</b><small>${l.qty} ${l.unit} at ${money(l.rate)}</small></div>
        <div class="end">${shortage(r, l) !== null ? html`<small class="make">${shortage(r, l)} to produce</small>` : ''}</div></div>`)}</div>`,
        html`<p class="muted">Anything not in stock goes on your To produce list.</p>`], onSubmit: () => decide(r.id, 'approved') });
  },
  reject(b) {
    const id = Number(b.dataset.id);
    openSheet({ title: `Reject request #${id}`, action: 'Reject request', tone: 'bad',
      body: field('Reason the sales person will see', 'reason', '', 'required maxlength="300"'), onSubmit: f => decide(id, 'rejected', f.reason) });
  },
  cancel(b) {
    const id = Number(b.dataset.id);
    openSheet({ title: `Cancel request #${id}?`, action: 'Cancel request', tone: 'bad', onSubmit: () => decide(id, 'cancelled') });
  },
  pay(b) {
    const r = byId(S.requests, b.dataset.id);
    openSheet({ title: `Payment from ${r.customer_name}`, action: 'Record payment',
      body: [field('Amount received (₹)', 'amount', (r.balance / 100).toFixed(2), 'required inputmode="decimal"'),
        select('Paid by', 'method', [['cash', 'Cash'], ['upi', 'UPI'], ['bank', 'Bank transfer'], ['cheque', 'Cheque']], 'cash')],
      async onSubmit(f) {
        const amount = toPaise(f.amount);
        if (!amount) throw new Error('Enter an amount like 1500 or 1500.50.');
        await api('payment_add', { id: r.id, amount, method: f.method });
        closeSheet(); toast(`Payment of ${money(amount)} recorded`, 'good'); await changed();
      } });
  },
  invoice(b) { if ($('#drawer').open) closeDrawer(); showInvoice(byId(S.requests, b.dataset.id)); },
  'close-invoice': () => $('#invoice').remove(),
  print: () => window.print(),

  'claim-new'() {
    picked = []; reading = false;
    openSheet({ title: 'New reimbursement', action: 'Send claim',
      body: [html`<div class="grid">${select('Spent on', 'category', CLAIM_TYPES.map(t => [t, t]), 'Travel')}
          ${field('Amount (₹)', 'amount', '', 'required inputmode="decimal" placeholder="0.00"')}
          ${field('Date of expense', 'spent_on', today(), `required type="date" max="${today()}"`)}</div>`,
        html`<label>Details<textarea name="note" required maxlength="500" rows="3" placeholder="Where you went, who you met, what it was for"></textarea></label>
          <label class="drop">${icon('upload')}<b>Add bills</b><small>Photos or PDF, up to 5, 3 MB each</small>
            <input type="file" id="bills" accept="image/jpeg,image/png,image/webp,application/pdf" multiple></label>
          <div id="picked"></div>`],
      async onSubmit(f) {
        const amount = toPaise(f.amount);
        if (!amount) throw new Error('Enter an amount like 450 or 450.50.');
        if (reading) throw new Error('Still reading your bills. Try again in a moment.');
        if (!picked.length) throw new Error('Add at least one bill.');
        const { id } = await api('claim_create', { category: f.category, amount, spent_on: f.spent_on, note: f.note,
          files: picked.map(({ name, data }) => ({ name, data })) });
        burst($('#sheet button:not([type])'));
        closeSheet(); S.status?.set('c' + id, 'pending'); toast('Claim sent to the admin', 'good');
        await changed();
      } });
  },
  unpick: b => { picked.splice(Number(b.dataset.n), 1); paintPicked(); },
  'claim-approve': b => confirmClaim(b, 'approved', 'Approve', 'Approve claim', 'good', 'Check the bills first: open the claim to see them.'),
  'claim-paid': b => confirmClaim(b, 'paid', 'Mark as paid:', 'Mark as paid', '', 'Do this after you have sent the money.'),
  'claim-cancel': b => confirmClaim(b, 'cancelled', 'Cancel the claim of', 'Cancel claim', 'bad'),
  'claim-reject'(b) {
    const id = Number(b.dataset.id);
    openSheet({ title: `Reject claim #${id}`, action: 'Reject claim', tone: 'bad',
      body: field('Reason the sales person will see', 'reason', '', 'required maxlength="300"'), onSubmit: f => decideClaim(id, 'rejected', f.reason) });
  },

  item(b) {
    const i = byId(S.items, b.dataset.id) || { brand: 'Valencia', unit: 'case', gst_bp: 1800, low_level: 0, active: 1 };
    openSheet({ title: i.id ? 'Edit product' : 'Add product', action: i.id ? 'Save product' : 'Add product',
      body: html`<div class="grid">${select('Brand', 'brand', BRANDS.map(x => [x, x]), i.brand)}
        ${field('Product name', 'name', i.name, 'required maxlength="150"')}
        ${field('Product code (SKU)', 'sku', i.sku, 'required maxlength="60"')}
        ${field('Sold by (case, box, can…)', 'unit', i.unit, 'required maxlength="20"')}
        ${field('GST %', 'gst', i.gst_bp / 100, 'required type="number" min="0" max="100" step="0.01"')}
        ${field('Low stock warning at (optional)', 'low_level', i.low_level || '', 'type="number" min="0" step="1"')}
        ${i.id ? select('Can be sold', 'active', [['1', 'Yes'], ['0', 'No, hide it']], String(i.active))
          : field('Stock you have now (optional)', 'stock', '', 'type="number" min="0" step="1"')}</div>`,
      async onSubmit(f) {
        await api('item_save', { ...f, id: i.id, gst_bp: Math.round(Number(f.gst) * 100), active: f.active !== '0' });
        closeSheet(); toast(i.id ? 'Product saved' : 'Product added', 'good'); await changed();
      } });
  },
  adjust(b) {
    const i = byId(S.items, b.dataset.id);
    openSheet({ title: `Update stock: ${i.name}`, action: 'Update stock',
      body: [html`<p class="muted">Now: ${stockText(i)}.</p>`,
        select('What happened', 'kind', [['in', 'Produced or received (add)'], ['out', 'Damaged or removed (subtract)']], 'in'),
        field('Quantity', 'qty', owed(i) || '', 'required type="number" min="1" step="1"'),
        field('Note', 'reason', owed(i) ? 'Production' : '', 'required maxlength="200" placeholder="Production, damaged, count correction"')],
      async onSubmit(f) {
        await api('stock', { item_id: i.id, delta: (f.kind === 'out' ? -1 : 1) * Number(f.qty), reason: f.reason });
        closeSheet(); toast('Stock updated', 'good'); await changed();
      } });
  },
  person(b) {
    const u = byId(S.users, b.dataset.id) || { role: 'sales', active: 1 };
    openSheet({ title: u.id ? 'Edit employee' : 'Add employee', action: u.id ? 'Save employee' : 'Add employee',
      body: [field('Name', 'name', u.name, 'required maxlength="100"'),
        field('Username or email', 'username', u.username, 'required maxlength="100" autocapitalize="none" autocomplete="off"'),
        field(u.id ? 'New password (leave empty to keep)' : 'Password (8 or more characters)', 'password', '', `type="password" autocomplete="new-password" minlength="8" ${u.id ? '' : 'required'}`),
        select('Role', 'role', Object.entries(ROLE_NAMES), u.role),
        u.id ? select('Can sign in', 'active', [['1', 'Yes'], ['0', 'No, disable']], String(u.active)) : ''],
      async onSubmit(f) {
        await api('user_save', { ...f, id: u.id, active: f.active !== '0' });
        closeSheet(); toast(u.id ? 'Employee saved' : 'Employee added', 'good'); await changed();
      } });
  },
};

// A button inside a clickable row wins over the row, because closest() finds it first.
document.addEventListener('click', e => {
  // Only the dimmed area beside the panel closes it, not the panel's own padding.
  if (e.target === $('#drawer') && e.clientX < $('#drawer').getBoundingClientRect().left) return closeDrawer();
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  Promise.resolve(ACTIONS[b.dataset.act](b)).catch(err => toast(err.message, 'bad'));
});
$('#drawer').addEventListener('close', () => S.open = null);

document.addEventListener('change', async e => {
  if (e.target.id !== 'bills') return;
  reading = true;
  $('#sheet .error').hidden = true;
  for (const file of [...e.target.files]) {
    try {
      if (picked.length >= 5) throw new Error('Up to 5 bills per claim.');
      picked.push(await readBill(file));
    } catch (err) { toast(err.message, 'bad'); }
  }
  e.target.value = '';
  reading = false;
  paintPicked();
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.input === 'q') { S.q = t.value.trim().toLowerCase(); paint(); return; }
  if (!t.closest('#sale')) return;
  if (t.dataset.line) { S.draft.lines[t.closest('.line').dataset.n][t.dataset.line] = t.value; paintDraftTotal(); }
  else if (t.name in S.draft) S.draft[t.name] = t.value;
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'sale' && e.target.id !== 'company') return;
  e.preventDefault();
  const form = e.target, button = e.submitter;
  button.disabled = true;
  try {
    if (form.id === 'company') {
      await api('settings_save', Object.fromEntries(new FormData(form)));
      S.settings = {}; toast('Company details saved', 'good'); await load();
    } else {
      const p = $('.error', form); p.hidden = true;
      if (!S.draft.lines.length) throw new Error('Add at least one item.');
      const { id } = await api('request_create', { ...S.draft,
        lines: S.draft.lines.map(l => ({ item_id: l.item_id, qty: l.qty, rate: toPaise(l.rate) })) });
      burst(button);
      S.draft = emptyDraft(); S.status?.set('r' + id, 'pending'); S.filter = 'pending'; S.brand = 'All';
      toast(`Request #${id} sent to the inventory manager`, 'good');
      await sleep(500);
      await go('requests');
    }
  } catch (err) {
    const p = $('.error', form);
    if (p) { p.textContent = err.message; p.hidden = false; } else toast(err.message, 'bad');
  }
  button.disabled = false;
});

let resizing;
addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (S.tab === 'home') paint(); }, 200); });

api('me').then(({ user, setup_needed }) => user ? start(user) : showLogin('', setup_needed))
  .catch(err => showLogin(err.message));
