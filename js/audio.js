// Bitcoin Rider — synthesized SFX via Web Audio (no asset files)
(function () {
  let ctx = null;
  let muted = false;
  let engineOsc = null, engineGain = null, engineLfo = null;

  function ensureCtx() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      buildEngine();
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function buildEngine() {
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    const shaper = ctx.createBiquadFilter();
    shaper.type = 'lowpass';
    shaper.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    // slight putt-putt wobble
    engineLfo = ctx.createOscillator();
    engineLfo.frequency.value = 22;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 8;
    engineLfo.connect(lfoGain).connect(engineOsc.frequency);
    engineOsc.connect(shaper).connect(engineGain).connect(ctx.destination);
    engineOsc.start();
    engineLfo.start();
  }

  // Called every frame: throttle 0..1, speed in px/step
  function engine(throttle, speed) {
    if (!ctx || muted) return;
    const target = throttle > 0 ? 0.05 + throttle * 0.05 : 0.012;
    engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
    const freq = 50 + Math.min(speed, 30) * 7 + throttle * 30;
    engineOsc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.08);
    engineLfo.frequency.setTargetAtTime(14 + Math.min(speed, 30) * 1.5, ctx.currentTime, 0.1);
  }

  function engineOff() {
    if (!ctx) return;
    engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }

  function blip(freq, dur, type, vol) {
    if (!ctx || muted) return;
    const o = ctx.createOscillator();
    o.type = type || 'square';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  }

  function noise(dur, freq, vol) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(ctx.destination);
    src.start();
  }

  const sfx = {
    jump() { blip(220, 0.15, 'square', 0.1); blip(330, 0.12, 'square', 0.06); },
    land(impact) { noise(0.12, 400, Math.min(0.05 + impact * 0.02, 0.25)); },
    trick() { [660, 880, 1320].forEach((f, i) => setTimeout(() => blip(f, 0.12, 'sine', 0.14), i * 70)); },
    superman() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.18, 'sine', 0.16), i * 90)); },
    coin() { blip(1318, 0.09, 'sine', 0.12); blip(1760, 0.12, 'sine', 0.08); },
    crash() { noise(0.5, 250, 0.3); blip(110, 0.4, 'sawtooth', 0.15); },
    finish() { [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => blip(f, 0.2, 'triangle', 0.14), i * 110)); },
  };

  function toggleMute() { muted = !muted; if (muted) engineOff(); return muted; }

  BR.audio = { ensureCtx, engine, engineOff, sfx, toggleMute, get muted() { return muted; } };
})();
