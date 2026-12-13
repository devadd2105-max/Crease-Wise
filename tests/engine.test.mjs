import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as E from '../site/js/engine.js';

// The data files are built by `npm run data` and are not committed.
if (!fs.existsSync(new URL('../site/data/core.json', import.meta.url))) {
  throw new Error('site/data is missing: run `npm run data` first.');
}

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../site/data/${f}`, import.meta.url)));
const core = read('core.json');
const db = E.createDB(core, read('balls.json'));
const model = read('model.json');
const all = E.aggregate(db);

test('career totals match an independent recount of the raw files', { skip: !process.env.RAW }, () => {
  const truth = JSON.parse(execFileSync('python3', ['tests/verify.py', process.env.RAW], { maxBuffer: 1 << 26 }));
  assert.equal(Object.values(truth).reduce((a, v) => a + v[0], 0), [...all.bat.values()].reduce((a, s) => a + s.runs, 0));
  const key = (v) => v.join(',');
  const a = Object.values(truth).filter((v) => v.some(Boolean)).map(key).sort();
  const ids = new Set([...all.bat.keys(), ...all.bowl.keys()]);
  const b = [...ids].map((p) => {
    const s = all.bat.get(p), w = all.bowl.get(p);
    return [s?.runs || 0, s?.balls || 0, s?.sixes || 0, w?.wkts || 0, w?.runs || 0, w?.balls || 0];
  }).filter((v) => v.some(Boolean)).map(key).sort();
  assert.deepEqual(b, a);
});

test('scorecards agree with innings summaries for every match', () => {
  db.matches.forEach((m, mi) => {
    E.scorecard(db, mi).forEach((c, ii) => {
      assert.deepEqual([c.runs, c.wk, c.legal], m.inns[ii].score, `match ${m.id}`);
      const bat = c.bat.reduce((a, b) => a + b.runs, 0);
      const ex = Object.values(c.extras).reduce((a, b) => a + b, 0);
      assert.equal(bat + ex + (m.inns[ii].pen || 0), c.runs, `match ${m.id}`);
    });
  });
});

test('every completed season has a champion and a full league table', () => {
  const finished = db.seasons.filter((s) => db.matches.some((m) => m.season === s && m.stage === 'Final'));
  assert.ok(finished.length >= 19);
  for (const s of finished) {
    assert.ok(E.champion(db, s), `champion ${s}`);
    const games = E.pointsTable(db, s).map((r) => r.p);
    assert.equal(Math.min(...games), Math.max(...games), `uneven games played in ${s}: ${games}`);
  }
});

// Published final tables, used as outside reference points.
const published = {
  2022: [['GT', 20, 0.316], ['RR', 18, 0.298], ['LSG', 18, 0.251], ['RCB', 16, -0.253]],
  2023: [['GT', 20, 0.809], ['CSK', 17, 0.652], ['LSG', 17, 0.284], ['MI', 16, -0.044]],
  2024: [['KKR', 20, 1.428], ['SRH', 17, 0.414], ['RR', 17, 0.273], ['RCB', 14, 0.459]],
};
for (const [season, rows] of Object.entries(published)) {
  test(`points and net run rate match the published ${season} top four`, () => {
    const got = E.pointsTable(db, +season).slice(0, 4);
    rows.forEach(([team, pts, nrr], i) => {
      assert.equal(got[i].team, team);
      assert.equal(got[i].pts, pts);
      assert.ok(Math.abs(got[i].nrr - nrr) < 0.0015, `${team} NRR ${got[i].nrr.toFixed(3)} v ${nrr}`);
    });
  });
}

test('win probability is bounded and moves the right way', () => {
  const base = { innings: 2, legal: 60, wk: 3, runs: 80, target: 171, par: 170 };
  const p = E.winProb(model, base);
  assert.ok(p > 0 && p < 1);
  assert.ok(E.winProb(model, { ...base, runs: 110 }) > p);
  assert.ok(E.winProb(model, { ...base, wk: 7 }) < p);
  assert.equal(E.winProb(model, { ...base, runs: 171 }), 1);
});

test('batter against bowler adds up to the career total', () => {
  const [p, s] = [...all.bat].sort((a, b) => b[1].runs - a[1].runs)[0];
  let runs = 0;
  for (const [bw] of all.bowl) {
    const r = E.aggregate(db, { ...E.emptyFilter(), batter: p, bowler: bw }).bat.get(p);
    runs += r?.runs || 0;
    if (runs > s.runs) break;
  }
  assert.equal(runs, s.runs);
});

test('the browser builds the same model inputs as the training code', () => {
  const cases = [[1, 0, 0, 0, 0, 170], [1, 63, 2, 91, 0, 186.5], [2, 0, 0, 0, 156, 191.2], [2, 77, 5, 101, 203, 165.8], [2, 120, 8, 150, 160, 170]];
  const code = 'import json,sys; sys.path.insert(0,"pipeline"); import model; print(json.dumps([model.features(*c) for c in json.loads(sys.argv[1])]))';
  const py = JSON.parse(execFileSync('python3', ['-c', code, JSON.stringify(cases)]));
  cases.forEach((c, i) => E.features(...c).forEach((v, k) => assert.ok(Math.abs(v - py[i][k]) < 1e-9, `case ${i} feature ${k}`)));
});

test('simulated league table equals the real one when nothing is changed', () => {
  const table = E.pointsTable(db, 2023);
  assert.equal(table.reduce((a, r) => a + r.pts, 0), table.reduce((a, r) => a + r.p, 0));
});
