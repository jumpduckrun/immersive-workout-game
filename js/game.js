// Draws the run and drives the clock. The plan itself comes from plan.js.
(function () {
  'use strict';

  const { build, segmentAt, distanceAt, movesDone, random, PACES, LENGTHS, HIT_SPACING } = globalThis.WorkoutPlan;
  const { Tracker, EARLY } = globalThis.WorkoutPose;
  const camera = globalThis.WorkoutCamera;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const canvas = $('view');
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const LABEL = { jump: 'Jump', duck: 'Duck', left: 'Step left', right: 'Step right', punch: 'Punch' };
  const REST = {
    warmup: ['Warm up', 'March in place and roll your shoulders'],
    level: ['Run', 'Run in place, eyes on the track'],
    sprint: ['Sprint', 'High knees, as fast as you can'],
    water: ['Water break', 'Walk it off and take a sip'],
    cooldown: ['Cool down', 'Slow march and deep breaths'],
  };
  const LEAD = 1.7;

  /* ---------- settings ---------- */
  const params = new URLSearchParams(location.search);
  const settings = {
    minutes: LENGTHS.includes(+params.get('minutes')) ? +params.get('minutes') : 3,
    pace: PACES[params.get('pace')] ? params.get('pace') : 'medium',
    seed: params.has('seed') && Number.isFinite(+params.get('seed')) ? +params.get('seed') >>> 0 : null,
    sound: params.get('sound') !== 'off',
    voice: params.get('voice') !== 'off',
  };
  const form = $('setup');
  form.elements.minutes.value = String(settings.minutes);
  form.elements.pace.value = settings.pace;
  form.elements.sound.checked = settings.sound;
  form.elements.voice.checked = settings.voice;

  /* ---------- state ---------- */
  const demo = build({ minutes: 3, pace: 'medium', seed: 7 });
  let plan = demo;
  let mode = 'idle'; // idle, camera, running, paused, done
  let clock = 0;
  let last = 0;
  let demoClock = 27;
  let spoken = -1;
  let spokenSegment = null;
  let hitsPlayed = 0;
  let iceMix = 0;
  let lock = null;

  // Camera mode
  const video = $('cam');
  const tracker = new Tracker();
  let watching = false;
  let attempt = 0;
  let judging = 0;
  let credited = 0;
  let hits = 0;
  let seenAt = 0;
  let steadySince = 0;
  let verdictUntil = 0;

  /* ---------- sound ---------- */
  let audio = null;
  let master = null;
  let beat = 0;
  let nextBeat = 0;
  let noise = null;

  function openAudio() {
    if (!audio) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio = new Audio();
      master = audio.createGain();
      master.gain.value = 0.5;
      master.connect(audio.destination);
      noise = audio.createBuffer(1, audio.sampleRate * 0.3, audio.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    audio.resume();
    nextBeat = audio.currentTime + 0.1;
  }
  function tone(at, from, to, length, volume, type) {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(volume, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + length);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + length);
  }
  function hiss(at, length, volume, pitch) {
    const s = audio.createBufferSource();
    const f = audio.createBiquadFilter();
    const g = audio.createGain();
    s.buffer = noise;
    f.type = 'bandpass';
    f.frequency.value = pitch;
    g.gain.setValueAtTime(volume, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + length);
    s.connect(f).connect(g).connect(master);
    s.start(at);
    s.stop(at + length);
  }
  function music(kind) {
    if (!audio || !settings.sound) return;
    const bpm = { warmup: 116, level: 136, sprint: 160, water: 92, cooldown: 92 }[kind];
    const eighth = 30 / bpm;
    if (nextBeat < audio.currentTime) nextBeat = audio.currentTime + 0.02;
    while (nextBeat < audio.currentTime + 0.2) {
      const soft = kind === 'water' || kind === 'cooldown';
      const notes = [55, 55, 65.4, 55, 73.4, 65.4, 49, 49];
      if (beat % 2 === 0) tone(nextBeat, 140, 42, 0.16, soft ? 0.3 : 0.7);
      else hiss(nextBeat, 0.05, soft ? 0.05 : 0.16, 8000);
      if (!soft && beat % 4 === 2) hiss(nextBeat, 0.13, 0.22, 1900);
      tone(nextBeat, notes[(beat >> 1) % 8], notes[(beat >> 1) % 8] * 0.99, eighth * 0.9, soft ? 0.06 : 0.13, 'sawtooth');
      nextBeat += eighth;
      beat++;
    }
  }
  function cueSound(move) {
    if (!audio || !settings.sound) return;
    const [a, b] = { jump: [440, 880], duck: [660, 300], left: [520, 520], right: [620, 620], punch: [330, 330] }[move];
    tone(audio.currentTime, a, b, 0.16, 0.28, 'triangle');
  }
  function hitSound() {
    if (!audio || !settings.sound) return;
    tone(audio.currentTime, 190, 50, 0.14, 0.7);
    hiss(audio.currentTime, 0.18, 0.5, 900);
  }
  function say(text) {
    if (!settings.voice || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 1.25;
    speechSynthesis.speak(u);
  }

  /* ---------- drawing ---------- */
  let W = 0;
  let H = 0;
  const cam = { x: 0, y: 1.6 };
  let F = 1;
  let horizon = 0;

  function resize() {
    const r = stage.getBoundingClientRect();
    const d = Math.min(devicePixelRatio || 1, 2);
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * d);
    canvas.height = Math.round(H * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    F = Math.min(H * 0.78, W * 0.95);
    horizon = H * 0.44;
  }
  const px = (x, z) => W / 2 + ((x - cam.x) * F) / z;
  const py = (y, z) => horizon + ((cam.y - y) * F) / z;
  const mix = (a, b, m) => a.map((v, i) => Math.round(v + (b[i] - v) * m));
  const rgb = (c, a) => `rgb(${c[0]} ${c[1]} ${c[2]} / ${a === undefined ? 1 : a})`;

  const LAVA = { top: [10, 7, 14], low: [92, 26, 16], glow: [255, 112, 32], ground: [24, 13, 14], track: [46, 24, 24], rock: [34, 18, 20], edge: [255, 138, 31], far: [30, 12, 16] };
  const ICE = { top: [5, 10, 22], low: [38, 84, 120], glow: [150, 226, 255], ground: [120, 160, 184], track: [30, 50, 70], rock: [130, 194, 224], edge: [143, 227, 255], far: [44, 80, 108] };
  let color = LAVA;

  function ridge(seed, count) {
    const r = random(seed);
    return Array.from({ length: count + 1 }, (_, i) => [i / count, 0.25 + 0.75 * r() * (i % 2 ? 1 : 0.55)]);
  }
  const RIDGES = [[ridge(4, 18), 0.17, 0.45], [ridge(9, 13), 0.1, 0.8]];
  const flakes = (() => { const r = random(11); return Array.from({ length: 70 }, () => [r(), r(), 0.4 + r(), r() * 6.28]); })();
  const chunks = (() => { const r = random(5); return Array.from({ length: 16 }, () => [r() - 0.5, r(), r() - 0.5, 0.08 + r() * 0.14, r() * 6.28]); })();

  function quad(points, fill) {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  // A solid box seen from the front: top, inner sides, then the face.
  function box(x0, x1, y0, y1, z, depth, face, side, edge, alpha) {
    const zb = z + depth;
    ctx.globalAlpha = alpha;
    const f = [[px(x0, z), py(y0, z)], [px(x1, z), py(y0, z)], [px(x1, z), py(y1, z)], [px(x0, z), py(y1, z)]];
    const b = [[px(x0, zb), py(y0, zb)], [px(x1, zb), py(y0, zb)], [px(x1, zb), py(y1, zb)], [px(x0, zb), py(y1, zb)]];
    if (cam.y > y1) quad([f[3], f[2], b[2], b[3]], side);
    if (cam.y < y0) quad([f[0], f[1], b[1], b[0]], side);
    if (cam.x < x0) quad([f[0], f[3], b[3], b[0]], side);
    if (cam.x > x1) quad([f[1], f[2], b[2], b[1]], side);
    quad(f, face);
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = Math.max(1, (0.035 * F) / z);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawObstacle(e, z, t) {
    const a = Math.min(1, Math.max(0, (46 - z) / 14));
    const neon = { jump: [255, 138, 31], duck: [143, 227, 255], left: [255, 214, 64], right: [255, 214, 64], punch: [255, 74, 60] }[e.move];
    const dark = rgb(mix([26, 20, 26], [24, 38, 54], iceMix));
    const side = rgb(mix([14, 10, 14], [12, 22, 34], iceMix));
    const line = rgb(neon);
    if (e.move === 'jump') {
      box(-1.55, -1.43, 0, 0.72, z, 0.1, line, line, null, a);
      box(1.43, 1.55, 0, 0.72, z, 0.1, line, line, null, a);
      box(-1.6, 1.6, 0.5, 0.74, z, 0.16, line, dark, 'rgb(255 236 214)', a);
    } else if (e.move === 'duck') {
      box(-1.75, -1.55, 0, 2.4, z, 0.3, dark, side, line, a);
      box(1.55, 1.75, 0, 2.4, z, 0.3, dark, side, line, a);
      box(-1.75, 1.75, 1.42, 2.4, z, 0.45, dark, side, line, a);
      stripes(-1.7, 1.7, 1.42, 1.62, z, line, a);
    } else if (e.move === 'left' || e.move === 'right') {
      const s = e.move === 'left' ? 1 : -1;
      const x0 = Math.min(-0.35 * s, 1.75 * s);
      const x1 = Math.max(-0.35 * s, 1.75 * s);
      box(x0, x1, 0, 2.3, z, 0.7, dark, side, line, a);
      arrow((x0 + x1) / 2, 1.25, -s, z, line, a);
    } else {
      for (let i = 0; i < e.hits; i++) {
        const hit = e.t + i * HIT_SPACING;
        const bz = distanceAt(plan, hit) - distanceAt(plan, t) + 1.7;
        const since = t - hit;
        if (bz > 46 || since > 0.7) continue;
        if (since < 0) {
          const ba = Math.min(1, (46 - bz) / 14);
          box(-0.6, 0.6, 0, 2.05, bz, 0.55, dark, side, line, ba);
          target(0, 1.45, bz, line, ba);
        } else {
          shards(since, dark, line);
        }
      }
    }
  }
  function stripes(x0, x1, y0, y1, z, fill, a) {
    ctx.globalAlpha = a;
    const n = 9;
    const w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * w;
      quad([[px(x, z), py(y0, z)], [px(x + w / 2, z), py(y0, z)], [px(x + w, z), py(y1, z)], [px(x + w / 2, z), py(y1, z)]], fill);
    }
    ctx.globalAlpha = 1;
  }
  function arrow(x, y, dir, z, fill, a) {
    ctx.globalAlpha = a;
    const p = (dx, dy) => [px(x + dx * dir, z), py(y + dy, z)];
    quad([p(0.6, 0), p(0, 0.5), p(0, 0.2), p(-0.6, 0.2), p(-0.6, -0.2), p(0, -0.2), p(0, -0.5)], fill);
    ctx.globalAlpha = 1;
  }
  function target(x, y, z, stroke, a) {
    ctx.globalAlpha = a;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1, (0.07 * F) / z);
    for (const r of [0.36, 0.15]) {
      ctx.beginPath();
      ctx.arc(px(x, z), py(y, z), (r * F) / z, 0, 6.29);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function shards(since, fill, stroke) {
    ctx.globalAlpha = Math.max(0, 1 - since / 0.7);
    for (const [cx, cy, cz, size, spin] of chunks) {
      const z = Math.max(0.5, 1.6 - since * 0.6 + cz * 0.4);
      const x = cx * (1.2 + since * 9);
      const y = 0.3 + cy * 1.8 + since * (2.4 * (cy - 0.2)) - 4 * since * since;
      ctx.save();
      ctx.translate(px(x, z), py(y, z));
      ctx.rotate(spin + since * 6 * Math.sign(cx));
      const s = (size * F) / z;
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s, -s * 0.6); ctx.lineTo(s * 0.7, -s); ctx.lineTo(s, s * 0.5); ctx.lineTo(-s * 0.4, s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  const bump = (dt, w) => (Math.abs(dt) >= w ? 0 : Math.cos((dt / w) * Math.PI * 0.5) ** 2);

  function moveCamera(t, segment) {
    let x = 0;
    let y = 1.6;
    for (const e of plan.events) {
      if (e.t < t - 1.2) continue;
      if (e.t > t + 1.2) break;
      const dt = t - e.t;
      if (e.move === 'jump') y += 0.75 * bump(dt - 0.03, 0.42);
      if (e.move === 'duck') y -= 0.8 * bump(dt - 0.03, 0.55);
      if (e.move === 'left') x -= 1.15 * bump(dt - 0.03, 0.75);
      if (e.move === 'right') x += 1.15 * bump(dt - 0.03, 0.75);
    }
    if (!calm.matches) {
      const step = t * (segment.kind === 'sprint' ? 11 : segment.speed < 4 ? 5 : 8.5);
      y += Math.abs(Math.sin(step)) * 0.05;
      x += Math.sin(step) * 0.025;
    }
    cam.x = x;
    cam.y = y;
  }

  function draw(t, dt) {
    const segment = segmentAt(plan, t);
    const d = distanceAt(plan, t);
    const goal = segment.world === 'ice' ? 1 : 0;
    iceMix += (goal - iceMix) * Math.min(1, dt * 1.6);
    color = {};
    for (const k of Object.keys(LAVA)) color[k] = mix(LAVA[k], ICE[k], iceMix);
    moveCamera(t, segment);

    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, rgb(color.top));
    sky.addColorStop(1, rgb(color.low));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, horizon + 1);
    const glow = ctx.createRadialGradient(W / 2, horizon, 0, W / 2, horizon, Math.max(W, H) * 0.5);
    glow.addColorStop(0, rgb(color.glow, 0.55));
    glow.addColorStop(1, rgb(color.glow, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, horizon + 1);

    for (const [points, height, tone] of RIDGES) {
      ctx.beginPath();
      ctx.moveTo(-60, horizon + 1);
      for (const [x, y] of points) ctx.lineTo(-60 + x * (W + 120) - cam.x * 14 * tone, horizon - y * height * H);
      ctx.lineTo(W + 60, horizon + 1);
      ctx.fillStyle = rgb(mix(color.low, color.far, tone));
      ctx.fill();
    }

    const ground = ctx.createLinearGradient(0, horizon, 0, H);
    ground.addColorStop(0, rgb(mix(color.ground, color.glow, 0.45)));
    ground.addColorStop(0.3, rgb(color.ground));
    ground.addColorStop(1, rgb(mix(color.ground, [0, 0, 0], 0.35)));
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizon, W, H - horizon);

    const near = 0.45;
    const far = 90;
    quad([[px(-1.9, near), py(0, near)], [px(1.9, near), py(0, near)], [px(1.9, far), py(0, far)], [px(-1.9, far), py(0, far)]], rgb(color.track));
    for (let i = Math.ceil((d + near) / 4); i * 4 < d + 50; i++) {
      const z = i * 4 - d;
      quad([[px(-1.9, z), py(0, z)], [px(1.9, z), py(0, z)], [px(1.9, z + 0.18), py(0, z + 0.18)], [px(-1.9, z + 0.18), py(0, z + 0.18)]], rgb(color.edge, 0.22 * Math.min(1, (50 - z) / 20)));
    }
    for (const [x, w, a] of [[-1.9, 0.09, 1], [1.81, 0.09, 1], [-0.65, 0.035, 0.45], [0.615, 0.035, 0.45]]) {
      quad([[px(x, near), py(0, near)], [px(x + w, near), py(0, near)], [px(x + w, far), py(0, far)], [px(x, far), py(0, far)]], rgb(color.edge, a));
    }

    // Everything standing up is drawn far to near.
    const things = [];
    for (let i = Math.floor(d / 3); i * 3 < d + 60; i++) {
      const z = i * 3 - d;
      if (z > 0.7) things.push([z, () => rock(i, z)]);
    }
    for (const e of plan.events) {
      const end = e.t + (e.hits - 1) * HIT_SPACING;
      if (end < t - 0.75) continue;
      const z = distanceAt(plan, e.t) - d + (e.move === 'punch' ? 1.7 : 0.9);
      if (z > 46) break;
      if (e.move === 'punch' || z > 0.3) things.push([Math.max(z, 0.3), () => drawObstacle(e, z, t)]);
    }
    things.sort((a, b) => b[0] - a[0]).forEach((o) => o[1]());

    if (!calm.matches) {
      for (const [x, y, s, phase] of flakes) {
        const up = (y - t * 0.06 * s + 100) % 1;
        const down = (y + t * 0.09 * s) % 1;
        ctx.fillStyle = iceMix > 0.5 ? `rgb(235 248 255 / ${0.7 * s})` : `rgb(255 150 60 / ${0.6 * s})`;
        ctx.beginPath();
        ctx.arc(((x + Math.sin(t * 0.7 + phase) * 0.02) % 1) * W, (iceMix > 0.5 ? down : up) * H, 1.7 * s, 0, 6.29);
        ctx.fill();
      }
    }
  }

  function rock(i, z) {
    const r = random(i * 7919 + 3);
    ctx.globalAlpha = Math.min(1, (60 - z) / 20);
    for (const s of [-1, 1]) {
      const x = s * (2.9 + r() * 5);
      const w = 0.5 + r() * 1.1;
      const h = 0.4 + r() * (1.1 + iceMix * 1.6);
      const lean = (r() - 0.5) * w;
      const base = [px(x - w, z), py(0, z)];
      const tip = [px(x + lean, z), py(h, z)];
      const foot = [px(x + w, z), py(0, z)];
      const mid = [px(x + lean * 0.4, z), py(0, z)];
      quad([base, tip, mid], rgb(mix(color.rock, [0, 0, 0], s < 0 ? 0.45 : 0.1)));
      quad([mid, tip, foot], rgb(mix(color.rock, [0, 0, 0], s < 0 ? 0.1 : 0.45)));
      if (iceMix < 0.5) quad([base, foot, [px(x + w * 1.3, z), py(-0.08, z)], [px(x - w * 1.3, z), py(-0.08, z)]], rgb(LAVA.glow, 0.7));
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- on-screen text ---------- */
  const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  function updateHud(t) {
    const segment = segmentAt(plan, t);
    const index = plan.events.findIndex((e) => e.t + (e.hits - 1) * HIT_SPACING > t - 0.2);
    const next = plan.events[index];
    const active = next && next.t - t < LEAD ? next : null;
    const cue = $('cue');

    if (active) {
      const left = active.hits - Math.max(0, Math.floor((t - active.t) / HIT_SPACING + 1));
      setText($('cue-word'), LABEL[active.move]);
      setText($('cue-note'), active.hits > 1 ? `${Math.max(1, Math.min(active.hits, left))} to go` : '');
      cue.dataset.move = active.move;
      $('cue-bar').style.transform = `scaleX(${Math.max(0, Math.min(1, (active.t - t) / LEAD))})`;
      if (spoken !== index) {
        spoken = index;
        cueSound(active.move);
        say(LABEL[active.move]);
      }
    } else {
      setText($('cue-word'), REST[segment.kind][0]);
      setText($('cue-note'), REST[segment.kind][1]);
      cue.dataset.move = 'rest';
      $('cue-bar').style.transform = 'scaleX(0)';
      if (spokenSegment !== segment) {
        spokenSegment = segment;
        say(segment.kind === 'level' ? segment.name : REST[segment.kind][0]);
      }
    }
    setText($('hud-time'), clockText(Math.max(0, Math.ceil(plan.total - t))));
    setText($('hud-level'), segment.name);
    const done = movesDone(plan, t);
    setText($('hud-moves'), `${watching ? hits : done} / ${plan.moves}`);

    let punches = 0;
    for (const e of plan.events) {
      if (e.t > t) break;
      if (e.move === 'punch') punches += Math.min(e.hits, 1 + Math.floor((t - e.t) / HIT_SPACING));
    }
    if (punches > hitsPlayed) hitSound();
    hitsPlayed = punches;
    music(segment.kind);
  }

  /* ---------- camera mode ---------- */
  function verdict(text, good) {
    const el = $('verdict');
    setText(el, text);
    el.dataset.good = good;
    verdictUntil = clock + 0.9;
  }
  function score(t) {
    const sample = camera.look(video, t);
    if (sample) { tracker.add(sample); seenAt = t; }
    const e = plan.events[judging];
    if (e && t >= e.t - EARLY) {
      const n = tracker.count(e, HIT_SPACING);
      if (n > credited) {
        hits += n - credited;
        credited = n;
        verdict(e.hits > 1 ? `${n} of ${e.hits}` : 'Hit!', true);
      }
      if (tracker.closed(e, HIT_SPACING, t)) {
        if (!credited) verdict('Missed', false);
        judging++;
        credited = 0;
      }
    }
    if (t > verdictUntil) setText($('verdict'), '');
    setText($('cam-note'), t - seenAt > 1.5 ? 'Step back into view' : '');
  }
  function stopCamera() {
    attempt++;
    watching = false;
    stage.dataset.watching = 'false';
    camera.close(video);
  }
  async function prepareCamera() {
    stopCamera();
    const mine = attempt;
    setMode('camera');
    setText($('cam-status'), 'Loading the movement tracker. The first time takes a moment.');
    try {
      await camera.open(video);
      if (mine !== attempt) { if (mode !== 'camera') camera.close(video); return; }
      stage.dataset.watching = 'true';
      await camera.load();
      if (mine !== attempt) return;
      watching = true;
      steadySince = 0;
    } catch (error) {
      if (mine !== attempt) return;
      stopCamera();
      const blocked = error.name === 'NotAllowedError';
      const missing = error.name === 'NotFoundError' || error.message === 'no camera';
      setText($('cam-status'), blocked ? 'Camera access is blocked. Allow it in your browser, or play without the camera.'
        : missing ? 'No camera found. You can play without one.'
        : 'The movement tracker could not load. Check your connection, or play without the camera.');
    }
  }
  // Waits until the player stands in view for a moment, then starts.
  function checkPosition(now) {
    const sample = camera.look(video, now / 1000);
    if (sample === undefined) return;
    const aspect = video.videoWidth / video.videoHeight;
    let status = '';
    if (!sample || !sample.arms[0] || !sample.arms[1]) status = 'Step back until the camera sees your head, shoulders and arms.';
    else if (sample.width / aspect > 0.32) status = 'A little further back, please.';
    else if (sample.y < 0.2) status = 'Tilt the camera up a little. You need room to jump.';
    else if (sample.y > 0.7) status = 'Tilt the camera down a little. You need room to duck.';
    if (status) { steadySince = 0; setText($('cam-status'), status); return; }
    if (!steadySince) steadySince = now;
    setText($('cam-status'), 'Got you. Stand still for a second.');
    if (now - steadySince > 1500) start();
  }
  function begin() {
    if (form.elements.camera.checked) {
      if (form.elements.sound.checked) openAudio(); // needs the click
      prepareCamera();
    } else {
      stopCamera();
      start();
    }
  }

  /* ---------- flow ---------- */
  function setMode(next) {
    mode = next;
    stage.dataset.mode = next;
    if (next === 'running') keepAwake();
    else if (lock) { lock.release().catch(() => {}); lock = null; }
    if (next !== 'running' && window.speechSynthesis) speechSynthesis.cancel();
  }
  async function keepAwake() {
    try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null; }
  }
  function start(at) {
    settings.minutes = +form.elements.minutes.value;
    settings.pace = form.elements.pace.value;
    settings.sound = form.elements.sound.checked;
    settings.voice = form.elements.voice.checked;
    plan = build({ ...settings, seed: settings.seed === null ? Math.floor(Math.random() * 1e6) : settings.seed });
    clock = at || 0;
    iceMix = segmentAt(plan, clock).world === 'ice' ? 1 : 0;
    spoken = -1;
    spokenSegment = null;
    hitsPlayed = 0;
    beat = 0;
    tracker.reset();
    judging = credited = hits = seenAt = verdictUntil = 0;
    setText($('verdict'), '');
    setText($('hud-moves-label'), watching ? 'Hits' : 'Moves');
    if (settings.sound) openAudio();
    setMode('running');
    updateHud(clock);
    if (!at) $('pause').focus({ preventScroll: true });
  }
  function pause() {
    if (mode !== 'running') return;
    setMode('paused');
    $('resume').focus({ preventScroll: true });
  }
  function resume() {
    if (mode !== 'paused') return;
    if (audio) openAudio();
    setMode('running');
    $('pause').focus({ preventScroll: true });
  }
  function toMenu() {
    stopCamera();
    plan = demo;
    setMode('idle');
    $('start').focus({ preventScroll: true });
  }
  function finish() {
    const length = plan.minutes === 1 ? '1 minute' : `${plan.minutes} minutes`;
    setText($('done-result'), watching ? `You hit ${hits} of ${plan.moves} moves in ${length}.` : `You got through ${plan.moves} moves in ${length}.`);
    stopCamera();
    setMode('done');
    say('Finish! Great work.');
    $('again').focus({ preventScroll: true });
  }

  function frame(now) {
    // The clock follows real time even when drawing is slow; hidden tabs pause instead.
    const dt = Math.min(2, (now - last) / 1000 || 0);
    last = now;
    if (mode === 'running') {
      clock += dt;
      if (clock >= plan.total) { clock = plan.total - 0.01; finish(); }
      else { if (watching) score(clock); updateHud(clock); }
      draw(clock, dt);
    } else if (mode === 'idle' || mode === 'camera') {
      if (mode === 'camera' && watching) checkPosition(now);
      if (!calm.matches) demoClock += dt;
      if (demoClock > demo.total - 25) demoClock = 27;
      draw(demoClock, dt);
    }
    requestAnimationFrame(frame);
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); begin(); });
  $('cam-skip').addEventListener('click', () => { stopCamera(); start(); });
  $('pause').addEventListener('click', pause);
  $('resume').addEventListener('click', resume);
  $('again').addEventListener('click', begin);
  document.querySelectorAll('[data-menu]').forEach((b) => b.addEventListener('click', toMenu));
  if (document.fullscreenEnabled) {
    $('full').addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else stage.requestFullscreen().catch(() => {});
    });
  } else {
    $('full').hidden = true;
  }
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.target.closest('button, input, a, summary')) return;
    if (mode === 'running') { e.preventDefault(); pause(); }
    else if (mode === 'paused') { e.preventDefault(); resume(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  new ResizeObserver(() => {
    resize();
    if (mode === 'paused' || mode === 'done') draw(clock, 0);
  }).observe(stage);

  resize();
  // ?autostart=1 skips the menu; &at=40 begins 40 seconds in (used for screenshots).
  if (params.get('autostart') === '1') start(Math.max(0, Math.min(+params.get('at') || 0, settings.minutes * 60 - 1)));
  requestAnimationFrame(frame);
})();
