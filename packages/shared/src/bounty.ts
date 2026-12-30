import { CONFIG } from './config';
import type { MatchState, Swimmer } from './types';

/**
 * The crown holder is a target: knocking them out or wall-slamming them
 * (credited to a different swimmer) gives that swimmer a Sugar Rush and coins.
 */
export function awardBounty(state: MatchState, victim: Swimmer, by: number, coins: number): void {
  if (victim.id !== state.leader || by < 0 || by === victim.id) return;
  const winner = state.swimmers[by];
  if (!winner?.alive) return;
  winner.rushTime = Math.max(winner.rushTime, CONFIG.crown.bountyRushSeconds);
  winner.coins += coins;
  state.events.push({ type: 'bounty', id: by, victim: victim.id, coins });
}

/**
 * Bubble Shield: soaks up a bump, shockwave, blob or cell. Returns true if it
 * absorbed the effect (and pops).
 */
export function absorbWithShield(
  state: MatchState,
  s: Swimmer,
  by: number,
  reason: 'bump' | 'shockwave' | 'blob' | 'cell',
): boolean {
  if (!s.shield) return false;
  s.shield = false;
  s.shieldBudget = 0;
  state.events.push({ type: 'shieldBreak', id: s.id, by, x: s.x, y: s.y, reason });
  return true;
}
