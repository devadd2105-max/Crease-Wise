import { aggregate, emptyFilter, div } from '../engine.js';
import { ctx, h, page, card, grid, note, empty, table, team, playerLink, playerName, venueLink, matchLink, filterBar, numberInput, select, tabbed, store, dateText, oversText } from '../ui.js';
import { barChart } from '../charts.js';
import { batCols, bowlCols } from './player.js';

const playerCol = { key: 'p', label: 'Player', value: (r) => playerName(r.p), render: (r) => playerLink(r.p) };
const rowsOf = (map) => [...map].map(([p, s]) => ({ p, ...s }));

export function recordsPage() {
  const { db } = ctx;
  const f = { from: '', to: '', team: '', venue: '', phase: 'all' };
  let minInns = 20;
  const out = h('div');
  const draw = () => {
    const agg = ctx.agg(f);
    const bat = rowsOf(agg.bat).filter((r) => r.inns), bowl = rowsOf(agg.bowl);
    const lead = (title, rows, key, label, d, asc = false, extra = []) => card(title, table([playerCol, { key, label, num: true, d }, ...extra],
      rows.filter((r) => r[key] != null).sort((a, b) => (asc ? a[key] - b[key] : b[key] - a[key])).slice(0, 25), { sort: key, asc, limit: 10, csv: title }));
    const inns = [{ key: 'inns', label: 'Inns', num: true }];
    const qBat = bat.filter((r) => r.inns >= minInns), qBowl = bowl.filter((r) => r.inns >= minInns);
    const scores = bat.flatMap((r) => r.scores.map((s) => ({ p: r.p, ...s }))).sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, 25);
    const spells = bowl.flatMap((r) => r.log.map((s) => ({ p: r.p, ...s }))).sort((a, b) => b.wkts - a.wkts || a.runs - b.runs).slice(0, 25);
    const when = { key: 'mi', label: 'Match', value: (r) => db.matches[r.mi].date, render: (r) => matchLink(db.matches[r.mi], dateText(db.matches[r.mi].date)) };
    const unfiltered = !f.team && f.phase === 'all';
    const totals = [];
    db.matches.forEach((m) => { if ((f.from && m.season < +f.from) || (f.to && m.season > +f.to) || (f.venue !== '' && m.venue !== +f.venue)) return; m.inns.forEach((i) => { if (!f.team || i.team === f.team) totals.push({ m, team: i.team, runs: i.score[0], wk: i.score[1], balls: i.score[2] }); }); });
    const totalCols = [{ key: 'team', label: 'Team', render: (r) => team(r.team) }, { key: 'runs', label: 'Total', num: true, render: (r) => `${r.runs}/${r.wk}` }, { key: 'balls', label: 'Overs', num: true, render: (r) => oversText(r.balls) }, { key: 'm', label: 'Match', value: (r) => r.m.date, render: (r) => matchLink(r.m) }];
    const margin = (kind) => db.matches.filter((m) => m.by?.[0] === kind && (!f.from || m.season >= +f.from) && (!f.to || m.season <= +f.to) && (!f.team || m.winner === f.team) && (f.venue === '' || m.venue === +f.venue))
      .sort((a, b) => b.by[1] - a.by[1]).slice(0, 10).map((m) => ({ m, v: m.by[1], team: m.winner }));
    out.replaceChildren(tabbed([
      ['bat', 'Batting', () => grid(
        lead('Most runs', bat, 'runs', 'Runs', null, false, inns),
        card('Highest scores', table([playerCol, { key: 'runs', label: 'Runs', num: true, render: (r) => `${r.runs}${r.out ? '' : '*'}` }, { key: 'balls', label: 'Balls', num: true }, when], scores, { limit: 10 })),
        lead(`Best average (${minInns}+ innings)`, qBat, 'avg', 'Avg', 2, false, inns),
        lead(`Best strike rate (${minInns}+ innings)`, qBat, 'sr', 'SR', 1, false, inns),
        lead('Most sixes', bat, 'sixes', 'Sixes', null, false, inns),
        lead('Most fours', bat, 'fours', 'Fours', null, false, inns),
        lead('Most hundreds', bat.filter((r) => r.hundreds), 'hundreds', '100s', null, false, inns),
        lead('Most fifties', bat, 'fifties', '50s', null, false, inns))],
      ['bowl', 'Bowling', () => grid(
        lead('Most wickets', bowl, 'wkts', 'Wkts', null, false, inns),
        card('Best figures', table([playerCol, { key: 'wkts', label: 'Figures', num: true, render: (r) => `${r.wkts}/${r.runs}` }, { key: 'balls', label: 'Overs', num: true, render: (r) => oversText(r.balls) }, when], spells, { limit: 10 })),
        lead(`Best economy (${minInns}+ innings)`, qBowl, 'econ', 'Econ', 2, true, inns),
        lead(`Best bowling average (${minInns}+ innings)`, qBowl, 'avg', 'Avg', 2, true, inns),
        lead(`Best strike rate (${minInns}+ innings)`, qBowl, 'sr', 'SR', 1, true, inns),
        lead('Most dot balls', bowl, 'dots', 'Dots', null, false, inns),
        lead('Most maidens', bowl.filter((r) => r.maidens), 'maidens', 'Maidens', null, false, inns))],
      ['team', 'Teams', () => [unfiltered ? null : note('Team records ignore the phase filter.'), grid(
        card('Highest totals', table(totalCols, totals.slice().sort((a, b) => b.runs - a.runs).slice(0, 20), { limit: 10 })),
        card('Lowest all-out totals', table(totalCols, totals.filter((t) => t.wk >= 10).sort((a, b) => a.runs - b.runs).slice(0, 20), { limit: 10 })),
        card('Biggest wins by runs', table([{ key: 'team', label: 'Winner', render: (r) => team(r.team) }, { key: 'v', label: 'Runs', num: true }, { key: 'm', label: 'Match', render: (r) => matchLink(r.m) }], margin('runs'))),
        card('Biggest wins by wickets', table([{ key: 'team', label: 'Winner', render: (r) => team(r.team) }, { key: 'v', label: 'Wkts', num: true }, { key: 'm', label: 'Match', render: (r) => matchLink(r.m) }], margin('wickets'))))]],
    ], 'bat'));
  };
  draw();
  return page('Records', 'Leaderboards under any filter. Averages and rates need the minimum number of innings you set.',
    h('div', null, filterBar(f, ['from', 'to', 'team', 'venue', 'phase'], draw), h('div', { class: 'filters' }, numberInput('Minimum innings', minInns, (v) => { minInns = v || 1; draw(); }, { min: 1 }))), out,
    note('Cross-check elsewhere: ', h('a', { href: 'https://www.cricinfo.com/statsguru', target: '_blank', rel: 'noopener' }, 'Statsguru'), ' · ',
      h('a', { href: 'https://www.cricbuzz.com/cricket-stats', target: '_blank', rel: 'noopener' }, 'Cricbuzz stats')));
}

const METRICS = {
  bat: [['runs', 'Runs'], ['avg', 'Average'], ['sr', 'Strike rate'], ['boundaryPct', 'Boundary %'], ['dotPct', 'Dot %'], ['sixes', 'Sixes'], ['consistency', 'Consistency']],
  bowl: [['wkts', 'Wickets'], ['econ', 'Economy'], ['avg', 'Average'], ['sr', 'Strike rate'], ['dotPct', 'Dot %'], ['boundaryPct', 'Boundary %']],
};
const LOWER_BETTER = { bat: new Set(['dotPct']), bowl: new Set(['econ', 'avg', 'sr', 'boundaryPct']) };

export function labPage(_, q) {
  const f = { ...emptyFilter() };
  for (const k of ['from', 'to', 'team', 'opponent', 'venue', 'innings', 'phase', 'stage']) if (q[k] != null) f[k] = q[k];
  const o = { kind: q.kind === 'bowl' ? 'bowl' : 'bat', metric: q.metric || (q.kind === 'bowl' ? 'wkts' : 'runs'), min: +(q.min ?? 60), over1: q.over1 ?? '', over2: q.over2 ?? '' };
  const out = h('div'), controls = h('div'), saved = h('div', { class: 'chips' });

  const params = () => ({ ...Object.fromEntries(['from', 'to', 'team', 'opponent', 'venue', 'innings', 'phase', 'stage'].map((k) => [k, f[k]])), ...o });

  const run = () => {
    ctx.setQuery(params());
    const filter = { ...f };
    if (o.over1 !== '' || o.over2 !== '') { filter.overFrom = o.over1 === '' ? 0 : o.over1 - 1; filter.overTo = o.over2 === '' ? 99 : o.over2 - 1; }
    const agg = aggregate(ctx.db, filter);
    const rows = rowsOf(agg[o.kind]).filter((r) => r.balls >= o.min);
    if (!METRICS[o.kind].some(([k]) => k === o.metric)) o.metric = METRICS[o.kind][0][0];
    const label = METRICS[o.kind].find(([k]) => k === o.metric)[1];
    const asc = LOWER_BETTER[o.kind].has(o.metric);
    const ranked = rows.filter((r) => r[o.metric] != null).sort((a, b) => (asc ? a[o.metric] - b[o.metric] : b[o.metric] - a[o.metric]));
    const cols = [playerCol, ...(o.kind === 'bat' ? [...batCols, { key: 'balls', label: 'Balls', num: true }, { key: 'boundaryPct', label: 'Bdry %', num: true, d: 1 }, { key: 'dotPct', label: 'Dot %', num: true, d: 1 }, { key: 'consistency', label: 'Consist.', num: true, d: 0 }] : [...bowlCols, { key: 'dotPct', label: 'Dot %', num: true, d: 1 }, { key: 'boundaryPct', label: 'Bdry %', num: true, d: 1 }])];
    out.replaceChildren(
      card(`${ranked.length} players qualify`, table(cols, ranked, { sort: o.metric, asc, limit: 25, csv: 'query' }),
        note(`Sample: only players with at least ${o.min} balls ${o.kind === 'bat' ? 'faced' : 'bowled'} inside these filters.`)),
      ranked.length ? card(`Top ten by ${label.toLowerCase()}${asc ? ' (lower is better)' : ''}`, barChart({ name: `Query ${label}`, categories: ranked.slice(0, 10).map((r) => playerName(r.p)), series: [{ name: label, values: ranked.slice(0, 10).map((r) => +r[o.metric].toFixed(2)) }] })) : '');
  };

  const draw = () => {
    controls.replaceChildren(
      h('div', { class: 'filters' },
        select('Discipline', [['bat', 'Batting'], ['bowl', 'Bowling']], o.kind, (v) => { o.kind = v; o.metric = METRICS[v][0][0]; draw(); }),
        select('Rank by', METRICS[o.kind], o.metric, (v) => { o.metric = v; run(); }),
        numberInput('Minimum balls', o.min, (v) => { o.min = v || 0; run(); }, { min: 0 }),
        numberInput('From over', o.over1, (v) => { o.over1 = v; run(); }, { min: 1, max: 20 }),
        numberInput('To over', o.over2, (v) => { o.over2 = v; run(); }, { min: 1, max: 20 })),
      filterBar(f, ['from', 'to', 'team', 'opponent', 'venue', 'innings', 'phase', 'stage'], run));
    run();
  };

  const paintSaved = () => {
    const list = store.get('queries', []);
    saved.replaceChildren(...list.map((s, i) => h('span', { class: 'chip' }, h('a', { href: s.href }, s.name), ' ', h('button', { 'aria-label': `Delete ${s.name}`, onclick: () => { store.set('queries', list.filter((_, k) => k !== i)); paintSaved(); } }, '✕'))));
  };
  const nameBox = h('input', { placeholder: 'Name this query', 'aria-label': 'Query name' });
  const copied = h('span', { class: 'note' });

  draw(); paintSaved();
  return page('Query lab', 'Ask your own question of every delivery. The address bar always holds the current query, so it can be shared.',
    controls,
    card('Save or share', h('div', { class: 'filters' }, nameBox,
      h('button', { onclick: () => { if (!nameBox.value.trim()) return nameBox.focus(); store.set('queries', [...store.get('queries', []), { name: nameBox.value.trim(), href: location.hash }]); nameBox.value = ''; paintSaved(); } }, 'Save in this browser'),
      h('button', { onclick: async () => { try { await navigator.clipboard.writeText(location.href); copied.textContent = 'Link copied'; } catch { copied.textContent = 'Copy the address bar instead'; } } }, 'Copy link'), copied), saved),
    out,
    note('“From over” and “To over” override the phase filter. Definitions are on the ', h('a', { href: '#/data' }, 'Data and methods'), ' page.'));
}
