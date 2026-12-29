import { createQuery } from '@platform/sync-engine-client/create-query';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { headToHead } from '@product/game-matchmaking-shared/profile-match-queries';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  type HeadToHeadState,
  ProfileHeadToHeadView,
} from './profile-head-to-head-view';
import { useProfileMatchGame } from './use-profile-match-game';

/** The viewer's own record against this person, read from the synced result. */
export function ProfileHeadToHead(props: {
  readonly userId: string;
}): JSX.Element {
  const describeGame = useProfileMatchGame();
  const record = createQuery(headToHead, () => ({ userId: props.userId }));
  const state = createMemo(
    (): HeadToHeadState =>
      queryRegion(record(), ({ games }) =>
        games.map((score) => ({
          ...score,
          game: describeGame(score.gameId).name,
        }))
      )
  );
  return <ProfileHeadToHeadView state={state()} />;
}
