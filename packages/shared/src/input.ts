import { clamp } from './math';
import type { PlayerInput } from './types';

const MAX_EMOTE = 7;

/**
 * Coerce an untrusted input into a valid one. Call at every boundary where
 * inputs enter the sim (local controls now, network messages in Phase 2);
 * `step()` assumes inputs are already sanitised.
 */
export function sanitizeInput(raw: Partial<PlayerInput> | null | undefined): PlayerInput {
  const angleOk = typeof raw?.angle === 'number' && Number.isFinite(raw.angle);
  const throttle = typeof raw?.throttle === 'number' && Number.isFinite(raw.throttle) ? raw.throttle : 0;
  const emote = typeof raw?.emote === 'number' && Number.isInteger(raw.emote) ? raw.emote : -1;
  const seq = typeof raw?.seq === 'number' && Number.isSafeInteger(raw.seq) && raw.seq >= 0 ? raw.seq : 0;
  return {
    seq,
    angle: angleOk ? (raw?.angle as number) : 0,
    // A broken angle means we don't know where to go, so don't go anywhere.
    throttle: angleOk ? clamp(throttle, 0, 1) : 0,
    dash: raw?.dash === true,
    useItem: raw?.useItem === true,
    emote: emote >= -1 && emote <= MAX_EMOTE ? emote : -1,
  };
}
