import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { PlayConditions } from '@product/game-ui-client/game-subject';
import {
  GameSetupMode,
  GameSetupModeContext,
  useSetupGameName,
} from '@product/spaces-client/game-setup-mode';
import { useOfferGameInvites } from '@product/spaces-client/space-management-context';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  merge,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { FrameLobbyPage } from './game-frame-shell';
import { setupTimeControl } from './game-frame-status-view';
import type { FramePlaceProps } from './game-session-screen-view';
import { entryConnection, useBotSettings } from './play-bots-entry-view';
import { BotStartDock, PlayBotsSetupPlace } from './play-bots-setup-view';
import {
  FriendStartDock,
  PlayFriendSetupPlace,
} from './play-friend-setup-view';
import {
  FriendDraftAction,
  FriendTerms,
  useFriendSettings,
} from './play-setup-entry';
import { SetupExit, SetupTerms } from './session-setup-terms';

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
  const friends = createMemo(() => {
    if (bots()) return null;
    const live = table();
    if (live) return live;
    const { session } = props;
    const setup = session.setup;
    if (!session.canCreate || !setup || friend.local()) return null;
    const settings = friend.settings();
    return merge(session, {
      setup: {
        ...setup,
        seats: setup.seats.map((seat) => ({
          ...seat,
          canLeave: false,
          canSit: false,
          choices: seat.choices && {
            ...seat.choices,
            localPlayers: false,
            invitees:
              settings && seat.holder.kind === 'open'
                ? seat.choices.invitees
                : null,
          },
        })),
      },
      onChoose: (input: Parameters<FramePlaceProps['onChoose']>[0]) =>
        input.operation === 'invite' && settings
          ? session.onChallenge(input.person, {
              ...settings,
              inviteSide: input.side,
            })
          : session.onChoose(input),
    });
  });
  return { gameName, bots, bot, friend, table, friends };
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
              <FriendDraftAction
                session={props.session}
                settings={friend.settings()}
                local={friend.local()}
              />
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

function setupBody(
  props: { session: FramePlaceProps },
  { table, friends, bots, bot, friend }: SetupState
) {
  return (
    <>
      <Show when={friends()}>
        {(players) => <PlayFriendSetupPlace session={players()} />}
      </Show>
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
                <FriendTerms session={props.session} choices={friend} />
              }
            >
              {bot.difficulty()}
            </Show>
          </Show>
        }
      >
        {(live) => (
          <Show when={bots()}>
            <PlayBotsSetupPlace session={live()} />
          </Show>
        )}
      </Show>
    </>
  );
}

function useSetupInvites(
  props: { session: FramePlaceProps },
  state: SetupState
) {
  const { bots, table } = state;
  useOfferGameInvites(() => {
    const { session } = props;
    if (
      bots() ||
      table() ||
      !session.canCreate ||
      !session.opponents ||
      state.friend.local()
    )
      return null;
    const settings = state.friend.settings();
    return {
      players: session.opponents,
      disabled: settings === null,
      invite: (person) =>
        settings ? session.onChallenge(person, settings) : Promise.resolve(),
    };
  });
}

function PlayerSetup(props: { session: FramePlaceProps }): JSX.Element {
  const family = useContext(GameSetupModeContext);
  const arena = () => {
    const options = props.session.setup?.options;
    const group = options?.groups.find((option) => option.id === 'arena');
    if (!options?.editable || group?.kind !== 'choice') return undefined;
    return { group, value: group.read(options.position) };
  };
  const previous = untrack(() => family?.takeArena?.());
  if (previous)
    onSettled(() => {
      const current = untrack(arena);
      if (
        current &&
        previous !== current.value &&
        current.group.options.some((option) => option.value === previous)
      ) {
        void untrack(() =>
          props.session.onChoose({
            operation: 'rules',
            choice: current.group.encode(previous),
          })
        );
      }
    });
  return <GameSetupMode activity={props.session.mode} arena={arena()?.value} />;
}

export function SessionSetup(props: { session: FramePlaceProps }): JSX.Element {
  const state = useSessionSetup(props);
  const { gameName, bots, table } = state;
  useSetupInvites(props, state);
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
      aside={
        table() ? (
          <Show when={table()}>
            {(live) => <SetupTerms session={live()} />}
          </Show>
        ) : undefined
      }
      exit={
        <Show when={table() ?? state.friends()}>
          {(shown) => <SetupExit session={shown()} />}
        </Show>
      }
    >
      <PlayConditions
        play={bots() ? 'bots' : 'friends'}
        phase={table() ? 'setup' : 'entry'}
        name={gameName ?? props.session.title}
        goal={props.session.goal}
        clock={setupTimeControlOrDefault()}
      />
      <Show when={!table()}>
        <PlayerSetup session={props.session} />
      </Show>
      {setupBody(props, state)}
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
