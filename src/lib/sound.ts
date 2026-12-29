/**
 * Small sounds made on the spot with the Web Audio API, so there are no sound
 * files to download. Nothing plays until someone has touched the page.
 */
let context: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    return context;
  } catch {
    return null;
  }
}

/** One disc hitting another: a click of noise over two short, hollow tones. */
function clack(ac: AudioContext, at: number, pitch: number, loud: number): void {
  const length = Math.floor(ac.sampleRate * 0.035);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
  const noise = ac.createBufferSource();
  noise.buffer = buffer;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2600;
  band.Q.value = 0.8;
  const click = ac.createGain();
  click.gain.value = 0.55 * loud;
  noise.connect(band).connect(click).connect(ac.destination);
  noise.start(at);
  for (const [ratio, level, seconds] of [[1, 0.3, 0.11], [2.7, 0.12, 0.05]]) {
    const tone = ac.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(pitch * ratio, at);
    tone.frequency.exponentialRampToValueAtTime(pitch * ratio * 0.8, at + seconds);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(level * loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    tone.connect(gain).connect(ac.destination);
    tone.start(at);
    tone.stop(at + seconds + 0.02);
  }
}

/** A disc landing, a little higher in pitch the higher up it stops. */
export function playLanding(row: number): void {
  const ac = audio();
  if (!ac) return;
  const pitch = 210 + row * 26;
  clack(ac, ac.currentTime, pitch, 1);
  clack(ac, ac.currentTime + 0.12, pitch, 0.25);
}

/** All the discs falling out of the bottom of the board. */
export function playClear(discs: number): void {
  const ac = audio();
  if (!ac) return;
  for (let i = 0; i < Math.min(discs, 14); i++) {
    clack(ac, ac.currentTime + 0.12 + i * 0.03 + Math.random() * 0.03, 180 + Math.random() * 160, 0.35);
  }
}

function notes(frequencies: number[], step: number): void {
  const ac = audio();
  if (!ac) return;
  frequencies.forEach((frequency, i) => {
    const at = ac.currentTime + i * step;
    const tone = ac.createOscillator();
    tone.type = 'triangle';
    tone.frequency.value = frequency;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + step * 2.2);
    tone.connect(gain).connect(ac.destination);
    tone.start(at);
    tone.stop(at + step * 2.4);
  });
}

export const playWin = (): void => notes([523, 659, 784, 1047, 1319], 0.11);
export const playLoss = (): void => notes([392, 330, 262], 0.16);
/** Something happened on the other phone: they joined, or it's your turn. */
export const playCue = (): void => notes([659, 880], 0.12);
export const playDraw = (): void => notes([440, 440, 392], 0.16);

export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

export function buzz(pattern: number | number[]): void {
  try {
    // Browsers only allow it once the page has been touched.
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(pattern);
  } catch {
    /* not allowed here */
  }
}
