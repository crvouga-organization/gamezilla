import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useGameChoicesName } from '@libs/spaces-client-ts/spaces-nav-context';
import { t } from '@lingui/core/macro';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { GameReplayScreenViewProps } from './game-replay-screen-view';
import {
  type GameHistoryRecord,
  useTournamentRecords,
} from './use-game-records';
import { WeeklyRoute } from './weekly-route';
import type { WeeklyView } from './weekly-standings-view';

export function TournamentHome(props: {
  gameId: string;
  modeControl: () => JSX.Element;
  onBack: () => void;
  onPlayFriends?: (() => void) | undefined;
  review: (input: {
    record: GameHistoryRecord;
    explore: undefined;
    initialPly: undefined;
    bookmark: GameReplayScreenViewProps['bookmark'];
    onBack: () => void;
    backLabel: string;
  }) => JSX.Element;
}) {
  const myId = useMyId();
  const choices = useGameChoicesName();
  const model = useTournamentRecords(() => props.gameId);
  const [view, choose] = createSignal<WeeklyView>({ tournament: '' });
  const [replay, select] = createSignal<GameHistoryRecord | null>(null);
  return (
    <Show
      when={replay()}
      keyed
      fallback={
        <WeeklyRoute
          modeControl={props.modeControl}
          gameId={props.gameId}
          view={view()}
          onPlayFriends={props.onPlayFriends}
          backLabel={choices()}
          myId={myId()}
          model={model}
          select={select}
          choose={(next) => (next ? choose(next) : props.onBack())}
        />
      }
    >
      {(record) => (
        <props.review
          record={record}
          explore={undefined}
          initialPly={undefined}
          bookmark={model.bookmarks.replay(record)}
          backLabel={t`Tournaments`}
          onBack={() => select(null)}
        />
      )}
    </Show>
  );
}
