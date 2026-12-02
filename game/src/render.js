// render.js — everything the eye sees: the circuit, the cars, the HUD.
//
// The static circuit (grass, runoff, asphalt, curbs, start line, decorations)
// is painted once onto an offscreen canvas at world size; each frame the camera
// draws the visible slice of it, then the cars, particles and HUD on top.
// All drawing is plain Canvas 2D, no images, no network.

import { pointAt } from './track.js';
import { CAR_LENGTH, CAR_WIDTH, speedKmh } from './car.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

// Deterministic random for the painted decorations, so every run looks the same.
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

// ---- particles -------------------------------------------------------------

export function makeParticles() {
  return { list: [] };
}

export function spawnDust(particles, x, y, n, color = 'rgba(210,180,140,0.55)') {
  for (let i = 0; i < n; i++) {
    particles.list.push({
      kind: 'dust',
      x: x + (Math.random() - 0.5) * 20,
      y: y + (Math.random() - 0.5) * 20,
      vx: (Math.random() - 0.5) * 40,
      vy: (Math.random() - 0.5) * 40,
      life: 0.6 + Math.random() * 0.4,
      maxLife: 1,
      size: 5 + Math.random() * 9,
      color,
    });
  }
}

export function spawnSparks(particles, x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 120 + Math.random() * 220;
    particles.list.push({
      kind: 'spark',
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.25 + Math.random() * 0.25,
      maxLife: 0.5,
      size: 2 + Math.random() * 2,
      color: '#ffd23e',
    });
  }
}

export function spawnBoostFlame(particles, x, y, angle) {
  particles.list.push({
    kind: 'flame',
    x: x - Math.cos(angle) * 26,
    y: y - Math.sin(angle) * 26,
    vx: -Math.cos(angle) * 160 + (Math.random() - 0.5) * 40,
    vy: -Math.sin(angle) * 160 + (Math.random() - 0.5) * 40,
    life: 0.28,
    maxLife: 0.28,
    size: 9 + Math.random() * 6,
    color: '#37e0ff',
  });
}

export function stepParticles(particles, dt) {
  const list = particles.list;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.life -= dt;
    if (p.life <= 0) {
      list.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 2 * dt;
    p.vy *= 1 - 2 * dt;
  }
  if (list.length > 400) list.splice(0, list.length - 400);
}

function drawParticles(ctx, particles) {
  for (const p of particles.list) {
    const a = Math.max(0, p.life / p.maxLife);
    if (p.kind === 'dust') {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = a * 0.7;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.globalAlpha = a;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ---- static track layer ----------------------------------------------------

function strokePolyline(ctx, samples, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(samples[0].x, samples[0].y);
  for (let i = 1; i < samples.length; i++) ctx.lineTo(samples[i].x, samples[i].y);
  ctx.closePath();
  ctx.stroke();
}

function drawCurb(ctx, track) {
  const { samples } = track;
  const step = 3; // one curb block every 3 samples
  let flip = false;
  for (let i = 0; i < samples.length; i += step) {
    const s = samples[i];
    const nx = Math.cos(s.angle + Math.PI / 2);
    const ny = Math.sin(s.angle + Math.PI / 2);
    for (const side of [-1, 1]) {
      const cx = s.x + nx * side * (track.halfWidth + 7);
      const cy = s.y + ny * side * (track.halfWidth + 7);
      ctx.fillStyle = flip ? '#e33f2f' : '#f5f0e6';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.angle);
      ctx.fillRect(-14, -8, 28, 16);
      ctx.restore();
    }
    flip = !flip;
  }
}

function drawStartLine(ctx, track) {
  const s = track.samples[0];
  const nx = Math.cos(s.angle + Math.PI / 2);
  const ny = Math.sin(s.angle + Math.PI / 2);
  const ax = Math.cos(s.angle);
  const ay = Math.sin(s.angle);
  const cell = 11.5;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 16; col++) {
      const across = -track.halfWidth + col * cell;
      const along = row * cell - cell;
      const px = s.x + nx * across + ax * along;
      const py = s.y + ny * across + ay * along;
      ctx.fillStyle = (row + col) % 2 === 0 ? '#111111' : '#ffffff';
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(s.angle);
      ctx.fillRect(0, 0, cell, cell);
      ctx.restore();
    }
  }
}

function drawBoostPad(ctx, pad) {
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(pad.angle);
  ctx.fillStyle = 'rgba(55,224,255,0.85)';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(-18 + i * 4, -26);
    ctx.lineTo(6 + i * 4, 0);
    ctx.lineTo(-18 + i * 4, 26);
    ctx.lineTo(-6 + i * 4, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawOilSlick(ctx, slick) {
  ctx.save();
  ctx.translate(slick.x, slick.y);
  ctx.fillStyle = 'rgba(20,16,32,0.9)';
  ctx.beginPath();
  ctx.ellipse(0, 0, slick.r, slick.r * 0.62, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(139,92,246,0.45)';
  ctx.beginPath();
  ctx.ellipse(-8, -4, slick.r * 0.55, slick.r * 0.3, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Paint the whole circuit once. World bounds come from the control points.
export function prerenderTrack(track) {
  const W = 3680;
  const H = 2480;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const rng = mulberry32(20261202);

  // Ground: warm sunset grass with mow stripes and speckles.
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#3d7a37');
  g.addColorStop(0.5, '#35702f');
  g.addColorStop(1, '#2c6330');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.08;
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = i % 2 ? '#e8a34c' : '#ffffff';
    ctx.fillRect(0, i * 100, W, 50);
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * H, 2 + rng() * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // A pond in the infield and a stand of trees far from the asphalt.
  ctx.fillStyle = '#2f6fb2';
  ctx.beginPath();
  ctx.ellipse(1500, 1350, 260, 150, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.ellipse(1440, 1310, 120, 50, 0.3, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 90; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const near = track.samples.some((s) => Math.hypot(s.x - x, s.y - y) < 260);
    if (near) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(x + 8, y + 10, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d4d22';
    ctx.beginPath();
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2f7a35';
    ctx.beginPath();
    ctx.arc(x - 5, y - 6, 17, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grandstand beside the main straight.
  ctx.fillStyle = '#5a4632';
  ctx.fillRect(150, 700, 320, 130);
  ctx.fillStyle = '#c96a2e';
  ctx.fillRect(150, 700, 320, 26);
  ctx.fillStyle = '#f5f0e6';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SUNSET GRAND PRIX', 310, 790);

  // Runoff, asphalt, edge, centre dashes.
  strokePolyline(ctx, track.samples, track.halfWidth * 2 + 64, '#c9a86a');
  strokePolyline(ctx, track.samples, track.halfWidth * 2 + 8, '#33373f');
  strokePolyline(ctx, track.samples, track.halfWidth * 2 - 16, '#454b57');
  ctx.setLineDash([34, 30]);
  strokePolyline(ctx, track.samples, 4, 'rgba(245,240,230,0.55)');
  ctx.setLineDash([]);
  drawCurb(ctx, track);
  drawStartLine(ctx, track);
  for (const pad of track.boostPads) drawBoostPad(ctx, pad);
  for (const slick of track.oilSlicks) drawOilSlick(ctx, slick);

  // The name of the race, painted on the main straight.
  const s = pointAt(track.samples, track.totalLength, track.totalLength * 0.06);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  ctx.font = 'bold 92px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(245,240,230,0.28)';
  ctx.fillText('APEX DRIFT', 0, 30);
  ctx.restore();

  return c;
}

// ---- cars ------------------------------------------------------------------

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawCar(ctx, car, isPlayer) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Soft shadow, offset toward the setting sun.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(6, 8, CAR_LENGTH * 0.55, CAR_WIDTH * 0.55, car.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(car.angle);
  // Body.
  roundRectPath(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 7);
  ctx.fillStyle = car.color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.stroke();
  // Nose stripe and spoiler.
  ctx.fillStyle = car.accent;
  ctx.fillRect(CAR_LENGTH / 2 - 12, -CAR_WIDTH / 2 + 3, 6, CAR_WIDTH - 6);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(-CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 - 3, 6, CAR_WIDTH + 6);
  // Windshield, roof, rear window.
  ctx.fillStyle = '#1b2a3a';
  roundRectPath(ctx, 2, -CAR_WIDTH / 2 + 4, 14, CAR_WIDTH - 8, 4);
  ctx.fill();
  ctx.fillStyle = car.accent;
  ctx.globalAlpha = 0.85;
  roundRectPath(ctx, -12, -CAR_WIDTH / 2 + 5, 12, CAR_WIDTH - 10, 4);
  ctx.fill();
  ctx.globalAlpha = 1;
  // Headlights.
  ctx.fillStyle = '#fff7cc';
  ctx.fillRect(CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 + 2, 3, 5);
  ctx.fillRect(CAR_LENGTH / 2 - 2, CAR_WIDTH / 2 - 7, 3, 5);
  // Number roundel.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-2, 0, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 9px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), -2, 0.5);
  ctx.restore();

  if (isPlayer) {
    // A white ring and a YOU tag so the driver's car is unmistakable.
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, -CAR_LENGTH / 2 - 5, -CAR_WIDTH / 2 - 5, CAR_LENGTH + 10, CAR_WIDTH + 10, 10);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YOU', car.x, car.y - 34);
  }
}

// ---- world -----------------------------------------------------------------

export function drawWorld(ctx, game) {
  const { camera, trackLayer, cars, particles } = game;
  ctx.save();
  const scale = camera.zoom;
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(scale, scale);
  ctx.translate(-camera.x, -camera.y);
  ctx.drawImage(trackLayer, 0, 0);
  drawParticles(ctx, particles);
  // Back markers first so the leader paints on top.
  const ordered = [...cars].sort((a, b) => a.totalProgress - b.totalProgress);
  for (const car of ordered) drawCar(ctx, car, car.isPlayer);
  ctx.restore();
}

// ---- HUD -------------------------------------------------------------------

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function drawMinimap(ctx, game) {
  const x0 = VIEW_W - 226;
  const y0 = VIEW_H - 158;
  const w = 206;
  const h = 138;
  ctx.fillStyle = 'rgba(10,12,18,0.72)';
  roundRectPath(ctx, x0, y0, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const { track, cars } = game;
  const scale = Math.min((w - 24) / 3680, (h - 24) / 2480);
  const ox = x0 + (w - 3680 * scale) / 2;
  const oy = y0 + (h - 2480 * scale) / 2;
  ctx.strokeStyle = '#f5f0e6';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.samples.forEach((s, i) => {
    const px = ox + s.x * scale;
    const py = oy + s.y * scale;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  for (const car of cars) {
    ctx.fillStyle = car.isPlayer ? '#ffffff' : car.color;
    ctx.beginPath();
    ctx.arc(ox + car.x * scale, oy + car.y * scale, car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ff7a1a';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SUNSET GP — LAP MAP', x0 + 10, y0 + 14);
}

export function drawHUD(ctx, game) {
  const { player, raceTime, state } = game;
  ctx.textBaseline = 'alphabetic';
  // Top-left: lap and position.
  ctx.fillStyle = 'rgba(10,12,18,0.72)';
  roundRectPath(ctx, 16, 14, 218, 92, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'left';
  const lapShown = Math.min(player.lap, game.track.totalLaps);
  ctx.fillText(`LAP ${lapShown}/${game.track.totalLaps}`, 30, 50);
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillStyle = '#ffd23e';
  ctx.fillText(`POS ${player.position}/4`, 30, 78);
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText(formatTime(raceTime), 30, 98);

  // Top-centre: best lap.
  ctx.fillStyle = 'rgba(10,12,18,0.72)';
  roundRectPath(ctx, VIEW_W / 2 - 130, 14, 260, 44, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`BEST LAP  ${formatTime(player.bestLap)}`, VIEW_W / 2, 42);

  // Top-right: speed, big enough to read when shrunk.
  ctx.fillStyle = 'rgba(10,12,18,0.72)';
  roundRectPath(ctx, VIEW_W - 234, 14, 218, 92, 10);
  ctx.fill();
  ctx.fillStyle = player.boostTimer > 0 ? '#37e0ff' : '#ffffff';
  ctx.font = 'bold 44px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(speedKmh(player)), VIEW_W - 66, 62);
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillStyle = '#ffd23e';
  ctx.fillText('km/h', VIEW_W - 30, 62);
  // Speed bar.
  const barW = 186;
  const frac = Math.min(1, Math.abs(player.speed) / 880);
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(VIEW_W - 218, 76, barW, 10);
  ctx.fillStyle = player.boostTimer > 0 ? '#37e0ff' : player.oilTimer > 0 ? '#8b5cf6' : '#ff7a1a';
  ctx.fillRect(VIEW_W - 218, 76, barW * frac, 10);
  if (player.boostTimer > 0) {
    ctx.fillStyle = '#37e0ff';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BOOST!', VIEW_W - 125, 102);
  } else if (player.oilTimer > 0) {
    ctx.fillStyle = '#c4b5fd';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OIL SLICK!', VIEW_W - 125, 102);
  } else if (player.offTrack) {
    ctx.fillStyle = '#f0a35e';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OFF TRACK!', VIEW_W - 125, 102);
  }

  // Centre announcements (final lap, lap times, finish).
  if (game.message && game.messageTimer > 0) {
    ctx.font = 'bold 46px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,12,18,0.6)';
    const tw = ctx.measureText(game.message).width + 48;
    roundRectPath(ctx, VIEW_W / 2 - tw / 2, 128, tw, 66, 12);
    ctx.fill();
    ctx.fillStyle = game.messageColor || '#ffffff';
    ctx.fillText(game.message, VIEW_W / 2, 174);
  }

  drawMinimap(ctx, game);

  // Bottom-left: controls and mute state.
  ctx.fillStyle = 'rgba(10,12,18,0.6)';
  roundRectPath(ctx, 16, VIEW_H - 46, 430, 30, 8);
  ctx.fill();
  ctx.fillStyle = '#e8e4da';
  ctx.font = '13px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('↑/W accelerate   ↓/S brake   ← → steer   Space brake   P pause   M sound ' + (game.audio.muted ? 'OFF' : 'ON'), 28, VIEW_H - 26);

  if (state === 'countdown') {
    const n = game.countdownValue;
    ctx.font = 'bold 150px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = n === 'GO!' ? '#37e0ff' : '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 24;
    ctx.fillText(String(n), VIEW_W / 2, VIEW_H / 2 + 50);
    ctx.shadowBlur = 0;
  }
}

// ---- menus -----------------------------------------------------------------

function menuButton(ctx, ui, id, x, y, w, h, label, accent) {
  ctx.fillStyle = accent ? '#ff7a1a' : 'rgba(255,255,255,0.14)';
  roundRectPath(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = accent ? '#ffd23e' : 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 8);
  ui.buttons[id] = { x, y, w, h };
}

export function drawTitle(ctx, game, ui) {
  ctx.fillStyle = 'rgba(12,10,20,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText('M A K E . F U N   P R E S E N T S', VIEW_W / 2, 108);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 96px "Arial Black", Arial, sans-serif';
  ctx.shadowColor = 'rgba(255,122,26,0.8)';
  ctx.shadowBlur = 34;
  ctx.fillText('APEX DRIFT', VIEW_W / 2, 210);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ff7a1a';
  ctx.font = 'bold 34px Arial, sans-serif';
  ctx.fillText('— SUNSET GRAND PRIX —', VIEW_W / 2, 262);
  ctx.fillStyle = '#f5f0e6';
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText('3 laps around a sunset circuit. Beat Vega, Mira and Juno.', VIEW_W / 2, 312);
  ctx.fillText('Boost pads launch you. Oil slicks spin you. The curbs are not your friends.', VIEW_W / 2, 342);
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillStyle = '#e8e4da';
  ctx.fillText('↑ / W  accelerate      ↓ / S  brake      ← →  steer      SPACE  handbrake      P  pause      M  sound', VIEW_W / 2, 396);
  menuButton(ctx, ui, 'start', VIEW_W / 2 - 130, 440, 260, 64, 'START RACE', true);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText('or press ENTER — click the track to look around', VIEW_W / 2, 540);
}

export function drawPause(ctx, game, ui) {
  ctx.fillStyle = 'rgba(12,10,20,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 72px "Arial Black", Arial, sans-serif';
  ctx.fillText('PAUSED', VIEW_W / 2, 300);
  ctx.font = '20px Arial, sans-serif';
  ctx.fillStyle = '#e8e4da';
  ctx.fillText('Take a breath. The sunset will wait.', VIEW_W / 2, 344);
  menuButton(ctx, ui, 'resume', VIEW_W / 2 - 280, 400, 260, 60, 'RESUME', true);
  menuButton(ctx, ui, 'restart', VIEW_W / 2 + 20, 400, 260, 60, 'RESTART', false);
}

export function drawResults(ctx, game, ui) {
  ctx.fillStyle = 'rgba(12,10,20,0.68)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  const playerPos = game.player.position;
  ctx.fillStyle = playerPos === 1 ? '#ffd23e' : '#ffffff';
  ctx.font = 'bold 64px "Arial Black", Arial, sans-serif';
  ctx.fillText(playerPos === 1 ? 'YOU WIN!' : `P${playerPos} — RACE OVER`, VIEW_W / 2, 118);
  ctx.fillStyle = '#e8e4da';
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText(playerPos === 1 ? 'Sunset champion. Vega will want a rematch.' : 'The sunset fades — next time it is yours.', VIEW_W / 2, 152);

  // Standings table.
  const x0 = VIEW_W / 2 - 330;
  const y0 = 196;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  roundRectPath(ctx, x0, y0, 660, 250, 12);
  ctx.fill();
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd23e';
  ctx.fillText('POS', x0 + 24, y0 + 36);
  ctx.fillText('DRIVER', x0 + 110, y0 + 36);
  ctx.fillText('BEST LAP', x0 + 340, y0 + 36);
  ctx.fillText('TOTAL', x0 + 500, y0 + 36);
  const rows = [...game.cars].sort((a, b) => a.position - b.position);
  rows.forEach((car, i) => {
    const y = y0 + 78 + i * 44;
    ctx.fillStyle = car.isPlayer ? 'rgba(255,122,26,0.25)' : 'rgba(255,255,255,0.04)';
    roundRectPath(ctx, x0 + 8, y - 26, 644, 38, 8);
    ctx.fill();
    ctx.fillStyle = car.isPlayer ? '#ffffff' : '#e8e4da';
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.fillText(`P${car.position}`, x0 + 24, y);
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(x0 + 96, y - 7, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = car.isPlayer ? '#ffffff' : '#e8e4da';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillText(car.isPlayer ? `${car.name}  (YOU)` : car.name, x0 + 116, y);
    ctx.font = '18px Arial, sans-serif';
    ctx.fillText(formatTime(car.bestLap), x0 + 340, y);
    ctx.fillText(formatTime(car.finishTime ?? game.raceTime), x0 + 500, y);
  });
  menuButton(ctx, ui, 'restart', VIEW_W / 2 - 130, 486, 260, 60, 'RACE AGAIN', true);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText('or press R', VIEW_W / 2, 580);
}
