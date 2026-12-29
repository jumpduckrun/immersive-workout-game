const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/plan.js');
const { build, segmentAt, distanceAt, movesDone, LENGTHS, PACES, HIT_SPACING } = globalThis.WorkoutPlan;

const all = [];
for (const minutes of LENGTHS) for (const pace of Object.keys(PACES)) for (let seed = 1; seed <= 25; seed++) all.push(build({ minutes, pace, seed }));

test('segments cover the chosen length without gaps', () => {
  for (const p of all) {
    let at = 0;
    for (const s of p.segments) { assert.ok(Math.abs(s.start - at) < 1e-6); assert.ok(s.end > s.start); at = s.end; }
    assert.ok(Math.abs(at - p.minutes * 60) < 1e-6);
  }
});

test('every run warms up first and cools down last', () => {
  for (const p of all) {
    assert.equal(p.segments[0].kind, 'warmup');
    assert.equal(p.segments.at(-1).kind, 'cooldown');
  }
});

test('longer runs include water breaks', () => {
  const count = (m) => build({ minutes: m, pace: 'medium', seed: 1 }).segments.filter((s) => s.kind === 'water').length;
  assert.deepEqual([1, 3, 5, 10].map(count), [0, 0, 1, 2]);
});

test('moves only happen inside levels, with room to react', () => {
  for (const p of all) {
    let freeAt = 0;
    let last = null;
    for (const e of p.events) {
      const end = e.t + (e.hits - 1) * HIT_SPACING;
      assert.equal(segmentAt(p, e.t).kind, 'level');
      assert.equal(segmentAt(p, end).kind, 'level');
      assert.ok(e.t - freeAt >= 1.7, `${p.pace} gap ${e.t - freeAt}`);
      assert.notEqual(e.move, last);
      freeAt = end;
      last = e.move;
    }
  }
});

test('same seed gives the same run, another seed a different one', () => {
  const o = { minutes: 5, pace: 'hard', seed: 42 };
  assert.deepEqual(build(o), build(o));
  assert.notDeepEqual(build(o).events, build({ ...o, seed: 43 }).events);
});

test('distance never jumps between segments', () => {
  const p = build({ minutes: 10, pace: 'hard', seed: 3 });
  for (const s of p.segments.slice(1)) assert.ok(Math.abs(distanceAt(p, s.start) - distanceAt(p, s.start - 1e-6)) < 1e-3);
});

test('all moves are counted at the end', () => {
  for (const p of all) { assert.equal(movesDone(p, 0), 0); assert.equal(movesDone(p, p.total), p.moves); }
});

test('bad input falls back to a normal run', () => {
  const p = build({ minutes: 99, pace: 'nope', seed: NaN });
  assert.deepEqual([p.minutes, p.pace, p.seed], [3, 'medium', 1]);
});
