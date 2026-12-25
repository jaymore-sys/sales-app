'use strict';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const BRANDS = ['Valencia', 'Bounce', 'Crunzzo'];
const STAMPS = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
const ROLE_NAMES = { admin: 'Admin', sales: 'Sales person', inventory: 'Inventory manager' };

// html`` escapes every value unless it is itself html``.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length
  ? [values[i]].flat().map(v => v instanceof Safe ? v.s : v === false || v == null ? '' : esc(v)).join('') : ''), ''));

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const money = paise => inr.format(paise / 100);
const toPaise = rupees => /^\d+(\.\d{1,2})?$/.test(String(rupees).trim()) ? Math.round(Number(rupees) * 100) : 0;
const day = ts => new Date(ts * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const when = ts => new Date(ts * 1000).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const sleep = ms => new Promise(r => setTimeout(r, calm.matches ? 0 : ms));

const ICONS = {
  home: 'M3 11 12 4l9 7v9h-6v-6H9v6H3z',
  requests: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  sell: 'M12 5v14M5 12h14',
  stock: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10',
  team: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 4a3.5 3.5 0 0 1 0 7M19 15c2 1 3 3 3 6',
  company: 'M4 21V4h10v17M14 9h6v12M8 8h2M8 12h2M8 16h2M3 21h18',
};
const icon = name => new Safe(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`);

const TABS = {
  admin: [['home', 'Overview'], ['requests', 'Requests'], ['sell', 'New sale'], ['stock', 'Stock'], ['team', 'Team'], ['company', 'Company']],
  sales: [['requests', 'My sales'], ['sell', 'New sale']],
  inventory: [['requests', 'Requests'], ['stock', 'Stock']],
};

const emptyDraft = () => ({ customer_name: '', phone: '', address: '', gstin: '', due_date: '', lines: [] });
let S;
function reset() {
  S = { user: null, tab: '', requests: [], items: [], users: [], log: [], stats: null, settings: {},
    filter: 'pending', brand: 'All', q: '', stockView: 'items', pickBrand: 'All', draft: emptyDraft(),
    status: null, shown: new Set(), sig: '' };
}
reset();

async function api(action, body) {
  const res = await fetch('api.php?a=' + action, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {}).catch(() => { throw new Error('No connection. Check your internet and try again.'); });
  const data = await res.json().catch(() => ({ error: 'The server did not answer properly. Try again.' }));
  if (res.status === 401 && S.user) { showLogin(data.error); }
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
  const colors = ['#ec6a1f', '#f4b23e', '#2f9e57', '#2fa8dc', '#d92b32'];
  for (let i = 0; i < 46; i++) {
    const bit = document.createElement('i');
    bit.className = 'confetti';
    bit.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${colors[i % 5]}`;
    document.body.append(bit);
    const angle = Math.random() * Math.PI * 2, far = 70 + Math.random() * 190;
    bit.animate([
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * far}px,${Math.sin(angle) * far - 60}px) rotate(${Math.random() * 500}deg)`, opacity: 1, offset: .6 },
      { transform: `translate(${Math.cos(angle) * far * 1.15}px,${Math.sin(angle) * far + 90}px) rotate(${Math.random() * 900}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => bit.remove();
  }
}

// Numbers roll from what was on screen to the new value.
const counted = {};
function countUp(root) {
  for (const el of $$('[data-count]', root)) {
    const to = Number(el.dataset.count), key = el.dataset.key, from = counted[key] ?? 0;
    const show = v => el.textContent = el.dataset.money !== undefined ? money(v) : String(v);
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
const figure = (key, label, value, isMoney, tone = '') => html`
  <div class="figure ${tone}"><b data-key="${key}" data-count="${value}" ${isMoney ? new Safe('data-money') : ''}></b><span>${label}</span></div>`;

// ---------- sheets (forms in a native dialog) ----------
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
      const fields = Object.fromEntries(new FormData(e.target));
      await onSubmit(fields);
    } catch (err) {
      const p = $('.error', d);
      p.textContent = err.message; p.hidden = false; button.disabled = false;
    }
  };
  d.showModal();
}
const closeSheet = () => sheet().close();
const field = (label, name, value = '', attrs = '') => html`<label>${label}<input name="${name}" value="${value}" ${new Safe(attrs)}></label>`;
const select = (label, name, options, value) => html`<label>${label}<select name="${name}">
  ${options.map(([v, t]) => html`<option value="${v}" ${v === value ? new Safe('selected') : ''}>${t}</option>`)}</select></label>`;

// ---------- sign in ----------
function showLogin(message = '', setup = false) {
  reset();
  if (sheet().open) closeSheet();
  $('#invoice')?.remove();
  $('#app').innerHTML = html`
  <main class="signin">
    <section class="art">
      <img class="logo" src="assets/valencia-nutrition.webp" alt="Valencia Nutrition">
      <img class="hero" src="assets/hero.webp" alt="">
      <div class="brands">${[['valencia', 'Valencia'], ['bounce', 'Bounce'], ['crunzzo', 'Crunzzo']].map(([f, n]) => html`<img src="assets/${f}.webp" alt="${n}">`)}</div>
    </section>
    <form class="panel">
      <h1>${setup ? 'Create the admin account' : 'Welcome back'}</h1>
      <p class="muted">${setup ? 'This is done once. The setup key is in sales-config.php on your server.' : 'Sign in to sell, approve and manage stock.'}</p>
      ${setup ? [field('Setup key', 'key', '', 'required autocomplete="off"'), field('Your name', 'name', '', 'required')] : ''}
      ${field('Username or email', 'username', '', 'required autocomplete="username" autocapitalize="none"')}
      ${field(setup ? 'Password (8 or more characters)' : 'Password', 'password', '', `required type="password" autocomplete="${setup ? 'new' : 'current'}-password"`)}
      <p class="error" ${message ? '' : new Safe('hidden')}>${message}</p>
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
  <header class="top">
    <img src="assets/valencia-nutrition.webp" alt="Valencia Nutrition">
    <div class="who"><b>${user.name}</b><span>${ROLE_NAMES[user.role]}</span></div>
    <button class="btn ghost small" data-act="logout">Sign out</button>
  </header>
  <nav style="--n:${TABS[user.role].length}"><i class="pill"></i>
    ${TABS[user.role].map(([id, label]) => html`<button data-act="tab" data-tab="${id}">${icon(id)}<span>${label}</span><em hidden></em></button>`)}
  </nav>
  <main id="view"></main>`;
  go(TABS[user.role][0][0]);
  poll();
}

async function go(tab) {
  S.tab = tab; S.shown.clear();
  const index = TABS[S.user.role].findIndex(t => t[0] === tab);
  $('nav').style.setProperty('--i', index);
  $$('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  try {
    await load();
    announce();
    transition(() => { const view = $('#view'); view.innerHTML = SCREENS[S.tab].shell(); view.dataset.screen = S.tab; paint(); });
    window.scrollTo(0, 0);
  } catch (err) { toast(err.message, 'bad'); }
}

async function load() {
  const tab = S.tab, user = S.user;
  const wanted = [api('requests'), api('items')];
  if (tab === 'home') wanted.push(api('stats'));
  if (tab === 'team') wanted.push(api('users'));
  if (tab === 'company' || !S.settings.company) wanted.push(api('settings'));
  if (tab === 'stock' && S.stockView === 'history') wanted.push(api('stock_log'));
  const answers = await Promise.all(wanted);
  if (S.user !== user) return;
  for (const a of answers) Object.assign(S, a);
}

function paint() {
  if ($('#view')?.dataset.screen !== S.tab) return; // the next screen is not on the page yet
  SCREENS[S.tab].paint?.();
  const waiting = S.requests.filter(r => r.status === 'pending').length;
  const badge = $('nav button[data-tab="requests"] em');
  if (badge) { badge.hidden = !waiting; if (badge.textContent !== String(waiting)) badge.textContent = waiting; }
  countUp($('#view'));
}

// Tell people what changed since the last look.
function announce() {
  const before = S.status, now = new Map(S.requests.map(r => [r.id, r.status]));
  S.status = now;
  if (!before) return;
  for (const r of S.requests) {
    if (!before.has(r.id) && r.status === 'pending' && r.sales_id !== S.user.id && S.user.role !== 'sales') {
      toast(`New request from ${r.sales_name}: ${r.customer_name}`, 'new');
    } else if (before.get(r.id) === 'pending' && r.status !== 'pending' && r.decided_name !== S.user.name) {
      toast(`Request #${r.id} ${r.status}${r.reason ? ': ' + r.reason : ''}`, r.status === 'approved' ? 'good' : 'bad');
      if (r.status === 'approved' && r.sales_id === S.user.id) burst($('nav button[data-tab="requests"]'));
      S.shown.delete(r.id); // re-enter with its stamp
    }
  }
}

async function refresh() {
  await load();
  announce();
  const sig = JSON.stringify([S.requests, S.items, S.stats, S.users, S.log]);
  if (sig !== S.sig) { S.sig = sig; paint(); }
}

let timer;
function poll() {
  clearTimeout(timer);
  if (!S.user) return;
  timer = setTimeout(async () => {
    if (!document.hidden && !$('.slip.stamping')) await refresh().catch(() => {});
    poll();
  }, 5000);
}

// ---------- requests ----------
const FILTERS = [['pending', 'Waiting'], ['approved', 'Approved'], ['dues', 'Money due'], ['rejected', 'Rejected'], ['all', 'All']];
const matches = r => (S.filter === 'all' || (S.filter === 'dues' ? r.balance > 0 : r.status === S.filter))
  && (S.brand === 'All' || r.lines.some(l => l.brand === S.brand))
  && (!S.q || `${r.customer_name} ${r.phone} ${r.sales_name} #${r.id}`.toLowerCase().includes(S.q));
const chips = (act, options, on) => html`<div class="chips">${options.map(([v, t]) =>
  html`<button type="button" data-act="${act}" data-v="${v}" class="${v === on ? 'on' : ''}" aria-pressed="${String(v === on)}">${t}</button>`)}</div>`;

function slip(r, index) {
  const role = S.user.role, decides = role !== 'sales', pays = role !== 'inventory';
  const fresh = !S.shown.has(r.id);
  S.shown.add(r.id);
  const asked = {};
  r.lines.forEach(l => asked[l.item_id] = (asked[l.item_id] || 0) + l.qty);
  return html`<article class="slip ${fresh ? 'fresh' : ''} is-${r.status}" data-id="${r.id}" style="--d:${Math.min(index, 8) * 45}ms">
    <header><h3>${r.customer_name}</h3><p class="muted">#${r.id} · ${when(r.created)}${role !== 'sales' ? ` · ${r.sales_name}` : ''}</p>
      <p class="muted">${r.phone}, ${r.address}</p></header>
    <ul>${r.lines.map(l => {
      const item = S.items.find(i => i.id === l.item_id);
      const short = r.status === 'pending' && decides && item && item.stock < asked[l.item_id];
      return html`<li><i class="dot ${l.brand}" title="${l.brand}"></i><span>${l.item_name}<small>${l.qty} ${l.unit} at ${money(l.rate)}</small>
        ${short ? html`<small class="short">Only ${item.stock} in stock</small>` : ''}</span><b>${money(l.qty * l.rate)}</b></li>`;
    })}</ul>
    <div class="tear"></div>
    <footer>
      <div class="total"><span>Total with GST</span><b>${money(r.total)}</b></div>
      ${r.status === 'approved' ? html`<p class="pay ${r.pay_status.replace(' ', '-')}">${r.balance
        ? `${r.pay_status === 'overdue' ? 'Overdue' : 'Due'}: ${money(r.balance)}${r.due_date ? ` by ${day(Date.parse(r.due_date) / 1000)}` : ''}` : 'Paid in full'}</p>` : ''}
      ${r.status === 'rejected' ? html`<p class="pay overdue">${r.reason}</p>` : ''}
      <div class="row">
        ${r.status === 'pending' && decides ? [html`<button class="btn good" data-act="approve" data-id="${r.id}">Approve</button>`,
          html`<button class="btn ghost" data-act="reject" data-id="${r.id}">Reject</button>`] : ''}
        ${r.status === 'pending' && r.sales_id === S.user.id ? html`<button class="btn ghost" data-act="cancel" data-id="${r.id}">Cancel request</button>` : ''}
        ${r.status === 'approved' ? html`<button class="btn ghost" data-act="invoice" data-id="${r.id}">Invoice</button>` : ''}
        ${r.balance > 0 && pays ? html`<button class="btn" data-act="pay" data-id="${r.id}">Record payment</button>` : ''}
      </div>
    </footer>
    <strong class="stamp">${STAMPS[r.status]}</strong>
  </article>`;
}

// ---------- new sale ----------
function draftTotal() {
  let sum = 0;
  for (const l of S.draft.lines) {
    const item = S.items.find(i => i.id === l.item_id), amount = (Number(l.qty) || 0) * toPaise(l.rate);
    sum += amount + Math.round(amount * (item?.gst_bp || 0) / 10000);
  }
  return sum;
}
function paintPicker() {
  const list = S.items.filter(i => i.active && (S.pickBrand === 'All' || i.brand === S.pickBrand));
  $('#picker').innerHTML = html`${chips('pickBrand', ['All', ...BRANDS].map(b => [b, b]), S.pickBrand)}
    <div class="tiles">${list.length ? list.map(i => html`<button type="button" class="tile" data-act="add" data-id="${i.id}">
      <i class="dot ${i.brand}"></i><b>${i.name}</b><small class="${i.stock <= i.low_level ? 'short' : ''}">${i.stock} ${i.unit} in stock</small></button>`)
      : html`<p class="empty">No items yet. The inventory manager adds them under Stock.</p>`}</div>`;
}
function paintLines(added) {
  $('#lines').innerHTML = html`${S.draft.lines.map((l, n) => {
    const item = S.items.find(i => i.id === l.item_id);
    return html`<div class="line ${n === added ? 'fresh' : ''}" data-n="${n}">
      <div><i class="dot ${item?.brand}"></i><b>${item?.name ?? 'Removed item'}</b><small>GST ${(item?.gst_bp ?? 0) / 100}%</small></div>
      <label>Quantity<input data-line="qty" type="number" min="1" step="1" inputmode="numeric" value="${l.qty}" required></label>
      <label>Your rate (₹)<input data-line="rate" inputmode="decimal" value="${l.rate}" placeholder="0.00" pattern="\\d+(\\.\\d{1,2})?" required></label>
      <button type="button" class="x" data-act="remove" data-n="${n}" aria-label="Remove item">×</button></div>`;
  })}`;
  paintDraftTotal();
}
function paintDraftTotal() { $('#draft-total').textContent = money(draftTotal()); }

// ---------- screens ----------
const SCREENS = {
  home: {
    shell: () => html`<h1>Overview</h1><div id="home"></div>`,
    paint() {
      const s = S.stats; if (!s) return;
      const top = Math.max(1, ...Object.values(s.by_brand)), people = Object.entries(s.by_person).slice(0, 5);
      $('#home').innerHTML = html`
        <div class="figures">${figure('sales', 'Approved sales', s.sales_total, true, 'hot')}${figure('due', 'Money still due', s.outstanding, true)}
          ${figure('count', 'Sales approved', s.approved_count)}${figure('wait', 'Waiting for approval', s.pending)}</div>
        <div class="split">
          <section class="box"><h2>Sales by brand</h2>${BRANDS.map(b => html`<div class="bar"><span>${b}</span>
            <div><i class="${b}" style="width:${s.by_brand[b] / top * 100}%"></i></div><b>${money(s.by_brand[b])}</b></div>`)}</section>
          <section class="box"><h2>Top sales people</h2>${people.length ? people.map(([name, total]) => html`<p class="pair"><span>${name}</span><b>${money(total)}</b></p>`)
            : html`<p class="empty">No approved sales yet.</p>`}</section>
          <section class="box"><h2>Running low</h2>${s.low_stock.length ? s.low_stock.map(i => html`<p class="pair"><span><i class="dot ${i.brand}"></i> ${i.name}</span><b class="short">${i.stock} ${i.unit}</b></p>`)
            : html`<p class="empty">Every item is above its alert level.</p>`}</section>
        </div>`;
    },
  },

  requests: {
    shell: () => html`<h1>${S.user.role === 'sales' ? 'My sales' : 'Sale requests'}</h1><div id="summary"></div>
      <div class="tools"><div id="filters"></div><input type="search" data-input="q" value="${S.q}" placeholder="Search customer or number" aria-label="Search"></div>
      <div id="list" class="slips"></div>`,
    paint() {
      const approved = S.requests.filter(r => r.status === 'approved');
      const sum = key => approved.reduce((t, r) => t + r[key], 0);
      if (S.user.role === 'sales') $('#summary').innerHTML = html`<div class="figures">
        ${figure('mine', 'My approved sales', sum('total'), true, 'hot')}${figure('mydue', 'Still to collect', sum('balance'), true)}</div>`;
      if (S.user.role === 'inventory') {
        const low = S.items.filter(i => i.active && i.stock <= i.low_level);
        $('#summary').innerHTML = low.length ? html`<button class="alert" data-act="tab" data-tab="stock">${low.length} item${low.length > 1 ? 's are' : ' is'} running low: ${low.slice(0, 3).map(i => i.name).join(', ')}</button>` : '';
      }
      $('#filters').innerHTML = html`${chips('filter', FILTERS, S.filter)}${chips('brand', [['All', 'All brands'], ...BRANDS.map(b => [b, b])], S.brand)}`;
      const list = S.requests.filter(matches);
      $('#list').innerHTML = html`${list.map(slip)}${list.length ? '' : html`<p class="empty">${
        S.filter === 'pending' ? (S.user.role === 'sales' ? 'Nothing waiting. Start a new sale.' : 'Nothing waiting for you. New requests appear here by themselves.') : 'Nothing here yet.'}</p>`}`;
    },
  },

  sell: {
    shell: () => {
      const d = S.draft;
      return html`<h1>New sale</h1><form id="sale" class="sale">
        <section class="box"><h2>Customer</h2><div class="grid">
          ${field('Shop or customer name', 'customer_name', d.customer_name, 'required maxlength="150"')}
          ${field('Phone', 'phone', d.phone, 'required type="tel" maxlength="20"')}
          ${field('Address', 'address', d.address, 'required maxlength="300"')}
          ${field('GSTIN (optional)', 'gstin', d.gstin, 'maxlength="20"')}
          ${field('Payment due date (optional)', 'due_date', d.due_date, 'type="date"')}
        </div></section>
        <section class="box"><h2>Items</h2><div id="picker"></div><div id="lines"></div></section>
        <p class="error" hidden></p>
        <div class="sendbar"><div><span>Total with GST</span><b id="draft-total"></b></div><button class="btn">Send for approval</button></div>
      </form>`;
    },
    // Only on entry: a poll must never wipe what is being typed.
    paint() { if (!$('#picker').childElementCount) { paintPicker(); paintLines(); } },
  },

  stock: {
    shell: () => html`<div class="heading"><h1>Stock</h1><button class="btn" data-act="item">Add item</button></div>
      <div id="stock"></div>`,
    paint() {
      const view = chips('stockView', [['items', 'Items'], ['history', 'History']], S.stockView);
      if (S.stockView === 'history') {
        $('#stock').innerHTML = html`${view}<section class="box">${S.log.length ? S.log.map(l => html`<p class="pair">
          <span>${l.item}<small>${l.who}, ${when(l.at)} · ${l.reason}</small></span><b class="${l.delta < 0 ? 'short' : 'up'}">${l.delta > 0 ? '+' : ''}${l.delta}</b></p>`)
          : html`<p class="empty">No stock changes yet.</p>`}</section>`;
        return;
      }
      $('#stock').innerHTML = html`${view}<div class="items">${S.items.length ? S.items.map((i, n) => {
        const low = i.active && i.stock <= i.low_level;
        return html`<article class="item ${low ? 'low' : ''} ${i.active ? '' : 'off'}" style="--d:${Math.min(n, 12) * 35}ms">
          <header><i class="dot ${i.brand}"></i><h3>${i.name}</h3></header>
          <p class="muted">${i.brand} · ${i.sku} · GST ${i.gst_bp / 100}%</p>
          <p class="count"><b>${i.stock}</b> ${i.unit} ${low ? html`<em>Low</em>` : ''} ${i.active ? '' : html`<em>Hidden</em>`}</p>
          <div class="meter"><i style="width:${Math.min(100, i.stock / Math.max(1, i.low_level * 4) * 100)}%"></i></div>
          <div class="row"><button class="btn small" data-act="adjust" data-id="${i.id}">Update stock</button>
            <button class="btn ghost small" data-act="item" data-id="${i.id}">Edit</button></div></article>`;
      }) : html`<p class="empty">No items yet. Add your first item to start selling.</p>`}</div>`;
    },
  },

  team: {
    shell: () => html`<div class="heading"><h1>Team</h1><button class="btn" data-act="person">Add employee</button></div><section class="box" id="team"></section>`,
    paint() {
      $('#team').innerHTML = html`${S.users.map(u => html`<div class="pair person ${u.active ? '' : 'off'}">
        <span>${u.name}<small>${u.username} · ${ROLE_NAMES[u.role]}${u.active ? '' : ' · Disabled'}</small></span>
        <button class="btn ghost small" data-act="person" data-id="${u.id}">Edit</button></div>`)}`;
    },
  },

  company: {
    shell: () => html`<h1>Company</h1><form id="company" class="box grid">
      <p class="muted">These details are printed at the top of every invoice.</p>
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
async function decide(id, status, reason = '') {
  await api('request_decide', { id, status, reason });
  closeSheet();
  const card = $(`.slip[data-id="${id}"]`);
  S.status?.set(id, status);
  if (card) {
    card.className = `slip is-${status} stamping`;
    $('.stamp', card).textContent = STAMPS[status];
    await sleep(260);
    if (status === 'approved') burst($('.stamp', card));
    await sleep(850);
    if (S.filter !== 'all') { card.classList.add('leaving'); await sleep(350); }
    card.classList.remove('leaving');
  }
  toast(`Request #${id} ${status}`, status === 'approved' ? 'good' : '');
  S.sig = '';
  await refresh();
}

const ACTIONS = {
  tab: b => go(b.dataset.tab),
  close: closeSheet,
  async logout() { await api('logout', {}).catch(() => {}); showLogin(); },
  filter: b => { S.filter = b.dataset.v; S.shown.clear(); paint(); },
  brand: b => { S.brand = b.dataset.v; S.shown.clear(); paint(); },
  stockView: async b => { S.stockView = b.dataset.v; await load(); paint(); },
  pickBrand: b => { S.pickBrand = b.dataset.v; paintPicker(); },
  add(b) {
    S.draft.lines.push({ item_id: Number(b.dataset.id), qty: 1, rate: '' });
    paintLines(S.draft.lines.length - 1);
    $('#lines .line:last-child input[data-line="rate"]').focus({ preventScroll: true });
  },
  remove: b => { S.draft.lines.splice(Number(b.dataset.n), 1); paintLines(); },

  approve(b) {
    const r = byId(S.requests, b.dataset.id);
    openSheet({ title: `Approve ${money(r.total)} for ${r.customer_name}?`, action: 'Approve sale', tone: 'good',
      body: html`<p class="muted">The stock is taken out as soon as you approve.</p>`, onSubmit: () => decide(r.id, 'approved') });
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
        closeSheet(); toast(`Payment of ${money(amount)} recorded`, 'good'); S.sig = ''; await refresh();
      } });
  },
  invoice: b => showInvoice(byId(S.requests, b.dataset.id)),
  'close-invoice': () => $('#invoice').remove(),
  print: () => window.print(),

  item(b) {
    const i = byId(S.items, b.dataset.id) || { brand: S.brand === 'All' ? 'Valencia' : S.brand, unit: 'case', gst_bp: 1800, low_level: 10, active: 1 };
    openSheet({ title: i.id ? 'Edit item' : 'Add item', action: i.id ? 'Save item' : 'Add item',
      body: html`<div class="grid">${select('Brand', 'brand', BRANDS.map(x => [x, x]), i.brand)}
        ${field('Item name', 'name', i.name, 'required maxlength="150"')}
        ${field('Item code (SKU)', 'sku', i.sku, 'required maxlength="60"')}
        ${field('Sold by (case, box, can…)', 'unit', i.unit, 'required maxlength="20"')}
        ${field('GST %', 'gst', i.gst_bp / 100, 'required type="number" min="0" max="100" step="0.01"')}
        ${field('Warn me when stock is at or below', 'low_level', i.low_level, 'required type="number" min="0" step="1"')}
        ${i.id ? select('Can be sold', 'active', [['1', 'Yes'], ['0', 'No, hide it']], String(i.active))
          : field('Stock you have now', 'stock', 0, 'required type="number" min="0" step="1"')}</div>`,
      async onSubmit(f) {
        await api('item_save', { ...f, id: i.id, gst_bp: Math.round(Number(f.gst) * 100), active: f.active !== '0' });
        closeSheet(); toast(i.id ? 'Item saved' : 'Item added', 'good'); S.sig = ''; await refresh();
      } });
  },
  adjust(b) {
    const i = byId(S.items, b.dataset.id);
    openSheet({ title: `Update stock: ${i.name}`, action: 'Update stock',
      body: [html`<p class="muted">Now ${i.stock} ${i.unit} in stock.</p>`,
        select('What happened', 'kind', [['in', 'Stock came in (add)'], ['out', 'Stock went out (remove)']], 'in'),
        field('Quantity', 'qty', '', 'required type="number" min="1" step="1"'),
        field('Note', 'reason', '', 'required maxlength="200" placeholder="New delivery, damaged, count correction"')],
      async onSubmit(f) {
        await api('stock', { item_id: i.id, delta: (f.kind === 'out' ? -1 : 1) * Number(f.qty), reason: f.reason });
        closeSheet(); toast('Stock updated', 'good'); S.sig = ''; await refresh();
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
        closeSheet(); toast(u.id ? 'Employee saved' : 'Employee added', 'good'); S.sig = ''; await refresh();
      } });
  },
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  Promise.resolve(ACTIONS[b.dataset.act](b)).catch(err => toast(err.message, 'bad'));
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
      S.draft = emptyDraft(); S.status?.set(id, 'pending'); S.filter = 'pending'; S.q = ''; S.brand = 'All';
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

api('me').then(({ user, setup_needed }) => user ? start(user) : showLogin('', setup_needed))
  .catch(err => showLogin(err.message));
