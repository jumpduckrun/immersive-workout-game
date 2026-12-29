const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/plan.js');
require('../js/pose.js');
const { Tracker, read } = globalThis.WorkoutPose;
const { HIT_SPACING } = globalThis.WorkoutPlan;

// A player 0.2 wide who jogs (small bounce and sway) and acts through `act`.
function play(act, until) {
  const tracker = new Tracker();
  for (let t = 0; t <= until; t += 0.05) {
    const a = act(t);
    tracker.add({
      t, width: 0.2, x: 0.6 + 0.015 * Math.sin(t * 8) + (a.x || 0), y: 0.4 + 0.02 * Math.abs(Math.sin(t * 9)) + (a.y || 0),
      arms: [{ reach: a.left || 0.7, drop: 0.1 }, { reach: a.right || 0.7, drop: a.low || 0.1 }],
    });
  }
  return tracker;
}
const during = (t, at, value) => (Math.abs(t - at) < 0.25 ? value : {});
const event = (move, hits = 1) => ({ t: 10, move, hits });
const moves = { jump: { y: -0.1 }, duck: { y: 0.16 }, left: { x: 0.16 }, right: { x: -0.16 } };

test('each move is recognised, and only as itself', () => {
  for (const done of Object.keys(moves)) {
    const tracker = play((t) => during(t, 9.8, moves[done]), 10.6);
    for (const asked of Object.keys(moves)) assert.equal(tracker.count(event(asked), HIT_SPACING), asked === done ? 1 : 0, `${done} seen as ${asked}`);
  }
});

test('jogging in place scores nothing', () => {
  const tracker = play(() => ({}), 10.6);
  for (const move of [...Object.keys(moves), 'punch']) assert.equal(tracker.count(event(move), HIT_SPACING), 0);
});

test('a move made too early does not count', () => {
  const tracker = play((t) => during(t, 7, moves.jump), 10.6);
  assert.equal(tracker.count(event('jump'), HIT_SPACING), 0);
});

test('punches are counted one by one, never above the series', () => {
  const at = [9.5, 10.1, 10.7];
  const act = (t) => ({ left: Math.abs(t - at[0]) < 0.12 || Math.abs(t - at[2]) < 0.12 ? 0.96 : 0.6, right: Math.abs(t - at[1]) < 0.12 ? 0.96 : 0.6 });
  assert.equal(play(act, 12).count(event('punch', 4), HIT_SPACING), 3);
  assert.equal(play(act, 12).count(event('punch', 2), HIT_SPACING), 2);
});

test('a straight arm hanging down is not a punch', () => {
  assert.equal(play((t) => (Math.abs(t - 10) < 0.2 ? { right: 0.98, low: 0.4 } : {}), 11).count(event('punch'), HIT_SPACING), 0);
});

test('hidden shoulders give no sample', () => {
  const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.2 }));
  assert.equal(read(body, body, 1.33, 0), null);
});
