import { createServerTimedValue } from '@product/game-session-client/server-time';
import type { Accessor } from 'solid-js';
import type { MultiplayerSearchRow } from './use-multiplayer-data';

export function useCurrentSearch(
  rows: Accessor<readonly MultiplayerSearchRow[]>
): Accessor<MultiplayerSearchRow | null> {
  return createServerTimedValue(
    (now) => {
      const row = rows()[0];
      if (row?.standing !== 'waiting' || row.lease_until_ms == null)
        return row ?? null;
      return row.lease_until_ms > now ? row : { ...row, standing: 'ended' };
    },
    (row) => (row?.standing === 'waiting' ? (row.lease_until_ms ?? null) : null)
  );
}
