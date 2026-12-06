import { pointsTable, winProb, projections, venueStats, oversText, div, champion } from '../engine.js';
import { ctx, h, page, card, grid, note, empty, tiles, table, team, playerName, playerByPid, select, numberInput, seasonOptions, venueOpts, tabbed, store, fmt, download, toCSV, signed } from '../ui.js';
import { lineChart } from '../charts.js';
import { picker } from './player.js';
import { pointsColumns } from './home.js';

// seeded generator so a simulation can be repeated exactly
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function chase() {
  const s = { target: 181, overs: 10, balls: 0, runs: 85, wk: 3 };
  const out = h('div');
  const draw = () => {
    const legal = Math.min(120, s.overs * 6 + Math.min(5, s.balls));
    const par = ctx.model.par.next;
    const state = { innings: 2, legal, wk: s.wk, runs: s.runs, target: s.target, par };
    const p = winProb(ctx.model, state);
    const need = Math.max(0, s.target - s.runs), left = 120 - legal;
    const lose = winProb(ctx.model, { ...state, wk: s.wk + 1, legal: Math.min(120, legal + 1) });
    const six = winProb(ctx.model, { ...state, runs: s.runs + 6, legal: Math.min(120, legal + 1) });
    out.replaceChildren(
      tiles([['Chasing side wins', `${fmt(100 * p, 0)}%`], ['Needs', `${need} off ${left}`], ['Required rate', fmt(div(need, left, 6))],
        left && need ? ['If the next ball is a six', `${fmt(100 * six, 0)}%`] : null, left && need && s.wk < 10 ? ['If the next ball takes a wicket', `${fmt(100 * lose, 0)}%`] : null]),
      card('Probability by score at this point', lineChart({ name: 'Chase what-if', series: [{ name: 'Win %', points: Array.from({ length: 41 }, (_, i) => Math.max(0, s.runs - 20 + i)).filter((v, i, a) => a.indexOf(v) === i).map((r) => [r, +(100 * winProb(ctx.model, { ...state, runs: r })).toFixed(1)]) }], xLabel: 'Runs scored', yDomain: [0, 100] })));
  };
  const field = (label, key, max) => numberInput(label, s[key], (v) => { s[key] = Math.max(0, Math.min(max, v || 0)); draw(); }, { min: 0, max });
  draw();
  return [h('div', { class: 'filters' }, field('Target', 'target', 300), field('Overs bowled', 'overs', 20), field('Extra balls', 'balls', 5), field('Runs', 'runs', 300), field('Wickets down', 'wk', 10)), out,
    note(`Hypothetical state scored by model ${ctx.model.version} at the current scoring level (par ${par()}). It does not know the batters, bowlers or ground.`)];
  function par() { return ctx.model.par.next; }
}

function projector() {
  const s = { overs: 10, runs: 85, wk: 2, last: 45, venue: '' };
  const out = h('div');
  const draw = () => {
    const legal = Math.min(120, s.overs * 6);
    const recentOvers = Math.min(5, s.overs);
    const vpar = s.venue === '' ? null : venueStats(ctx.db, +s.venue, ctx.db.seasons.at(-3)).avgFirst;
    out.replaceChildren(card('Projected totals', table([{ key: 'name', label: 'Assumption' }, { key: 'total', label: 'Total', num: true }, { key: 'note', label: 'Basis' }],
      projections(ctx.model, { legal, wk: s.wk, runs: s.runs, recent: recentOvers ? s.last / recentOvers : null, venuePar: vpar })),
      s.venue !== '' && !vpar ? note('No full match at this ground in the last three seasons.') : null));
  };
  const field = (label, key, max) => numberInput(label, s[key], (v) => { s[key] = Math.max(0, Math.min(max, v || 0)); draw(); }, { min: 0, max });
  draw();
  return [h('div', { class: 'filters' }, field('Overs bowled', 'overs', 20), field('Runs', 'runs', 300), field('Wickets down', 'wk', 10), field('Runs in last five overs', 'last', 150),
    select('Ground (last three seasons)', venueOpts('None'), '', (v) => { s.venue = v; draw(); })), out];
}

/** Re-decide any league results in a season and see the table and top four move. */
function qualification(season) {
  const { db } = ctx;
  let s = season, cut = 56, runs = 4000;
  let picks = new Map();
  const out = h('div'), list = h('div');

  const base = () => {
    const league = db.matches.filter((m) => m.season === s && m.stage === 'League' && !m.void);
    return { league, played: league.slice(0, cut), open: league.slice(cut) };
  };

  const draw = () => {
    const { league, played, open } = base();
    // rebuild the season from the cut point: keep results before it, replace those after
    const view = { ...db, matches: [...db.matches.filter((m) => m.season !== s), ...played], abandoned: cut >= league.length ? db.abandoned : [] };
    const decided = open.filter((m) => picks.has(m.id)).map((m) => ({ teams: m.teams, winner: picks.get(m.id) }));
    const rows = pointsTable(view, s, { extra: decided }).map((r, i) => ({ ...r, pos: i + 1 }));
    const rest = open.filter((m) => !picks.has(m.id));
    const teams = [...new Set(league.flatMap((m) => m.teams))];
    const top4 = new Map(teams.map((t) => [t, 0])), top2 = new Map(teams.map((t) => [t, 0])), title = new Map(teams.map((t) => [t, 0]));
    const random = rng(1234);
    const start = teams.map((t) => rows.find((r) => r.team === t) || { team: t, pts: 0, w: 0, nrr: 0 });
    const index = new Map(teams.map((t, i) => [t, i]));
    const n = runs;
    for (let k = 0; k < n; k++) {
      const pts = start.map((r) => r.pts), wins = start.map((r) => r.w);
      for (const m of rest) { const w = index.get(m.teams[random() < 0.5 ? 0 : 1]); pts[w] += 2; wins[w]++; }
      const order = teams.map((_, i) => [i, random()]).sort(([a, x], [b, y]) => pts[b] - pts[a] || wins[b] - wins[a] || (rest.length ? x - y : start[b].nrr - start[a].nrr));
      order.slice(0, 4).forEach(([i], pos) => { top4.set(teams[i], top4.get(teams[i]) + 1); if (pos < 2) top2.set(teams[i], top2.get(teams[i]) + 1); });
      // playoffs: 1v2 for a final place, 3v4 eliminator, the loser and winner meet, then the final
      const [p1, p2, p3, p4] = order.map(([i]) => teams[i]);
      const play = (x, y) => (random() < 0.5 ? [x, y] : [y, x]);
      const [firstFinalist, second] = play(p1, p2);
      const winner = play(firstFinalist, play(second, play(p3, p4)[0])[0])[0];
      title.set(winner, title.get(winner) + 1);
    }
    out.replaceChildren(grid(
      card('Table with your results', table(pointsColumns(), rows, { mark: (r) => r.pos <= 4 }), note('Net run rate comes only from matches actually played before the cut. Invented results add points, not run rate.')),
      card(rest.length ? 'Chance of finishing in the top four' : 'Top four under these results', table([
        { key: 'team', label: 'Team', render: (r) => team(r.team, { full: true }) }, { key: 'four', label: 'Top four %', num: true, d: 1 }, { key: 'two', label: 'Top two %', num: true, d: 1 }, { key: 'cup', label: 'Title %', num: true, d: 1 }],
        teams.map((t) => ({ team: t, four: (100 * top4.get(t)) / n, two: (100 * top2.get(t)) / n, cup: (100 * title.get(t)) / n })), { sort: 'four' }),
        note(`${n.toLocaleString()} simulations. ${rest.length ? `The ${rest.length} open matches and the` : 'The'} playoff games are coin tosses, using today’s playoff format (seasons before 2011 used semi-finals).${rest.length ? ' Level teams are separated at random, because invented games have no run rate.' : ''}`))));
    list.replaceChildren(card(`Matches after the cut (${open.length})`, open.length ? table([
      { key: 'date', label: 'Date' }, { key: 'm', label: 'Match', value: (m) => m.teams.join(' v '), render: (m) => h('a', { href: `#/match/${m.id}` }, `${m.teams[0]} v ${m.teams[1]}`) },
      { key: 'pick', label: 'Your result', value: (m) => picks.get(m.id) || '', render: (m) => h('span', {}, [...m.teams.map((t) => [t, `${t} wins`]), [null, 'No result'], [undefined, 'Open']].map(([v, text]) => h('button', {
        'aria-pressed': String(v === undefined ? !picks.has(m.id) : picks.has(m.id) && picks.get(m.id) === v),
        onclick: () => { if (v === undefined) picks.delete(m.id); else picks.set(m.id, v); draw(); } }, text))) },
    ], open) : empty('Move the slider left to reopen matches.')));
  };

  const slider = h('input', { type: 'range', min: 0, max: base().league.length, 'aria-label': 'League matches already played', oninput: (e) => { cut = +e.target.value; picks = new Map(); caption(); draw(); } });
  const label = h('span');
  const caption = () => { label.textContent = `Keep the first ${cut} league results; reopen the rest`; };
  const reset = () => { const n = base().league.length; cut = Math.max(0, n - 14); slider.max = n; slider.value = cut; picks = new Map(); caption(); draw(); };
  reset();
  return [h('div', { class: 'filters' }, select('Season', seasonOptions('').slice(1), s, (v) => { s = +v; reset(); }), h('label', {}, label, slider)), out, list];
}

function toss() {
  const rows = [...ctx.db.seasons].map((season) => {
    const games = ctx.db.matches.filter((m) => m.season === season && m.winner && m.inns.length === 2);
    const field = games.filter((m) => m.toss[1] === 'field');
    return { season, games: games.length, tossWon: div(games.filter((m) => m.winner === m.toss[0]).length, games.length, 100), chose: div(field.length, games.length, 100), chaseWon: div(games.filter((m) => m.winner === m.inns[1].team).length, games.length, 100) };
  });
  return [card('Does the toss matter?', lineChart({ name: 'Toss impact', series: [{ name: 'Toss winner won %', points: rows.map((r) => [r.season, +r.tossWon.toFixed(1)]) }, { name: 'Chasing side won %', points: rows.map((r) => [r.season, +r.chaseWon.toFixed(1)]) }], xLabel: 'Season', yDomain: [0, 100], ref: 50 })),
    card(null, table([{ key: 'season', label: 'Season', num: true }, { key: 'games', label: 'Decided matches', num: true }, { key: 'chose', label: 'Chose to field %', num: true, d: 1 }, { key: 'tossWon', label: 'Toss winner won %', num: true, d: 1 }, { key: 'chaseWon', label: 'Chasing won %', num: true, d: 1 }], rows, { csv: 'toss' }), note('About 70 matches a season, so swings of ten points either way can be chance.'))];
}

export function simPage(_, q) {
  const season = ctx.db.seasons.includes(+q.season) ? +q.season : ctx.db.seasons.at(-1);
  return page('Simulators', 'Everything on this page is hypothetical.',
    tabbed([['qual', 'Qualification and tournament', () => qualification(season)], ['chase', 'Chase what-if', chase], ['proj', 'Score projector', projector], ['toss', 'Toss impact', toss]], 'qual'));
}

// ---- auction lab ----
export function auctionPage() {
  const { db } = ctx;
  const state = store.get('auction', { purse: 120, size: 25, picks: [] });
  const save = () => store.set('auction', state);
  const season = db.seasons.at(-1);
  const out = h('div');
  const draw = () => {
    save();
    const recent = ctx.agg({ from: season - 2, to: season });
    const picks = state.picks.map((x) => ({ ...x, p: playerByPid(x.pid) })).filter((x) => x.p >= 0);
    const spent = picks.reduce((a, x) => a + (+x.price || 0), 0);
    const rows = picks.map((x) => { const b = recent.bat.get(x.p), w = recent.bowl.get(x.p); return { ...x, runs: b?.runs ?? 0, sr: b?.sr, wkts: w?.wkts ?? 0, econ: w?.econ }; });
    out.replaceChildren(
      tiles([['Purse', `₹${state.purse} cr`], ['Spent', `₹${fmt(spent, 2)} cr`], ['Remaining', `₹${fmt(state.purse - spent, 2)} cr`, spent > state.purse ? 'Over budget' : null], ['Squad', `${picks.length} of ${state.size}`, picks.length > state.size ? 'Too many players' : null]]),
      card(h('span', {}, 'Your hypothetical squad ', h('span', { class: 'badge' }, 'Not real prices')), table([
        { key: 'p', label: 'Player', value: (r) => playerName(r.p) },
        { key: 'price', label: 'Your price (₹ cr)', num: true, value: (r) => +r.price, render: (r) => h('input', { type: 'number', min: 0, step: 0.25, value: r.price, style: 'width:90px', 'aria-label': `Price for ${playerName(r.p)}`, onchange: (e) => { state.picks.find((x) => x.pid === r.pid).price = Math.max(0, +e.target.value || 0); draw(); } }) },
        { key: 'runs', label: `Runs ${season - 2}–${season}`, num: true }, { key: 'sr', label: 'SR', num: true, d: 1 }, { key: 'wkts', label: 'Wkts', num: true }, { key: 'econ', label: 'Econ', num: true, d: 2 },
        { key: 'x', label: '', value: () => '', render: (r) => h('button', { onclick: () => { state.picks = state.picks.filter((x) => x.pid !== r.pid); draw(); } }, 'Remove') },
      ], rows, { emptyText: 'Add players to build a squad.' }),
      h('div', { class: 'tools' }, rows.length ? h('button', { onclick: () => download('squad.csv', toCSV([['player', 'hypothetical_price_cr'], ...rows.map((r) => [playerName(r.p), r.price])])) }, 'Export squad') : null,
        rows.length ? h('button', { onclick: () => { state.picks = []; draw(); } }, 'Clear squad') : null)));
  };
  draw();

  const history = db.auctions.length
    ? card('Imported auction records', table([{ key: 'season', label: 'Season' }, { key: 'player', label: 'Player' }, { key: 'team', label: 'Team' }, { key: 'price_inr', label: 'Price (INR)', num: true, value: (r) => +r.price_inr || null }, { key: 'status', label: 'Status' }, { key: 'source', label: 'Source' }], db.auctions, { limit: 30, csv: 'auctions' }))
    : card('Auction history', empty('No auction records have been added. The match data has no prices, and none are made up here. Add rows with a source to data/auctions.csv and rebuild.'));

  return page('Auction lab', 'Build a squad against a budget you set. Prices are whatever you type.',
    h('div', { class: 'filters' }, numberInput('Purse (₹ crore)', state.purse, (v) => { state.purse = v || 0; draw(); }, { min: 0 }), numberInput('Squad limit', state.size, (v) => { state.size = v || 1; draw(); }, { min: 1 })),
    card(null, picker('Add a player', (i) => { const pid = db.pids[i]; if (!state.picks.some((x) => x.pid === pid)) state.picks.push({ pid, price: 2 }); draw(); })),
    out, history);
}
