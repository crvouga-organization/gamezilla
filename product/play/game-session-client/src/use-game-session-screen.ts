import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useMyId } from '@product/auth-client/use-current-user';
import { gameSessionAwaySince } from '@product/game-session-shared/game-session-absence';
import { GameSessionAvailableAttr } from '@product/game-session-shared/game-session-availability';
import { soloGameSession } from '@product/game-session-shared/game-session-local';
import {
  type GameSession,
  type GameSessionSide,
  type GameSessions,
  GameSessionsAttr,
  gameSessionPersonSide,
  gameSessionTerminal,
  gameSessionUnderWay,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import type { AppPermission } from '@product/permissions-shared/permission-catalog';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { useOptionalLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useModeVisit } from '@product/spaces-client/use-mode-visit';
import { useSpaceDecision } from '@product/spaces-client/use-space-decision';
import { useSpacePeople } from '@product/spaces-client/use-space-people';
import {
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import {
  SpaceMembersRoomAttr,
  spaceSeatMemberIds,
} from '@product/spaces-shared/space-members-messages';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import {
  useNeedForPlacedPieces,
  useNeedUnlessPlayedAlone,
} from './game-session-server-need';
import { gameSessionChoiceWaits } from './game-session-waiting-move';
import { useGameSessionCan } from './use-game-session-can';
import { useGameSessionChoices } from './use-game-session-choices';
import { useGameSessionCommand } from './use-game-session-command';
import { useGameSessionCommitment } from './use-game-session-commitment';
import { useGameSessionHand } from './use-game-session-hand';
import { useGameSessionPrivateSetup } from './use-game-session-private-setup';
import { useRoomSimulation } from './use-room-simulation';
import {
  type SessionAftermath,
  useSessionAftermath,
} from './use-session-aftermath';
import { useVisibleGameSessions } from './use-visible-game-sessions';

type SelectedGameSessions = GameSessions & {
  readonly elsewhere: GameSession | null;
};

type TurnGameRules = ReturnType<typeof useTurnGames>;

function selectedDefinition(
  rules: TurnGameRules,
  current: GameSession | null,
  previous: SelectedGameSessions | undefined,
  gameId: Accessor<string>
) {
  const followsCurrent =
    current !== null &&
    (!gameSessionTerminal(current) || previous?.current?.id === current.id);
  return followsCurrent
    ? (findPositionRules(rules, current.fen) ?? rules.byId(gameId()))
    : rules.byId(gameId());
}

function placeSelection(
  recognized: GameSession | null,
  mode: PlayMode
): Pick<SelectedGameSessions, 'current' | 'elsewhere'> {
  if (recognized !== null && belongsToMode(recognized, mode))
    return { current: recognized, elsewhere: null };
  return {
    current: null,
    elsewhere:
      recognized !== null && !gameSessionTerminal(recognized)
        ? recognized
        : null,
  };
}

function useSelectedGameSessions(
  visible: Accessor<GameSessions>,
  gameId: Accessor<string>,
  mode: PlayMode
) {
  const rules = useTurnGames();
  return createMemo<SelectedGameSessions>((previous) => {
    const { current, history } = visible();
    const definition = selectedDefinition(rules, current, previous, gameId);
    const recognized =
      current !== null &&
      findPositionRules(rules, current.fen)?.id === definition.id
        ? current
        : null;
    return {
      ...placeSelection(recognized, mode),
      history: history.filter(
        (game) => findPositionRules(rules, game.fen)?.id === definition.id
      ),
    };
  });
}

export function followsSessionResult(
  game: GameSession,
  person: string
): boolean {
  return (
    game.status === 'completed' &&
    game.creator !== person &&
    gameSessionPersonSide(game, person) === null
  );
}

function useShownGameSessions(
  visible: Accessor<GameSessions>,
  myId: Accessor<string>,
  rematch: SessionAftermath['rematch']
): {
  readonly shown: Accessor<GameSessions>;
  readonly dismiss: (id: string) => void;
} {
  const visit = useModeVisit();
  const current = createMemo(() => {
    const value = visible().current;
    if (value === null) return null;
    const finished = gameSessionTerminal(value);
    if (finished && followsSessionResult(value, myId())) return value;
    if (finished && rematch()?.state === 'answer') return value;
    return visit.shows(value.id, finished) ? value : null;
  });
  return {
    shown: createMemo(() => ({ ...visible(), current: current() })),
    dismiss: visit.dismiss,
  };
}

function useGameSessionSelection(
  gameId: Accessor<string>,
  mode: PlayMode,
  myId: Accessor<string>,
  following: Accessor<boolean>
) {
  const roomGames = useSpaceRoomSelector(GameSessionsAttr.from);
  const visible = useVisibleGameSessions(roomGames);
  const aftermath = useSessionAftermath(
    () => visible().current,
    myId,
    following
  );
  const { shown, dismiss } = useShownGameSessions(
    visible,
    myId,
    aftermath.rematch
  );
  const games = useSelectedGameSessions(shown, gameId, mode);
  const current = createMemo(() => games().current);
  return { roomGames, visible, games, current, dismiss, aftermath };
}

function useCanSubmit(
  connected: Accessor<boolean>,
  permissions: Pick<GameSessionPermissions, 'canRunLocal'>,
  current: Accessor<GameSession | null>
): Accessor<boolean> {
  const rules = useTurnGames();
  return createMemo(
    () =>
      connected() ||
      (permissions.canRunLocal() && soloGameSession(current(), rules))
  );
}

function useMySide(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  following: Accessor<boolean>
): Accessor<GameSessionSide | null> {
  return createMemo(() => {
    if (following()) return null;
    const game = current();
    return game === null ? null : gameSessionPersonSide(game, myId());
  });
}

function belongsToMode(game: GameSession, mode: PlayMode): boolean {
  return game.mode === mode || game.status === 'active';
}

function useOtherGame(
  current: Accessor<GameSession | null>,
  gameId: Accessor<string>
): Accessor<boolean> {
  const rules = useTurnGames();
  return createMemo(() => {
    const game = current();
    return game !== null && findPositionRules(rules, game.fen)?.id !== gameId();
  });
}
function useAwayParticipants() {
  return useSpaceRoomSelector((state) =>
    Object.fromEntries(
      Object.keys(SpaceMembersRoomAttr.away.from(state)).map((person) => [
        person,
        gameSessionAwaySince(state, person),
      ])
    )
  );
}

function useMovesWait(
  connected: Accessor<boolean>,
  current: Accessor<GameSession | null>,
  myId: Accessor<string>
): Accessor<boolean> {
  const rules = useTurnGames();
  return createMemo(
    () =>
      !connected() &&
      gameSessionChoiceWaits(current(), { operation: 'move' }, rules, myId())
  );
}

function useGameSessionProfiles(
  current: Accessor<GameSession | null>,
  members: Accessor<readonly string[]>,
  myId: Accessor<string>
): void {
  const spaceId = useSpaceRoomSessionId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  useSyncedProfiles(() => {
    const id = spaceId();
    if (
      localSoloSpaces !== null &&
      id !== null &&
      (!localSoloSpaces.ready() || localSoloSpaces.isLocal(id))
    )
      return [];
    const me = myId();
    const game = current();
    const ids =
      game === null
        ? members()
        : [
            ...members(),
            game.creator,
            ...game.sides.map((side) => game[side].person),
          ];
    return ids.filter((person) => person !== me);
  });
}

export type GameSessionScreenModel = ReturnType<typeof useGameSessionScreen>;

export type GameSessionFrameModel = Pick<
  GameSessionScreenModel,
  | 'current'
  | 'submitting'
  | 'mySide'
  | 'connected'
  | 'waiting'
  | 'canSubmit'
  | 'canPlay'
  | 'canCancel'
  | 'movesWait'
  | 'myId'
  | 'sharedAvailable'
  | 'awaySince'
>;

type GameSessionPermissions = ReturnType<typeof useGameSessionPermissions>;

function useGameSessionPermissions(
  scope: Accessor<string>,
  current: Accessor<GameSession | null>,
  myId: Accessor<string>
) {
  const can = (permission: AppPermission) =>
    useGameSessionCan(scope, current, permission);
  const canInviteAtNewTable = useGameSessionCan(
    scope,
    () => ({ creator: myId() }),
    PERMISSION.gameSessionInvite
  );
  return {
    canCreate: can(PERMISSION.gameSessionCreate),
    canConfigure: can(PERMISSION.gameSessionConfigure),
    canInvite: can(PERMISSION.gameSessionInvite),
    canInviteAtNewTable,
    canBot: can(PERMISSION.gameSessionBot),
    canStart: can(PERMISSION.gameSessionStart),
    canCancel: can(PERMISSION.gameSessionCancel),
    canRunLocal: can(PERMISSION.gameSessionRunLocal),
    canJoin: can(PERMISSION.gameSessionJoin),
    canPlay: can(PERMISSION.gameSessionPlay),
  };
}

function puttingAway(
  rematch: SessionAftermath['rematch'],
  choose: (input: { readonly operation: 'declineRematch' }) => Promise<void>,
  dismiss: (id: string) => void
) {
  return (id: string): void => {
    const state = rematch()?.state;
    if (state === 'answer' || state === 'offered')
      void choose({ operation: 'declineRematch' }).catch(() => undefined);
    dismiss(id);
  };
}

function useSpaceConnected(): Accessor<boolean> {
  return useSpaceRoomStatusField('isSynced');
}

function useGameSessionScope(): Accessor<string> {
  const spaceId = useSpaceRoomSessionId();
  return () => spaceId() ?? '';
}

function useGameSessionPresence(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>
) {
  const members = useSpaceRoomSelector(spaceSeatMemberIds);
  const away = useAwayParticipants();
  const sharedAvailable = useSpaceRoomSelector(GameSessionAvailableAttr.from);
  const connected = useSpaceConnected();
  useGameSessionProfiles(current, members, myId);
  const people = useSpacePeople(() => {
    const table = current();
    if (table && table.status !== 'configuring' && !gameSessionTerminal(table))
      return [];
    return members().length >= 5 ? members() : [];
  });
  const inviteeNames = createMemo(
    () => new Map(people().map((p) => [p.id, p.name]))
  );
  return { members, away, sharedAvailable, connected, inviteeNames };
}

function useGameSessionWorkflow(args: {
  readonly mode: PlayMode;
  readonly current: Accessor<GameSession | null>;
  readonly visible: Accessor<GameSessions>;
  readonly myId: Accessor<string>;
  readonly gameId: Accessor<string>;
  readonly canPlay: Accessor<boolean>;
}) {
  const { current, visible, myId, gameId } = args;
  const simulation = useRoomSimulation(current, myId, args.canPlay);
  const command = useGameSessionCommand(simulation.chooseLocal);
  const privateSetup = useGameSessionPrivateSetup(current, myId);
  const choices = useGameSessionChoices({
    myId,
    gameId,
    current: () => visible().current,
    latest: command.current,
    send: command.send,
    privateSetup,
  });
  return { simulation, command, privateSetup, choices };
}

function useGameSessionOverview(args: {
  readonly gameId: Accessor<string>;
  readonly current: Accessor<GameSession | null>;
  readonly games: Accessor<SelectedGameSessions>;
  readonly myId: Accessor<string>;
  readonly following: Accessor<boolean>;
  readonly away: Accessor<Record<string, number | null>>;
}) {
  const { gameId, current, games, myId, following, away } = args;
  const rules = useTurnGames();
  return {
    sides: () => current()?.sides ?? gameSides(rules.byId(gameId())),
    otherGame: useOtherGame(current, gameId),
    elsewhere: createMemo(() => games().elsewhere),
    initialPosition: createMemo(() => rules.byId(gameId()).initial()),
    entry: createMemo(() => ({
      clock:
        rules.turnsForPosition(rules.byId(gameId()).initial()) !== undefined,
      local:
        rules.byId(gameId()).setup === undefined &&
        rules.capability(gameId(), 'vs-human')?.localPlayers === true,
      levels: rules.capability(gameId(), 'vs-bot')?.bots.difficulties ?? [],
    })),
    quickStart: () => rules.byId(gameId()).setup === undefined,
    mySide: useMySide(current, myId, following),
    awaySince: (person: string): number | null => away()[person] ?? null,
  };
}

function useOwnSecrets(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  following: Accessor<boolean>
) {
  const hand = useGameSessionHand(current, myId);
  const commitment = useGameSessionCommitment(current, myId);
  return {
    ownHand: createMemo(() => (following() ? null : hand())),
    ownCommitment: createMemo(() => (following() ? null : commitment())),
  };
}

function useSessionState(args: {
  readonly mode: PlayMode;
  readonly gameId: Accessor<string>;
  readonly myId: Accessor<string>;
  readonly scope: Accessor<string>;
  readonly following: Accessor<boolean>;
}) {
  const { mode, gameId, myId, scope, following } = args;
  const selection = useGameSessionSelection(gameId, mode, myId, following);
  const { current, games, visible } = selection;
  const presence = useGameSessionPresence(current, myId);
  const permissions = useGameSessionPermissions(scope, current, myId);
  const workflow = useGameSessionWorkflow({
    mode,
    current,
    visible,
    myId,
    gameId,
    canPlay: permissions.canPlay,
  });
  return {
    selection,
    presence,
    permissions,
    canSubmit: useCanSubmit(presence.connected, permissions, current),
    workflow,
    overview: useGameSessionOverview({
      gameId,
      current,
      games,
      myId,
      following,
      away: presence.away,
    }),
    secrets: useOwnSecrets(current, myId, following),
  };
}

export function useGameSessionScreen(
  mode: PlayMode,
  back: () => void,
  gameId: Accessor<string>,
  elsewhere: {
    readonly history: (() => void) | undefined;
    readonly standings: (() => void) | undefined;
  }
) {
  const myId = useMyId();
  const session = useSpaceSessionStatus();
  const following = () => session?.following === true;
  const scope = useGameSessionScope();
  const s = useSessionState({ mode, gameId, myId, scope, following });
  useNeedForPlacedPieces(
    gameId,
    () => s.workflow.command.submitting() || s.selection.current() !== null
  );
  useNeedUnlessPlayedAlone(s.selection.current);
  const { roomGames, visible, games, current, dismiss, aftermath } =
    s.selection;
  const { simulation, command, privateSetup, choices } = s.workflow;
  return {
    myId,
    games,
    visible,
    current,
    dismiss,
    putAway: puttingAway(aftermath.rematch, choices.choose, dismiss),
    aftermath,
    ...s.overview,
    ...s.presence,
    canSubmit: s.canSubmit,
    simulation,
    ...choices,
    privateSetup,
    ...s.secrets,
    attempt: command.send,
    error: command.error,
    settled: command.settled,
    submitting: command.submitting,
    waiting: command.waiting,
    arriving: command.arriving,
    movesWait: useMovesWait(s.presence.connected, current, myId),
    watchDecision: useSpaceDecision(scope, PERMISSION.gameSessionWatch),
    ...s.permissions,
    underWay: createMemo(() => gameSessionUnderWay(roomGames())),
    back,
    openHistory: elsewhere.history,
    openStandings: elsewhere.standings,
  };
}
