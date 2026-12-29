import type { SqlClient } from '@platform/sql-client-shared/interface';

const MAX_CAUSE_DEPTH = 32;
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
  db: SqlClient,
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
    await db.disconnect();
    await db.connect();
  }
  return initialize();
}
