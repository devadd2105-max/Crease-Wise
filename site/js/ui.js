// Small DOM helpers. All text goes in as text nodes, never as markup.
export { oversText } from './engine.js';
export const ctx = { db: null, model: null, quality: null };

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...nodes(kids));
  return el;
}

const nodes = (kids) => kids.flat(Infinity).filter((x) => x != null && x !== false);
/** replaceChildren that accepts nested arrays and skips empty values. */
export const fill = (el, ...kids) => el.replaceChildren(...nodes(kids));

export const fmt = (v, d = 2) => (v == null || !isFinite(v) ? '–' : v.toFixed(d));
export const int = (v) => (v == null ? '–' : Math.round(v).toLocaleString('en-IN'));
export const signed = (v, d = 3) => (v == null ? '–' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}`);
export const dateText = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`cw-${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`cw-${k}`, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const playerName = (i) => ctx.db.players[i];
export const playerLink = (i) => h('a', { href: `#/player/${encodeURIComponent(ctx.db.pids[i])}` }, ctx.db.players[i]);
export const venueLink = (i) => h('a', { href: `#/venue/${slug(ctx.db.venues[i].name)}` }, ctx.db.venues[i].name);
export const matchLink = (m, label) => h('a', { href: `#/match/${m.id}` }, label ?? `${m.teams.join(' v ')}, ${dateText(m.date)}`);
export const playerByPid = (pid) => ctx.db.pids.indexOf(pid);
export const venueBySlug = (s) => ctx.db.venues.findIndex((v) => slug(v.name) === s);

export function team(id, { full = false, link = true } = {}) {
  const t = ctx.db.teams[id];
  if (!t) return h('span', {}, id || '–');
  return h(link ? 'a' : 'span', { class: 'team', href: link ? `#/team/${id}` : null, title: t.name },
    h('span', { class: 'swatch', style: `background:${t.colour}` }), full ? t.name : id);
}

export const page = (title, sub, ...kids) => [h('h1', {}, title), sub ? h('p', { class: 'sub' }, sub) : null, ...kids];
export const card = (title, ...kids) => h('section', { class: 'card' }, title ? h('h2', {}, title) : null, ...kids);
export const grid = (...kids) => h('div', { class: 'grid' }, ...kids);
export const note = (...t) => h('p', { class: 'note' }, ...t);
export const empty = (t) => h('p', { class: 'empty' }, t);
export const tiles = (items) => h('div', { class: 'tiles' }, items.filter(Boolean).map(([label, value, small]) =>
  h('div', { class: 'tile' }, h('span', {}, label), h('strong', { class: String(value ?? '').length > 11 ? 'long' : null }, value ?? '–'), small ? h('small', {}, small) : null)));
export const form = (list) => h('span', { class: 'form' }, list.map((x) => h('b', { class: x, title: x === 'W' ? 'Won' : x === 'L' ? 'Lost' : 'No result' }, x)));

export function download(name, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCSV(rows) {
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+@]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}

/**
 * Sortable table. columns: {key,label,num,d,value(row),render(row),title}
 */
export function table(columns, rows, { sort, asc = false, limit = 0, csv = null, mark = null, emptyText = 'No rows match these filters.' } = {}) {
  const box = h('div');
  let key = sort, dir = asc ? 1 : -1, shown = limit || rows.length;
  const val = (c, r) => (c.value ? c.value(r) : r[c.key]);
  const text = (c, r) => {
    const v = val(c, r);
    if (c.render) return c.render(r);
    if (typeof v === 'number') return c.d != null ? fmt(v, c.d) : String(v);
    return v ?? '–';
  };
  const draw = () => {
    let data = rows;
    const col = columns.find((c) => c.key === key);
    if (col) {
      data = [...rows].sort((a, b) => {
        const x = val(col, a), y = val(col, b);
        if (x == null) return y == null ? 0 : 1;
        if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir;
      });
    }
    const head = h('tr', {}, columns.map((c) => h('th', { class: c.num ? 'num' : null, title: c.title, scope: 'col', 'aria-sort': key === c.key ? (dir > 0 ? 'ascending' : 'descending') : null },
      h('button', { onclick: () => { if (key === c.key) dir = -dir; else { key = c.key; dir = c.num ? -1 : 1; } draw(); } }, c.label, key === c.key ? (dir > 0 ? ' ↑' : ' ↓') : ''))));
    const body = data.slice(0, shown).map((r) => h('tr', { class: mark?.(r) ? 'mark' : null }, columns.map((c) => h('td', { class: c.num ? 'num' : null }, text(c, r)))));
    const tools = h('div', { class: 'tools' },
      shown < data.length ? h('button', { onclick: () => { shown += limit; draw(); } }, `Show more (${data.length - shown} left)`) : null,
      csv && data.length ? h('button', { onclick: () => download(`${csv}.csv`, toCSV([columns.map((c) => c.label), ...data.map((r) => columns.map((c) => { const v = val(c, r); return typeof v === 'number' && c.d != null ? +v.toFixed(c.d) : v; }))])) }, 'Export CSV') : null);
    box.replaceChildren(rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, head), h('tbody', {}, body))) : empty(emptyText), tools);
  };
  draw();
  return box;
}

export function select(label, options, value, onchange) {
  const el = h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v }, t)));
  el.value = value ?? '';
  return h('label', {}, label, el);
}

export function numberInput(label, value, onchange, attrs = {}) {
  return h('label', {}, label, h('input', { type: 'number', value, onchange: (e) => onchange(e.target.value === '' ? '' : +e.target.value), ...attrs }));
}

export function tabs(items, current, onpick) {
  return h('div', { class: 'tabs', role: 'group' }, items.map(([k, t]) => h('button', { 'aria-pressed': String(k === current), onclick: () => onpick(k) }, t)));
}

/** Tabbed region that rebuilds only the active panel. */
export function tabbed(items, initial) {
  const host = h('div');
  const draw = (k) => {
    const item = items.find((i) => i[0] === k) || items[0];
    host.replaceChildren(tabs(items.map((i) => [i[0], i[1]]), item[0], draw), h('div', {}, item[2]()));
  };
  draw(initial);
  return host;
}

const seasonOpts = (any) => [['', any], ...[...ctx.db.seasons].reverse().map((s) => [s, s])];
export const teamOpts = (any) => [['', any], ...Object.entries(ctx.db.teams).map(([id, t]) => [id, t.name])];
export const venueOpts = (any) => [['', any], ...ctx.db.venues.map((v, i) => [i, v.name]).sort((a, b) => a[1].localeCompare(b[1]))];
export const seasonOptions = seasonOpts;

/** Shared filter row. Mutates `f` and calls onchange. */
export function filterBar(f, fields, onchange) {
  const set = (k) => (v) => { f[k] = v; onchange(); };
  const make = {
    from: () => select('From season', seasonOpts('First'), f.from, set('from')),
    to: () => select('To season', seasonOpts('Latest'), f.to, set('to')),
    team: () => select('Playing for', teamOpts('Any team'), f.team, set('team')),
    opponent: () => select('Against', teamOpts('Any opponent'), f.opponent, set('opponent')),
    venue: () => select('Ground', venueOpts('Any ground'), f.venue, set('venue')),
    innings: () => select('Innings', [['', 'Both'], [1, 'Batting first'], [2, 'Chasing']], f.innings, set('innings')),
    phase: () => select('Phase', [['all', 'All overs'], ['powerplay', 'Overs 1–6'], ['middle', 'Overs 7–15'], ['death', 'Overs 16–20']], f.phase, set('phase')),
    stage: () => select('Stage', [['', 'All matches'], ['league', 'League'], ['knockout', 'Knockouts']], f.stage, set('stage')),
  };
  return h('div', { class: 'filters' }, fields.map((k) => make[k]()));
}

export function watchButton(kind, key, label) {
  const has = () => store.get('watch', []).some((w) => w.kind === kind && w.key === key);
  const btn = h('button', { onclick: () => {
    const list = store.get('watch', []);
    store.set('watch', has() ? list.filter((w) => !(w.kind === kind && w.key === key)) : [...list, { kind, key, label, href: location.hash }]);
    paint();
  } });
  const paint = () => { btn.textContent = has() ? '★ Watching' : '☆ Watch'; btn.setAttribute('aria-pressed', String(has())); };
  paint();
  return btn;
}
