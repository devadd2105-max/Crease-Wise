import { venueStats, div } from '../engine.js';
import { ctx, h, fill, page, card, grid, note, empty, tiles, table, team, playerLink, venueLink, venueBySlug, filterBar, fmt, select, venueOpts } from '../ui.js';
import { barChart } from '../charts.js';
import { matchRow, orange, purple } from './home.js';
import { weatherCard } from './weather.js';

const pct = (a, b) => (b ? (100 * a) / b : null);

export function venuesPage() {
  const { db } = ctx;
  const rows = db.venues.map((v, i) => { const s = venueStats(db, i); return { i, city: v.city, matches: s.matches, avgFirst: s.avgFirst, chase: pct(s.chaseWins, s.decided), sixes: s.matches ? s.sixes / s.matches : null }; });
  const pick = { a: '', b: '' };
  const out = h('div');
  const compare = () => {
    if (pick.a === '' || pick.b === '') { out.replaceChildren(empty('Pick two grounds.')); return; }
    const A = venueStats(db, +pick.a), B = venueStats(db, +pick.b);
    const row = (label, fn) => ({ label, a: fn(A), b: fn(B) });
    out.replaceChildren(table([{ key: 'label', label: 'Measure' }, { key: 'a', label: db.venues[+pick.a].name, num: true }, { key: 'b', label: db.venues[+pick.b].name, num: true }],
      [row('Matches', (s) => s.matches), row('Average first innings', (s) => fmt(s.avgFirst, 1)), row('Average second innings', (s) => fmt(s.avgSecond, 1)), row('Chasing side won %', (s) => fmt(pct(s.chaseWins, s.decided), 1)), row('Sixes per match', (s) => fmt(s.sixes / (s.matches || 1), 1)), row('Fours per match', (s) => fmt(s.fours / (s.matches || 1), 1)), row('Highest total', (s) => s.high?.runs ?? '–')]));
  };
  compare();
  const opts = venueOpts('Choose');
  return page('Venues', 'Grounds that were renamed are combined. Includes grounds used outside India.',
    card('All grounds', table([
      { key: 'i', label: 'Ground', value: (r) => db.venues[r.i].name, render: (r) => venueLink(r.i) }, { key: 'city', label: 'City' },
      { key: 'matches', label: 'Matches', num: true }, { key: 'avgFirst', label: 'Avg 1st inns', num: true, d: 1 }, { key: 'chase', label: 'Chasing won %', num: true, d: 1 }, { key: 'sixes', label: 'Sixes / match', num: true, d: 1 },
    ], rows, { sort: 'matches', csv: 'venues' })),
    card('Compare two grounds', h('div', { class: 'filters' }, select('Ground one', opts, '', (v) => { pick.a = v; compare(); }), select('Ground two', opts, '', (v) => { pick.b = v; compare(); })), h('div', { class: 'scroll' }, out)));
}

export function venuePage([name]) {
  const { db } = ctx;
  const vi = venueBySlug(name);
  if (vi < 0) return page('Ground not found', null, empty('No such ground.'));
  const v = db.venues[vi];
  const f = { from: '' };
  const out = h('div');
  const draw = () => {
    const s = venueStats(db, vi, f.from ? +f.from : null);
    if (!s.matches) { out.replaceChildren(empty('No matches here since that season.')); return; }
    const agg = ctx.agg({ venue: vi, from: f.from });
    const phases = ['powerplay', 'middle', 'death'].map((phase) => {
      const a = ctx.agg({ venue: vi, from: f.from, phase }), all = ctx.agg({ from: f.from, phase });
      const rr = (m) => { const t = [...m.teams.values()]; return div(t.reduce((x, y) => x + y.runs, 0), t.reduce((x, y) => x + y.balls, 0), 6); };
      return { here: rr(a), all: rr(all) };
    });
    const kinds = new Map();
    db.matches.forEach((m, mi) => { if (m.venue !== vi || (f.from && m.season < +f.from)) return; db.balls[mi].forEach((inn) => inn.forEach(([, row]) => row.forEach((x) => (x[5] || []).forEach((w) => { const k = db.wkinds[w[0]]; if (!k.startsWith('retired')) kinds.set(k, (kinds.get(k) || 0) + 1); })))); });
    const side = db.matches.filter((m) => m.venue === vi && (!f.from || m.season >= +f.from));
    const buckets = [['<130', 0, 130], ['130–149', 130, 150], ['150–169', 150, 170], ['170–189', 170, 190], ['190–209', 190, 210], ['210+', 210, 999]];
    fill(out,
      tiles([['Matches', s.matches], ['Avg first innings', fmt(s.avgFirst, 0), `${s.first.length} full games`], ['Avg second innings', fmt(s.avgSecond, 0)],
        ['Batting first won', `${fmt(pct(s.batFirstWins, s.decided), 0)}%`, `${s.batFirstWins} of ${s.decided}`], ['Chasing won', `${fmt(pct(s.chaseWins, s.decided), 0)}%`],
        ['Toss winners chose to field', `${fmt(pct(s.tossFieldFirst, s.matches), 0)}%`], ['Toss winner won match', `${fmt(pct(s.tossWinnerWins, s.decided), 0)}%`],
        ['Highest total', s.high?.runs ?? '–', s.high?.team], ['Lowest completed total', s.low?.runs ?? '–', s.low?.team]]),
      s.matches < 10 ? note(`Only ${s.matches} matches here: read these figures with caution.`) : null,
      grid(
        card('Scoring rate by phase', barChart({ name: `${v.name} phases`, categories: ['Overs 1–6', 'Overs 7–15', 'Overs 16–20'], series: [{ name: 'This ground', values: phases.map((p) => p.here) }, { name: 'All grounds', values: phases.map((p) => p.all) }], yLabel: 'Runs per over' })),
        card('First-innings totals', barChart({ name: `${v.name} totals`, categories: buckets.map((b) => b[0]), series: [{ name: 'Matches', values: buckets.map(([, lo, hi]) => s.first.filter((t) => t >= lo && t < hi).length) }] })),
        card('How wickets fall', barChart({ name: `${v.name} dismissals`, categories: [...kinds.keys()], series: [{ name: 'Wickets', values: [...kinds.values()] }] })),
        card('Most runs here', table([{ key: 'p', label: 'Batter', render: (r) => playerLink(r.p) }, { key: 'inns', label: 'Inns', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'sr', label: 'SR', num: true, d: 1 }], orange(agg, 10))),
        card('Most wickets here', table([{ key: 'p', label: 'Bowler', render: (r) => playerLink(r.p) }, { key: 'inns', label: 'Inns', num: true }, { key: 'wkts', label: 'Wkts', num: true }, { key: 'econ', label: 'Econ', num: true, d: 2 }], purple(agg, 10))),
        card('Recent matches', side.slice(-6).reverse().map(matchRow)),
      ));
  };
  draw();
  return page(v.name, v.city || null, filterBar(f, ['from'], draw), out, weatherCard(v),
    note('Pitch type, boundary size and dew readings are not in the data, so they are not shown or guessed.'));
}
