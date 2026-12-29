import { present } from '@platform/assert-shared/present';
import {
  type GameSide,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { hostedSpaceId } from '@product/game-matchmaking-harness/multiplayer-spaces';
import {
  DEFAULT_BOT_DIFFICULTY,
  type GameSessionSide,
  GameSessionsAttr,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import {
  reopenSpaceLink,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { joinSpaceFromLink } from '@product/spaces-harness/space-link';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  partition,
  refreshActorConnection,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { connectionDiagnostics } from '@product/test-world-harness/network-notices';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { showGameSessions } from './game-navigation';
import { playGameSessionHistory } from './game-session-history';
import { closeGameSessionSheets } from './game-session-places';
import { readGameSessionProbe } from './game-session-probe';
import {
  configureGameSession,
  waitGameSessionSettled,
} from './game-session-ui';
import { harnessGameOf, knownSetupAt } from './harness-game-of';
import { splitCommittedProposal } from './played-rules';
import { queueRoomDraws } from './room-draws';

export type GameSessionSeat = string | 'bot' | 'local' | 'open';

export type GameSessionLineup = {
  readonly host?: string;
  readonly first?: GameSessionSeat;
  readonly second?: GameSessionSeat;
  readonly third?: GameSessionSeat;
  readonly fourth?: GameSessionSeat;
  readonly watchers?: readonly string[];
  readonly clock?: { readonly minutes: number; readonly increment: number };
  readonly ready?: boolean;
  readonly active?: boolean;
  readonly chooseSetups?: boolean;
  readonly guests?: boolean;
  readonly configuration?: string;
  readonly moves?: readonly string[];
  readonly history?: readonly string[];
  readonly setups?: Partial<Record<GameSessionSide, string>>;
  readonly draws?: readonly number[];
};

function isPerson(seat: GameSessionSeat): boolean {
  return seat !== 'bot' && seat !== 'local' && seat !== 'open';
}

async function seat(
  s: ProductHarness,
  host: string,
  side: GameSessionSide,
  person: GameSessionSeat
): Promise<void> {
  if (person === 'open') return;
  if (person === 'local') {
    await configureGameSession(s, host, { operation: 'local', side });
    return;
  }
  if (person === 'bot') {
    await configureGameSession(s, host, {
      operation: 'difficulty',
      side,
      difficulty: DEFAULT_BOT_DIFFICULTY,
    });
    return;
  }
  if (person === host) {
    await configureGameSession(s, host, { operation: 'take', side });
    return;
  }
  const id = (await readGameSessionProbe(s, person))?.myId;
  if (!id) throw new Error(`No identity for ${person}`);
  await configureGameSession(s, host, {
    operation: 'invite',
    side,
    person: id,
  });
  await configureGameSession(s, person, { operation: 'accept', side });
}

async function playGameSessionMoves(
  s: ProductHarness,
  observer: string,
  seats: Readonly<
    Record<'white' | 'black', GameSessionSeat> &
      Partial<Record<'red' | 'blue', GameSessionSeat>>
  >,
  moves: readonly string[]
): Promise<void> {
  for (const move of moves) {
    const game = (await readGameSessionProbe(s, observer))?.current;
    if (game === null || game === undefined) throw new Error('No game');
    const commitments = splitCommittedProposal(move);
    if (commitments !== null) {
      await commitGameSessionSides(s, seats, game, commitments);
      continue;
    }
    const mover = seats[game.turn];
    if (mover === undefined || !isPerson(mover))
      throw new Error(`The ${game.turn} side has no person to play ${move}`);
    await configureGameSession(s, mover, {
      operation: 'move',
      uci: move,
      ply: game.moves.length,
    });
  }
}

async function commitGameSessionSides(
  s: ProductHarness,
  seats: Readonly<Partial<Record<GameSide, GameSessionSeat>>>,
  game: {
    readonly awaiting: readonly GameSide[];
    readonly moves: readonly unknown[];
  },
  commitments: readonly string[]
): Promise<void> {
  if (game.awaiting.length !== commitments.length)
    throw new Error(
      `${String(game.awaiting.length)} sides commit, not ${String(commitments.length)}`
    );
  for (const [index, side] of [...game.awaiting].entries()) {
    const committer = seats[side];
    if (committer === undefined || !isPerson(committer))
      throw new Error(`The ${side} side has no person to commit`);
    await configureGameSession(s, committer, {
      operation: 'commit',
      commitment: present(commitments[index], `${side} commitment`),
      ply: game.moves.length,
    });
  }
}

async function signIn(s: ProductHarness, person: string): Promise<void> {
  if ((await signedInAccountOf(s, person)) === null)
    await Promise.resolve(signInWithGoogle.act(s, person));
  await Promise.resolve(backToTabs.act(s, person));
}

async function preparePeople(
  s: ProductHarness,
  people: readonly string[],
  guests: boolean
): Promise<void> {
  for (const person of people) {
    if (guests) await actorUi(s, person);
    else await signIn(s, person);
  }
}

async function enterGameSessions(
  s: ProductHarness,
  gameId: string,
  person: string,
  link: string
): Promise<void> {
  await joinSpaceFromLink(s, person, link, 'enter');
  await showGameSessions(s, person, gameId);
}

type Joining = {
  readonly gameId: string;
  readonly host: string;
  readonly person: string;
  readonly guest: boolean;
};

async function join(s: ProductHarness, joining: Joining): Promise<void> {
  const { gameId, host, person } = joining;
  if (s.actors.has(person) && (await readGameSessionProbe(s, person)) !== null)
    return;
  const link = await readSpaceLink(s, host);
  if (link === null) throw new Error(`${host} is not in a space`);
  if (!joining.guest) await signIn(s, person);
  await enterGameSessions(s, gameId, person, link);
}

export const joinGameSessions = scenarioAction({
  name: 'joinGameSessions',
  act: (s, gameId: string, host: string, person: string) =>
    join(s, { gameId, host, person, guest: false }),
});

export const joinGameSessionsAsGuest = scenarioAction({
  name: 'joinGameSessionsAsGuest',
  act: (s, gameId: string, host: string, person: string) =>
    join(s, { gameId, host, person, guest: true }),
});

export const returnToGameSessions = scenarioAction({
  name: 'returnToGameSessions',
  act: async (s, gameId: string, person: string, link: string) => {
    if ((await readGameSessionProbe(s, person)) !== null) return;
    await Promise.resolve(reopenSpaceLink.act(s, person, link));
    await showGameSessions(s, person, gameId);
  },
});

async function readyEveryPerson(
  s: ProductHarness,
  seats: Record<GameSessionSide, GameSessionSeat>,
  lineup: GameSessionLineup
): Promise<void> {
  const current = (await readGameSessionProbe(s, lineup.host ?? 'alice'))
    ?.current;
  if (current === null || current === undefined) throw new Error('No game');
  for (const side of current.sides) {
    if (!isPerson(seats[side])) continue;
    await configureGameSession(s, seats[side], { operation: 'ready' });
  }
}

async function chooseEverySetup(
  s: ProductHarness,
  seats: Record<GameSessionSide, GameSessionSeat>,
  lineup: GameSessionLineup
): Promise<void> {
  const current = (await readGameSessionProbe(s, lineup.host ?? 'alice'))
    ?.current;
  if (current === null || current === undefined) throw new Error('No game');
  for (const side of current.sides) {
    if (!isPerson(seats[side])) continue;
    const setup = lineup.setups?.[side] ?? knownSetupAt(s, current.fen, side);
    if (setup === undefined) continue;
    await configureGameSession(s, seats[side], { operation: 'setup', setup });
  }
}

async function startGameSession(
  s: ProductHarness,
  host: string,
  draws: readonly number[] | undefined
): Promise<void> {
  if (draws === undefined) {
    await configureGameSession(s, host, { operation: 'start' });
    return;
  }
  const before = await readGameSessionProbe(s, host);
  if (before === null) throw new Error(`${host} sees no game session`);
  await queueRoomDraws(s, host, draws);
  await closeGameSessionSheets(s, host);
  await (await actorUi(s, host)).get('game-session-start').tap();
  const refused = await waitGameSessionSettled(s, host, before.settled);
  if (refused !== '') throw new Error(`could not establish start: ${refused}`);
}

export async function playHistory(
  s: ProductHarness,
  history: {
    readonly label: string;
    readonly host: string;
    readonly people: readonly string[];
    readonly seats: Readonly<Partial<Record<GameSide, GameSessionSeat>>>;
    readonly moves: readonly string[];
  }
): Promise<void> {
  const { seats, people } = history;
  const spaceId = await hostedSpaceId(s, history.host);
  if (spaceId === null)
    throw new Error(`${history.label}: no space for its history`);
  for (const person of people) {
    await Promise.resolve(partition.act(s, person));
    await Promise.resolve(refreshActorConnection.act(s, person));
  }
  await Promise.resolve(
    playGameSessionHistory.act(s, {
      spaceId,
      white: String(seats.white),
      black: String(seats.black),
      ...(seats.red === undefined ? {} : { red: String(seats.red) }),
      ...(seats.blue === undefined ? {} : { blue: String(seats.blue) }),
      moves: history.moves,
    })
  );
  await Promise.resolve(restoreNetwork.act(s));
  const reached = GameSessionsAttr.from(
    s.harness.roomNode.inspect(`space:${spaceId}`)?.committedState ?? {}
  ).current?.moves.length;
  for (const person of people)
    await pollUntil(
      s,
      async () => {
        const probe = await readGameSessionProbe(s, person);
        return probe?.connected === true &&
          probe.current?.moves.length === reached &&
          (await deviceOnline(s, person))
          ? true
          : null;
      },
      { maxMs: 30_000, stepMs: 10, description: `${person} catches up` }
    );
}

async function deviceOnline(
  s: ProductHarness,
  person: string
): Promise<boolean> {
  if (productExtra(s).ui.kind !== 'solid-dom') return true;
  return (await connectionDiagnostics(s, person)).sync?.online !== false;
}

async function seatLineup(
  s: ProductHarness,
  host: string,
  lineup: {
    mode: PlayMode;
    seats: Record<GameSide, GameSessionSeat>;
    sides: readonly GameSide[];
  }
): Promise<void> {
  const { mode, seats, sides } = lineup;
  if (mode === 'vs-human') {
    await configureGameSession(s, host, { operation: 'open', side: 'white' });
    for (const side of sides) await seat(s, host, side, seats[side]);
    return;
  }
  if (seats.white === 'bot' && seats.black === 'bot')
    throw new Error('A game session against a bot seats its creator');
  if (seats.white === 'bot')
    await configureGameSession(s, host, { operation: 'swap' });
}

function lineupSeats(lineup: GameSessionLineup) {
  return {
    white: lineup.first ?? 'alice',
    black: lineup.second ?? 'bob',
    red: lineup.third ?? 'carol',
    blue: lineup.fourth ?? 'dave',
  };
}

type LineupSeats = ReturnType<typeof lineupSeats>;

function lineupPeople(
  host: string,
  seats: LineupSeats,
  sides: readonly GameSide[],
  watchers: readonly string[]
): readonly string[] {
  return [
    ...new Set([host, ...sides.map((side) => seats[side]), ...watchers]),
  ].filter(isPerson);
}

async function openHostSpace(
  s: ProductHarness,
  host: string,
  label: string
): Promise<string> {
  const hosted = await hostedSpaceId(s, host);
  if (hosted === null) await Promise.resolve(startSpace.act(s, host));
  else {
    await present(s.actors.get(host), `${host}'s actor`).openLink(
      `/space/${hosted}`
    );
    await s.session.waitForIdle();
  }
  const link = await readSpaceLink(s, host);
  if (link === null) throw new Error(`${label}: the host has no space`);
  return link;
}

async function configureLineupOptions(
  s: ProductHarness,
  host: string,
  lineup: GameSessionLineup
): Promise<void> {
  if (lineup.clock !== undefined)
    await configureGameSession(s, host, {
      operation: 'clock',
      ...lineup.clock,
    });
  if (lineup.configuration !== undefined)
    await configureGameSession(s, host, {
      operation: 'rules',
      choice: lineup.configuration,
    });
}

async function replayLineupHistory(
  s: ProductHarness,
  lineup: GameSessionLineup,
  context: {
    readonly label: string;
    readonly host: string;
    readonly people: readonly string[];
    readonly seats: LineupSeats;
    readonly sides: readonly GameSide[];
  }
): Promise<void> {
  const { label, host, people, seats, sides } = context;
  if (lineup.history === undefined || lineup.history.length === 0) return;
  await playHistory(s, {
    label,
    host,
    people,
    seats: Object.fromEntries(sides.map((side) => [side, seats[side]])),
    moves: lineup.history,
  });
}

export const establishGameSession = scenarioAction({
  name: 'establishGameSession',
  act: async (s, gameId: string, lineup: GameSessionLineup = {}) => {
    const game = harnessGameOf(s, gameId);
    const host = lineup.host ?? 'alice';
    const seats = lineupSeats(lineup);
    const sides = gameSides(game.shared.registration.rules);
    const people = lineupPeople(host, seats, sides, lineup.watchers ?? []);
    await preparePeople(s, people, lineup.guests === true);
    const link = await openHostSpace(s, host, game.label);
    const mode =
      sides.filter((side) => seats[side] === 'bot').length === sides.length - 1
        ? 'vs-bot'
        : 'vs-human';
    await showGameSessions(s, host, game.shared.id, mode);
    for (const person of people.filter((p) => p !== host))
      await enterGameSessions(s, game.shared.id, person, link);
    await configureGameSession(s, host, {
      operation: 'create',
      mode,
      game: game.shared.id,
    });
    await seatLineup(s, host, { mode, seats, sides });
    await configureLineupOptions(s, host, lineup);
    if (lineup.ready !== false) await readyEveryPerson(s, seats, lineup);
    if (lineup.active !== false) {
      await startGameSession(s, host, lineup.draws);
      if (
        game.shared.registration.rules.setup !== undefined &&
        lineup.chooseSetups !== false
      )
        await chooseEverySetup(s, seats, lineup);
    }
    await replayLineupHistory(s, lineup, {
      label: game.label,
      host,
      people,
      seats,
      sides,
    });
    await playGameSessionMoves(s, host, seats, lineup.moves ?? []);
  },
});

export const playRemainingGameSessionMoves = scenarioAction({
  name: 'playRemainingGameSessionMoves',
  act: (s, host: string, opponent: string, moves: readonly string[]) =>
    playGameSessionMoves(s, host, { white: host, black: opponent }, moves),
});
