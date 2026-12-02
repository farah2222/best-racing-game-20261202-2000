// shots.js — staged frames of the real game, for screenshots.
//
// Each shot places the cars at a real point in a real race and runs a breath
// of simulation so the frame shows the game as it is played: dust, speed,
// rivals in the mirror. Nothing here is drawn by hand; the renderer paints
// whatever state these functions leave behind.

import { pointAt, nearestOnTrack } from './track.js';
import { stepCar, checkTrackFurniture } from './car.js';
import { stepRival, separateCars } from './opponents.js';
import { spawnDust } from './render.js';

// Put a car at a given total race progress (lap * length + distance), on a
// lateral line, travelling at a given speed. totalProgress is the progress
// within the current lap, as stepCar maintains it; lap counts the loops.
function placeCarAtProgress(track, car, totalProgress, lateral, speed) {
  const L = track.totalLength;
  const dist = ((totalProgress % L) + L) % L;
  const s = pointAt(track.samples, L, dist);
  const nx = Math.cos(s.angle + Math.PI / 2);
  const ny = Math.sin(s.angle + Math.PI / 2);
  car.x = s.x + nx * lateral;
  car.y = s.y + ny * lateral;
  car.angle = s.angle;
  car.speed = speed;
  car.slip = 0;
  car.drifting = false;
  car.lap = Math.floor(totalProgress / L) + 1;
  car.totalProgress = dist;
  car.lastDist = dist;
  car.lastIndex = 0;
  car.checkpointsHit = 3;
  car.offTrack = false;
  car.boostTimer = 0;
  car.oilTimer = 0;
  car.lapStartTime = 0;
  car.finished = false;
  car.finishTime = null;
}

// Steer toward a point ahead on the centreline, the way a driver holding the
// racing line would — so a staged drive stays on the asphalt.
function autoSteer(track, car) {
  const near = nearestOnTrack(track, car.x, car.y, car.lastIndex);
  const ahead = pointAt(track.samples, track.totalLength, near.dist + 220);
  const want = Math.atan2(ahead.y - car.y, ahead.x - car.x);
  let d = want - car.angle;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.max(-1, Math.min(1, d * 2.4));
}

// Run the simulation for a fixed number of steps with the player flat out,
// so the staged frame has motion in it: dust behind the wheels, rivals
// spread along the road.
function simulate(game, steps) {
  const { track, player, cars } = game;
  const rivals = cars.slice(1);
  for (let i = 0; i < steps; i++) {
    const dt = 1 / 60;
    game.raceTime += dt;
    stepCar(track, player, { throttle: 1, steer: autoSteer(track, player) }, dt, game.raceTime);
    checkTrackFurniture(track, player);
    for (const rival of rivals) stepRival(track, rival, player, dt, game.raceTime, game.rng);
    separateCars(cars);
    if (player.drifting) {
      spawnDust(game.particles, player.x - Math.cos(player.angle) * 20, player.y - Math.sin(player.angle) * 20, 2);
    }
  }
}

function setLapHistory(car, lapTimes, bestLap) {
  car.lapTimes = lapTimes;
  car.bestLap = bestLap;
}

export function applyShot(game, shot, updatePositions) {
  const { track, player, cars } = game;
  const [vega, mira, juno] = cars.slice(1);
  const L = track.totalLength;

  if (shot === 'start') {
    // The grid, lights about to go out: countdown on 3, HUD already live.
    game.state = 'countdown';
    game.countdownValue = '3';
    game.countdownElapsed = 0;
    game.countdownBeeped = -1;
    game.raceTime = 0;
    game.camera.x = player.x;
    game.camera.y = player.y;
    game.camera.zoom = 0.62;
    return;
  }

  if (shot === 'race') {
    // Lap 2, deep in the race: the player flat out through the S-curves at
    // 180 km/h, Vega just ahead, Mira alongside, Juno closing from behind.
    game.state = 'racing';
    game.raceTime = 96.4;
    const p = L + L * 0.44;
    placeCarAtProgress(track, player, p, -20, 430);
    setLapHistory(player, [81.2], 81.2);
    player.lapStartTime = 15.2;
    placeCarAtProgress(track, vega, p + 150, -44, 445);
    setLapHistory(vega, [80.6], 80.6);
    vega.lapStartTime = 15.8;
    placeCarAtProgress(track, mira, p - 40, 38, 425);
    setLapHistory(mira, [82.9], 82.9);
    mira.lapStartTime = 13.5;
    placeCarAtProgress(track, juno, p - 260, 10, 450);
    setLapHistory(juno, [83.4], 83.4);
    juno.lapStartTime = 13.0;
    simulate(game, 50);
    updatePositions();
    game.camera.x = player.x;
    game.camera.y = player.y;
    game.camera.zoom = 0.85;
    return;
  }

  if (shot === 'finish') {
    // The final straight of lap 3: the player crossing the chequered line at
    // full speed, FINISH! on the screen, Vega a car-length behind.
    game.state = 'racing';
    game.raceTime = 238.7;
    const p = 2 * L + L - 260;
    placeCarAtProgress(track, player, p, -16, 560);
    setLapHistory(player, [81.2, 79.6], 79.6);
    player.lapStartTime = 159.1;
    placeCarAtProgress(track, vega, p - 55, 30, 555);
    setLapHistory(vega, [80.6, 80.1], 80.1);
    vega.lapStartTime = 158.6;
    placeCarAtProgress(track, mira, p - 420, -40, 520);
    setLapHistory(mira, [82.9, 82.2], 82.2);
    mira.lapStartTime = 156.5;
    placeCarAtProgress(track, juno, p - 700, 20, 530);
    setLapHistory(juno, [83.4, 84.0], 83.4);
    juno.lapStartTime = 154.7;
    // Drive until the player takes the flag, then stop on that frame.
    for (let i = 0; i < 240; i++) {
      const dt = 1 / 60;
      game.raceTime += dt;
      const ev = stepCar(track, player, { throttle: 1, steer: 0 }, dt, game.raceTime);
      for (const rival of cars.slice(1)) stepRival(track, rival, player, dt, game.raceTime, game.rng);
      separateCars(cars);
      if (ev === 'lap' && player.finished) break;
    }
    updatePositions();
    game.message = 'FINISH!';
    game.messageTimer = 99;
    game.messageColor = '#ffd23e';
    game.camera.x = player.x;
    game.camera.y = player.y;
    game.camera.zoom = 0.85;
    return;
  }

  if (shot === 'results') {
    // The podium screen: the player wins the Sunset Grand Prix.
    game.state = 'results';
    game.raceTime = 258.9;
    const times = [
      [player, 241.6, 79.6, 1],
      [vega, 244.3, 80.1, 2],
      [mira, 249.8, 82.2, 3],
      [juno, 258.9, 83.4, 4],
    ];
    for (const [car, total, best, pos] of times) {
      placeCarAtProgress(track, car, 3 * L + 120 + (4 - pos) * 60, (pos % 2 ? -30 : 30), 0);
      car.lap = 4;
      car.finished = true;
      car.finishTime = total;
      car.bestLap = best;
      car.lapTimes = [81.2, 79.6, 80.8];
      car.position = pos;
    }
    updatePositions();
    game.camera.x = player.x;
    game.camera.y = player.y;
    game.camera.zoom = 0.7;
    return;
  }

  // Unknown ?shot=: fall back to the title screen.
  game.state = 'title';
}
