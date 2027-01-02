import { useLingui } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { PlayConditions } from '@product/game-ui-client/game-subject';
import { AfterOpening } from '@product/space-ui-client/visit';
import {
  GameSetupMode,
  GameSetupModeContext,
  SpaceGameSelect,
  useSetupGameName,
} from '@product/spaces-client/game-setup-mode';
import { useOfferGameInvites } from '@product/spaces-client/space-management-context';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  merge,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { FriendTerms, TableTerms } from './friend-terms';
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
import { FriendDraftAction, useFriendSettings } from './play-setup-entry';
import { SetupTerms } from './session-setup-terms';
import { WaitingForHost } from './waiting-friend';

function useSeatInvitation(draft: () => { readonly setup: FrameSetup } | null) {
  const [side, open] = createSignal<GameSide | null>(null);
  const invite = () => {
    const seat = draft()?.setup.seats.find(
      (each) =>
        each.holder.kind === 'open' &&
        !each.reserved &&
        each.choices?.invitees != null
    );
    return seat && (() => open(seat.side));
  };
  return { invite, sheet: { side, open } };
}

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
  return {
    gameName,
    bots,
    bot,
    friend,
    table,
    friends,
    ...useSeatInvitation(() => (table() ? null : friends())),
  };
}

type SetupState = ReturnType<typeof useSessionSetup>;

function setupDock(
  props: { session: FramePlaceProps },
  { table, bots, bot, friend, invite }: SetupState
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
                invite={invite()}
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
  { table, friends, bots, bot, friend, sheet }: SetupState
) {
  const terms = () => (
    <Show
      when={table()}
      fallback={
        <Show
          when={props.session.canCreate}
          fallback={<WaitingForHost session={props.session} />}
        >
          <Show
            when={bots()}
            fallback={<FriendTerms session={props.session} choices={friend} />}
          >
            {props.session.presets}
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
  );
  return (
    <>
      <Show when={friends()}>
        {(players) => (
          <PlayFriendSetupPlace session={players()} sheet={sheet} />
        )}
      </Show>
      <AfterOpening>{terms()}</AfterOpening>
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

function PlayerSetup(props: {
  readonly session: FramePlaceProps;
  readonly open: boolean;
}): JSX.Element {
  const family = useContext(GameSetupModeContext);
  const arena = () => {
    const options = props.session.setup?.options;
    const group = options?.groups.find((option) => option.id === 'arena');
    if (!options?.editable || group?.kind !== 'choice') return undefined;
    return { group, value: group.read(options.position) };
  };
  const previous = untrack(() =>
    props.open ? undefined : family?.takeArena?.()
  );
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
  return (
    <GameSetupMode
      activity={props.session.mode}
      arena={arena()?.value}
      disabled={props.open}
    />
  );
}

function SessionGoalHelp(props: {
  readonly bots: boolean;
  readonly goal: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.goal}>
      {(goal) => (
        <Details
          purpose="help"
          title={t`How to play`}
          toggleTestId={props.bots ? 'play-bots-guide' : 'play-friend-guide'}
        >
          <Narrative purpose="body">{goal()}</Narrative>
        </Details>
      )}
    </Show>
  );
}

function SetupAside(props: { readonly state: SetupState }): JSX.Element {
  return (
    <Show when={props.state.table()}>
      {(live) => (
        <AfterOpening>
          <Show
            when={props.state.bots()}
            fallback={<TableTerms session={live()} />}
          >
            <SetupTerms session={live()} />
          </Show>
        </AfterOpening>
      )}
    </Show>
  );
}

function setupClock(
  live: ReturnType<SetupState['table']>
): ReturnType<typeof setupTimeControl> | 'configurable' {
  return live ? setupTimeControl(live.setup, live.status) : 'configurable';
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
      dock={<AfterOpening>{setupDock(props, state)}</AfterOpening>}
      aside={<SetupAside state={state} />}
    >
      <PlayConditions
        play={bots() ? 'bots' : 'friends'}
        phase={table() ? 'setup' : 'entry'}
        name={gameName() ?? props.session.title}
        goal={table() ? props.session.goal : undefined}
        clock={setupClock(table())}
      />
      <Show when={!table() || !bots()}>
        <SpaceGameSelect
          disabled={table() !== null}
          help={
            table() === null ? (
              <SessionGoalHelp bots={bots()} goal={props.session.goal} />
            ) : undefined
          }
        />
        <PlayerSetup session={props.session} open={table() !== null} />
      </Show>
      <AfterOpening>{setupBody(props, state)}</AfterOpening>
      <AfterOpening>{props.session.otherGame}</AfterOpening>
    </FrameLobbyPage>
  );
}
