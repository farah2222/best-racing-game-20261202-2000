// car.js — one racing car: position, heading, speed and the feel of driving it.
//
// Physics are deliberately arcade: strong acceleration, braking that bites,
// steering that sharpens with speed up to a point, and a drift state when the
// driver turns hard at speed — the rear steps out, the car slides, dust flies
// and the tyres squeal. Off the asphalt the car bogs down; a boost pad shoves
// it forward; an oil slick kills its grip for a second.

import { nearestOnTrack, pointAt, progressDelta } from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;

// World units per second at full chat; shown to the driver as km/h.
const TOP_SPEED = 620;
const ACCEL = 520;
const BRAKE = 900;
const REVERSE_TOP = 180;
const DRAG = 0.35;
const OFF_TRACK_DRAG = 2.6;
const STEER_RATE = 2.5;
const BOOST_SPEED = 880;
const BOOST_TIME = 0.9;
const OIL_TIME = 1.1;

export function makeCar(track, opts) {
  const start = pointAt(track.samples, track.totalLength, opts.startDist ?? 0);
  const nx = Math.cos(start.angle + Math.PI / 2);
  const ny = Math.sin(start.angle + Math.PI / 2);
  const lateral = opts.lateral ?? 0;
  return {
    name: opts.name ?? 'Driver',
    color: opts.color ?? '#ff7a1a',
    accent: opts.accent ?? '#ffd23e',
    number: opts.number ?? 7,
    isPlayer: !!opts.isPlayer,
    x: start.x + nx * lateral,
    y: start.y + ny * lateral,
    angle: start.angle,
    speed: 0,
    // Slip angle of the drift: the car points one way, travels another.
    slip: 0,
    drifting: false,
    steerVisual: 0,
    lap: 1,
    lapStartTime: 0,
    lapTimes: [],
    bestLap: null,
    totalProgress: 0,
    lastDist: opts.startDist ?? 0,
    lastIndex: 0,
    checkpointsHit: 0,
    finished: false,
    finishTime: null,
    position: 4,
    boostTimer: 0,
    oilTimer: 0,
    boostCooldown: 0,
    oilCooldown: 0,
    offTrack: false,
    distanceDriven: 0,
  };
}

// Reset a car to the grid for a fresh race.
export function resetCarToGrid(track, car, slot, lateral) {
  const start = pointAt(track.samples, track.totalLength, -slot * 70);
  const nx = Math.cos(start.angle + Math.PI / 2);
  const ny = Math.sin(start.angle + Math.PI / 2);
  car.x = start.x + nx * lateral;
  car.y = start.y + ny * lateral;
  car.angle = start.angle;
  car.speed = 0;
  car.slip = 0;
  car.drifting = false;
  car.lap = 1;
  car.lapTimes = [];
  car.bestLap = null;
  car.totalProgress = 0;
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
}

// Drive the car one step. input: { throttle: -1..1, steer: -1..1 }.
export function stepCar(track, car, input, dt, now) {
  const onOil = car.oilTimer > 0;
  const boosting = car.boostTimer > 0;
  const top = boosting ? BOOST_SPEED : TOP_SPEED;

  // Longitudinal: throttle, brake, drag, and the bog of the runoff.
  if (input.throttle > 0) car.speed += ACCEL * input.throttle * dt;
  else if (input.throttle < 0) {
    if (car.speed > 30) car.speed -= BRAKE * dt;
    else car.speed = Math.max(-REVERSE_TOP, car.speed + ACCEL * 0.55 * dt * -input.throttle * -1);
  }
  car.speed -= car.speed * (car.offTrack ? OFF_TRACK_DRAG : DRAG) * dt * 0.55;
  if (boosting) car.speed = Math.min(BOOST_SPEED, car.speed + 420 * dt);
  car.speed = Math.max(-REVERSE_TOP, Math.min(top, car.speed));

  // Steering: sharper at moderate speed, lazier at a standstill and at the top.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 260);
  const grip = onOil ? 0.35 : 1;
  const steerAmount = input.steer * STEER_RATE * speedFactor * grip * (car.speed >= 0 ? 1 : -1);
  car.angle += steerAmount * dt;

  // Drift: hard steering at speed builds slip; slip bleeds off on the straight.
  const hardTurn = Math.abs(input.steer) > 0.75 && Math.abs(car.speed) > 300;
  if (hardTurn && !onOil) {
    car.slip += input.steer * 1.6 * dt;
    car.drifting = true;
  } else {
    car.slip *= Math.max(0, 1 - 5 * dt);
    if (Math.abs(car.slip) < 0.02) car.drifting = false;
  }
  car.slip = Math.max(-0.5, Math.min(0.5, car.slip));

  const travelAngle = car.angle + car.slip;
  const vx = Math.cos(travelAngle) * car.speed;
  const vy = Math.sin(travelAngle) * car.speed;
  car.x += vx * dt;
  car.y += vy * dt;
  car.distanceDriven += Math.abs(car.speed) * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, 10 * dt);

  car.boostTimer = Math.max(0, car.boostTimer - dt);
  car.oilTimer = Math.max(0, car.oilTimer - dt);
  car.boostCooldown = Math.max(0, car.boostCooldown - dt);
  car.oilCooldown = Math.max(0, car.oilCooldown - dt);

  // Where are we on the circuit, and did we cross a line that matters?
  const near = nearestOnTrack(track, car.x, car.y, car.lastIndex);
  car.offTrack = !near.onTrack;
  const dProgress = progressDelta(track, car.lastDist, near.dist);
  if (Math.abs(dProgress) < track.totalLength / 3) {
    car.totalProgress += dProgress;
  }
  car.lastDist = near.dist;
  car.lastIndex = near.index;

  // Checkpoints: quarter marks, in order, before a lap may count.
  const nextCp = track.checkpoints[car.checkpointsHit % track.checkpoints.length];
  const cpDelta = progressDelta(track, near.dist, nextCp);
  if (Math.abs(cpDelta) < 160) car.checkpointsHit++;

  // Lap line: total progress past one full loop with all checkpoints passed.
  if (car.totalProgress >= track.totalLength && car.checkpointsHit >= track.checkpoints.length) {
    const lapTime = now - car.lapStartTime;
    car.lapTimes.push(lapTime);
    if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
    car.totalProgress -= track.totalLength;
    car.checkpointsHit = 0;
    car.lap++;
    car.lapStartTime = now;
    if (car.lap > track.totalLaps && !car.finished) {
      car.finished = true;
      car.finishTime = now;
    }
    return 'lap';
  }
  return null;
}

// Boost pads and oil slicks: circular triggers around the track furniture.
export function checkTrackFurniture(track, car) {
  let event = null;
  for (const pad of track.boostPads) {
    if (car.boostCooldown <= 0 && Math.hypot(car.x - pad.x, car.y - pad.y) < 52) {
      car.boostTimer = BOOST_TIME;
      car.boostCooldown = 2;
      event = 'boost';
    }
  }
  for (const slick of track.oilSlicks) {
    if (car.oilCooldown <= 0 && Math.hypot(car.x - slick.x, car.y - slick.y) < slick.r + 14) {
      car.oilTimer = OIL_TIME;
      car.oilCooldown = 2;
      event = 'oil';
    }
  }
  return event;
}

// Speed shown on the HUD, in km/h: world units scaled to feel like a race car.
export function speedKmh(car) {
  return Math.round(Math.abs(car.speed) * 0.42);
}
