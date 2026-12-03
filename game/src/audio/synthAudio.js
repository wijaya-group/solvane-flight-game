// SOLVANE synth audio — 100% procedural Web Audio, no files, no network.
// One job: the whole soundscape from oscillators and filtered noise. Propeller hum
// follows RPM, wind rises on dives and near-misses, gate combos chime upward, and
// the stall alarm warns before the wing gives up. Autoplay-safe: nothing starts
// until the first user gesture.
export function createSynthAudio() {
  let ctx = null, master = null, propOsc = null, propGain = null, propFilter = null,
    windSrc = null, windGain = null, windFilter = null, muted = false, started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      // Propeller: sawtooth hum through a lowpass, pitch follows throttle.
      propOsc = ctx.createOscillator(); propOsc.type = 'sawtooth'; propOsc.frequency.value = 62;
      propFilter = ctx.createBiquadFilter(); propFilter.type = 'lowpass'; propFilter.frequency.value = 320;
      propGain = ctx.createGain(); propGain.gain.value = 0.0;
      propOsc.connect(propFilter); propFilter.connect(propGain); propGain.connect(master);
      propOsc.start();
      // Wind: looped noise buffer through a bandpass, louder and brighter at speed.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
      windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.6;
      windGain = ctx.createGain(); windGain.gain.value = 0.0;
      windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
      windSrc.start();
      started = true;
      return true;
    } catch (e) { return false; }
  }

  function resume() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function update(plane, dt) {
    if (!ctx || !started || muted) return;
    const rpm = 0.35 + plane.throttle * 0.65 + (plane.boostTime > 0 ? 0.35 : 0);
    propOsc.frequency.setTargetAtTime(52 + rpm * 68, ctx.currentTime, 0.08);
    propGain.gain.setTargetAtTime(0.05 + rpm * 0.075, ctx.currentTime, 0.1);
    propFilter.frequency.setTargetAtTime(240 + rpm * 420, ctx.currentTime, 0.1);
    const wind = Math.max(0, (plane.speed - 30) / 80);
    const dive = Math.max(0, -plane.pitch);
    windGain.gain.setTargetAtTime(0.02 + wind * 0.16 + dive * 0.1, ctx.currentTime, 0.12);
    windFilter.frequency.setTargetAtTime(380 + wind * 900 + dive * 500, ctx.currentTime, 0.12);
  }

  function blip(freq, dur, type, vol, when = 0) {
    if (!ctx || !started || muted) return;
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.16, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  function gateChime(combo) {
    if (!ctx || !started) return;
    const base = 523 * Math.pow(1.059463, Math.min(combo, 8) * 2);
    blip(base, 0.35, 'sine', 0.16);
    blip(base * 1.5, 0.4, 'sine', 0.12, 0.06);
    blip(base * 2, 0.45, 'triangle', 0.08, 0.12);
  }

  function skimWhoosh() {
    if (!ctx || !started) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = windSrc.buffer;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + 0.45);
  }

  function dropSound() {
    blip(660, 0.12, 'triangle', 0.14);
    blip(440, 0.2, 'triangle', 0.12, 0.1);
    blip(330, 0.3, 'sine', 0.1, 0.22);
  }

  function stallAlarm() {
    blip(880, 0.09, 'square', 0.07);
    blip(880, 0.09, 'square', 0.07, 0.14);
  }

  function thud() {
    if (!ctx || !started) return;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t0);
    o.frequency.exponentialRampToValueAtTime(45, t0 + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + 0.35);
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.5;
    return muted;
  }

  return { resume, update, gateChime, skimWhoosh, dropSound, stallAlarm, thud, toggleMute };
}
