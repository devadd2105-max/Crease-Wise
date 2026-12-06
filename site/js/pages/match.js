import { scorecard, resultText, winProb, projections, venueStats, oversText, div } from '../engine.js';
import { ctx, h, fill, page, card, grid, note, empty, tiles, table, team, playerLink, playerName, venueLink, dateText, fmt, tabbed, filterBar, tabs, select } from '../ui.js';
import { lineChart, barChart } from '../charts.js';
import { matchRow } from './home.js';

export function matchesPage(_, q) {
  const { db } = ctx;
  const f = { from: q.from ?? db.seasons.at(-1), to: q.to ?? db.seasons.at(-1), team: q.team ?? '', venue: q.venue ?? '', stage: q.stage ?? '' };
  let view = q.view === 'calendar' ? 'calendar' : 'list';
  let month = null;
  const out = h('div');
  const rows = () => db.matches.filter((m) => (!f.from || m.season >= +f.from) && (!f.to || m.season <= +f.to) && (!f.team || m.teams.includes(f.team))
    && (f.venue === '' || m.venue === +f.venue) && (!f.stage || (f.stage === 'league') === (m.stage === 'League'))).slice().reverse();

  const calendar = (list) => {
    const months = [...new Set(list.map((m) => m.date.slice(0, 7)))].sort();
    if (!months.includes(month)) month = months.at(-1);
    const [y, mo] = month.split('-').map(Number);
    const lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return [
      h('div', { class: 'filters' }, select('Month', [...months].reverse().map((x) => [x, new Date(`${x}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })]), month, (x) => { month = x; draw(); })),
      h('div', { class: 'cal' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('div', { class: 'blank dow' }, d)),
        Array.from({ length: lead }, () => h('div', { class: 'blank' })),
        Array.from({ length: days }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const found = list.filter((m) => m.date === date);
          return h('div', { class: found.length ? null : 'none' }, String(i + 1), found.map((m) => h('a', { href: `#/match/${m.id}`, title: resultText(db, m) }, `${m.teams[0]} v ${m.teams[1]}`)));
        })),
    ];
  };

  const draw = () => {
    ctx.setQuery({ ...f, view: view === 'list' ? '' : view });
    const list = rows();
    let shown = 40;
    const listing = h('div');
    const more = () => listing.replaceChildren(...list.slice(0, shown).map(matchRow), shown < list.length ? h('button', { onclick: () => { shown += 60; more(); } }, `Show more (${list.length - shown} left)`) : '');
    more();
    out.replaceChildren(tabs([['list', 'List'], ['calendar', 'Calendar']], view, (v) => { view = v; draw(); }),
      card(`${list.length} matches`, !list.length ? empty('No matches fit these filters.') : view === 'list' ? listing : calendar(list)));
  };
  draw();
  return page('Matches', 'Results and scorecards for every match with ball-by-ball data. Future fixtures are not shown because the data source only publishes completed matches.',
    filterBar(f, ['from', 'to', 'team', 'venue', 'stage'], draw), out);
}

// ---- single match ----
const howOut = (how) => {
  if (!how) return 'not out';
  const names = how.fielders.map(playerName).join(', ');
  const b = playerName(how.bowler);
  return { bowled: `b ${b}`, caught: `c ${names} b ${b}`, lbw: `lbw b ${b}`, stumped: `st ${names} b ${b}`, 'caught and bowled': `c & b ${b}`, 'hit wicket': `hit wicket b ${b}`, 'run out': `run out${names ? ` (${names})` : ''}` }[how.kind] || how.kind;
};

function scoreTables(cards, mid) {
  return cards.map((c) => card(h('span', {}, team(c.team, { full: true }), ` ${c.runs}/${c.wk} (${oversText(c.legal)} ov)`),
    table([
      { key: 'p', label: 'Batter', value: (r) => playerName(r.p), render: (r) => playerLink(r.p) },
      { key: 'how', label: 'Dismissal', value: (r) => howOut(r.how) },
      { key: 'runs', label: 'R', num: true }, { key: 'balls', label: 'B', num: true },
      { key: 'fours', label: '4s', num: true }, { key: 'sixes', label: '6s', num: true },
      { key: 'sr', label: 'SR', num: true, d: 1, value: (r) => div(r.runs, r.balls, 100) },
    ], c.bat, { csv: `${mid}-${c.team}-batting` }),
    note(`Extras ${Object.values(c.extras).reduce((a, b) => a + b, 0)} (w ${c.extras.wides}, nb ${c.extras.noballs}, b ${c.extras.byes}, lb ${c.extras.legbyes}, pen ${c.extras.penalty})`),
    c.didNotBat.length ? note('Did not bat: ', c.didNotBat.map(playerName).join(', ')) : null,
    h('h3', {}, 'Bowling'),
    table([
      { key: 'p', label: 'Bowler', value: (r) => playerName(r.p), render: (r) => playerLink(r.p) },
      { key: 'balls', label: 'O', num: true, render: (r) => oversText(r.balls) },
      { key: 'maidens', label: 'M', num: true }, { key: 'runs', label: 'R', num: true }, { key: 'wkts', label: 'W', num: true },
      { key: 'econ', label: 'Econ', num: true, d: 2, value: (r) => div(r.runs, r.balls, 6) },
      { key: 'dots', label: 'Dots', num: true }, { key: 'wides', label: 'Wd', num: true }, { key: 'noballs', label: 'Nb', num: true },
    ], c.bowl, { csv: `${mid}-${c.team}-bowling` }),
    c.fow.length ? note('Fall of wickets: ', c.fow.map((w) => `${w.runs}/${w.n} ${playerName(w.out)} (${w.over})`).join(', ')) : null));
}

/** Win probability for the side batting first, after every delivery. */
export function probSeries(m, cards) {
  if (m.overs !== 20 || m.method || cards.length < 2) return null;
  const par = ctx.model.par[m.season];
  const target = m.inns[1].target?.[0] ?? cards[0].runs + 1;
  const first = [], second = [];
  cards.slice(0, 2).forEach((c, ii) => {
    let n = 0;
    for (const o of c.overs) for (const b of o.balls) {
      n++;
      const p = winProb(ctx.model, { innings: ii + 1, legal: b.legalCount, wk: b.wk, runs: b.score, target, par });
      (ii ? second : first).push([n, 100 * (ii ? 1 - p : p), b]);
    }
  });
  return { first, second };
}

function performers(cards) {
  return table([
    { key: 'team', label: 'Innings', render: (r) => team(r.team) },
    { key: 'bat', label: 'Top scorer', render: (r) => (r.bat ? h('span', {}, playerLink(r.bat.p), ` ${r.bat.runs} (${r.bat.balls})`) : '–') },
    { key: 'bowl', label: 'Best bowling against', render: (r) => (r.bowl ? h('span', {}, playerLink(r.bowl.p), ` ${r.bowl.wkts}/${r.bowl.runs}`) : '–') },
  ], cards.slice(0, 2).map((c) => ({ team: c.team, bat: [...c.bat].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0], bowl: [...c.bowl].sort((a, b) => b.wkts - a.wkts || a.runs - b.runs)[0] })));
}

function charts(m, cards) {
  const [a, b] = [m.inns[0]?.team, m.inns[1]?.team];
  const overs = Array.from({ length: Math.max(...cards.map((c) => c.overs.length)) }, (_, i) => i + 1);
  const series = (fn) => cards.map((c) => ({ name: c.team, points: c.overs.map((o) => [o.over + 1, fn(o)]), marks: c.overs.filter((o) => o.wkts).map((o) => [o.over + 1, fn(o), `${o.wkts} wicket${o.wkts > 1 ? 's' : ''}`]) }));
  const prob = probSeries(m, cards);
  let probCard;
  if (prob) {
    const offset = prob.first.length;
    const points = [...prob.first.map((p) => [p[0], p[1]]), ...prob.second.map((p) => [p[0] + offset, p[1]])];
    const marks = [...prob.first, ...prob.second.map((p) => [p[0] + offset, p[1], p[2]])].filter((p) => p[2].wickets.length).map((p) => [p[0], p[1], `Wicket: ${p[2].wickets.map((w) => playerName(w.out)).join(', ')}`]);
    const swings = points.slice(1).map((p, i) => ({ n: p[0], d: p[1] - points[i][1], b: [...prob.first, ...prob.second][i + 1][2], ii: i + 1 < offset ? 0 : 1 }))
      .filter((s) => s.n !== offset + 1).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 5);
    const inTraining = ctx.model.trainSeasons.includes(m.season);
    probCard = card(`Win probability: ${a}`,
      lineChart({ name: `Win probability ${m.id}`, series: [{ name: `${a} win %`, points, marks }], xLabel: 'Delivery', yLabel: '%', yDomain: [0, 100], ref: 50, yFmt: (v) => `${fmt(v, 0)}%` }),
      h('h3', {}, 'Biggest swings'),
      table([{ key: 'over', label: 'Over' }, { key: 'who', label: 'Delivery' }, { key: 'd', label: `Change for ${a}`, num: true, render: (r) => `${r.d > 0 ? '+' : ''}${fmt(r.d, 1)} pts` }],
        swings.map((s) => ({ over: `${s.ii ? b : a} ${s.b.over}.${((s.b.legalCount - 1) % 6) + 1}`, who: `${playerName(s.b.bowler)} to ${playerName(s.b.batter)}: ${s.b.wickets.length ? 'wicket' : `${s.b.total} run${s.b.total === 1 ? '' : 's'}`}`, d: s.d }))),
      note(`Model ${ctx.model.version}, estimated from match state only (score, wickets, balls, target, scoring level of the era). It knows nothing about who is batting or bowling. ${inTraining ? 'This season was part of the training data, so treat the curve as a fit, not a forecast.' : 'This season was held out from training.'}`));
  } else probCard = card('Win probability', empty('Not calculated for shortened, rain-affected or single-innings matches: the model is only trained on full 20-over games.'));

  return [probCard, grid(
    card('Run progression', lineChart({ name: `Worm ${m.id}`, series: series((o) => o.score), xLabel: 'Over', yLabel: 'Runs' }), note('Dots mark overs in which wickets fell.')),
    card('Runs per over', barChart({ name: `Manhattan ${m.id}`, categories: overs, series: cards.map((c) => ({ name: c.team, values: overs.map((n) => c.overs[n - 1]?.runs ?? null) })), marks: cards.map((c) => overs.map((n) => c.overs[n - 1]?.wkts || 0)), xLabel: 'Over' }), note('Dots above a bar are wickets in that over.')),
  )];
}

function partnerships(cards) {
  return grid(...cards.map((c) => card(h('span', {}, team(c.team)), table([
    { key: 'wicket', label: 'Wicket', num: true },
    { key: 'pair', label: 'Batters', value: (r) => `${playerName(r.a)} (${r.aRuns}) & ${playerName(r.b)} (${r.bRuns})` },
    { key: 'runs', label: 'Runs', num: true }, { key: 'balls', label: 'Balls', num: true },
    { key: 'rr', label: 'RR', num: true, d: 2, value: (r) => div(r.runs, r.balls, 6) },
    { key: 'ended', label: '', value: (r) => (r.ended ? '' : 'unbroken') },
  ], c.stands))));
}

const chip = (b) => {
  const w = b.wickets.length > 0;
  const text = w ? `W${b.total ? `+${b.total}` : ''}` : b.wides ? `${b.total}wd` : b.noballs ? `${b.total}nb` : b.byes ? `${b.byes}b` : b.legbyes ? `${b.legbyes}lb` : b.total ? String(b.total) : '•';
  return h('i', { class: w ? 'w' : b.four || b.six ? 'b' : null, title: `${playerName(b.bowler)} to ${playerName(b.batter)}` }, text);
};

function ballByBall(cards) {
  return grid(...cards.map((c) => card(h('span', {}, team(c.team)), c.overs.slice().reverse().map((o) => h('details', {},
    h('summary', {}, `Over ${o.over + 1}: ${o.runs} run${o.runs === 1 ? '' : 's'}${o.wkts ? `, ${o.wkts} wkt` : ''} · ${o.score}/${o.wk} · ${playerName(o.bowler)}`),
    h('div', { class: 'balls' }, o.balls.map(chip)),
    h('ul', {}, o.balls.map((b) => h('li', {}, `${playerName(b.bowler)} to ${playerName(b.batter)}: ${b.total} run${b.total === 1 ? '' : 's'}${b.extras ? ` (${b.extras} extra)` : ''}${b.wickets.map((w) => `. OUT, ${playerName(w.out)} ${w.kind}`).join('')}`)))))))); 
}

function matchupsTab(cards) {
  const pairs = new Map();
  cards.forEach((c) => c.overs.forEach((o) => o.balls.forEach((b) => {
    const k = `${b.batter}:${b.bowler}`;
    const s = pairs.get(k) || { batter: b.batter, bowler: b.bowler, runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0 };
    s.runs += b.bat; if (b.faced) s.balls++; if (b.four) s.fours++; if (b.six) s.sixes++;
    s.outs += b.wickets.filter((w) => w.out === b.batter && w.kind !== 'run out' && !w.kind.startsWith('retired')).length;
    pairs.set(k, s);
  })));
  return card('Batter against bowler in this match', table([
    { key: 'batter', label: 'Batter', value: (r) => playerName(r.batter), render: (r) => playerLink(r.batter) },
    { key: 'bowler', label: 'Bowler', value: (r) => playerName(r.bowler), render: (r) => playerLink(r.bowler) },
    { key: 'balls', label: 'Balls', num: true }, { key: 'runs', label: 'Runs', num: true }, { key: 'outs', label: 'Out', num: true },
    { key: 'fours', label: '4s', num: true }, { key: 'sixes', label: '6s', num: true },
    { key: 'sr', label: 'SR', num: true, d: 1, value: (r) => div(r.runs, r.balls, 100) },
  ], [...pairs.values()], { sort: 'balls', limit: 20 }), note('These are single-match samples of a few balls each.'));
}

/** Step through a finished match ball by ball. Clearly a replay, never live. */
function replay(m, cards) {
  const all = cards.slice(0, 2).flatMap((c, ii) => c.overs.flatMap((o) => o.balls.map((b) => ({ ...b, ii }))));
  if (!all.length) return empty('No deliveries to replay.');
  let at = 0, timer = null, speed = 900;
  const view = h('div');
  const slider = h('input', { type: 'range', min: 0, max: all.length - 1, value: 0, style: 'flex:1;min-width:160px', 'aria-label': 'Delivery', oninput: (e) => { at = +e.target.value; draw(); } });
  const play = h('button', { class: 'primary', onclick: () => (timer ? stop() : start()) }, '▶ Play');
  const stop = () => { clearInterval(timer); timer = null; play.textContent = '▶ Play'; };
  const start = () => { if (at >= all.length - 1) at = 0; play.textContent = '❚❚ Pause'; timer = setInterval(() => { if (at >= all.length - 1) return stop(); at++; draw(); }, speed); };
  ctx.onLeave(stop);
  const step = (d) => () => { at = Math.max(0, Math.min(all.length - 1, at + d)); draw(); };
  const venue = venueStats(ctx.db, m.venue);

  const draw = () => {
    slider.value = at;
    const now = all[at], c = cards[now.ii];
    const seen = all.filter((b, i) => i <= at && b.ii === now.ii);
    const bat = new Map(), bowl = new Map();
    let stand = { runs: 0, balls: 0 };
    for (const b of seen) {
      for (const p of [b.batter, b.nonStriker]) if (!bat.has(p)) bat.set(p, { p, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
      const s = bat.get(b.batter); s.runs += b.bat; if (b.faced) s.balls++; if (b.four) s.fours++; if (b.six) s.sixes++;
      const w = bowl.get(b.bowler) || { balls: 0, runs: 0, wkts: 0 };
      w.runs += b.conceded; if (b.legal) w.balls++; w.wkts += b.wickets.filter((x) => !['run out', 'retired hurt', 'retired out', 'obstructing the field', 'retired not out'].includes(x.kind)).length; bowl.set(b.bowler, w);
      stand.runs += b.total; if (b.faced) stand.balls++;
      if (b.wickets.length) { stand = { runs: 0, balls: 0 }; for (const x of b.wickets) if (bat.has(x.out)) bat.get(x.out).out = true; }
    }
    const crease = [now.batter, now.nonStriker].map((p) => bat.get(p));
    const bw = bowl.get(now.bowler);
    const target = now.ii ? m.inns[1].target?.[0] ?? cards[0].runs + 1 : null;
    const left = Math.max(0, m.overs * 6 - now.legalCount);
    const full = m.overs === 20 && !m.method;
    const p = full ? winProb(ctx.model, { innings: now.ii + 1, legal: now.legalCount, wk: now.wk, runs: now.score, target, par: ctx.model.par[m.season] }) : null;
    const recentRuns = seen.filter((b) => b.legalCount > now.legalCount - 30);
    const recentLegal = recentRuns.filter((b) => b.legal).length;
    const proj = full && !now.ii && left ? projections(ctx.model, { legal: now.legalCount, wk: now.wk, runs: now.score, recent: recentLegal ? (recentRuns.reduce((a, b) => a + b.total, 0) * 6) / recentLegal : null, venuePar: venue.avgFirst }) : null;
    const thisOver = seen.filter((b) => b.over === now.over);
    const battingFirstPct = p == null ? null : 100 * (now.ii ? 1 - p : p);
    const yet = (ctx.db.matches[ctx.db.matchById.get(m.id)].xi[m.teams.indexOf(c.team)] || []).filter((x) => !bat.has(x));

    fill(view,
      h('div', { class: 'score' }, h('span', {}, team(c.team, { full: true })), h('strong', {}, `${now.score}/${now.wk}  (${oversText(now.legalCount)})`)),
      tiles([
        ['Run rate', fmt(div(now.score, now.legalCount, 6))],
        target ? ['Needs', `${Math.max(0, target - now.score)} off ${left}`, `target ${target}`] : null,
        target && left ? ['Required rate', fmt(div(Math.max(0, target - now.score), left, 6))] : null,
        ['Partnership', `${stand.runs} (${stand.balls})`],
        ['Bowler', `${bw.wkts}/${bw.runs}`, `${playerName(now.bowler)}, ${oversText(bw.balls)} ov`],
      ]),
      table([{ key: 'p', label: 'At the crease', render: (r) => h('span', {}, playerLink(r.p), r.p === now.batter ? ' *' : '', r.out ? ' (out)' : '') }, { key: 'runs', label: 'R', num: true }, { key: 'balls', label: 'B', num: true }, { key: 'fours', label: '4s', num: true }, { key: 'sixes', label: '6s', num: true }], crease),
      h('h3', {}, `Over ${now.over + 1}`), h('div', { class: 'balls' }, thisOver.map(chip)),
      note(yet.length ? `Yet to bat (squad order, which is not necessarily the batting order): ${yet.map(playerName).join(', ')}` : 'Everyone in the side has been to the crease.'),
      battingFirstPct == null ? note('Win probability is not calculated for shortened or rain-affected games.') : [
        h('h3', {}, 'Win probability'),
        h('div', { class: 'meter', role: 'img', 'aria-label': `${m.inns[0].team} ${fmt(battingFirstPct, 0)} per cent` }, h('i', { style: `width:${battingFirstPct}%;background:var(--s1)` }), h('i', { style: `flex:1;background:var(--s2)` })),
        h('div', { class: 'score' }, h('span', {}, h('span', { class: 'swatch', style: 'background:var(--s1)' }), `${m.inns[0].team} ${fmt(battingFirstPct, 0)}%`), h('span', {}, `${m.inns[1]?.team ?? ''} ${fmt(100 - battingFirstPct, 0)}%`, h('span', { class: 'swatch', style: 'background:var(--s2);margin-left:6px' }))),
      ],
      proj ? [h('h3', {}, 'Projected first-innings total'), table([{ key: 'name', label: 'Assumption' }, { key: 'total', label: 'Total', num: true }, { key: 'note', label: 'Basis' }], proj), note('Scenarios, not predictions. The ground average uses every match at the venue, including later ones.')] : null,
    );
  };
  draw();
  return card(h('span', {}, 'Ball-by-ball replay ', h('span', { class: 'badge' }, 'Replay, not live')),
    h('div', { class: 'filters', style: 'align-items:center' }, play,
      h('button', { onclick: step(-1), 'aria-label': 'Previous ball' }, '◀'), h('button', { onclick: step(1), 'aria-label': 'Next ball' }, '▶'),
      h('button', { onclick: step(6) }, '+6'), slider,
      h('select', { 'aria-label': 'Speed', onchange: (e) => { speed = +e.target.value; if (timer) { stop(); start(); } } }, [[900, '1×'], [450, '2×'], [150, '6×']].map(([v, t]) => h('option', { value: v }, t)))),
    view);
}

export function matchPage([id]) {
  const { db } = ctx;
  const mi = db.matchById.get(id);
  if (mi == null) return page('Match not found', null, empty('No match with that id.'));
  const m = db.matches[mi];
  const cards = scorecard(db, mi);
  return page(`${db.teams[m.teams[0]].name} v ${db.teams[m.teams[1]].name}`,
    h('span', {}, `IPL ${m.season}, ${m.stage === 'League' ? `match ${m.no ?? ''}` : m.stage} · ${dateText(m.date)} · `, venueLink(m.venue)),
    card(null,
      m.inns.map((i) => h('div', { class: 'score' }, team(i.team, { full: true }), h('strong', {}, `${i.score[0]}/${i.score[1]} (${oversText(i.score[2])})`))),
      h('p', {}, h('b', {}, resultText(db, m))),
      cards.length ? performers(cards) : null,
      note(`Toss: ${db.teams[m.toss[0]]?.name} chose to ${m.toss[1]}. `, m.pom.length ? ['Player of the match: ', m.pom.map((p) => playerLink(p))] : null,
        m.void ? ' This game was abandoned part-way and replayed; it does not count in the league table.' : '', m.result === 'tie' ? ' Super over deliveries are excluded from statistics.' : '')),
    cards.length ? tabbed([
      ['card', 'Scorecard', () => scoreTables(cards, m.id)],
      ['charts', 'Charts', () => charts(m, cards)],
      ['stands', 'Partnerships', () => partnerships(cards)],
      ['balls', 'Ball by ball', () => ballByBall(cards)],
      ['duels', 'Matchups', () => matchupsTab(cards)],
      ['replay', 'Replay', () => replay(m, cards)],
    ], 'card') : empty('No deliveries were bowled.'),
  );
}
