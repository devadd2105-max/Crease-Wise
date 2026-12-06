import { ctx, h, page, card, grid, note, empty, tiles, table, tabbed, store, dateText, download, toCSV, fmt } from '../ui.js';
import { lineChart } from '../charts.js';
import { INDEX } from './player.js';

export function watchPage() {
  const out = h('div');
  const draw = () => {
    const list = store.get('watch', []);
    out.replaceChildren(card(null, list.length ? table([
      { key: 'label', label: 'Name', render: (r) => h('a', { href: r.href }, r.label) }, { key: 'kind', label: 'Type' },
      { key: 'x', label: '', value: () => '', render: (r) => h('button', { onclick: () => { store.set('watch', store.get('watch', []).filter((w) => !(w.kind === r.kind && w.key === r.key))); draw(); } }, 'Remove') },
    ], list) : empty('Nothing yet. Use ☆ Watch on a player or team.')));
  };
  draw();
  const saved = store.get('queries', []), recent = store.get('recent', []);
  const links = (list, key) => (list.length ? h('div', { class: 'chips' }, list.map((x) => h('a', { class: 'chip', href: x.href }, x[key]))) : empty('Nothing yet.'));
  return page('Watchlist', 'Stored only in this browser; there are no accounts.', out, grid(card('Saved queries', links(saved, 'name')), card('Recently viewed', links(recent, 'title'))));
}

const GLOSSARY = [
  ['Batting average', 'Runs ÷ times dismissed. Retired hurt and retired not out do not count as dismissals.'],
  ['Strike rate (batting)', '100 × runs ÷ balls faced. Wides are not balls faced; no-balls are.'],
  ['Economy', '6 × runs conceded ÷ legal balls. Conceded runs include wides and no-balls, not byes or leg-byes.'],
  ['Bowling average', 'Runs conceded ÷ wickets.'],
  ['Bowling strike rate', 'Legal balls ÷ wickets.'],
  ['Bowler’s wicket', 'Bowled, caught, lbw, stumped, caught and bowled, hit wicket.'],
  ['Dot %', 'Batting: balls faced with no run off the bat. Bowling: legal balls with no run charged to the bowler.'],
  ['Boundary %', 'Fours and sixes as a share of balls. Runs marked as not a boundary are excluded.'],
  ['Maiden', 'Six legal balls by one bowler with nothing charged to the bowler.'],
  ['Net run rate', '(runs scored ÷ overs faced) − (runs conceded ÷ overs bowled), league matches. All out counts as the full quota; rain-revised games use the revised target and overs; no-results are ignored.'],
  ['Consistency', '100 ÷ (1 + standard deviation of innings scores ÷ their mean). Higher means scores bunch closer together.'],
  ['Overs notation', '14.3 means 14 overs and 3 balls. Rates are always computed from balls, never from this decimal.'],
];

export function dataPage() {
  const { db, model, quality } = ctx;
  const provenance = () => [
    tiles([['Matches', quality.matches], ['Deliveries', quality.deliveries.toLocaleString('en-IN')], ['Players', quality.players], ['Grounds', quality.venues], ['Latest match', dateText(db.meta.latest)], ['Built', dateText(db.meta.built.slice(0, 10))]]),
    card('Sources', table([{ key: 'what', label: 'Used for' }, { key: 'who', label: 'Source', render: (r) => h('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.who) }, { key: 'licence', label: 'Terms' }], [
      { what: 'Matches, deliveries, players, results', who: 'Cricsheet', url: 'https://cricsheet.org/', licence: 'ODC-BY 1.0, attribution required' },
      { what: 'Forecast near a ground (on request)', who: 'Open-Meteo', url: 'https://open-meteo.com/', licence: 'CC BY 4.0' },
      { what: 'External cross-checking only (nothing is copied)', who: 'ESPNcricinfo Statsguru', url: 'https://www.cricinfo.com/statsguru', licence: 'Link only' },
      { what: 'External cross-checking only (nothing is copied)', who: 'Cricbuzz', url: 'https://www.cricbuzz.com/cricket-stats', licence: 'Link only' },
    ])),
    card('Data checks from the last build', quality.issues.length ? table([{ key: 'match', label: 'Match', render: (r) => (db.matchById.has(r.match) ? h('a', { href: `#/match/${r.match}` }, r.match) : r.match) }, { key: 'level', label: 'Level' }, { key: 'issue', label: 'Note' }], quality.issues, { limit: 15, csv: 'data-checks' }) : empty('No issues recorded.'),
      note(`${quality.abandoned.length} washed-out league fixtures have no data file; they are inferred from each team’s shortfall of games and given one point each.`)),
    card('Export', h('div', { class: 'tools' },
      h('button', { onclick: () => download('matches.csv', toCSV([['id', 'date', 'season', 'stage', 'team1', 'team2', 'venue', 'toss_winner', 'toss_decision', 'winner', 'result'], ...db.matches.map((m) => [m.id, m.date, m.season, m.stage, ...m.teams, db.venues[m.venue].name, ...m.toss, m.winner, m.result])])) }, 'All matches (CSV)'),
      h('button', { onclick: () => download('players.csv', toCSV([['cricsheet_id', 'name'], ...db.players.map((n, i) => [db.pids[i], n])])) }, 'Player ids (CSV)'))),
  ];

  const methods = () => [
    card('Definitions', table([{ key: 't', label: 'Term' }, { key: 'd', label: 'How it is computed', render: (r) => h('div', { style: 'white-space:normal' }, r.d) }], GLOSSARY.map(([t, d]) => ({ t, d })))),
    card('CreaseWise Index', ...Object.entries(INDEX).map(([k, c]) => h('p', {}, h('b', {}, k === 'bat' ? 'Batting: ' : 'Bowling: '), c.parts.map(([, label, w, low]) => `${w * 100}% ${label.toLowerCase()} percentile${low ? ' (lower is better)' : ''}`).join(' + '), `. Needs ${c.min}+ innings.`))),
  ];

  const wp = () => [
    card('How win probability works',
      h('p', {}, `Version ${model.version}. Two logistic regressions, one per innings, on score, wickets in hand, balls left, required rate, target and the scoring level of the previous two seasons. Trained on ${model.trainSeasons[0]}–${model.trainSeasons.at(-1)}, tested on ${model.testSeasons.join(', ')}, which the fit never saw. Version 1.1 started measuring chases against the era’s typical score after a 2026 match showed an implausible jump at the innings break, so the test scores below are not a completely blind trial.`),
      table([{ key: 'i', label: 'Held-out seasons' }, { key: 'n', label: 'Deliveries', num: true }, { key: 'brier', label: 'Brier score', num: true, d: 3 }, { key: 'accuracy', label: 'Favourite won %', num: true, d: 1 }],
        [['innings1', 'First innings'], ['innings2', 'Second innings']].map(([k, i]) => ({ i, ...model.metrics[k], accuracy: model.metrics[k].accuracy * 100 }))),
      note('Brier score: 0 is perfect, 0.25 is what always saying 50% would score.')),
    card('Calibration on held-out seasons', lineChart({ name: 'Calibration', series: [{ name: 'What happened', points: model.calibration.map((c) => [+(c.predicted * 100).toFixed(1), +(c.actual * 100).toFixed(1)]) }, { name: 'Perfect calibration', points: model.calibration.map((c) => [+(c.predicted * 100).toFixed(1), +(c.predicted * 100).toFixed(1)]) }], xLabel: 'Predicted %', yLabel: 'Actual %', yDomain: [0, 100] }),
      note('Where the line sits above the diagonal, the model was too pessimistic about the batting side.')),
    card('What it ignores', h('p', {}, 'Who is batting and bowling, the ground, dew, weather, injuries and Impact Player substitutions.')),
  ];

  const limits = () => card('Known limits', h('ul', {}, [
    'No admin screens or accounts: this is a static site, and data is refreshed by rebuilding it.',
    'No live scores. Cricsheet publishes matches after they finish; the replay view is clearly marked as a replay.',
    'No wagon wheels or pitch maps: the data has no shot direction or pitching position.',
    'No commentary, news or rumours: none is available that may be copied.',
    'No auction prices, salaries, player roles, batting or bowling styles, captains or wicketkeepers unless someone adds a sourced CSV.',
    'No fixtures list for future matches.',
    'Super overs are excluded from all statistics.',
    'Substitutions (including Impact Players) are not analysed separately.',
    'Catches credit the first fielder named; run-outs count every fielder named.',
  ].map((t) => h('li', {}, t))));

  return page('Data and methods', 'Where every number comes from, how it is computed, and what is missing.',
    tabbed([['src', 'Sources and quality', provenance], ['def', 'Definitions', methods], ['wp', 'Win probability', wp], ['lim', 'Limits', limits]], 'src'),
    card('Keyboard', h('p', {}, h('kbd', {}, '/'), ' or ', h('kbd', {}, 'Ctrl K'), ' search · ', h('kbd', {}, 'g'), ' then ', h('kbd', {}, 'h'), ' home, ', h('kbd', {}, 'm'), ' matches, ', h('kbd', {}, 's'), ' seasons, ', h('kbd', {}, 't'), ' teams, ', h('kbd', {}, 'p'), ' players, ', h('kbd', {}, 'v'), ' venues, ', h('kbd', {}, 'r'), ' records, ', h('kbd', {}, 'l'), ' query lab')));
}
