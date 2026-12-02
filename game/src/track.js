// track.js — the Sunset Grand Prix circuit: its shape, surface and rules.
//
// The circuit is a closed Catmull-Rom loop through hand-placed control points.
// It is sampled once into a dense polyline; every car (player and AI) asks the
// track where it is (distance along the loop, lateral offset) so laps, off-track
// slowdown, boost pads and oil slicks all share one source of truth.

export const TRACK_HALF_WIDTH = 92;
export const TOTAL_LAPS = 3;

// Control points of the circuit, in world units. The shape is a long main
// straight, a tight hairpin, a fast S-curve, a sweeping downhill bowl and a
// kink back onto the straight — a shape you can recognise from one screenshot.
const CONTROL_POINTS = [
  [300, 1150],
  [700, 900],
  [1250, 820],
  [1750, 900],
  [2150, 700],
  [2500, 420],
  [2950, 380],
  [3250, 650],
  [3300, 1050],
  [3050, 1350],
  [2650, 1550],
  [2350, 1850],
  [1900, 2050],
  [1400, 1950],
  [1050, 1650],
  [700, 1750],
  [380, 1500],
];

const SAMPLE_COUNT = 720;

// Boost pads sit on the racing line; oil slicks sit just off it, so a driver
// chooses: hug the line for speed, or drift wide and risk the slick.
const BOOST_FRACTIONS = [0.2, 0.52, 0.8];
const OIL_FRACTIONS = [0.36, 0.64, 0.92];
const OIL_LATERAL = [46, -52, 40];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function sampleLoop() {
  const pts = [];
  const n = CONTROL_POINTS.length;
  const per = SAMPLE_COUNT / n;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      pts.push(catmullRom(p0, p1, p2, p3, j / per));
    }
  }
  return pts;
}

// Build the sampled track once. Returns the object the rest of the game uses.
export function buildTrack() {
  const raw = sampleLoop();
  const samples = [];
  let total = 0;
  for (let i = 0; i < raw.length; i++) {
    const [x, y] = raw[i];
    const [nx, ny] = raw[(i + 1) % raw.length];
    const dx = nx - x;
    const dy = ny - y;
    const seg = Math.hypot(dx, dy);
    samples.push({ x, y, angle: Math.atan2(dy, dx), dist: total, seg });
    total += seg;
  }
  // Curvature per sample, from the turn of the tangent over the next samples.
  for (let i = 0; i < samples.length; i++) {
    const a0 = samples[i].angle;
    const a1 = samples[(i + 8) % samples.length].angle;
    let d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    samples[i].curv = d / 8;
  }

  const boostPads = BOOST_FRACTIONS.map((f) => {
    const s = pointAt(samples, total, f * total);
    return { x: s.x, y: s.y, angle: s.angle, dist: f * total };
  });
  const oilSlicks = OIL_FRACTIONS.map((f, i) => {
    const s = pointAt(samples, total, f * total);
    const nx = Math.cos(s.angle + Math.PI / 2);
    const ny = Math.sin(s.angle + Math.PI / 2);
    return { x: s.x + nx * OIL_LATERAL[i], y: s.y + ny * OIL_LATERAL[i], dist: f * total, r: 34 };
  });

  return {
    samples,
    totalLength: total,
    halfWidth: TRACK_HALF_WIDTH,
    totalLaps: TOTAL_LAPS,
    boostPads,
    oilSlicks,
    startDist: 0,
    // Checkpoints at quarter marks; a lap only counts after all are passed.
    checkpoints: [0.25, 0.5, 0.75].map((f) => f * total),
  };
}

export function pointAt(samples, totalLength, dist) {
  let d = ((dist % totalLength) + totalLength) % totalLength;
  // Binary search the sample whose dist bracket holds d.
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].dist <= d) lo = mid;
    else hi = mid - 1;
  }
  const s0 = samples[lo];
  const s1 = samples[(lo + 1) % samples.length];
  const span = (s1.dist > s0.dist ? s1.dist - s0.dist : totalLength - s0.dist + s1.dist) || 1;
  const t = Math.min(1, Math.max(0, (d - s0.dist) / span));
  return {
    x: s0.x + (s1.x - s0.x) * t,
    y: s0.y + (s1.y - s0.y) * t,
    angle: s0.angle,
    curv: s0.curv,
    dist: d,
  };
}

// Where is (x, y) relative to the circuit? Returns distance along the loop,
// signed lateral offset (positive = left of the racing direction) and the
// nearest sample index. Brute force over the samples: cheap at 720 samples.
export function nearestOnTrack(track, x, y, hintIndex = 0) {
  const { samples } = track;
  let best = -1;
  let bestD2 = Infinity;
  // Search outward from the hint so a car never snaps to the far side.
  const n = samples.length;
  for (let k = 0; k < n; k++) {
    const i = (hintIndex + k) % n;
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
    // Early exit: once we are far past the best, the loop is behind us.
    if (k > 40 && bestD2 < 120 * 120 && d2 > bestD2 * 4) break;
  }
  const s = samples[best];
  const nx = Math.cos(s.angle + Math.PI / 2);
  const ny = Math.sin(s.angle + Math.PI / 2);
  const lateral = (x - s.x) * nx + (y - s.y) * ny;
  return { dist: s.dist, lateral, index: best, onTrack: Math.abs(lateral) <= track.halfWidth };
}

// Signed progress delta between two distances along the loop, in (-L/2, L/2].
export function progressDelta(track, from, to) {
  let d = to - from;
  const L = track.totalLength;
  while (d > L / 2) d -= L;
  while (d <= -L / 2) d += L;
  return d;
}
