import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  friendActivity,
  type RecentPlay,
} from '@product/friends-shared/friend-activity-query';
import { useGameOutlines } from '@product/spaces-client/game-registry-source';
import { useGamesRegistry } from '@product/spaces-client/games-registry-context';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

export function useFriendActivity(): () => readonly RecentPlay[] {
  const read = createQuery(friendActivity, () => ({}));
  return () => {
    const snapshot = read();
    const region = queryRegion(snapshot, (result) => result.items);
    if (region.kind !== 'ready' || region.notice !== null) return [];
    return 'freshness' in snapshot &&
      snapshot.freshness.status === 'fresh' &&
      snapshot.sync.kind === 'synced'
      ? region.values
      : [];
  };
}

export function RecentPlayCaption(props: {
  readonly item: RecentPlay;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const games = useGamesRegistry();
  const outlines = useGameOutlines();
  const label = () => {
    const named = (game: { readonly id: string }) =>
      game.id === props.item.gameId;
    const title = (outlines.find(named) ?? games.find(named))?.title;
    const kind = props.item.kind;
    if (kind === 'won') return title ? t`Won ${title}` : t`Won a game`;
    if (kind === 'draw') return title ? t`Drew at ${title}` : t`Drew a game`;
    if (kind === 'played')
      return title ? t`Played ${title}` : t`Finished a game`;
    return title ? t`${title} lesson completed` : t`Completed a lesson`;
  };
  const day = () =>
    dateTimeFormat(i18n().locale, {
      month: 'short',
      day: 'numeric',
    }).format(new Date(props.item.at));
  return (
    <Section
      purpose="attribute"
      testId={Handles.friendActivity(props.item.userId)}
    >
      <Narrative purpose="summary">
        {label()} · {day()}
      </Narrative>
    </Section>
  );
}
