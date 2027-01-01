import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import type { withdrawPreparedOpponentSearchMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import {
  type SearchDevice,
  searchActivationLog,
  UnconfirmedWithdrawal,
} from './pending-search-activation';
import type { MultiplayerSearchRow } from './use-multiplayer-data';

type Withdrawal = MutationArgs<typeof withdrawPreparedOpponentSearchMutation>;

export type ConfirmedStop = {
  readonly searchId: string;
  readonly row: () => MultiplayerSearchRow | null;
  readonly now: () => number;
  readonly pending: () => Promise<number>;
};

function stillWaiting(target: ConfirmedStop, accepted: Withdrawal) {
  const row = target.row();
  return (
    row?.search_id === accepted.searchId &&
    row.standing === 'waiting' &&
    row.match_id == null &&
    (row.space_id ?? undefined) === accepted.spaceId &&
    (row.lease_until_ms ?? 0) > target.now()
  );
}

export async function withdrawConfirmedSearch(
  env: SearchDevice,
  accepted: Withdrawal | undefined,
  device: string | undefined,
  target: ConfirmedStop
) {
  if (!env.withdraw || !accepted || accepted.searchId !== target.searchId)
    return false;
  const { searchId, pendingFind } = accepted;
  const journal = searchActivationLog(env);
  const live = () =>
    journal.current() &&
    device === env.device() &&
    env.connected() &&
    env.mayStart?.() !== false &&
    opponentSearchId(journal.actor, pendingFind) === searchId &&
    stillWaiting(target, accepted);
  if (!live()) throw new Error('Search interrupted.');
  const blocked = (await target.pending()) > 0;
  if (!live()) throw new Error('Search interrupted.');
  if (!blocked) return false;
  const release = await journal.arm(accepted);
  try {
    if (!live()) {
      await journal.clear(pendingFind);
      throw new Error('Search interrupted.');
    }
  } finally {
    release();
  }
  await journal.cancel(pendingFind);
  if (!journal.current() || (await journal.unresolved(searchId)))
    throw new UnconfirmedWithdrawal(pendingFind);
  return true;
}
