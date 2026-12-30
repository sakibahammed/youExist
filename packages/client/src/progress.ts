/** Tiny per-device progress, kept in localStorage (accounts come later). Every access is guarded. */
const MATCHES = 'youexist.matchesPlayed';
const COINS = 'youexist.coins';

function read(key: string): number {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function write(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Private mode or blocked storage: progress just isn't kept.
  }
}

export const matchesPlayed = (): number => read(MATCHES);

export function recordMatchStarted(): number {
  const n = matchesPlayed() + 1;
  write(MATCHES, n);
  return n;
}

export const totalCoins = (): number => read(COINS);

/** Add coins earned this match and return the new total. */
export function addCoins(amount: number): number {
  const total = totalCoins() + Math.max(0, Math.floor(amount));
  write(COINS, total);
  return total;
}
