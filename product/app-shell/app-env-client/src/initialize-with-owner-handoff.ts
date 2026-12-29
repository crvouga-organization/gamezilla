import type { Timers } from '@platform/clock-shared/types';

const MAX_CAUSE_DEPTH = 32;
const FIRST_PAUSE_MS = 25;
export const MAX_OWNER_HANDOFFS = 8;

function lostDatabaseOwner(error: unknown): boolean {
  const seen = new Set<Error>();
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && current instanceof Error && !seen.has(current);
    depth++
  ) {
    if ('code' in current && current.code === 'E_LEADER_LOST') return true;
    seen.add(current);
    current = current.cause;
  }
  return false;
}

export async function initializeWithOwnerHandoff<T>(
  timers: Pick<Timers, 'setTimeout'>,
  initialize: () => Promise<T>,
  onHandoff: () => void
): Promise<T> {
  for (let handoff = 0; handoff < MAX_OWNER_HANDOFFS; handoff++) {
    try {
      return await initialize();
    } catch (error) {
      if (!lostDatabaseOwner(error)) throw error;
    }
    onHandoff();
    await new Promise<void>((resolve) => {
      timers.setTimeout(resolve, FIRST_PAUSE_MS * 2 ** handoff);
    });
  }
  return initialize();
}
