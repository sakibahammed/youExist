import type { ReplayLog } from '@youexist/shared';

/** The last few matches, kept on this device so any moment can be replayed exactly. */
const KEY = 'youexist.replays';
const KEEP = 5;
const MAX_CHARS = 400_000;

export function loadReplays(): ReplayLog[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as ReplayLog[]).filter((r) => r && r.version === 1) : [];
  } catch {
    return [];
  }
}

/** Newest first. Silently does nothing if storage is unavailable or full. */
export function saveReplay(log: ReplayLog): void {
  try {
    let list = [log, ...loadReplays()].slice(0, KEEP);
    while (list.length > 1 && JSON.stringify(list).length > MAX_CHARS) list = list.slice(0, -1);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}
