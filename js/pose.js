// Decides from body positions whether a move was really made. Pure code, no
// camera here, so it can be tested in Node. Lengths are in shoulder widths,
// which makes the limits work at any distance from the camera.
(function (root) {
  'use strict';

  const LIMITS = { jump: 0.3, duck: 0.55, step: 0.5, armOut: 0.88, armBack: 0.78 };
  const EARLY = 1.2; // seconds before the obstacle that already count
  const LATE = 0.6;
  const MEMORY = 7;

  const median = (list) => {
    const s = [...list].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  // image: 33 landmarks as 0..1 of the frame, world: the same in metres.
  // Returns null when the shoulders are not clearly visible.
  function read(image, world, aspect, t) {
    const l = image[11];
    const r = image[12];
    if (!l || !r || Math.min(l.visibility, r.visibility) < 0.5) return null;
    const width = Math.hypot((l.x - r.x) * aspect, l.y - r.y);
    const arms = [[11, 13, 15], [12, 14, 16]].map(([s, e, w]) => {
      if (Math.min(image[e].visibility, image[w].visibility) < 0.4) return null;
      return {
        // 1 is a straight arm, about 0.7 is a running arm.
        reach: length(world[s], world[w]) / (length(world[s], world[e]) + length(world[e], world[w])),
        drop: image[w].y - image[s].y,
      };
    });
    return { t, x: ((l.x + r.x) / 2) * aspect, y: (l.y + r.y) / 2, width, arms };
  }

  class Tracker {
    constructor() { this.reset(); }
    reset() {
      this.samples = [];
      this.punches = [];
      this.out = [false, false];
    }
    add(sample) {
      this.samples.push(sample);
      while (this.samples[0].t < sample.t - MEMORY) this.samples.shift();
      const width = this.width();
      sample.arms.forEach((arm, i) => {
        if (!arm) return;
        if (!this.out[i] && arm.reach > LIMITS.armOut && arm.drop < width * 0.8) {
          this.out[i] = true;
          this.punches.push(sample.t);
        } else if (arm.reach < LIMITS.armBack) {
          this.out[i] = false;
        }
      });
    }
    width() { return median(this.samples.map((s) => s.width)); }

    // How many of the event's hits have been made so far.
    count(event, spacing) {
      const from = event.t - EARLY;
      const to = event.t + (event.hits - 1) * spacing + LATE;
      if (event.move === 'punch') return Math.min(event.hits, this.punches.filter((t) => t >= from && t <= to).length);
      const inside = this.samples.filter((s) => s.t >= from && s.t <= to);
      if (this.samples.length < 10 || !inside.length) return 0;
      const width = this.width();
      if (event.move === 'jump' || event.move === 'duck') {
        const standing = median(this.samples.map((s) => s.y));
        const up = (s) => (standing - s.y) / width;
        return inside.some((s) => (event.move === 'jump' ? up(s) > LIMITS.jump : up(s) < -LIMITS.duck)) ? 1 : 0;
      }
      const before = this.samples.filter((s) => s.t >= from - 0.5 && s.t < from);
      const start = median((before.length ? before : inside.slice(0, 1)).map((s) => s.x));
      // The camera sees the player from the front, so their left is its right.
      const side = event.move === 'left' ? 1 : -1;
      return inside.some((s) => ((s.x - start) * side) / width > LIMITS.step) ? 1 : 0;
    }
    closed(event, spacing, t) { return t > event.t + (event.hits - 1) * spacing + LATE; }
  }

  root.WorkoutPose = { read, Tracker, LIMITS, EARLY, LATE };
})(globalThis);
