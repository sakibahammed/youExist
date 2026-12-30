/** Tiny per-device progress, kept in localStorage (accounts come later). Every access is guarded. */
const KEY = 'youexist.matchesPlayed';

export function matchesPlayed(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function recordMatchStarted(): number {
  const n = matchesPlayed() + 1;
  try {
    localStorage.setItem(KEY, String(n));
  } catch {
    // Private mode or blocked storage: bots just stay at their starting skill.
  }
  return n;
}
