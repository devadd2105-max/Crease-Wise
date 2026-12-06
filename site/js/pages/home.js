import { champion, pointsTable, resultText } from '../engine.js';
import { ctx, h, page, card, grid, note, empty, tiles, table, team, playerLink, matchLink, dateText, signed, store } from '../ui.js';

export const capRows = (map, key, n, tie) => [...map].map(([p, s]) => ({ p, ...s })).filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key] || tie(a, b)).slice(0, n);
export const orange = (agg, n) => capRows(agg.bat, 'runs', n, (a, b) => (b.sr || 0) - (a.sr || 0));
export const purple = (agg, n) => capRows(agg.bowl, 'wkts', n, (a, b) => (a.econ || 99) - (b.econ || 99));

export const pointsColumns = (movement) => [
  { key: 'pos', label: '#', num: true },
  { key: 'team', label: 'Team', render: (r) => team(r.team, { full: true }) },
  { key: 'p', label: 'P', num: true }, { key: 'w', label: 'W', num: true }, { key: 'l', label: 'L', num: true },
  { key: 'nr', label: 'NR', num: true, title: 'No result or abandoned' },
  { key: 'pts', label: 'Pts', num: true },
  { key: 'nrr', label: 'NRR', num: true, d: 3, render: (r) => signed(r.nrr), title: 'Net run rate' },
  ...(movement ? [movement] : []),
];

export const matchRow = (m) => h('a', { class: 'matchrow', href: `#/match/${m.id}` },
  h('span', {}, dateText(m.date), h('small', {}, m.stage === 'League' ? `Match ${m.no ?? ''}` : m.stage)),
  h('span', {}, team(m.teams[0], { link: false }), ' v ', team(m.teams[1], { link: false }), h('small', {}, resultText(ctx.db, m))),
  h('span', {}, m.inns.map((i) => `${i.team} ${i.score[0]}/${i.score[1]}`).join('  ')));

export default function home() {
  const { db } = ctx;
  const season = db.seasons.at(-1);
  const agg = ctx.agg({ from: season, to: season });
  const champ = champion(db, season);
  const games = db.matches.filter((m) => m.season === season);
    const recent = store.get('recent', []);
  const watch = store.get('watch', []);
  const o = orange(agg, 5), p = purple(agg, 5);

  return page('CreaseWise', `Every IPL ball from ${db.seasons[0]} to ${season}, turned into analysis. This is an archive, not a live score service: the latest match here was played on ${dateText(db.meta.latest)}.`,
    tiles([
      champ ? [`${season} champions`, db.teams[champ.winner].name, `beat ${db.teams[champ.runnerUp].name} in the final`] : null,
      o[0] ? ['Orange Cap', db.players[o[0].p], `${o[0].runs} runs`] : null,
      p[0] ? ['Purple Cap', db.players[p[0].p], `${p[0].wkts} wickets`] : null,
    ]),
    grid(
      card(`${season} league table`, table(pointsColumns(), pointsTable(db, season).map((r, i) => ({ ...r, pos: i + 1 }))), note(h('a', { href: `#/season/${season}` }, 'Full season view'))),
      card('Latest matches', [...games].slice(-6).reverse().map(matchRow), note(h('a', { href: '#/matches' }, 'All matches'))),
    ),
    grid(
      card(`Orange Cap, ${season}`, table([{ key: 'p', label: 'Batter', render: (r) => playerLink(r.p) }, { key: 'inns', label: 'Inns', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'sr', label: 'SR', num: true, d: 1 }], o)),
      card(`Purple Cap, ${season}`, table([{ key: 'p', label: 'Bowler', render: (r) => playerLink(r.p) }, { key: 'inns', label: 'Inns', num: true }, { key: 'wkts', label: 'Wkts', num: true }, { key: 'econ', label: 'Econ', num: true, d: 2 }], p)),
    ),
    watch.length || recent.length ? grid(
      watch.length ? card('Watchlist', h('div', { class: 'chips' }, watch.map((w) => h('a', { class: 'chip', href: w.href }, w.label)))) : null,
      recent.length ? card('Recently viewed', h('div', { class: 'chips' }, recent.map((r) => h('a', { class: 'chip', href: r.href }, r.title)))) : null,
    ) : null,
  );
}
