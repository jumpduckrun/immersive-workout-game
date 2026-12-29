// Builds a whole workout up front: segments (warm-up, levels, sprints, breaks)
// and the moves inside them. Pure code, no DOM, so it can be tested in Node.
(function (root) {
  'use strict';

  const PACES = {
    easy: { gap: 4.0, speed: 7, hits: [1, 1] },
    medium: { gap: 3.1, speed: 9, hits: [1, 2] },
    hard: { gap: 2.4, speed: 11, hits: [2, 4] },
  };
  const LENGTHS = [1, 3, 5, 10];
  const LEVEL_NAMES = ['Lava Road', 'Ice Canyon', 'Ember Field', 'Glacier Gate', 'Volcano Rim', 'Frozen Harbor', 'Fire Summit', 'White Peak'];
  const MOVES = ['jump', 'duck', 'left', 'right', 'punch'];
  const HIT_SPACING = 0.6;

  // Small seeded generator: the same seed always gives the same run.
  function random(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function build(options) {
    const minutes = LENGTHS.includes(options.minutes) ? options.minutes : 3;
    const paceName = PACES[options.pace] ? options.pace : 'medium';
    const pace = PACES[paceName];
    const seed = Number.isFinite(options.seed) ? options.seed >>> 0 : 1;
    const rnd = random(seed);

    const total = minutes * 60;
    const warm = minutes === 1 ? 8 : 20;
    const cool = minutes === 1 ? 6 : 20;
    const breaks = Math.floor(minutes / 5);
    const breakLength = 15;
    const work = total - warm - cool - breaks * breakLength;
    const levels = Math.max(1, Math.round(work / 75));
    const levelLength = work / levels;
    const sprint = 8;

    const segments = [];
    let at = 0;
    const add = (kind, name, world, length, speed) => {
      segments.push({ kind, name, world, start: at, end: at + length, speed });
      at += length;
    };

    add('warmup', 'Warm up', 'lava', warm, 5);
    let breaksDone = 0;
    for (let i = 0; i < levels; i++) {
      const world = i % 2 ? 'ice' : 'lava';
      const name = LEVEL_NAMES[i % LEVEL_NAMES.length];
      add('level', name, world, levelLength - sprint, pace.speed);
      add('sprint', name, world, sprint, pace.speed * 1.5);
      if (breaksDone < breaks && i + 1 === Math.round(((breaksDone + 1) * levels) / (breaks + 1))) {
        add('water', 'Water break', world, breakLength, 1.5);
        breaksDone++;
      }
    }
    add('cooldown', 'Cool down', segments[segments.length - 1].world, cool, 3);

    let distance = 0;
    for (const s of segments) {
      s.distance = distance;
      distance += (s.end - s.start) * s.speed;
    }

    const events = [];
    let last = null;
    let level = 0;
    for (const s of segments) {
      if (s.kind !== 'level') continue;
      const progress = levels > 1 ? level / (levels - 1) : 0;
      const gap = pace.gap * (1 - 0.25 * progress);
      let t = s.start + 2.5;
      while (t < s.end - 1.5) {
        const choices = MOVES.filter((m) => m !== last);
        const move = choices[Math.floor(rnd() * choices.length)];
        let hits = 1;
        if (move === 'punch') {
          const [low, high] = pace.hits;
          hits = low + Math.floor(rnd() * (high - low + 1));
          while (hits > 1 && t + (hits - 1) * HIT_SPACING > s.end - 1) hits--;
        }
        events.push({ t, move, hits });
        last = move;
        t += (hits - 1) * HIT_SPACING + gap;
      }
      level++;
    }

    return {
      minutes, pace: paceName, seed, total, segments, events,
      moves: events.reduce((sum, e) => sum + e.hits, 0),
    };
  }

  function segmentAt(plan, t) {
    return plan.segments.find((s) => t < s.end) || plan.segments[plan.segments.length - 1];
  }

  function distanceAt(plan, t) {
    const s = segmentAt(plan, t);
    return s.distance + (t - s.start) * s.speed;
  }

  // Moves finished by time t, counting every punch in a series.
  function movesDone(plan, t) {
    let n = 0;
    for (const e of plan.events) {
      if (e.t > t) break;
      n += Math.min(e.hits, 1 + Math.floor((t - e.t) / HIT_SPACING + 1e-9));
    }
    return n;
  }

  root.WorkoutPlan = { build, segmentAt, distanceAt, movesDone, random, PACES, LENGTHS, MOVES, HIT_SPACING };
})(globalThis);
