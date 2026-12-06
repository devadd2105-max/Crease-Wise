import { pointsTable, champion, teamRecord, headToHead, PHASES } from '../engine.js';
import { ctx, h, page, card, grid, note, empty, tiles, table, team, playerLink, venueLink, tabbed, select, teamOpts, seasonOptions, filterBar, watchButton, fmt, form, signed } from '../ui.js';
import { lineChart, barChart } from '../charts.js';
import { matchRow } from './home.js';

const titles = (id) => ctx.db.seasons.filter((s) => champion(ctx.db, s)?.winner === id);
// Official franchise sites, linked only. MI and KKR are absent because their terms require permission to link.
const SITES = {
  CSK: 'https://www.chennaisuperkings.com/', RCB: 'https://www.royalchallengers.com/', DC: 'https://www.delhicapitals.in/',
  GT: 'https://www.gujarattitansipl.com/', SRH: 'https://www.sunrisershyderabad.in/', LSG: 'https://www.lucknowsupergiants.in/',
  PBKS: 'https://www.punjabkingsipl.in/', RR: 'https://www.rajasthanroyals.com/',
};

const finals = (id) => ctx.db.matches.filter((m) => m.stage === 'Final' && m.teams.includes(id)).length;

export function teamsPage() {
  const { db } = ctx;
  const current = new Set(db.matches.filter((m) => m.season === db.seasons.at(-1)).flatMap((m) => m.teams));
  const rows = Object.keys(db.teams).map((id) => ({ id, ...teamRecord(db, id), titles: titles(id).length, finals: finals(id), active: current.has(id) })).filter((r) => r.p);
  const cols = [
    { key: 'id', label: 'Team', value: (r) => db.teams[r.id].name, render: (r) => team(r.id, { full: true }) },
    { key: 'p', label: 'Played', num: true }, { key: 'w', label: 'Won', num: true }, { key: 'l', label: 'Lost', num: true },
    { key: 'winPct', label: 'Win %', num: true, d: 1 }, { key: 'titles', label: 'Titles', num: true }, { key: 'finals', label: 'Finals', num: true },
  ];
  return page('Teams', 'Renamed franchises are combined under their current name. Ties settled by a super over count as wins and losses.',
    card('Playing now', table(cols, rows.filter((r) => r.active), { sort: 'winPct', csv: 'teams' })),
    card('Former franchises', table(cols, rows.filter((r) => !r.active), { sort: 'winPct' })),
    note(h('a', { href: '#/h2h' }, 'Head to head between any two teams')));
}

function phaseRows(id, from, to) {
  return ['powerplay', 'middle', 'death'].map((phase) => {
    const agg = ctx.agg({ from, to, phase });
    const t = agg.teams.get(id) || {};
    const league = [...agg.teams.values()];
    const total = (k) => league.reduce((a, x) => a + x[k], 0);
    return {
      phase: { powerplay: 'Overs 1–6', middle: 'Overs 7–15', death: 'Overs 16–20' }[phase],
      batRR: t.balls ? (t.runs * 6) / t.balls : null, lgRR: (total('runs') * 6) / (total('balls') || 1),
      batW: t.inns ? t.wkts / t.inns : null,
      bowlRR: t.cBalls ? (t.cRuns * 6) / t.cBalls : null, bowlW: t.cInns ? t.cWkts / t.cInns : null,
    };
  });
}

export function teamPage([id]) {
  const { db } = ctx;
  const info = db.teams[id];
  if (!info) return page('Team not found', null, empty('No such team.'));
  const mine = db.matches.filter((m) => m.teams.includes(id));
  const seasons = [...new Set(mine.map((m) => m.season))];
  const rec = teamRecord(db, id);
  const f = { from: seasons.at(-1), to: seasons.at(-1) };

  const overview = () => {
    const bySeason = seasons.map((s) => {
      const tbl = pointsTable(db, s), i = tbl.findIndex((r) => r.team === id), ch = champion(db, s);
      return { season: s, pos: i + 1, ...tbl[i], finish: ch?.winner === id ? 'Champions' : ch?.runnerUp === id ? 'Runners-up' : db.matches.some((m) => m.season === s && m.stage !== 'League' && m.teams.includes(id)) ? 'Playoffs' : 'League stage' };
    }).reverse();
    const opponents = Object.keys(db.teams).filter((o) => o !== id).map((o) => ({ o, ...headToHead(db, id, o) })).filter((r) => r.played);
    return [
      card('Season by season', table([
        { key: 'season', label: 'Season', num: true, render: (r) => h('a', { href: `#/season/${r.season}` }, r.season) },
        { key: 'pos', label: 'League position', num: true }, { key: 'w', label: 'W', num: true }, { key: 'l', label: 'L', num: true },
        { key: 'pts', label: 'Pts', num: true }, { key: 'nrr', label: 'NRR', num: true, render: (r) => signed(r.nrr) }, { key: 'finish', label: 'Finish' },
      ], bySeason, { csv: `${id}-seasons` })),
      grid(
        card('Recent form', form(mine.slice(-10).map((m) => (!m.winner ? 'N' : m.winner === id ? 'W' : 'L'))), mine.slice(-5).reverse().map(matchRow)),
        card('Against each opponent', table([
          { key: 'o', label: 'Opponent', render: (r) => h('a', { href: `#/h2h/${id}/${r.o}` }, db.teams[r.o].name) },
          { key: 'played', label: 'P', num: true }, { key: 'a', label: 'W', num: true }, { key: 'b', label: 'L', num: true },
        ], opponents, { sort: 'played' })),
      ),
    ];
  };

  const squad = () => {
    const out = h('div');
    const draw = () => {
      const agg = ctx.agg({ ...f, team: id });
      const ids = new Set([...agg.bat.keys(), ...agg.bowl.keys()]);
      const rows = [...ids].map((p) => { const b = agg.bat.get(p), w = agg.bowl.get(p); return { p, m: b?.matches ?? w?.matches ?? 0, runs: b?.runs ?? 0, sr: b?.sr, wkts: w?.wkts ?? 0, econ: w?.econ }; });
      out.replaceChildren(card('Players who appeared', table([
        { key: 'p', label: 'Player', value: (r) => db.players[r.p], render: (r) => playerLink(r.p) },
        { key: 'm', label: 'Matches', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'sr', label: 'SR', num: true, d: 1 },
        { key: 'wkts', label: 'Wkts', num: true }, { key: 'econ', label: 'Econ', num: true, d: 2 },
      ], rows, { sort: 'm', csv: `${id}-squad` }), note('Everyone who played at least once, not the registered squad: the data source does not list unused players, roles or captains.')));
    };
    draw();
    return [filterBar(f, ['from', 'to'], draw), out];
  };

  const analytics = () => {
    const out = h('div');
    const draw = () => {
      const rows = phaseRows(id, f.from, f.to);
      const inRange = (m) => (!f.from || m.season >= +f.from) && (!f.to || m.season <= +f.to);
      const r = teamRecord(db, id, inRange);
      const agg = ctx.agg({ ...f, team: id });
      const runs = [...agg.bat.values()].reduce((a, s) => a + s.runs, 0);
      const top = [...agg.bat.values()].map((s) => s.runs).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
      const pct = (x) => (x[1] ? `${fmt((100 * x[0]) / x[1], 0)}%` : '–');
      out.replaceChildren(
        tiles([['Batting first', pct(r.batFirst), `${r.batFirst[0]} of ${r.batFirst[1]} won`], ['Chasing', pct(r.chase), `${r.chase[0]} of ${r.chase[1]} won`],
          ['Close finishes', pct(r.close), `${r.close[0]} of ${r.close[1]}; within 10 runs, 3 wickets or a tie`], ['Top three share', runs ? `${fmt((100 * top) / runs, 0)}%` : '–', 'of runs from the bat by the three leading scorers']]),
        grid(
          card('Phases', table([
            { key: 'phase', label: 'Phase' }, { key: 'batRR', label: 'Scoring rate', num: true, d: 2 }, { key: 'lgRR', label: 'League rate', num: true, d: 2 },
            { key: 'batW', label: 'Wkts lost / inns', num: true, d: 2 }, { key: 'bowlRR', label: 'Conceding rate', num: true, d: 2 }, { key: 'bowlW', label: 'Wkts taken / inns', num: true, d: 2 },
          ], rows)),
          card('Scoring against conceding, by phase', barChart({ name: `${id} phase rates`, categories: rows.map((x) => x.phase), series: [{ name: 'Scored per over', values: rows.map((x) => x.batRR) }, { name: 'Conceded per over', values: rows.map((x) => x.bowlRR) }] })),
        ));
    };
    draw();
    return [filterBar(f, ['from', 'to'], draw), out];
  };

  const grounds = () => {
    const by = new Map();
    for (const m of mine) {
      const r = by.get(m.venue) || { v: m.venue, p: 0, w: 0, l: 0 };
      r.p++; if (m.winner === id) r.w++; else if (m.winner) r.l++;
      by.set(m.venue, r);
    }
    return card('Record by ground', table([
      { key: 'v', label: 'Ground', value: (r) => db.venues[r.v].name, render: (r) => venueLink(r.v) },
      { key: 'p', label: 'P', num: true }, { key: 'w', label: 'W', num: true }, { key: 'l', label: 'L', num: true },
      { key: 'pct', label: 'Win %', num: true, d: 1, value: (r) => (r.w + r.l ? (100 * r.w) / (r.w + r.l) : null) },
    ], [...by.values()], { sort: 'p', csv: `${id}-grounds` }));
  };

  return page(info.name, h('span', {}, team(id, { link: false }), ` · ${seasons[0]}–${seasons.at(-1)}`, info.aliases.length > 1 ? ` · also played as ${info.aliases.filter((a) => a !== info.name).join(', ')}` : '', ' ', watchButton('team', id, info.name),
    SITES[id] ? [' ', h('a', { class: 'chip', href: SITES[id], target: '_blank', rel: 'noopener' }, 'Official site ↗')] : null),
    tiles([['Matches', rec.p], ['Won', rec.w], ['Lost', rec.l], ['Win %', fmt(rec.winPct, 1)], ['Titles', titles(id).length, titles(id).join(', ')], ['Finals', finals(id)]]),
    tabbed([['over', 'Overview', overview], ['squad', 'Players', squad], ['an', 'Analytics', analytics], ['ven', 'Grounds', grounds]], 'over'));
}

export function h2hPage([a = 'CSK', b = 'MI']) {
  const { db } = ctx;
  const pick = (x, y) => { location.hash = `#/h2h/${x}/${y}`; };
  const opts = teamOpts('').slice(1);
  const bar = h('div', { class: 'filters' }, select('Team one', opts, a, (v) => pick(v, b)), select('Team two', opts, b, (v) => pick(a, v)));
  if (a === b || !db.teams[a] || !db.teams[b]) return page('Head to head', null, bar, empty('Pick two different teams.'));
  const r = headToHead(db, a, b);
  const list = r.games.map((x) => x.m);
  const side = (id) => {
    const rec = teamRecord(db, id), rates = phaseRows(id, '', '');
    const pct = (x) => (x[1] ? (100 * x[0]) / x[1] : null);
    return [rec.p, rec.winPct, titles(id).length, finals(id), pct(rec.batFirst), pct(rec.chase), ...rates.map((x) => x.batRR), ...rates.map((x) => x.bowlRR)];
  };
  const A = side(a), B = side(b);
  const measures = ['Matches', 'Win %', 'Titles', 'Finals', 'Won batting first %', 'Won chasing %', 'Scored per over, 1–6', 'Scored per over, 7–15', 'Scored per over, 16–20', 'Conceded per over, 1–6', 'Conceded per over, 7–15', 'Conceded per over, 16–20'];
  const show = (v) => (v == null ? '–' : Number.isInteger(v) ? v : fmt(v, 2));
  const compare = card('All-time, side by side', table([{ key: 'label', label: 'Measure' }, { key: 'a', label: a, num: true, render: (x) => show(x.a) }, { key: 'b', label: b, num: true, render: (x) => show(x.b) }],
    measures.map((label, i) => ({ label, a: A[i], b: B[i] })), { csv: `${a}-${b}` }), note('Figures against all opponents. Phase rates span different eras for older franchises.'));
  const totals = new Map(), wkts = new Map();
  for (const { mi, m } of r.games) {
    db.balls[mi].forEach((inn) => inn.forEach(([, row]) => row.forEach((x) => {
      totals.set(x[0], (totals.get(x[0]) || 0) + x[3]);
      const n = (x[5] || []).filter((w) => ['bowled', 'caught', 'lbw', 'stumped', 'caught and bowled', 'hit wicket'].includes(db.wkinds[w[0]])).length;
      if (n) wkts.set(x[1], (wkts.get(x[1]) || 0) + n);
    })));
  }
  const top = (map, label) => table([{ key: 'p', label: 'Player', render: (x) => playerLink(x.p) }, { key: 'v', label, num: true }], [...map].map(([p, v]) => ({ p, v })).sort((x, y) => y.v - x.v).slice(0, 8));
  return page(`${db.teams[a].name} v ${db.teams[b].name}`, 'Compare two teams, and see every time they have met.', bar,
    r.played ? [
      tiles([['Played', r.played], [`${a} wins`, r.a], [`${b} wins`, r.b], ['No result', r.none]]),
      grid(card('Most runs in this fixture', top(totals, 'Runs')), card('Most wickets in this fixture', top(wkts, 'Wkts'))),
      card('Meetings', list.slice().reverse().slice(0, 10).map(matchRow), list.length > 10 ? note(`Latest 10 of ${list.length} meetings.`) : null),
      compare,
    ] : [empty('These two have never met.'), compare]);
}
