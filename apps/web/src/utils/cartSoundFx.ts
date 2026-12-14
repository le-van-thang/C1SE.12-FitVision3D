/**
 * Procedural Web Audio API sound effects for the Top-Down Spider Hand + Rocket Boost Add-to-Cart animation.
 * Zero external audio assets — instant playback on user click with refined boutique loudness.
 */

let sharedCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new AudioCtx();
      cachedNoiseBuffer = null;
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => undefined);
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function getWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.8);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    channel[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

/**
 * Phase 1 (0ms): Crisp tactile grab snap ("tách!") as the top-down hand catches the item.
 */
export function playHandGrabSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.095);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  } catch {
    // Ignore audio errors gracefully
  }
}

/**
 * Phase 2 (~340ms): Gentle rocket turbine charge-up hum while hovering slowly before liftoff.
 */
export function playRocketIgniteSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    // Rising turbine hum (140Hz -> 420Hz over 380ms)
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(430, now + 0.38);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    lp.frequency.exponentialRampToValueAtTime(1200, now + 0.38);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.15);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.43);

    // Soft ignition crackle hiss
    const noise = ctx.createBufferSource();
    noise.buffer = getWhiteNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(1.8, now);
    bp.frequency.setValueAtTime(700, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.38);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.045, now + 0.2);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.41);
  } catch {
    // Ignore audio errors gracefully
  }
}

/**
 * Phase 3 (~760ms): Thruster "PHỤT / WHOOSH!" burst as the rocket blasts off toward the Cart.
 */
export function playRocketBoostSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    // 1. Low punchy ignition thump ("phụt!")
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(185, now);
    thump.frequency.exponentialRampToValueAtTime(58, now + 0.14);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(0.14, now + 0.012);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.17);

    // 2. Smooth jet-thruster filtered noise sweep ("whoooosh!")
    const noise = ctx.createBufferSource();
    noise.buffer = getWhiteNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.3, now);
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.22);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.56);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.6);
  } catch {
    // Ignore audio errors gracefully
  }
}

/**
 * Phase 4 (~1520ms): Clean boutique "Pop-Chime" when the product lands inside the Cart.
 */
export function playCartLandSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    // Soft tactile pop
    const popOsc = ctx.createOscillator();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(340, now);
    popOsc.frequency.exponentialRampToValueAtTime(150, now + 0.055);

    const popGain = ctx.createGain();
    popGain.gain.setValueAtTime(0.001, now);
    popGain.gain.linearRampToValueAtTime(0.1, now + 0.006);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(now);
    popOsc.stop(now + 0.065);

    // Crisp 2-note luxury boutique chime (D5 -> A5)
    const notes = [
      { freq: 587.33, offset: 0.015, dur: 0.15, peak: 0.085 },
      { freq: 880.0, offset: 0.07, dur: 0.22, peak: 0.095 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.offset);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + note.offset);
      gain.gain.linearRampToValueAtTime(note.peak, now + note.offset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.offset + note.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.offset);
      osc.stop(now + note.offset + note.dur + 0.01);
    }
  } catch {
    // Ignore audio errors gracefully
  }
}
