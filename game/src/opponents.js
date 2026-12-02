// opponents.js — the three AI rivals: distinct cars, distinct racing lines.
//
// Each rival chases a point a little way ahead on the circuit, steering toward
// it and braking for the corners it can see coming. They differ in top speed,
// cornering nerve and the lateral line they hold, so the field spreads out and
// then bunches up again instead of running in a train. A gentle rubber band
// keeps the race close for all three laps: a rival far behind finds a little
// extra pace, one far ahead eases off.

import { pointAt, nearestOnTrack } from './track.js';
import { makeCar, stepCar, checkTrackFurniture } from './car.js';

// The field: name, colour, number, skill. Vega is the quick one, Mira the
// steady one, Juno the wild one who brakes late and sometimes pays for it.
export const RIVALS = [
  { name: 'Vega', color: '#19b8c4', accent: '#e8fbff', number: 22, topSpeed: 1.0, nerve: 0.94, line: -34 },
  { name: 'Mira', color: '#8b5cf6', accent: '#f3e8ff', number: 45, topSpeed: 0.97, nerve: 0.88, line: 30 },
  { name: 'Juno', color: '#f5c518', accent: '#fff7cc', number: 91, topSpeed: 1.02, nerve: 0.8, line: 0 },
];

export function makeRivals(track) {
  return RIVALS.map((r, i) => {
    const car = makeCar(track, {
      name: r.name,
      color: r.color,
      accent: r.accent,
      number: r.number,
      startDist: 0,
      lateral: r.line,
    });
    car.skill = r;
    car.aiTarget = 0;
    return car;
  });
}

// Place the rivals on the grid behind the player, each on its own line.
export function gridRivals(track, rivals, playerSlotLateral) {
  rivals.forEach((car, i) => {
    const slot = i + 1;
    const start = pointAt(track.samples, track.totalLength, -slot * 70);
    const nx = Math.cos(start.angle + Math.PI / 2);
    const ny = Math.sin(start.angle + Math.PI / 2);
    car.x = start.x + nx * car.skill.line;
    car.y = start.y + ny * car.skill.line;
    car.angle = start.angle;
    car.speed = 0;
    car.slip = 0;
    car.lap = 1;
    car.lapTimes = [];
    car.bestLap = null;
    car.totalProgress = -slot * 70;
    car.lastDist = start.dist;
    car.lastIndex = 0;
    car.checkpointsHit = 0;
    car.finished = false;
    car.finishTime = null;
    car.boostTimer = 0;
    car.oilTimer = 0;
    car.boostCooldown = 0;
    car.oilCooldown = 0;
    car.distanceDriven = 0;
  });
  void playerSlotLateral;
}

// Steer one rival for a step: look ahead, brake for the bend, hold its line.
export function stepRival(track, car, player, dt, now, rng) {
  const near = nearestOnTrack(track, car.x, car.y, car.lastIndex);
  const ahead = pointAt(track.samples, track.totalLength, near.dist + 260);
  const aheadFar = pointAt(track.samples, track.totalLength, near.dist + 620);
  const cornerAhead = Math.abs(aheadFar.curv) * 620;

  // Target point: ahead on the loop, shifted to this rival's racing line.
  const tx = ahead.x + Math.cos(ahead.angle + Math.PI / 2) * car.skill.line;
  const ty = ahead.y + Math.sin(ahead.angle + Math.PI / 2) * car.skill.line;
  const wantAngle = Math.atan2(ty - car.y, tx - car.x);
  let steer = wantAngle - car.angle;
  while (steer > Math.PI) steer -= 2 * Math.PI;
  while (steer < -Math.PI) steer += 2 * Math.PI;
  steer = Math.max(-1, Math.min(1, steer * 2.2));

  // Cornering speed: slower where the track bends, braver with more nerve.
  const cornerSpeed = 620 - Math.min(300, cornerAhead * 900 * (1.15 - car.skill.nerve));
  const targetSpeed = cornerSpeed * car.skill.topSpeed;

  // Rubber band: the field stays close. Up to +-8% pace by the gap to the player.
  const gap = player ? player.totalProgress - car.totalProgress : 0;
  const band = Math.max(-0.08, Math.min(0.08, gap / 4000));
  const pace = targetSpeed * (1 + band);

  // Juno brakes late and sometimes overcooks it: a small random wobble.
  const wobble = car.skill.name === 'Juno' ? (rng() - 0.5) * 0.3 : 0;
  const throttle = car.speed < pace ? 1 : 0.25;
  const input = { throttle, steer: Math.max(-1, Math.min(1, steer + wobble)) };
  const event = stepCar(track, car, input, dt, now);
  const furniture = checkTrackFurniture(track, car);
  return event ?? furniture;
}

// Simple bumper-to-bumper shove so cars cannot drive through each other.
export function separateCars(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 44;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        // A tap scrubs a little speed off both cars.
        a.speed *= 0.985;
        b.speed *= 0.985;
      }
    }
  }
}
