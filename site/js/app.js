import { createDB, aggregate, emptyFilter } from './engine.js';
import { ctx, h, fill, store, slug, empty, dateText } from './ui.js';
import home from './pages/home.js';
import { matchesPage, matchPage } from './pages/match.js';
import { seasonsPage, seasonPage, comparePage as seasonCompare } from './pages/season.js';
import { teamsPage, teamPage, h2hPage } from './pages/team.js';
import { playersPage, playerPage, comparePage, matchupsPage } from './pages/player.js';
import { venuesPage, venuePage } from './pages/venue.js';
import { recordsPage, labPage } from './pages/lab.js';
import { simPage, auctionPage } from './pages/sim.js';
import { watchPage, dataPage } from './pages/about.js';

const $ = (id) => document.getElementById(id);

const NAV = [
  ['', [['', 'Home'], ['matches', 'Matches'], ['seasons', 'Seasons'], ['teams', 'Teams'], ['players', 'Players'], ['venues', 'Venues']]],
  ['Analyse', [['compare', 'Compare players'], ['matchups', 'Matchups'], ['h2h', 'Head to head'], ['records', 'Records'], ['lab', 'Query lab'], ['sim', 'Simulators'], ['auction', 'Auction lab']]],
  ['You', [['watchlist', 'Watchlist'], ['data', 'Data and methods']]],
];

const ROUTES = {
  '': home, matches: matchesPage, match: matchPage, seasons: seasonsPage, season: seasonPage, 'season-compare': seasonCompare,
  teams: teamsPage, team: teamPage, h2h: h2hPage, players: playersPage, player: playerPage, compare: comparePage, matchups: matchupsPage,
  venues: venuesPage, venue: venuePage, records: recordsPage, lab: labPage, sim: simPage, auction: auctionPage, watchlist: watchPage, data: dataPage,
};
const SECTION = { match: 'matches', season: 'seasons', 'season-compare': 'seasons', team: 'teams', player: 'players', venue: 'venues' };

const cache = new Map();
ctx.agg = (filter = {}) => {
  const f = { ...emptyFilter(), ...filter };
  const key = JSON.stringify(f);
  if (!cache.has(key)) {
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    cache.set(key, aggregate(ctx.db, f));
  }
  return cache.get(key);
};

/** Replace the query string without re-rendering, so filtered views can be shared. */
ctx.setQuery = (params) => {
  const path = location.hash.split('?')[0] || '#/';
  const q = new URLSearchParams(Object.entries(params).filter(([k, v]) => v !== '' && v != null && !(k === 'phase' && v === 'all')));
  history.replaceState(null, '', `${path}${q.size ? `?${q}` : ''}`);
};

let cleanup = [];
ctx.onLeave = (fn) => cleanup.push(fn);

function drawNav(current) {
  $('side').replaceChildren(...NAV.flatMap(([title, items]) => [
    title ? h('h4', {}, title) : '',
    ...items.map(([k, t]) => h('a', { href: `#/${k}`, 'aria-current': k === current ? 'page' : null }, t)),
  ]));
}

function remember(title) {
  const href = location.hash;
  const list = store.get('recent', []).filter((r) => r.href !== href);
  store.set('recent', [{ href, title }, ...list].slice(0, 8));
}

function render() {
  cleanup.splice(0).forEach((fn) => fn());
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [name = '', ...args] = path.split('/').map(decodeURIComponent);
  const view = ROUTES[name];
  drawNav(SECTION[name] ?? name);
  closeMenu();
  const main = $('main');
  try {
    const nodes = view ? view(args, Object.fromEntries(new URLSearchParams(query))) : [empty('That page does not exist.')];
    const latest = ctx.db.meta.latest;
    fill(main, nodes, h('footer', {},
      `Match data: Cricsheet (ODC-BY 1.0), up to ${dateText(latest)}. Unofficial project, not affiliated with the IPL, BCCI or any franchise. `,
      h('a', { href: '#/data' }, 'Sources, methods and limits')));
  } catch (err) {
    console.error(err);
    main.replaceChildren(h('h1', {}, 'This view failed to load'), h('p', {}, String(err.message || err)));
  }
  window.scrollTo(0, 0);
  const title = main.querySelector('h1')?.textContent || 'CreaseWise';
  document.title = `${title} | CreaseWise`;
  if (['match', 'player', 'team', 'venue', 'season'].includes(name)) remember(title);
}

// ---- search ----
function searchIndex() {
  const { db } = ctx;
  const career = ctx.agg();
  const entry = (kind, title, href, extra, weight) => ({ kind, title, href, text: `${title} ${extra || ''}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), weight });
  const full = Object.fromEntries(db.attributes.filter((a) => a.full_name).map((a) => [a.player_id, a.full_name]));
  return [
    ...NAV.flatMap(([, items]) => items.map(([k, t]) => entry('Page', t, `#/${k}`, '', 1e7))),
    ...Object.entries(db.teams).map(([id, t]) => entry('Team', t.name, `#/team/${id}`, `${id} ${t.aliases.join(' ')}`, 1e6)),
    ...db.venues.map((v) => entry('Ground', v.name, `#/venue/${slug(v.name)}`, `${v.city} ${v.aliases.join(' ')}`, 1000)),
    ...db.seasons.map((s) => entry('Season', `IPL ${s}`, `#/season/${s}`, '', 1e5)),
    ...db.players.map((n, i) => entry('Player', full[db.pids[i]] || n, `#/player/${encodeURIComponent(db.pids[i])}`, n, (career.bat.get(i)?.runs || 0) + 25 * (career.bowl.get(i)?.wkts || 0))),
  ];
}

let index;
export function find(q, items) {
  const tokens = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!tokens.length) return [];
  const scored = [];
  for (const it of items) {
    let score = 0, ok = true;
    for (const t of tokens) {
      if (it.text.some((w) => w === t)) score += 3;
      else if (it.text.some((w) => w.startsWith(t))) score += 2;
      else ok = false;
    }
    // "virat kohli" should find "V Kohli": surname matches and the initial agrees
    if (!ok && it.kind === 'Player' && tokens.length > 1) {
      const surname = tokens.at(-1), initials = it.text[0];
      if (it.text.at(-1).startsWith(surname) && initials.startsWith(tokens[0][0])) { ok = true; score = 1; }
    }
    if (ok) scored.push([score, it]);
  }
  return scored.sort((a, b) => b[0] - a[0] || b[1].weight - a[1].weight).slice(0, 12).map((x) => x[1]);
}

let sel = 0;
function showResults() {
  const found = find($('q').value, (index ||= searchIndex()));
  sel = Math.min(sel, Math.max(0, found.length - 1));
  $('results').replaceChildren(...found.map((r, i) => h('li', {}, h('a', { href: r.href, class: i === sel ? 'on' : null, onclick: () => $('palette').close() }, h('span', {}, r.title), h('small', {}, r.kind)))));
  if ($('q').value && !found.length) $('results').replaceChildren(h('li', { class: 'empty' }, 'No match. Players are listed by initials and surname.'));
}
function openSearch() {
  if (!ctx.db || $('palette').open) return;
  $('palette').showModal(); $('q').value = ''; sel = 0; showResults(); $('q').focus();
}

const closeMenu = () => { $('side').classList.remove('open'); $('menu').setAttribute('aria-expanded', 'false'); };

function wire() {
  $('searchbtn').addEventListener('click', openSearch);
  $('q').addEventListener('input', () => { sel = 0; showResults(); });
  $('q').addEventListener('keydown', (e) => {
    const links = $('results').querySelectorAll('a');
    if (e.key === 'Escape') { e.preventDefault(); $('palette').close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : links.length - 1)) % Math.max(1, links.length);
      links.forEach((a, i) => a.classList.toggle('on', i === sel));
    } else if (e.key === 'Enter' && links[sel]) { location.hash = links[sel].getAttribute('href'); $('palette').close(); }
  });
  $('palette').addEventListener('click', (e) => { if (e.target === $('palette')) $('palette').close(); });
  $('theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next; store.set('theme', next);
  });
  $('menu').addEventListener('click', () => $('menu').setAttribute('aria-expanded', String($('side').classList.toggle('open'))));
  let pendingG = 0;
  const jump = { h: '', m: 'matches', s: 'seasons', t: 'teams', p: 'players', v: 'venues', r: 'records', l: 'lab' };
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === '/') { e.preventDefault(); openSearch(); }
    else if (e.key === 'g') pendingG = Date.now();
    else if (Date.now() - pendingG < 1200 && e.key in jump) { location.hash = `#/${jump[e.key]}`; pendingG = 0; }
    else if (e.key === 'Escape') closeMenu();
  });
}

async function load() {
  const get = async (f) => { const r = await fetch(`data/${f}`); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); };
  try {
    const [core, balls, model, quality] = await Promise.all(['core.json', 'balls.json', 'model.json', 'quality.json'].map(get));
    ctx.db = createDB(core, balls); ctx.model = model; ctx.quality = quality;
  } catch (err) {
    $('main').replaceChildren(h('h1', {}, 'Data not found'), h('p', {}, `Build it first with “python3 pipeline/build.py <folder of Cricsheet JSON>”. (${err.message})`));
    return;
  }
  window.addEventListener('hashchange', render);
  render();
}

wire();
load();
