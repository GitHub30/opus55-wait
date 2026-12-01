// Chime (Web Audio, no files) + speech announcements.
import { LOCALES } from './i18n.js';

let ctx = null;

export function audioReady() {
  return !!ctx && ctx.state === 'running';
}

export async function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx ||= new AC();
    if (ctx.state !== 'running') await ctx.resume();
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

function tone(freq, start, dur, gain = 0.28) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const t0 = ctx.currentTime + start;
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

/** Two-tone "pin-pon" chime. Resolves when it has finished. */
export function chime() {
  if (!audioReady()) return Promise.resolve();
  tone(1318.5, 0, 0.9);
  tone(1046.5, 0.42, 1.3);
  return new Promise((r) => setTimeout(r, 1300));
}

export function alertBeep() {
  if (!audioReady()) return;
  for (let i = 0; i < 3; i++) tone(1760, i * 0.25, 0.18, 0.2);
}

let voices = [];
function loadVoices() {
  if ('speechSynthesis' in window) voices = speechSynthesis.getVoices();
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

/** Speaks text; resolves when finished (or after a safety timeout). */
export function speak(text, lang) {
  if (!('speechSynthesis' in window) || !text) return Promise.resolve();
  const loc = LOCALES[lang] || 'ja-JP';
  const u = new SpeechSynthesisUtterance(text);
  u.lang = loc;
  const v = voices.find((x) => x.lang === loc) || voices.find((x) => x.lang?.replace('_', '-').startsWith(lang));
  if (v) u.voice = v;
  u.rate = 0.92;
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 12000);
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}

export function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
