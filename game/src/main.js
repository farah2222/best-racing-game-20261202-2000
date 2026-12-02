// main.js — Apex Drift: Sunset Grand Prix. The game loop and the race itself.
//
// States: title → countdown → racing → results, with pause over racing.
// The loop steps the player, the three rivals, the particles and the sounds,
// ranks the field every frame, and paints the world through render.js.
// A ?shot=start|race|finish|results parameter freezes a staged frame of the
// real game for screenshots; ?seed= picks the deterministic random stream.

import { buildTrack } from './track.js';
import { makeCar, resetCarToGrid, stepCar, checkTrackFurniture, speedKmh } from './car.js';
import { makeRivals, gridRivals, stepRival, separateCars } from './opponents.js';
import {
  makeAudio, ensureAudio, setMuted, updateEngineSound,
  playCountdownBeep, playLapChime, playBoostSound, playOilSound,
  playFinishFanfare, playClickSound,
} from './audio.js';
import { makeInput, attachInput, driveInput, consumeEdges } from './input.js';
import {
  VIEW_W, VIEW_H, prerenderTrack, drawWorld, drawHUD,
  drawTitle, drawPause, drawResults,
  makeParticles, spawnDust, spawnSparks, spawnBoostFlame, stepParticles,
  formatTime,
} from './render.js';
import { applyShot } from './shots.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || '20261202') || 20261202;

const track = buildTrack();
const trackLayer = prerenderTrack(track);
const particles = makeParticles();
const audio = makeAudio();
const input = makeInput();
attachInput(input, canvas);

const player = makeCar(track, {
  name: 'Farah', color: '#ff7a1a', accent: '#ffd23e', number: 7, isPlayer: true, startDist: 0, lateral: -40,
});
const rivals = makeRivals(track);
const cars = [player, ...rivals];

const game = {
  track,
  trackLayer,
  cars,
  player,
  particles,
  audio,
  state: 'title',
  countdownElapsed: 0,
  countdownValue: '3',
  countdownBeeped: -1,
  raceTime: 0,
  message: '',
  messageTimer: 0,
  messageColor: '#ffffff',
  camera: { x: 1840, y: 1240, zoom: 0.3 },
  frozen: false,
  rng: mulberry32(seed),
  ui: { buttons: {} },
  resultsAt: null,
};

function showMessage(text, seconds, color) {
  game.message = text;
  game.messageTimer = seconds;
  game.messageColor = color || '#ffffff';
}

// Rank the field: finished cars first by finish time, then by race progress.
export function updatePositions() {
  const L = track.totalLength;
  const score = (car) => (car.lap - 1) * L + car.totalProgress;
  const ordered = [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return score(b) - score(a);
  });
  ordered.forEach((car, i) => { car.position = i + 1; });
}

function resetRace() {
  resetCarToGrid(track, player, 0, -40);
  gridRivals(track, rivals, -40);
  particles.list.length = 0;
  for (const car of cars) {
    car.lapStartTime = 0;
    car.lapTimes = [];
    car.bestLap = null;
  }
  game.raceTime = 0;
  game.message = '';
  game.messageTimer = 0;
  game.resultsAt = null;
  game.countdownElapsed = 0;
  game.countdownValue = '3';
  game.countdownBeeped = -1;
  game.state = 'countdown';
  updatePositions();
  game.camera.x = player.x;
  game.camera.y = player.y;
  game.camera.zoom = 0.8;
}

function startRace() {
  ensureAudio(audio);
  playClickSound(audio);
  resetRace();
}

function stepCountdown(dt) {
  game.countdownElapsed += dt;
  const el = game.countdownElapsed;
  const step = Math.floor(el);
  if (step < 3) {
    game.countdownValue = String(3 - step);
    if (game.countdownBeeped !== step) {
      game.countdownBeeped = step;
      playCountdownBeep(audio, false);
    }
  } else if (el < 3.7) {
    game.countdownValue = 'GO!';
    if (game.countdownBeeped !== 3) {
      game.countdownBeeped = 3;
      playCountdownBeep(audio, true);
      showMessage('GO!', 0.9, '#37e0ff');
    }
  } else {
    game.state = 'racing';
    game.raceTime = 0;
    for (const car of cars) car.lapStartTime = 0;
  }
}

function stepRacing(dt) {
  game.raceTime += dt;
  const now = game.raceTime;

  // The player.
  const drive = driveInput(input);
  const lapEvent = stepCar(track, player, drive, dt, now);
  const furniture = checkTrackFurniture(track, player);
  if (furniture === 'boost') {
    playBoostSound(audio);
    showMessage('BOOST!', 0.8, '#37e0ff');
  } else if (furniture === 'oil') {
    playOilSound(audio);
    showMessage('OIL SLICK!', 0.9, '#c4b5fd');
  }
  if (lapEvent === 'lap') {
    if (player.finished) {
      playFinishFanfare(audio);
      showMessage('FINISH!', 2.5, '#ffd23e');
    } else {
      playLapChime(audio);
      const lt = player.lapTimes[player.lapTimes.length - 1];
      if (player.lap === track.totalLaps) showMessage('FINAL LAP!', 2, '#ffd23e');
      else showMessage(`LAP ${player.lap} — ${formatTime(lt)}`, 1.8, '#ffffff');
    }
  }

  // The rivals.
  for (const rival of rivals) {
    const ev = stepRival(track, rival, player, dt, now, game.rng);
    if (ev === 'lap' && rival.finished) {
      // A rival taking the flag is worth a line in the log, not a banner.
    }
  }
  separateCars(cars);

  // Dust off the rear wheels when drifting or off the asphalt; sparks on boost.
  for (const car of cars) {
    if (car.drifting && Math.abs(car.speed) > 200) {
      const bx = car.x - Math.cos(car.angle) * 20;
      const by = car.y - Math.sin(car.angle) * 20;
      spawnDust(particles, bx, by, 2);
    }
    if (car.offTrack && Math.abs(car.speed) > 150) {
      spawnDust(particles, car.x, car.y, 2);
    }
    if (car.boostTimer > 0) {
      spawnBoostFlame(particles, car.x, car.y, car.angle);
      if (Math.random() < 0.3) spawnSparks(particles, car.x, car.y, 1);
    }
  }

  updatePositions();
  updateEngineSound(audio, speedKmh(player), player.drifting, player.offTrack, player.boostTimer > 0);

  // The race ends when everyone has finished, or 12 s after the player.
  const allDone = cars.every((c) => c.finished);
  if (allDone || (player.finished && now - player.finishTime > 12)) {
    game.state = 'results';
    game.resultsAt = now;
    updateEngineSound(audio, 0, false, false, false);
  }
}

function updateCamera(dt) {
  const cam = game.camera;
  let tx;
  let ty;
  let tz;
  if (game.state === 'title') {
    tx = 1840;
    ty = 1240;
    tz = 0.3;
  } else {
    const look = 0.32;
    tx = player.x + Math.cos(player.angle) * player.speed * look;
    ty = player.y + Math.sin(player.angle) * player.speed * look;
    tz = game.state === 'countdown' ? 0.8 : 0.85;
  }
  const k = Math.min(1, 4 * dt);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
  cam.zoom += (tz - cam.zoom) * k;
  // Keep the view inside the world.
  const vw = VIEW_W / (2 * cam.zoom);
  const vh = VIEW_H / (2 * cam.zoom);
  cam.x = Math.max(vw - 120, Math.min(3680 - vw + 120, cam.x));
  cam.y = Math.max(vh - 120, Math.min(2480 - vh + 120, cam.y));
}

function buttonClicked(id) {
  const b = game.ui.buttons[id];
  return b && !input.clickConsumed && input.clickX !== null
    && input.clickX >= b.x && input.clickX <= b.x + b.w
    && input.clickY >= b.y && input.clickY <= b.y + b.h;
}

function step(dt) {
  if (game.messageTimer > 0) game.messageTimer -= dt;

  if (input.pressedMute) setMuted(audio, !audio.muted);
  if (input.pressedAny) ensureAudio(audio);

  if (game.state === 'title') {
    if (input.pressedEnter || buttonClicked('start')) startRace();
  } else if (game.state === 'countdown') {
    stepCountdown(dt);
    if (input.pressedPause) {
      game.pausedFrom = 'countdown';
      game.state = 'paused';
    }
  } else if (game.state === 'racing') {
    if (input.pressedPause) {
      game.pausedFrom = 'racing';
      game.state = 'paused';
    } else if (input.pressedRestart) {
      resetRace();
    } else {
      stepRacing(dt);
    }
  } else if (game.state === 'paused') {
    if (input.pressedPause || input.pressedEnter || buttonClicked('resume')) {
      game.state = game.pausedFrom || 'racing';
    } else if (input.pressedRestart || buttonClicked('restart')) {
      resetRace();
    }
  } else if (game.state === 'results') {
    if (input.pressedRestart || input.pressedEnter || buttonClicked('restart')) resetRace();
  }

  stepParticles(particles, dt);
  if (!game.frozen) updateCamera(dt);
  consumeEdges(input);
}

function draw() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  drawWorld(ctx, game);
  if (game.state !== 'title') drawHUD(ctx, game);
  game.ui.buttons = {};
  if (game.state === 'title') drawTitle(ctx, game, game.ui);
  else if (game.state === 'paused') drawPause(ctx, game, game.ui);
  else if (game.state === 'results') drawResults(ctx, game, game.ui);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  if (!game.frozen) step(dt);
  draw();
  requestAnimationFrame(frame);
}

// A staged screenshot: place the cars, run a breath of simulation, freeze.
const shot = params.get('shot');
if (shot) {
  resetRace();
  applyShot(game, shot, updatePositions);
  game.frozen = true;
  // Let the camera settle on the staged frame.
  for (let i = 0; i < 40; i++) updateCamera(1 / 60);
  game.frozen = true;
}

// Debug handle for play-testing: window.__apex.game exposes live state.
window.__apex = { game, track, player, cars };
requestAnimationFrame(frame);
