// audio.js — every sound is synthesised live with WebAudio: no audio files.
//
// The engine is two detuned oscillators whose pitch follows the car's speed,
// plus filtered noise for tyre skid. Boost sweeps up, lap chimes ring, and the
// finish plays a short fanfare. Nothing loads over the network; the context
// is created on the first user gesture, as browsers require.

export function makeAudio() {
  return {
    ctx: null,
    master: null,
    engineOscA: null,
    engineOscB: null,
    engineGain: null,
    engineFilter: null,
    skidSource: null,
    skidGain: null,
    skidFilter: null,
    muted: false,
    started: false,
  };
}

// Call from a user gesture (click / keypress). Safe to call repeatedly.
export function ensureAudio(audio) {
  if (audio.started) {
    if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
    return;
  }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const master = ctx.createGain();
    master.gain.value = audio.muted ? 0 : 0.5;
    master.connect(ctx.destination);

    // Engine: a sawtooth and a square a fifth apart, through a lowpass.
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 60;
    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.value = 90;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 2;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(master);
    oscA.start();
    oscB.start();

    // Skid: looped white noise through a bandpass around 900 Hz.
    const noiseLen = ctx.sampleRate;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    const skidSource = ctx.createBufferSource();
    skidSource.buffer = noiseBuf;
    skidSource.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 900;
    skidFilter.Q.value = 1.2;
    const skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSource.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(master);
    skidSource.start();

    audio.ctx = ctx;
    audio.master = master;
    audio.engineOscA = oscA;
    audio.engineOscB = oscB;
    audio.engineGain = engineGain;
    audio.engineFilter = filter;
    audio.skidSource = skidSource;
    audio.skidGain = skidGain;
    audio.skidFilter = skidFilter;
    audio.started = true;
  } catch {
    // No audio on this browser: the game plays silent, never crashes.
    audio.started = false;
  }
}

export function setMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master && audio.ctx) {
    audio.master.gain.setTargetAtTime(muted ? 0 : 0.5, audio.ctx.currentTime, 0.05);
  }
}

// Called every frame while racing: engine pitch follows speed, skid follows drift.
export function updateEngineSound(audio, speedKmh, drifting, offTrack, boosting) {
  if (!audio.started || !audio.ctx) return;
  const t = audio.ctx.currentTime;
  const norm = Math.min(1, Math.max(0, speedKmh / 260));
  const freq = 55 + norm * 165 + (boosting ? 40 : 0);
  audio.engineOscA.frequency.setTargetAtTime(freq, t, 0.08);
  audio.engineOscB.frequency.setTargetAtTime(freq * 1.5, t, 0.08);
  audio.engineFilter.frequency.setTargetAtTime(500 + norm * 2600, t, 0.1);
  const engineLevel = offTrack ? 0.05 : 0.045 + norm * 0.075;
  audio.engineGain.gain.setTargetAtTime(engineLevel, t, 0.1);
  const skidLevel = drifting ? 0.11 : 0;
  audio.skidGain.gain.setTargetAtTime(skidLevel, t, 0.06);
}

// One-shot blips. Each builds its own tiny oscillator so calls never clash.
function blip(audio, freq, dur, type, level, when = 0, slideTo = null) {
  if (!audio.started || !audio.ctx) return;
  const ctx = audio.ctx;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain);
  gain.connect(audio.master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export function playCountdownBeep(audio, final) {
  blip(audio, final ? 880 : 440, final ? 0.5 : 0.16, 'sine', 0.25);
}

export function playLapChime(audio) {
  blip(audio, 660, 0.14, 'sine', 0.22);
  blip(audio, 990, 0.22, 'sine', 0.22, 0.1);
}

export function playBoostSound(audio) {
  blip(audio, 300, 0.45, 'sawtooth', 0.12, 0, 1400);
}

export function playOilSound(audio) {
  blip(audio, 220, 0.3, 'triangle', 0.18, 0, 90);
}

export function playFinishFanfare(audio) {
  const notes = [523, 659, 784, 1047, 784, 1047];
  notes.forEach((f, i) => blip(audio, f, 0.28, 'triangle', 0.22, i * 0.13));
}

export function playClickSound(audio) {
  blip(audio, 700, 0.07, 'sine', 0.15);
}
