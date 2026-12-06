import { aggregate, emptyFilter, similar, percentile, scorecard, div, oversText } from '../engine.js';
import { ctx, h, page, card, grid, note, empty, tiles, table, team, playerLink, playerName, playerByPid, venueLink, matchLink, tabbed, filterBar, watchButton, numberInput, select, fmt, int, dateText } from '../ui.js';
import { lineChart, barChart, radarChart } from '../charts.js';
import { find } from '../app.js';

const batCols = [
  { key: 'matches', label: 'M', num: true }, { key: 'inns', label: 'Inns', num: true }, { key: 'no', label: 'NO', num: true },
  { key: 'runs', label: 'Runs', num: true }, { key: 'hs', label: 'HS', num: true, render: (r) => (r.inns ? `${r.hs}${r.hsNo ? '*' : ''}` : '–') },
  { key: 'avg', label: 'Avg', num: true, d: 2 }, { key: 'sr', label: 'SR', num: true, d: 1 }, { key: 'hundreds', label: '100', num: true }, { key: 'fifties', label: '50', num: true },
  { key: 'fours', label: '4s', num: true }, { key: 'sixes', label: '6s', num: true },
];
const bowlCols = [
  { key: 'inns', label: 'Inns', num: true }, { key: 'balls', label: 'Overs', num: true, render: (r) => oversText(r.balls) },
  { key: 'runs', label: 'Runs', num: true }, { key: 'wkts', label: 'Wkts', num: true }, { key: 'best', label: 'Best', value: (r) => r.best },
  { key: 'avg', label: 'Avg', num: true, d: 2 }, { key: 'econ', label: 'Econ', num: true, d: 2 }, { key: 'sr', label: 'SR', num: true, d: 1 },
  { key: 'four', label: '4W', num: true }, { key: 'five', label: '5W', num: true }, { key: 'maidens', label: 'Mdn', num: true },
];
export { batCols, bowlCols };

/** Searchable player picker. */
export function picker(label, onpick) {
  const { db } = ctx;
  const items = db.players.map((n, i) => ({ kind: 'Player', title: n, i, text: n.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), weight: (ctx.agg().bat.get(i)?.matches || 0) }));
  const list = h('div', { class: 'chips' });
  const input = h('input', { type: 'search', placeholder: 'Type a name', oninput: (e) => list.replaceChildren(...find(e.target.value, items).slice(0, 6).map((r) => h('button', { onclick: () => { input.value = ''; list.replaceChildren(); onpick(r.i); } }, r.title))) });
  return h('div', {}, h('label', { class: 'field' }, label, input), list);
}

export function playersPage() {
  const f = { from: ctx.db.seasons.at(-1), to: ctx.db.seasons.at(-1), team: '' };
  const out = h('div');
  const draw = () => {
    const agg = ctx.agg(f);
    const rows = [...new Set([...agg.bat.keys(), ...agg.bowl.keys()])].map((p) => { const b = agg.bat.get(p), w = agg.bowl.get(p); return { p, m: b?.matches ?? w?.matches ?? 0, runs: b?.runs ?? 0, avg: b?.avg, sr: b?.sr, wkts: w?.wkts ?? 0, econ: w?.econ }; });
    out.replaceChildren(card(`${rows.length} players`, table([
      { key: 'p', label: 'Player', value: (r) => playerName(r.p), render: (r) => playerLink(r.p) },
      { key: 'm', label: 'Matches', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'avg', label: 'Bat avg', num: true, d: 1 }, { key: 'sr', label: 'SR', num: true, d: 1 },
      { key: 'wkts', label: 'Wkts', num: true }, { key: 'econ', label: 'Econ', num: true, d: 2 },
    ], rows, { sort: 'runs', limit: 30, csv: 'players' })));
  };
  draw();
  return page('Players', 'Names appear as initials and surname, as the data source records them.',
    card('Find a player', picker('Search by name', (i) => { location.hash = `#/player/${encodeURIComponent(ctx.db.pids[i])}`; })),
    filterBar(f, ['from', 'to', 'team'], draw), out);
}

// ---- CreaseWise Index: published, simple, percentile based ----
export const INDEX = {
  bat: { min: 20, parts: [['sr', 'Strike rate', 0.35], ['avg', 'Average', 0.30], ['boundaryPct', 'Boundary %', 0.20], ['consistency', 'Consistency', 0.15]] },
  bowl: { min: 20, parts: [['econ', 'Economy', 0.40, true], ['sr', 'Strike rate', 0.30, true], ['dotPct', 'Dot %', 0.20], ['wpi', 'Wickets per innings', 0.10]] },
};

export function indexPool(agg, kind) {
  const cfg = INDEX[kind];
  const pool = [...agg[kind]].filter(([, s]) => s.inns >= cfg.min).map(([p, s]) => ({ p, ...s, wpi: s.inns ? s.wkts / s.inns : null }));
  const values = cfg.parts.map(([k]) => pool.map((r) => r[k]).filter((v) => v != null));
  for (const r of pool) {
    r.pct = cfg.parts.map(([k, , , low], i) => { if (r[k] == null) return 0; const p = percentile(values[i], r[k]); return low ? 100 - p : p; });
    r.index = r.pct.reduce((a, v, i) => a + v * cfg.parts[i][2], 0);
  }
  return pool;
}

const SPLITS = [
  ['Season', () => ctx.db.seasons.map((s) => [s, { from: s, to: s }])],
  ['Opponent', () => Object.keys(ctx.db.teams).map((t) => [ctx.db.teams[t].name, { opponent: t }])],
  ['Team played for', () => Object.keys(ctx.db.teams).map((t) => [ctx.db.teams[t].name, { team: t }])],
  ['Phase', () => [['Overs 1–6', { phase: 'powerplay' }], ['Overs 7–15', { phase: 'middle' }], ['Overs 16–20', { phase: 'death' }]]],
  ['Innings', () => [['Batting first', { innings: 1 }], ['Chasing', { innings: 2 }]]],
  ['Stage', () => [['League', { stage: 'league' }], ['Knockouts', { stage: 'knockout' }]]],
];

// Splits restrict the scan to one player, so they stay fast.
const one = (p, kind, f) => {
  const filter = { ...emptyFilter(), ...f };
  filter[kind === 'bat' ? 'batter' : 'bowler'] = p;
  return aggregate(ctx.db, filter)[kind].get(p);
};

function inningsLog(p, kind, s) {
  const { db } = ctx;
  const list = kind === 'bat' ? s.scores : s.log;
  return list.map((x) => { const m = db.matches[x.mi]; const batting = m.inns[x.ii].team; const opp = kind === 'bat' ? m.teams.find((t) => t !== batting) : batting; return { ...x, m, date: m.date, opp }; });
}

function profileTab(p, kind, f) {
  const host = h('div');
  const draw = () => {
    const s = ctx.agg(f)[kind].get(p);
    if (!s || !s.inns) { host.replaceChildren(empty(`No ${kind === 'bat' ? 'batting' : 'bowling'} innings match these filters.`)); return; }
    const log = inningsLog(p, kind, s);
    const bySeason = [...new Set(log.map((x) => x.m.season))].map((season) => {
      const rows = log.filter((x) => x.m.season === season);
      const runs = rows.reduce((a, x) => a + x.runs, 0);
      return { season, runs, wkts: rows.reduce((a, x) => a + (x.wkts || 0), 0), rate: kind === 'bat' ? div(runs, rows.reduce((a, x) => a + x.balls, 0), 100) : div(runs, rows.reduce((a, x) => a + x.balls, 0), 6) };
    });
    const last = log.slice(-10);
    let running = 0;
    const career = log.map((x, i) => [i + 1, (running += kind === 'bat' ? x.runs : x.wkts)]);
    const head = kind === 'bat'
      ? [['Runs', int(s.runs)], ['Average', fmt(s.avg)], ['Strike rate', fmt(s.sr, 1)], ['Boundary %', fmt(s.boundaryPct, 1), 'of balls faced'], ['Dot %', fmt(s.dotPct, 1)], ['Consistency', fmt(s.consistency, 0), '0–100, see Data and methods'], ['Ducks', s.ducks]]
      : [['Wickets', s.wkts], ['Economy', fmt(s.econ)], ['Average', fmt(s.avg)], ['Strike rate', fmt(s.sr, 1), 'balls per wicket'], ['Dot %', fmt(s.dotPct, 1)], ['Boundaries conceded %', fmt(s.boundaryPct, 1)], ['Wides / no-balls', `${s.wides} / ${s.noballs}`]];
    host.replaceChildren(
      tiles(head),
      card('Summary', table(kind === 'bat' ? batCols : bowlCols, [s])),
      grid(
        card(kind === 'bat' ? 'Runs by season' : 'Wickets by season', barChart({ name: `${playerName(p)} by season`, categories: bySeason.map((r) => r.season), series: [{ name: kind === 'bat' ? 'Runs' : 'Wickets', values: bySeason.map((r) => (kind === 'bat' ? r.runs : r.wkts)) }] })),
        card(kind === 'bat' ? 'Strike rate by season' : 'Economy by season', lineChart({ name: `${playerName(p)} rate`, series: [{ name: kind === 'bat' ? 'Strike rate' : 'Economy', points: bySeason.map((r) => [r.season, +(r.rate ?? 0).toFixed(2)]) }], xLabel: 'Season' })),
        card(kind === 'bat' ? 'Career runs by innings' : 'Career wickets by innings', lineChart({ name: `${playerName(p)} career`, series: [{ name: 'Total', points: career }], xLabel: 'Innings' })),
        card('Last ten innings', table([
          { key: 'date', label: 'Date', value: (r) => r.date, render: (r) => matchLink(r.m, dateText(r.date)) }, { key: 'opp', label: 'Against', render: (r) => team(r.opp) },
          ...(kind === 'bat' ? [{ key: 'runs', label: 'Runs', num: true, render: (r) => `${r.runs}${r.out ? '' : '*'}` }, { key: 'balls', label: 'Balls', num: true }]
            : [{ key: 'balls', label: 'Overs', num: true, render: (r) => oversText(r.balls) }, { key: 'runs', label: 'Runs', num: true }, { key: 'wkts', label: 'Wkts', num: true }]),
        ], last.slice().reverse())),
      ));
  };
  draw();
  return [filterBar(f, ['from', 'to', 'opponent', 'venue', 'innings', 'phase', 'stage'], draw), host];
}

function splitsTab(p, kind) {
  const out = h('div');
  let which = 'Season';
  const draw = () => {
    const rows = SPLITS.find((x) => x[0] === which)[1]().map(([label, f]) => { const s = one(p, kind, f); return s && s.inns ? { label, ...s } : null; }).filter(Boolean);
    out.replaceChildren(card(`${kind === 'bat' ? 'Batting' : 'Bowling'} by ${which.toLowerCase()}`, table([{ key: 'label', label: which }, ...(kind === 'bat' ? batCols.slice(1) : bowlCols)], rows, { csv: `${playerName(p)}-${which}` }),
      which === 'Phase' ? note('Phase figures count only deliveries in those overs, so innings are counted per phase.') : null));
  };
  draw();
  return [h('div', { class: 'filters' }, select('Split by', SPLITS.map(([k]) => [k, k]), which, (v) => { which = v; draw(); })), out];
}

function venueTab(p, kind) {
  const rows = ctx.db.venues.map((v, i) => { const s = one(p, kind, { venue: i }); return s && s.inns ? { v: i, ...s } : null; }).filter(Boolean);
  return card('By ground', table([{ key: 'v', label: 'Ground', value: (r) => ctx.db.venues[r.v].name, render: (r) => venueLink(r.v) }, ...(kind === 'bat' ? batCols.slice(1) : bowlCols)], rows, { sort: 'inns', limit: 15, csv: `${playerName(p)}-grounds` }));
}

export function duels(p, kind) {
  const { db } = ctx;
  const map = new Map();
  const credit = new Set(['bowled', 'caught', 'lbw', 'stumped', 'caught and bowled', 'hit wicket']);
  db.balls.forEach((match) => match.forEach((inn) => inn.forEach(([, row]) => row.forEach((x) => {
    if ((kind === 'bat' ? x[0] : x[1]) !== p) return;
    const other = kind === 'bat' ? x[1] : x[0];
    const s = map.get(other) || { o: other, balls: 0, runs: 0, outs: 0, fours: 0, sixes: 0, dots: 0 };
    const wides = x[4] ? x[4][0] : 0;
    if (!wides) { s.balls++; if (!x[3]) s.dots++; }
    s.runs += x[3];
    if (!x[6]) { if (x[3] === 4) s.fours++; if (x[3] === 6) s.sixes++; }
    s.outs += (x[5] || []).filter((w) => w[1] === x[0] && credit.has(db.wkinds[w[0]])).length;
    map.set(other, s);
  }))));
  return [...map.values()].map((s) => ({ ...s, sr: div(s.runs, s.balls, 100), dotPct: div(s.dots, s.balls, 100) }));
}

export const duelColumns = (label) => [
  { key: 'o', label, value: (r) => playerName(r.o), render: (r) => playerLink(r.o) },
  { key: 'balls', label: 'Balls', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'outs', label: 'Dismissals', num: true },
  { key: 'sr', label: 'SR', num: true, d: 1 }, { key: 'dotPct', label: 'Dot %', num: true, d: 1 }, { key: 'fours', label: '4s', num: true }, { key: 'sixes', label: '6s', num: true },
];

function duelTab(p, kind) {
  const out = h('div');
  let min = 12;
  const rows = duels(p, kind);
  const draw = () => out.replaceChildren(card(kind === 'bat' ? 'Against each bowler' : 'Against each batter', table(duelColumns(kind === 'bat' ? 'Bowler' : 'Batter'), rows.filter((r) => r.balls >= min), { sort: 'balls', limit: 15, csv: `${playerName(p)}-matchups` }),
    note('Runs are runs off the bat. Dismissals count only those credited to the bowler. Small samples say very little.')));
  draw();
  return [h('div', { class: 'filters' }, numberInput('Minimum balls', min, (v) => { min = v || 0; draw(); }, { min: 0 })), out];
}

/** Pressure: batting in chases by required rate at the moment of each ball. */
function pressureTab(p) {
  const { db } = ctx;
  const bands = [['Under 7 an over', 0, 7], ['7 to 9', 7, 9], ['9 to 12', 9, 12], ['12 or more', 12, 1e9]].map(([label, lo, hi]) => ({ label, lo, hi, runs: 0, balls: 0, outs: 0, boundaries: 0 }));
  db.matches.forEach((m, mi) => {
    if (m.inns.length < 2 || m.method || m.overs !== 20) return;
    if (!db.balls[mi][1].some(([, row]) => row.some((x) => x[0] === p || x[2] === p))) return;
    const target = m.inns[1].target?.[0] ?? m.inns[0].score[0] + 1;
    let runs = 0, legal = 0;
    for (const [, row] of db.balls[mi][1]) for (const x of row) {
      const ex = x[4] || [0, 0, 0, 0, 0];
      const rrr = ((target - runs) * 6) / Math.max(1, 120 - legal);
      if (x[0] === p) {
        const b = bands.find((z) => rrr >= z.lo && rrr < z.hi) || bands[0];
        if (!ex[0]) b.balls++;
        b.runs += x[3];
        if ((x[3] === 4 || x[3] === 6) && !x[6]) b.boundaries++;
        b.outs += (x[5] || []).filter((w) => w[1] === p && !db.wkinds[w[0]].startsWith('retired')).length;
      }
      runs += x[3] + ex.reduce((a, v) => a + v, 0);
      if (!ex[0] && !ex[1]) legal++;
    }
  });
  const rows = bands.map((b) => ({ ...b, sr: div(b.runs, b.balls, 100), avg: div(b.runs, b.outs), bpct: div(b.boundaries, b.balls, 100) }));
  return card('Chasing under pressure', table([{ key: 'label', label: 'Required rate when facing' }, { key: 'balls', label: 'Balls', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'sr', label: 'SR', num: true, d: 1 }, { key: 'avg', label: 'Runs per dismissal', num: true, d: 1 }, { key: 'bpct', label: 'Boundary %', num: true, d: 1 }], rows),
    note('Full-length chases only. Dismissals off balls the player did not face (run out at the non-striker’s end) are not counted here.'));
}

function indexTab(p, kind) {
  const agg = ctx.agg();
  const pool = indexPool(agg, kind);
  const me = pool.find((r) => r.p === p);
  const cfg = INDEX[kind];
  if (!me) return card('CreaseWise Index', empty(`Needs at least ${cfg.min} career innings.`));
  const rank = pool.filter((r) => r.index > me.index).length + 1;
  const sim = similar(agg[kind], p, kind === 'bat' ? ['sr', 'avg', 'boundaryPct', 'dotPct'] : ['econ', 'sr', 'dotPct', 'boundaryPct'], cfg.min);
  return grid(
    card('CreaseWise Index', tiles([['Index', fmt(me.index, 1), '0–100'], ['Rank', `${rank} of ${pool.length}`, `players with ${cfg.min}+ innings`]]),
      table([{ key: 'part', label: 'Component' }, { key: 'value', label: 'Value', num: true, d: 2 }, { key: 'pct', label: 'Percentile', num: true, d: 0 }, { key: 'weight', label: 'Weight', num: true }],
        cfg.parts.map(([k, label, w], i) => ({ part: label, value: me[k], pct: me.pct[i], weight: `${w * 100}%` }))),
      note('Weighted average of percentiles over career figures. It is a house measure with chosen weights, not an official rating, and it ignores era, ground and opposition.')),
    card('Percentile profile', radarChart({ name: `${playerName(p)} profile`, axes: cfg.parts.map((x) => x[1]), series: [{ name: playerName(p), values: me.pct }] })),
    card('Statistically similar players', table([{ key: 'p', label: 'Player', render: (r) => playerLink(r.p) }, { key: 'inns', label: 'Inns', num: true, value: (r) => r.s.inns },
      ...(kind === 'bat' ? [{ key: 'avg', label: 'Avg', num: true, d: 1, value: (r) => r.s.avg }, { key: 'sr', label: 'SR', num: true, d: 1, value: (r) => r.s.sr }] : [{ key: 'econ', label: 'Econ', num: true, d: 2, value: (r) => r.s.econ }, { key: 'sr', label: 'SR', num: true, d: 1, value: (r) => r.s.sr }])], sim),
      note('Closest on standardised career rates. It does not know playing role or handedness.')),
  );
}

export function playerPage([pid]) {
  const { db } = ctx;
  const p = playerByPid(pid);
  if (p < 0) return page('Player not found', null, empty('No such player.'));
  const agg = ctx.agg();
  const bat = agg.bat.get(p), bowl = agg.bowl.get(p), field = agg.field.get(p) || { catches: 0, stumpings: 0, runouts: 0 };
  const kind = bowl && (!bat || bowl.balls > bat.balls) ? 'bowl' : 'bat';
  const spells = [];
  db.matches.forEach((m) => m.xi.forEach((xi, k) => { if (!xi.includes(p)) return; const t = m.teams[k]; const last = spells.at(-1); if (last && last.t === t) last.to = m.season; else spells.push({ t, from: m.season, to: m.season }); }));
  const attr = db.attributes.find((a) => a.player_id === pid);
  const both = (fn) => { let k = kind; const host = h('div'); const draw = () => host.replaceChildren(h('div', { class: 'filters' }, select('Discipline', [['bat', 'Batting'], ['bowl', 'Bowling']], k, (v) => { k = v; draw(); })), h('div', {}, fn(k))); draw(); return host; };

  return page(attr?.full_name || playerName(p), h('span', {}, spells.map((s) => [team(s.t), ` ${s.from === s.to ? s.from : `${s.from}–${s.to}`}  `]), ' ', watchButton('player', pid, playerName(p)), ' ', h('a', { class: 'chip', href: `#/compare?p=${encodeURIComponent(pid)}` }, 'Compare'), ' ',
    h('a', { class: 'chip', href: 'https://www.cricinfo.com/statsguru', target: '_blank', rel: 'noopener' }, 'Check on Statsguru ↗')),
    attr ? note(['role', 'batting_style', 'bowling_style', 'nationality'].filter((k) => attr[k]).map((k) => attr[k]).join(' · '), ` (source: ${attr.source})`) : null,
    tiles([['Matches', bat?.matches ?? bowl?.matches ?? 0], ['Runs', int(bat?.runs ?? 0)], ['Wickets', bowl?.wkts ?? 0], ['Catches', field.catches], ['Stumpings', field.stumpings], ['Run-out involvements', field.runouts]]),
    tabbed([
      ['bat', 'Batting', () => profileTab(p, 'bat', { phase: 'all' })],
      ['bowl', 'Bowling', () => profileTab(p, 'bowl', { phase: 'all' })],
      ['split', 'Splits', () => both((k) => splitsTab(p, k))],
      ['ground', 'Grounds', () => both((k) => venueTab(p, k))],
      ['duel', 'Matchups', () => both((k) => duelTab(p, k))],
      ['press', 'Pressure', () => pressureTab(p)],
      ['index', 'Index and similar', () => both((k) => indexTab(p, k))],
    ], kind),
    note('Not shown: wagon wheels and pitch maps. The data has no shot direction or pitch location, so drawing them would mean inventing them.'),
  );
}

export function comparePage(_, q) {
  const { db } = ctx;
  let ids = (q.p || '').split(',').filter(Boolean).map(playerByPid).filter((i) => i >= 0).slice(0, 4);
  const f = { from: q.from ?? '', to: q.to ?? '', phase: q.phase ?? 'all' };
  const out = h('div'), chips = h('div', { class: 'chips', style: 'margin:10px 0' });
  const draw = () => {
    ctx.setQuery({ p: ids.map((i) => db.pids[i]).join(','), ...f });
    chips.replaceChildren(...ids.map((i) => h('button', { onclick: () => { ids = ids.filter((x) => x !== i); draw(); }, 'aria-label': `Remove ${playerName(i)}` }, `${playerName(i)} ✕`)));
    if (ids.length < 2) { out.replaceChildren(empty('Add at least two players (up to four).')); return; }
    const agg = ctx.agg(f);
    const section = (kind, cols, title) => {
      const rows = ids.map((p) => ({ p, ...(agg[kind].get(p) || {}) })).filter((r) => r.inns);
      if (!rows.length) return null;
      const cfg = INDEX[kind], pool = indexPool(agg, kind);
      const radar = ids.map((p) => pool.find((r) => r.p === p)).filter(Boolean).slice(0, 4);
      return [card(title, table([{ key: 'p', label: 'Player', render: (r) => playerLink(r.p) }, ...cols], rows, { csv: `compare-${kind}` })),
        radar.length ? card(`${title}: percentile radar`, radarChart({ name: `Compare ${kind}`, axes: cfg.parts.map((x) => x[1]), series: radar.map((r) => ({ name: playerName(r.p), values: r.pct })) }), note(`Percentiles among players with ${cfg.min}+ innings under the same filters. Players below that bar are left off the chart.`)) : null];
    };
    out.replaceChildren(...[section('bat', batCols, 'Batting'), section('bowl', bowlCols, 'Bowling')].flat().filter(Boolean));
  };
  draw();
  return page('Compare players', 'Side by side under identical filters.',
    card(null, picker('Add a player', (i) => { if (!ids.includes(i) && ids.length < 4) ids.push(i); draw(); }), chips),
    filterBar(f, ['from', 'to', 'phase'], draw), out);
}

export function matchupsPage(_, q) {
  const state = { bat: q.bat ? playerByPid(q.bat) : -1, bowl: q.bowl ? playerByPid(q.bowl) : -1 };
  const out = h('div');
  const draw = () => {
    ctx.setQuery({ bat: state.bat >= 0 ? ctx.db.pids[state.bat] : '', bowl: state.bowl >= 0 ? ctx.db.pids[state.bowl] : '' });
    const { bat, bowl } = state;
    if (bat < 0 && bowl < 0) { out.replaceChildren(empty('Pick a batter, a bowler, or both.')); return; }
    if (bat >= 0 && bowl >= 0) {
      const r = duels(bat, 'bat').find((x) => x.o === bowl);
      out.replaceChildren(card(`${playerName(bat)} v ${playerName(bowl)}`, r ? [tiles([['Balls', r.balls], ['Runs', r.runs], ['Dismissals', r.outs], ['Strike rate', fmt(r.sr, 1)], ['Dot %', fmt(r.dotPct, 1)], ['4s / 6s', `${r.fours} / ${r.sixes}`]]), r.balls < 30 ? note(`Only ${r.balls} balls: far too few to call this a pattern.`) : null] : empty('They have not faced each other.')));
    } else {
      const p = bat >= 0 ? bat : bowl, kind = bat >= 0 ? 'bat' : 'bowl';
      out.replaceChildren(card(`${playerName(p)}: all matchups`, table(duelColumns(kind === 'bat' ? 'Bowler' : 'Batter'), duels(p, kind), { sort: 'balls', limit: 20, csv: 'matchups' })));
    }
  };
  const label = h('p');
  const paint = () => label.replaceChildren(
    state.bat >= 0 ? h('button', { onclick: () => { state.bat = -1; paint(); draw(); } }, `Batter: ${playerName(state.bat)} ✕`) : '', ' ',
    state.bowl >= 0 ? h('button', { onclick: () => { state.bowl = -1; paint(); draw(); } }, `Bowler: ${playerName(state.bowl)} ✕`) : '');
  paint(); draw();
  return page('Matchups', 'Batter against bowler, from every ball they have contested.',
    grid(card(null, picker('Batter', (i) => { state.bat = i; paint(); draw(); })), card(null, picker('Bowler', (i) => { state.bowl = i; paint(); draw(); }))), label, out);
}
