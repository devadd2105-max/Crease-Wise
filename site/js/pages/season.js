import { champion, pointsTable } from '../engine.js';
import { ctx, h, page, card, grid, note, empty, tiles, table, team, playerLink, matchLink, tabbed, select, seasonOptions, fmt, int } from '../ui.js';
import { lineChart, barChart } from '../charts.js';
import { orange, purple, capRows, pointsColumns, matchRow } from './home.js';

export function seasonStats(s) {
  const { db } = ctx;
  const games = db.matches.filter((m) => m.season === s);
  const agg = ctx.agg({ from: s, to: s });
  const full = games.filter((m) => m.inns.length === 2 && !m.method && m.overs === 20);
  const sum = (it, k) => [...it].reduce((a, x) => a + x[k], 0);
  const decided = full.filter((m) => m.winner);
  return {
    season: s, games: games.length, champ: champion(db, s),
    avgFirst: full.length ? full.reduce((a, m) => a + m.inns[0].score[0], 0) / full.length : null,
    rr: (sum(agg.teams.values(), 'runs') * 6) / (sum(agg.teams.values(), 'balls') || 1),
    sixes: sum(agg.bat.values(), 'sixes'), fours: sum(agg.bat.values(), 'fours'),
    big: games.flatMap((m) => m.inns).filter((i) => i.score[0] >= 200).length,
    hundreds: sum(agg.bat.values(), 'hundreds'),
    chasePct: decided.length ? (100 * decided.filter((m) => m.winner === m.inns[1].team).length) / decided.length : null,
  };
}

export function seasonsPage() {
  const rows = [...ctx.db.seasons].reverse().map(seasonStats);
  const asc = [...rows].reverse();
  const trend = (name, key, label) => card(label, lineChart({ name, series: [{ name: label, points: asc.map((r) => [r.season, +(r[key] ?? 0).toFixed(2)]) }], xLabel: 'Season' }));
  return page('Seasons', 'How the league has changed, season by season.',
    card('All seasons', table([
      { key: 'season', label: 'Season', num: true, render: (r) => h('a', { href: `#/season/${r.season}` }, r.season) },
      { key: 'champ', label: 'Champions', value: (r) => r.champ?.winner, render: (r) => (r.champ ? team(r.champ.winner, { full: true }) : '–') },
      { key: 'games', label: 'Matches', num: true },
      { key: 'avgFirst', label: 'Avg 1st inns', num: true, d: 1 }, { key: 'rr', label: 'Run rate', num: true, d: 2 },
      { key: 'sixes', label: 'Sixes', num: true }, { key: 'big', label: '200+ totals', num: true }, { key: 'hundreds', label: '100s', num: true },
      { key: 'chasePct', label: 'Chasing side won %', num: true, d: 1 },
    ], rows, { csv: 'seasons' }), note(h('a', { href: '#/season-compare' }, 'Compare two seasons side by side'))),
    grid(trend('Run rate by season', 'rr', 'Runs per over'), trend('Average first innings', 'avgFirst', 'Average first-innings total'), trend('Sixes by season', 'sixes', 'Sixes hit'), trend('200+ totals by season', 'big', 'Totals of 200 or more')),
  );
}

export function comparePage(_, q) {
  const { db } = ctx;
  const pick = { a: +(q.a || db.seasons.at(-2)), b: +(q.b || db.seasons.at(-1)) };
  const out = h('div');
  const draw = () => {
    ctx.setQuery(pick);
    const A = seasonStats(pick.a), B = seasonStats(pick.b);
    const row = (label, k, d = 0) => ({ label, a: A[k], b: B[k], d });
    const cell = (v, d) => (v == null ? '–' : fmt(v, d));
    out.replaceChildren(card(null, table([
      { key: 'label', label: 'Measure' },
      { key: 'a', label: String(pick.a), num: true, render: (r) => cell(r.a, r.d) },
      { key: 'b', label: String(pick.b), num: true, render: (r) => cell(r.b, r.d) },
    ], [row('Matches', 'games'), row('Average first innings', 'avgFirst', 1), row('Runs per over', 'rr', 2), row('Fours', 'fours'), row('Sixes', 'sixes'), row('200+ totals', 'big'), row('Hundreds', 'hundreds'), row('Chasing side won %', 'chasePct', 1)]),
    note('Champions: ', pick.a, ' ', A.champ ? team(A.champ.winner) : '–', ', ', pick.b, ' ', B.champ ? team(B.champ.winner) : '–')));
  };
  draw();
  const opt = seasonOptions('').slice(1);
  return page('Compare seasons', null, h('div', { class: 'filters' }, select('First season', opt, pick.a, (v) => { pick.a = +v; draw(); }), select('Second season', opt, pick.b, (v) => { pick.b = +v; draw(); })), out);
}

function tableTab(s) {
  const { db } = ctx;
  const league = db.matches.filter((m) => m.season === s && m.stage === 'League' && !m.void);
  const dates = [...new Set(league.map((m) => m.date))];
  const out = h('div');
  let upto = dates.length - 1;
  const draw = () => {
    const latest = upto === dates.length - 1;
    const rows = pointsTable(db, s, { upto: latest ? null : dates[upto] }).map((r, i) => ({ ...r, pos: i + 1 }));
    const before = upto > 0 ? pointsTable(db, s, { upto: dates[upto - 1] }) : [];
    const move = { key: 'move', label: 'Moved', value: (r) => { const i = before.findIndex((x) => x.team === r.team); return i < 0 ? 0 : i + 1 - r.pos; }, num: true, render: (r) => { const i = before.findIndex((x) => x.team === r.team); const d = i < 0 ? 0 : i + 1 - r.pos; return d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${-d}` : '–'; } };
    out.replaceChildren(
      h('p', {}, latest ? (champion(db, s) ? 'Final league table' : 'League table so far') : `Table after matches on ${dates[upto]}`),
      table([...pointsColumns(latest ? null : move), { key: 'form', label: 'Last five', value: (r) => r.form.slice(-5).join(''), render: (r) => h('span', { class: 'form' }, r.form.slice(-5).map((x) => h('b', { class: x }, x))) }], rows, { csv: `table-${s}`, mark: (r) => r.pos <= 4 }));
  };
  draw();
  const teams = pointsTable(db, s);
  const progress = teams.slice(0, 4).map((t) => ({ name: t.team, points: dates.map((d, i) => [i + 1, pointsTable(db, s, { upto: d }).find((x) => x.team === t.team)?.pts ?? 0]) }));
  return [
    card('League table',
      h('label', { class: 'field' }, 'Time machine: drag to any match day', h('input', { type: 'range', min: 0, max: dates.length - 1, value: upto, oninput: (e) => { upto = +e.target.value; draw(); } })),
      out, note('Net run rate counts a side bowled out as using its full overs; rain-revised matches use the revised target and overs. Washed-out games with no data file are added to the final table only, because their dates are unknown.')),
    card('Points through the season: current top four', lineChart({ name: `Points progression ${s}`, series: progress, xLabel: 'Match day', yLabel: 'Points' })),
  ];
}

const capTable = (rows, cols, name) => table([{ key: 'p', label: 'Player', value: (r) => ctx.db.players[r.p], render: (r) => playerLink(r.p) }, ...cols], rows, { csv: name, limit: 10 });

function capsTab(s) {
  const agg = ctx.agg({ from: s, to: s });
  const { db } = ctx;
  const o = orange(agg, 30), p = purple(agg, 30);
  const games = db.matches.filter((m) => m.season === s);
  const dates = [...new Set(games.map((m) => m.date))];
  // cumulative race for the final top five
  const race = (list, key, pick) => {
    const lines = list.slice(0, 4).map((r) => ({ id: r.p, name: db.players[r.p], total: 0, points: [] }));
    dates.forEach((d, i) => {
      for (const m of games.filter((x) => x.date === d)) {
        const mi = db.matchById.get(m.id);
        db.balls[mi].forEach((inn) => inn.forEach(([, row]) => row.forEach((b) => lines.forEach((l) => { l.total += pick(b, l.id); }))));
      }
      lines.forEach((l) => l.points.push([i + 1, l.total]));
    });
    return lineChart({ name: `${key} race ${s}`, series: lines, xLabel: 'Match day', yLabel: key });
  };
  const wk = new Set(['bowled', 'caught', 'lbw', 'stumped', 'caught and bowled', 'hit wicket'].map((k) => db.wkinds.indexOf(k)));
  const field = [...agg.field].map(([p2, f]) => ({ p: p2, ...f }));
  const mvp = new Map();
  for (const m of games) for (const p2 of m.pom) mvp.set(p2, (mvp.get(p2) || 0) + 1);
  return [
    grid(
      card('Orange Cap: most runs', capTable(o, [{ key: 'runs', label: 'Runs', num: true }, { key: 'avg', label: 'Avg', num: true, d: 1 }, { key: 'sr', label: 'SR', num: true, d: 1 }], `orange-${s}`), note('Ties go to the higher strike rate.')),
      card('Purple Cap: most wickets', capTable(p, [{ key: 'wkts', label: 'Wkts', num: true }, { key: 'econ', label: 'Econ', num: true, d: 2 }, { key: 'best', label: 'Best', value: (r) => r.best }], `purple-${s}`), note('Ties go to the better economy rate.')),
      card('Orange Cap race', race(o, 'Runs', (b, id) => (b[0] === id ? b[3] : 0))),
      card('Purple Cap race', race(p, 'Wickets', (b, id) => (b[1] === id ? (b[5] || []).filter((w) => wk.has(w[0])).length : 0))),
      card('Most sixes', capTable(capRows(agg.bat, 'sixes', 30, (a, b) => (b.sr || 0) - (a.sr || 0)), [{ key: 'sixes', label: 'Sixes', num: true }, { key: 'fours', label: 'Fours', num: true }], `sixes-${s}`)),
      card('Fielding', capTable(field.sort((a, b) => b.catches + b.stumpings - a.catches - a.stumpings).slice(0, 20), [{ key: 'catches', label: 'Catches', num: true }, { key: 'stumpings', label: 'Stumpings', num: true }, { key: 'runouts', label: 'Run-out involvements', num: true }], `fielding-${s}`), note('Substitute fielders are included where the data names them.')),
      card('Player of the match awards', capTable([...mvp].map(([p2, n]) => ({ p: p2, n })).sort((a, b) => b.n - a.n), [{ key: 'n', label: 'Awards', num: true }], `pom-${s}`)),
    ),
    note('Computed from ball-by-ball data. Official season awards decided by panels are not in the source and are not shown.'),
  ];
}

export function seasonPage([year]) {
  const s = +year;
  const { db } = ctx;
  if (!db.seasons.includes(s)) return page('Season not found', null, empty('No data for that season.'));
  const stats = seasonStats(s);
  const games = db.matches.filter((m) => m.season === s);
  const agg = ctx.agg({ from: s, to: s });
  const lead = { o: orange(agg, 1)[0], p: purple(agg, 1)[0] };
  return page(`IPL ${s}`, null,
    h('div', { class: 'filters' }, select('Season', seasonOptions('').slice(1), s, (v) => { location.hash = `#/season/${v}`; })),
    tiles([
      stats.champ ? ['Champions', db.teams[stats.champ.winner].name] : null,
      stats.champ ? ['Runners-up', db.teams[stats.champ.runnerUp].name] : null,
      ['Orange Cap', db.players[lead.o.p], `${lead.o.runs} runs`], ['Purple Cap', db.players[lead.p.p], `${lead.p.wkts} wickets`],
      ['Matches', stats.games], ['Runs per over', fmt(stats.rr)],
    ]),
    tabbed([
      ['table', 'Points table', () => tableTab(s)],
      ['caps', 'Caps and leaders', () => capsTab(s)],
      ['play', 'Playoffs', () => card('Knockout matches', games.filter((m) => m.stage !== 'League').map(matchRow))],
      ['all', 'All matches', () => card(null, games.slice().reverse().map(matchRow))],
    ], 'table'),
    note(h('a', { href: `#/sim?season=${s}` }, 'Run what-if scenarios on this season’s table')),
  );
}
