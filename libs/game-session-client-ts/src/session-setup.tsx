import {
  GameSetupMode,
  useSetupGameName,
} from '@libs/spaces-client-ts/game-setup-mode';
import { PlayConditions } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, merge, Show } from 'solid-js';
import { FrameLobbyPage } from './game-frame-shell';
import { setupTimeControl } from './game-frame-status-view';
import type { FrameSetup } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { entryConnection, useBotSettings } from './play-bots-entry-view';
import { BotStartDock, PlayBotsSetupPlace } from './play-bots-setup-view';
import {
  FriendStartDock,
  PlayFriendSetupPlace,
} from './play-friend-setup-view';
import {
  EntryDock,
  FriendOptions,
  useFriendSettings,
} from './play-setup-entry';

function useSessionSetup(props: { session: FramePlaceProps }) {
  const gameName = useSetupGameName();
  const bots = () => props.session.mode === 'vs-bot';
  const bot = useBotSettings(props);
  const friend = useFriendSettings(props);
  const table = createMemo(() => {
    const setup = props.session.setup;
    return props.session.phase === 'configuring' && setup
      ? merge(props.session, { setup })
      : null;
  });
  return { gameName, bots, bot, friend, table };
}

function nobodyElseAtTable(setup: FrameSetup): boolean {
  return setup.seats.every(
    (seat) =>
      seat.own ||
      (seat.holder.kind !== 'person' && seat.holder.kind !== 'invitation')
  );
}

type SetupState = ReturnType<typeof useSessionSetup>;

function setupDock(
  props: { session: FramePlaceProps },
  { table, bots, bot, friend }: SetupState
) {
  return (
    <Show
      when={table()}
      fallback={
        <Show when={props.session.canCreate}>
          <Show
            when={bots()}
            fallback={
              <EntryDock session={props.session} settings={friend.settings()} />
            }
          >
            {bot.commands()}
          </Show>
        </Show>
      }
    >
      {(live) => (
        <Show when={bots()} fallback={<FriendStartDock session={live()} />}>
          <BotStartDock session={live()} />
        </Show>
      )}
    </Show>
  );
}

function setupOptions(
  props: { session: FramePlaceProps },
  { table, bots, bot, friend }: SetupState
) {
  return (
    <Show
      when={table()}
      fallback={
        <Show
          when={props.session.canCreate}
          fallback={
            <Alert severity="neutral">
              <Trans>Waiting for the host to start a game.</Trans>
            </Alert>
          }
        >
          <Show
            when={bots()}
            fallback={
              <FriendOptions session={props.session} choices={friend} />
            }
          >
            <Show when={!props.session.quickStart}>
              {props.session.setupBoard}
            </Show>
            {bot.difficulty()}
          </Show>
        </Show>
      }
    >
      {(live) => (
        <Show
          when={bots()}
          fallback={<PlayFriendSetupPlace session={live()} />}
        >
          <PlayBotsSetupPlace session={live()} />
        </Show>
      )}
    </Show>
  );
}

export function SessionSetup(props: { session: FramePlaceProps }): JSX.Element {
  const state = useSessionSetup(props);
  const { gameName, bots, table } = state;
  const lobbyStatus = () => {
    const current = props.session.status;
    return current && table()?.setup.start.reason?.kind === 'arena-expired'
      ? { ...current, ready: false, description: '' }
      : current;
  };
  return (
    <FrameLobbyPage
      status={lobbyStatus()}
      error={props.session.error}
      phase={props.session.phase}
      connection={
        bots() && !table()
          ? entryConnection(props.session)
          : props.session.connection
      }
      screenId={props.session.mode}
      dock={setupDock(props, state)}
    >
      <PlayConditions
        play={bots() ? 'bots' : 'friends'}
        phase={table() ? 'setup' : 'entry'}
        name={gameName ?? props.session.title}
        goal={props.session.goal}
        clock={setupTimeControlOrDefault()}
      />
      <Show
        when={table()}
        fallback={<GameSetupMode activity={props.session.mode} />}
      >
        {(live) => (
          <Show when={live().play.canCancel && nobodyElseAtTable(live().setup)}>
            <GameSetupMode
              activity={props.session.mode}
              leave={() => live().onChoose({ operation: 'cancel' })}
            />
          </Show>
        )}
      </Show>
      {setupOptions(props, state)}
      {props.session.otherGame}
    </FrameLobbyPage>
  );

  function setupTimeControlOrDefault() {
    const live = table();
    return live
      ? setupTimeControl(live.setup, live.status)
      : ('configurable' as const);
  }
}
