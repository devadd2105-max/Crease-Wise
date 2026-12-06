// CreaseWise statistics engine. Pure functions only: no DOM, so it runs in Node tests.
export const PHASES = { all: [0, 99], powerplay: [0, 5], middle: [6, 14], death: [15, 99] };
const NOT_OUT = new Set(['retired hurt', 'retired not out']);
const BOWLER_WKT = new Set(['bowled', 'caught', 'lbw', 'stumped', 'caught and bowled', 'hit wicket']);
const NO_EX = [0, 0, 0, 0, 0];

export const div = (a, b, k = 1) => (b ? (a * k) / b : null);
export const oversText = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;

export function createDB(core, balls) {
  const db = { ...core, balls };
  db.matchById = new Map(core.matches.map((m, i) => [m.id, i]));
  db.seasons = [...new Set(core.matches.map((m) => m.season))].sort((a, b) => a - b);
  return db;
}

/** Decode one stored delivery. */
export function ball(db, b, over) {
  const ex = b[4] || NO_EX;
  const wides = ex[0], noballs = ex[1];
  const wickets = (b[5] || []).map(([k, out, fielders]) => ({ kind: db.wkinds[k], out, fielders }));
  return {
    over, batter: b[0], bowler: b[1], nonStriker: b[2], bat: b[3],
    wides, noballs, byes: ex[2], legbyes: ex[3], penalty: ex[4],
    extras: wides + noballs + ex[2] + ex[3] + ex[4],
    total: b[3] + wides + noballs + ex[2] + ex[3] + ex[4],
    legal: !wides && !noballs,
    faced: !wides,
    conceded: b[3] + wides + noballs,
    four: b[3] === 4 && !b[6], six: b[3] === 6 && !b[6],
    wickets,
  };
}

export function deliveries(db, mi, ii) {
  const out = [];
  for (const [over, row] of db.balls[mi][ii] || []) for (const b of row) out.push(ball(db, b, over));
  return out;
}

export const emptyFilter = () => ({ from: null, to: null, team: '', opponent: '', venue: '', innings: '', phase: 'all', stage: '', overFrom: null, overTo: null });

export function matchOk(db, m, f) {
  if (f.from && m.season < +f.from) return false;
  if (f.to && m.season > +f.to) return false;
  if (f.venue !== '' && f.venue != null && m.venue !== +f.venue) return false;
  if (f.stage === 'league' && m.stage !== 'League') return false;
  if (f.stage === 'knockout' && m.stage === 'League') return false;
  return true;
}

const newBat = () => ({ matches: 0, inns: 0, no: 0, runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0, dots: 0, hs: 0, hsNo: false, hundreds: 0, fifties: 0, ducks: 0, scores: [] });
const newBowl = () => ({ matches: 0, inns: 0, balls: 0, runs: 0, wkts: 0, maidens: 0, dots: 0, fours: 0, sixes: 0, wides: 0, noballs: 0, bestW: 0, bestR: 0, four: 0, five: 0, log: [] });
const newField = () => ({ catches: 0, stumpings: 0, runouts: 0 });
const get = (map, k, make) => { let v = map.get(k); if (!v) map.set(k, (v = make())); return v; };

export function finishBat(s) {
  s.avg = div(s.runs, s.outs);
  s.sr = div(s.runs, s.balls, 100);
  s.boundaryPct = div(s.fours + s.sixes, s.balls, 100);
  s.dotPct = div(s.dots, s.balls, 100);
  if (s.scores.length > 1) {
    const mean = s.runs / s.scores.length;
    const sd = Math.sqrt(s.scores.reduce((a, x) => a + (x.runs - mean) ** 2, 0) / s.scores.length);
    // Consistency index: 100 / (1 + coefficient of variation of innings scores)
    s.consistency = mean ? 100 / (1 + sd / mean) : 0;
  } else s.consistency = null;
  return s;
}

export function finishBowl(s) {
  s.avg = div(s.runs, s.wkts);
  s.econ = div(s.runs, s.balls, 6);
  s.sr = div(s.balls, s.wkts);
  s.dotPct = div(s.dots, s.balls, 100);
  s.boundaryPct = div(s.fours + s.sixes, s.balls, 100);
  s.best = s.inns ? `${s.bestW}/${s.bestR}` : null;
  return s;
}

/**
 * Batting, bowling, fielding and team totals for every delivery passing the filter.
 * f.team is the player's own side, f.opponent the side faced.
 * f.batter / f.bowler restrict to one player's deliveries (for matchups).
 */
export function aggregate(db, f = emptyFilter()) {
  const bat = new Map(), bowl = new Map(), field = new Map(), teams = new Map();
  const [lo, hi] = f.overFrom != null ? [f.overFrom, f.overTo] : PHASES[f.phase || 'all'];
  const side = (t, o) => (!f.team || f.team === t) && (!f.opponent || f.opponent === o);

  db.matches.forEach((m, mi) => {
    if (!matchOk(db, m, f)) return;
    m.teams.forEach((t, k) => {
      if (!side(t, m.teams[1 - k])) return;
      for (const p of m.xi[k]) { get(bat, p, newBat).matches++; get(bowl, p, newBowl).matches++; }
    });
    m.inns.forEach((meta, ii) => {
      if (f.innings && +f.innings !== ii + 1) return;
      const batting = meta.team, bowling = m.teams[0] === batting ? m.teams[1] : m.teams[0];
      const batSide = side(batting, bowling), bowlSide = side(bowling, batting);
      if (!batSide && !bowlSide) return;
      const inB = new Map(), inW = new Map();
      const batter = (p) => get(inB, p, () => ({ runs: 0, balls: 0, out: false }));
      let tRuns = 0, tWk = 0, tBalls = 0, tF = 0, tS = 0, tDots = 0;

      for (const [over, row] of db.balls[mi][ii]) {
        const inRange = over >= lo && over <= hi;
        let overLegal = 0, overConceded = 0, overBowler = null, sameBowler = true;
        for (const raw of row) {
          const b = ball(db, raw, over);
          if (overBowler === null) overBowler = b.bowler; else if (overBowler !== b.bowler) sameBowler = false;
          overConceded += b.conceded; if (b.legal) overLegal++;
          if (!inRange) continue;
          if (f.batter != null && b.batter !== f.batter) continue;
          if (f.bowler != null && b.bowler !== f.bowler) continue;

          tRuns += b.total; if (b.legal) { tBalls++; if (!b.total) tDots++; }
          if (b.four) tF++; if (b.six) tS++;

          if (batSide) {
            const s = batter(b.batter);
            if (f.batter == null && f.bowler == null) batter(b.nonStriker);
            const g = get(bat, b.batter, newBat);
            s.runs += b.bat; if (b.faced) { s.balls++; g.balls++; if (!b.bat) g.dots++; }
            g.runs += b.bat; if (b.four) g.fours++; if (b.six) g.sixes++;
          }
          let credited = 0;
          for (const w of b.wickets) {
            if (!NOT_OUT.has(w.kind)) {
              tWk++;
              // a dismissal counts for a matchup only when the bowler earns it
              const mine = f.bowler == null || BOWLER_WKT.has(w.kind);
              if (batSide && mine && (f.batter == null || w.out === f.batter)) batter(w.out).out = true;
            }
            if (BOWLER_WKT.has(w.kind)) credited++;
            if (bowlSide) {
              if (w.kind === 'caught and bowled') get(field, b.bowler, newField).catches++;
              else if (w.kind === 'caught') w.fielders.slice(0, 1).forEach((p) => get(field, p, newField).catches++);
              else if (w.kind === 'stumped') w.fielders.slice(0, 1).forEach((p) => get(field, p, newField).stumpings++);
              else if (w.kind === 'run out') w.fielders.forEach((p) => get(field, p, newField).runouts++);
            }
          }
          if (bowlSide) {
            const s = get(inW, b.bowler, () => ({ runs: 0, wkts: 0, balls: 0 }));
            const g = get(bowl, b.bowler, newBowl);
            s.runs += b.conceded; s.wkts += credited;
            g.runs += b.conceded; g.wkts += credited; g.wides += b.wides; g.noballs += b.noballs;
            if (b.legal) { s.balls++; g.balls++; if (!b.conceded) g.dots++; }
            if (b.four) g.fours++; if (b.six) g.sixes++;
          }
        }
        if (inRange && bowlSide && f.batter == null && sameBowler && overLegal >= 6 && !overConceded && (f.bowler == null || f.bowler === overBowler)) get(bowl, overBowler, newBowl).maidens++;
      }

      for (const [p, s] of inB) {
        const g = get(bat, p, newBat);
        g.inns++; if (s.out) g.outs++; else g.no++;
        if (s.runs > g.hs || (s.runs === g.hs && !s.out)) { g.hs = s.runs; g.hsNo = !s.out; }
        if (s.runs >= 100) g.hundreds++; else if (s.runs >= 50) g.fifties++;
        if (!s.runs && s.out) g.ducks++;
        g.scores.push({ mi, ii, runs: s.runs, balls: s.balls, out: s.out });
      }
      for (const [p, s] of inW) {
        const g = get(bowl, p, newBowl);
        if (!g.inns || s.wkts > g.bestW || (s.wkts === g.bestW && s.runs < g.bestR)) { g.bestW = s.wkts; g.bestR = s.runs; }
        g.inns++; if (s.wkts >= 5) g.five++; else if (s.wkts === 4) g.four++;
        g.log.push({ mi, ii, ...s });
      }
      if (batSide) {
        const t = get(teams, batting, () => ({ inns: 0, runs: 0, wkts: 0, balls: 0, fours: 0, sixes: 0, dots: 0, cInns: 0, cRuns: 0, cWkts: 0, cBalls: 0, cDots: 0 }));
        t.inns++; t.runs += tRuns; t.wkts += tWk; t.balls += tBalls; t.fours += tF; t.sixes += tS; t.dots += tDots;
      }
      if (bowlSide) {
        const t = get(teams, bowling, () => ({ inns: 0, runs: 0, wkts: 0, balls: 0, fours: 0, sixes: 0, dots: 0, cInns: 0, cRuns: 0, cWkts: 0, cBalls: 0, cDots: 0 }));
        t.cInns++; t.cRuns += tRuns; t.cWkts += tWk; t.cBalls += tBalls; t.cDots += tDots;
      }
    });
  });
  for (const [k, s] of bat) if (!s.matches && !s.inns) bat.delete(k); else finishBat(s);
  for (const [k, s] of bowl) if (!s.inns) bowl.delete(k); else finishBowl(s);
  return { bat, bowl, field, teams };
}

export function scorecard(db, mi) {
  const m = db.matches[mi];
  return m.inns.map((meta, ii) => {
    const bat = new Map(), bowl = new Map(), overs = [], fow = [], stands = [];
    const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0, penalty: 0 };
    let runs = 0, wk = 0, legal = 0, stand = null;
    const batter = (p) => get(bat, p, () => ({ p, runs: 0, balls: 0, fours: 0, sixes: 0, dots: 0, how: null }));
    for (const [over, row] of db.balls[mi][ii]) {
      const o = { over, runs: 0, wkts: 0, bowler: null, balls: [], conceded: 0, legal: 0 };
      for (const raw of row) {
        const b = ball(db, raw, over);
        const s = batter(b.batter); batter(b.nonStriker);
        const w = get(bowl, b.bowler, () => ({ p: b.bowler, balls: 0, runs: 0, wkts: 0, maidens: 0, dots: 0, fours: 0, sixes: 0, wides: 0, noballs: 0 }));
        if (!stand) stand = { a: b.batter, b: b.nonStriker, runs: 0, balls: 0, aRuns: 0, bRuns: 0, extras: 0, wicket: wk + 1, ended: false };
        s.runs += b.bat; if (b.faced) { s.balls++; if (!b.bat) s.dots++; } if (b.four) s.fours++; if (b.six) s.sixes++;
        w.runs += b.conceded; w.wides += b.wides; w.noballs += b.noballs; if (b.four) w.fours++; if (b.six) w.sixes++;
        if (b.legal) { w.balls++; legal++; o.legal++; if (!b.conceded) w.dots++; }
        for (const k of Object.keys(extras)) extras[k] += b[k];
        runs += b.total; o.runs += b.total; o.conceded += b.conceded; o.bowler = b.bowler;
        stand.runs += b.total; stand.extras += b.extras; if (b.faced) stand.balls++;
        if (b.batter === stand.a) stand.aRuns += b.bat; else stand.bRuns += b.bat;
        for (const x of b.wickets) {
          batter(x.out).how = { kind: x.kind, bowler: b.bowler, fielders: x.fielders };
          if (BOWLER_WKT.has(x.kind)) w.wkts++;
          if (!NOT_OUT.has(x.kind)) { wk++; o.wkts++; fow.push({ n: wk, runs, out: x.out, over: oversText(legal), kind: x.kind }); }
          if (stand) { stand.ended = !NOT_OUT.has(x.kind); stands.push(stand); stand = null; }
        }
        o.balls.push({ ...b, score: runs, wk, legalCount: legal });
      }
      o.score = runs; o.wk = wk;
      if (o.legal >= 6 && !o.conceded && o.balls.every((b) => b.bowler === o.bowler)) bowl.get(o.bowler).maidens++;
      overs.push(o);
    }
    if (stand && stand.balls) stands.push(stand);
    runs += extras ? (meta.pen || 0) : 0;
    const k = m.teams.indexOf(meta.team);
    const didNotBat = (m.xi[k] || []).filter((p) => !bat.has(p));
    return { team: meta.team, runs, wk, legal, extras, bat: [...bat.values()], bowl: [...bowl.values()], overs, fow, stands, didNotBat, target: meta.target };
  });
}

/** Balls a side is treated as having faced, for net run rate. */
function nrrBalls(m, ii) {
  const [runs, wk, legal] = m.inns[ii].score;
  const quota = ii === 1 && m.inns[1].target?.[1] ? Math.round(Math.floor(m.inns[1].target[1]) * 6 + (m.inns[1].target[1] % 1) * 10) : m.overs * 6;
  return wk >= 10 ? quota : legal;
}

/** League table with points and net run rate. extra = hypothetical results. */
export function pointsTable(db, season, { upto = null, extra = [] } = {}) {
  const rows = new Map();
  const row = (t) => get(rows, t, () => ({ team: t, p: 0, w: 0, l: 0, nr: 0, pts: 0, rf: 0, bf: 0, ra: 0, ba: 0, form: [] }));
  const add = (t1, t2, winner) => {
    const a = row(t1), b = t2 ? row(t2) : null;
    for (const x of [a, b]) if (x) x.p++;
    if (!winner) { for (const x of [a, b]) if (x) { x.nr++; x.pts += 1; x.form.push('N'); } return; }
    const win = winner === t1 ? a : b, lose = winner === t1 ? b : a;
    win.w++; win.pts += 2; win.form.push('W'); if (lose) { lose.l++; lose.form.push('L'); }
  };
  for (const m of db.matches) {
    if (m.season !== season || m.stage !== 'League' || m.void) continue;
    if (upto && m.date > upto) continue;
    add(m.teams[0], m.teams[1], m.winner);
    if (m.result === 'no result' || m.inns.length < 2) continue;
    const [first, second] = m.inns;
    let r1 = first.score[0], b1 = nrrBalls(m, 0);
    // rain-revised chase: side batting first is credited with target minus one in the revised overs
    if (m.method && second.target) { r1 = second.target[0] - 1; b1 = nrrBalls({ ...m, inns: [{ score: [0, 10, 0] }, second] }, 1); b1 = Math.round(Math.floor(second.target[1]) * 6 + (second.target[1] % 1) * 10); }
    const r2 = second.score[0], b2 = nrrBalls(m, 1);
    const a = row(first.team), b = row(second.team);
    a.rf += r1; a.bf += b1; a.ra += r2; a.ba += b2;
    b.rf += r2; b.bf += b2; b.ra += r1; b.ba += b1;
  }
  if (!upto) for (const x of db.abandoned) if (x.season === season) add(x.teams[0], x.teams[1] || null, null);
  for (const x of extra) add(x.teams[0], x.teams[1], x.winner);
  const out = [...rows.values()].map((r) => ({ ...r, nrr: (r.bf ? (r.rf * 6) / r.bf : 0) - (r.ba ? (r.ra * 6) / r.ba : 0) }));
  out.sort((a, b) => b.pts - a.pts || b.w - a.w || b.nrr - a.nrr || a.team.localeCompare(b.team));
  return out;
}

export function champion(db, season) {
  const f = db.matches.find((m) => m.season === season && m.stage === 'Final');
  return f?.winner ? { winner: f.winner, runnerUp: f.teams.find((t) => t !== f.winner), id: f.id } : null;
}

// ---- win probability and projection (mirrors pipeline/model.py) ----
export function features(n, legal, wk, runs, target, par) {
  const left = Math.max(120 - legal, 0), inHand = 10 - wk, frac = left / 120;
  if (n === 1) { const gap = (runs - par * (legal / 120)) / 30; return [1, gap, inHand / 10, (inHand / 10) * frac, frac, gap * frac]; }
  const need = Math.max(target - runs, 0);
  const rrr = left ? Math.min((need * 6) / left, 36) : need ? 36 : 0;
  const rate = rrr / (par / 20); // measured against the era's typical score
  return [1, rate, inHand / 10, frac, need / par, (inHand / 10) * frac, rate * (1 - frac), rate * (inHand / 10), (target - par) / 50];
}

/** Probability (0..1) that the batting side wins from this state. */
export function winProb(model, { innings, legal, wk, runs, target, par }) {
  if (innings === 2) {
    if (runs >= target) return 1;
    if (wk >= 10 || legal >= 120) return runs === target - 1 ? 0.5 : 0;
  }
  const x = features(innings, legal, wk, runs, target, par), w = model.weights[innings];
  const z = x.reduce((a, v, i) => a + v * w[i], 0);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

export function projections(model, { legal, wk, runs, recent, venuePar }) {
  const left = Math.max(120 - legal, 0);
  const crr = legal ? (runs * 6) / legal : 0;
  const out = [
    { name: 'Current run rate continues', total: Math.round(runs + (crr * left) / 6), note: `${crr.toFixed(2)} an over for ${oversText(left)} overs` },
    { name: 'Last five overs repeat', total: Math.round(runs + ((recent ?? crr) * left) / 6), note: `${(recent ?? crr).toFixed(2)} an over` },
    { name: 'Historical resources', total: Math.round(runs + (wk >= 10 ? 0 : model.resources[left][wk])), note: `Average runs added from ${left} balls left, ${wk} down (${model.resourceSeasons[0]}–${model.resourceSeasons.at(-1)})` },
  ];
  if (venuePar) out.push({ name: 'Venue average pace', total: Math.round(runs + (venuePar * left) / 120), note: `Ground first-innings average ${venuePar.toFixed(0)}` });
  return out;
}

export function venueStats(db, vi, from = null) {
  const s = { matches: 0, first: [], second: [], batFirstWins: 0, chaseWins: 0, high: null, low: null, fours: 0, sixes: 0, tossFieldFirst: 0, tossWinnerWins: 0, decided: 0 };
  db.matches.forEach((m, mi) => {
    if (m.venue !== vi || (from && m.season < from)) return;
    s.matches++;
    const full = !m.method && m.overs === 20 && m.inns.length === 2;
    if (m.winner && m.inns.length === 2) {
      s.decided++;
      if (m.winner === m.inns[0].team) s.batFirstWins++; else s.chaseWins++;
      if (m.winner === m.toss[0]) s.tossWinnerWins++;
    }
    if (m.toss[1] === 'field') s.tossFieldFirst++;
    if (full) { s.first.push(m.inns[0].score[0]); s.second.push(m.inns[1].score[0]); }
    m.inns.forEach((i, ii) => {
      const rec = { runs: i.score[0], wk: i.score[1], team: i.team, mi };
      if (!s.high || rec.runs > s.high.runs) s.high = rec;
      // a low total only means something for a side bowled out or that used all its overs
      if ((i.score[1] >= 10 || i.score[2] >= 120) && (!s.low || rec.runs < s.low.runs)) s.low = rec;
      for (const [, row] of db.balls[mi][ii]) for (const b of row) if (!b[6]) { if (b[3] === 4) s.fours++; if (b[3] === 6) s.sixes++; }
    });
  });
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  s.avgFirst = mean(s.first); s.avgSecond = mean(s.second);
  return s;
}

export function headToHead(db, a, b) {
  const games = db.matches.map((m, mi) => ({ m, mi })).filter(({ m }) => m.teams.includes(a) && m.teams.includes(b));
  return {
    games, played: games.length,
    a: games.filter(({ m }) => m.winner === a).length,
    b: games.filter(({ m }) => m.winner === b).length,
    none: games.filter(({ m }) => !m.winner).length,
  };
}

export function teamRecord(db, t, filter = () => true) {
  const r = { p: 0, w: 0, l: 0, nr: 0, batFirst: [0, 0], chase: [0, 0], close: [0, 0] };
  for (const m of db.matches) {
    if (!m.teams.includes(t) || !filter(m)) continue;
    r.p++;
    if (!m.winner) { r.nr++; continue; }
    const won = m.winner === t;
    if (won) r.w++; else r.l++;
    if (m.inns.length === 2) { const k = m.inns[0].team === t ? r.batFirst : r.chase; k[1]++; if (won) k[0]++; }
    // close finish: decided by 10 runs or fewer, 3 wickets or fewer, or a tie-break
    const close = m.result === 'tie' || (m.by && ((m.by[0] === 'runs' && m.by[1] <= 10) || (m.by[0] === 'wickets' && m.by[1] <= 3)));
    if (close) { r.close[1]++; if (won) r.close[0]++; }
  }
  r.winPct = div(r.w, r.w + r.l, 100);
  return r;
}

export function resultText(db, m) {
  const name = (t) => db.teams[t].name;
  if (m.result === 'no result') return 'No result';
  if (m.result === 'tie') return m.winner ? `Tied; ${name(m.winner)} won the tie-break` : 'Tied';
  if (!m.winner) return 'No winner';
  const by = m.by ? (m.by[0] === 'innings' ? '' : ` by ${m.by[1]} ${m.by[1] === 1 ? m.by[0].replace(/s$/, '') : m.by[0]}`) : '';
  return `${name(m.winner)} won${by}${m.method ? ` (${m.method})` : ''}`;
}

/** Percentile rank (0..100) of v within values. */
export function percentile(values, v) {
  if (!values.length) return null;
  let below = 0, same = 0;
  for (const x of values) { if (x < v) below++; else if (x === v) same++; }
  return (100 * (below + same / 2)) / values.length;
}

/** Nearest players by standardised distance across the given stat keys. */
export function similar(map, id, keys, minInns, count = 6) {
  const pool = [...map.entries()].filter(([, s]) => s.inns >= minInns && keys.every((k) => s[k] != null && isFinite(s[k])));
  const me = pool.find(([p]) => p === id);
  if (!me) return [];
  const sd = keys.map((k) => {
    const mean = pool.reduce((a, [, s]) => a + s[k], 0) / pool.length;
    return Math.sqrt(pool.reduce((a, [, s]) => a + (s[k] - mean) ** 2, 0) / pool.length) || 1;
  });
  return pool.filter(([p]) => p !== id)
    .map(([p, s]) => ({ p, s, d: Math.sqrt(keys.reduce((a, k, i) => a + ((s[k] - me[1][k]) / sd[i]) ** 2, 0)) }))
    .sort((a, b) => a.d - b.d).slice(0, count);
}
