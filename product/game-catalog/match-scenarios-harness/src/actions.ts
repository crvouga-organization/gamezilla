import { present } from '@platform/assert-shared/present';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import type { Gen } from '@platform/test-runtime-shared/gen';
import type { Rng } from '@platform/test-runtime-shared/rng';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { anyOf, anyPick } from '@product/game-scenarios-harness/draws';
import type { Account } from './account';
import { isPlayedBy, setupPending } from './account';
import type { Choice } from './choices';
import { timeUpAtMs } from './clock-rules';
import { noticeKey } from './facts';
import type { Life } from './game-ledger';
import { isUnfinished, truthOf } from './game-ledger';
import { someMove, wholeSetup } from './moves';
import type { Person } from './people';
import { DEVICES, deviceNamed, spaceOf } from './people';
import type { Deed } from './rulings';
import type { MatchWorld } from './world';
import {
  advanceWithSearches,
  chooseSetup,
  findOpponent,
  moveAt,
  play,
  tableIn,
} from './world';

type Seat = {
  readonly world: MatchWorld;
  readonly person: Person;
  readonly life: Life | null;
  readonly game: Account | null;
};

type Suits = (seat: Seat) => boolean;

const NOT_OFFERED = '4+4';
const RARELY = 0.15;

function latestLife({ ledger }: MatchWorld, person: string): Life | null {
  return ledger.lives.livesOf(person).at(-1) ?? null;
}

function seatsIn(world: MatchWorld): readonly Seat[] {
  return world.people.map((person) => {
    const life = latestLife(world, person);
    return { world, person, life, game: life === null ? null : truthOf(life) };
  });
}

function hasGame({ game }: Seat): boolean {
  return game !== null;
}

function isPlaying({ game, person }: Seat): boolean {
  return game !== null && isPlayedBy(game, person);
}

function hasLeft({ game, person }: Seat): boolean {
  return game?.ending === null && game.standIns.includes(person);
}

function isSeeking({ world, person }: Seat): boolean {
  return world.ledger.known().searches.has(person);
}

function anyDevice(person: string, { devices }: MatchWorld, rng: Rng): string {
  const usual = [`${person}-phone`, `${person}-phone`, `${person}-laptop`];
  const online = usual.filter((id) => {
    const device = deviceNamed(id);
    return device !== null && devices.isOnline(device);
  });
  return anyOf(online.length === 0 ? usual : online, rng);
}

function someDevice(world: MatchWorld, suits: Suits): Gen<string> {
  const seats = seatsIn(world);
  const suited = seats.filter(suits);
  if (world.begins === 'waiting') {
    const armed = DEVICES.filter(
      (device) =>
        suited.some(({ person }) => person === device.person) &&
        world.devices.isOnline(device) &&
        world.devices.expected(device) !== null
    );
    if (armed.length > 0) return (rng) => anyOf(armed, rng).id;
  }
  return (rng) => {
    const isUsual = anyPick(rng) % 9 > 0 && suited.length > 0;
    const { person } = anyOf(isUsual ? suited : seats, rng);
    return anyDevice(person, world, rng);
  };
}

function wantedWhen(suits: Suits, weight: number) {
  return (world: MatchWorld): number =>
    seatsIn(world).some(suits) ? weight : RARELY;
}

function somebodyHasGame(world: MatchWorld): boolean {
  return seatsIn(world).some(hasGame);
}

type Occasion = {
  readonly suits: Suits;
  readonly weight: number;
  readonly possible?: Suits;
};

function gameCommand(
  name: string,
  deed: Deed,
  { suits, weight, possible = hasGame }: Occasion
): Action<MatchWorld, [string]> {
  return defineAction<MatchWorld, [string]>({
    name,
    enabled: (world) => seatsIn(world).some(possible),
    weight: wantedWhen(suits, weight),
    sample: (world) => someDevice(world, suits),
    act: (world, device) => play(world, device, { name, deed }),
  });
}

function isTimeUp({ world, life }: Seat): boolean {
  if (life === null) return false;
  const upAtMs = timeUpAtMs(truthOf(life), life.choice.clock);
  return upAtMs !== null && world.session.ports.clock.now() >= upAtMs;
}

function isAsked(asking: readonly string[], person: string): boolean {
  return asking.length > 0 && asking[0] !== person;
}

function isUnrecorded({ life }: Seat): boolean {
  return life !== null && life.recorded < life.states.length - 1;
}

function isDecidedInRoom({ life }: Seat): boolean {
  return life?.choice.play === 'open' || life?.choice.play === 'live';
}

const takeMultiplayerSeatBack = gameCommand(
  'takeMultiplayerSeatBack',
  { kind: 'take-back' },
  { weight: 3, suits: hasLeft }
);

const GAME_COMMANDS: readonly CatalogAction<MatchWorld>[] = [
  gameCommand(
    'offerMultiplayerDraw',
    { kind: 'offer-draw' },
    {
      weight: 1.2,
      suits: (seat) =>
        isPlaying(seat) && !seat.game?.drawBy.includes(seat.person),
    }
  ),
  gameCommand(
    'acceptMultiplayerDraw',
    { kind: 'accept-draw' },
    {
      weight: 2.5,
      suits: ({ game, person }) => isAsked(game?.drawBy ?? [], person),
    }
  ),
  gameCommand(
    'declineMultiplayerDraw',
    { kind: 'decline-draw' },
    {
      weight: 1.5,
      suits: ({ game, person }) => isAsked(game?.drawBy ?? [], person),
    }
  ),
  gameCommand(
    'offerMultiplayerRematch',
    { kind: 'offer-rematch' },
    {
      weight: 3,
      suits: (seat) => hasGame(seat) && !isPlaying(seat) && !isSeeking(seat),
    }
  ),
  gameCommand(
    'acceptMultiplayerRematch',
    { kind: 'accept-rematch' },
    {
      weight: 6,
      suits: ({ game, person }) => isAsked(game?.rematchBy ?? [], person),
    }
  ),
  gameCommand(
    'declineMultiplayerRematch',
    { kind: 'decline-rematch' },
    {
      weight: 1,
      suits: ({ game, person }) => isAsked(game?.rematchBy ?? [], person),
    }
  ),
  gameCommand(
    'resignMultiplayer',
    { kind: 'resign' },
    {
      weight: 1,
      suits: (seat) => isPlaying(seat) && seat.game?.underWay === true,
    }
  ),
  gameCommand(
    'abortMultiplayer',
    { kind: 'abort' },
    {
      weight: 0.5,
      suits: (seat) => isPlaying(seat) && seat.game?.underWay === false,
    }
  ),
  gameCommand(
    'settleMultiplayerClock',
    { kind: 'sync' },
    { weight: 2, suits: isTimeUp }
  ),
  gameCommand(
    'synchronizeLiveMatch',
    { kind: 'sync' },
    {
      weight: 0.5,
      suits: (seat) => !isPlaying(seat) && isUnrecorded(seat),
      possible: isDecidedInRoom,
    }
  ),
];

function isIdle(seat: Seat): boolean {
  return !isPlaying(seat) && !isSeeking(seat);
}

export const findChessOpponent = defineAction<MatchWorld, [string, string]>({
  name: 'findChessOpponent',
  weight: (world) =>
    world.begins === 'waiting'
      ? 5
      : seatsIn(world).filter(isIdle).length > 1
        ? 2.5
        : 0.5,
  sample: (world) => {
    const device = someDevice(world, isIdle);
    return (rng) => {
      const isUsual = anyPick(rng) % 16 > 0;
      const choice = isUsual ? anyOf(world.choices, rng) : NOT_OFFERED;
      return [device(rng), choice];
    };
  },
  act: findOpponent,
});

const findNewChessOpponent = defineAction<MatchWorld, [string]>({
  name: 'findNewChessOpponent',
  enabled: somebodyHasGame,
  weight: wantedWhen((seat) => hasGame(seat) && isIdle(seat), 1),
  sample: (world) => someDevice(world, (seat) => hasGame(seat) && isIdle(seat)),
  act: (world, deviceId) => {
    const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
    const life = latestLife(world, device.person);
    if (life === null) return;
    world.devices.command(
      device,
      'findNewChessOpponent',
      {
        spaceId: spaceOf(device.person),
        gameId: truthOf(life).id,
        stakes: 'rated',
      },
      { kind: 'find', choice: life.choice.id }
    );
  },
});

type Search = { readonly search: string; readonly find: string | null };

function requestedSearch(world: MatchWorld, person: string): string | null {
  const asked = world.ledger
    .unanswered()
    .find((ask) => ask.person === person && ask.wish.kind === 'find');
  return asked?.request ?? null;
}

function searchOf(world: MatchWorld, person: string): Search {
  const waiting = world.ledger.known().searches.get(person);
  if (waiting !== undefined) return { search: waiting.id, find: null };
  const find = requestedSearch(world, person);
  return { search: JSON.stringify([person, find ?? 'no-request']), find };
}

function isAskingToSeek({ world, person }: Seat): boolean {
  return requestedSearch(world, person) !== null;
}

function isLooking(seat: Seat): boolean {
  return isSeeking(seat) || isAskingToSeek(seat);
}

export const stopFindingChessOpponent = defineAction<MatchWorld, [string]>({
  name: 'stopFindingChessOpponent',
  weight: (world) =>
    seatsIn(world).some(isAskingToSeek)
      ? 4
      : wantedWhen(isSeeking, world.begins === 'waiting' ? 2 : 0.6)(world),
  sample: (world) => someDevice(world, isLooking),
  act: (world, deviceId) => {
    const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
    const { search, find } = searchOf(world, device.person);
    world.devices.command(
      device,
      'stopFindingChessOpponent',
      {
        searchId: search,
        spaceId: spaceOf(device.person),
        ...(find === null ? {} : { pendingFind: find }),
      },
      { kind: 'stop', search, find }
    );
  },
});

function hasResultNotice({ world, person, game }: Seat): boolean {
  if (game === null) return false;
  const { notices } = world.ledger.known();
  return notices.get(noticeKey(person, 'result', game.id))?.shown === true;
}

const dismissMultiplayerResultNotice = defineAction<MatchWorld, [string]>({
  name: 'dismissMultiplayerResultNotice',
  enabled: somebodyHasGame,
  weight: wantedWhen(hasResultNotice, 1.5),
  sample: (world) => someDevice(world, hasResultNotice),
  act: (world, deviceId) => {
    const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
    const life = latestLife(world, device.person);
    if (life === null) return;
    const game = truthOf(life).id;
    world.devices.command(
      device,
      'dismissMultiplayerResultNotice',
      { gameId: game },
      { kind: 'dismiss', game }
    );
  },
});

function isOver({ game }: Seat): boolean {
  return game !== null && game.ending !== null;
}

const reportMultiplayerOpponent = defineAction<MatchWorld, [string]>({
  name: 'reportMultiplayerOpponent',
  enabled: somebodyHasGame,
  weight: wantedWhen(isOver, 0.5),
  sample: (world) => someDevice(world, isOver),
  act: (world, deviceId) => {
    const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
    const life = latestLife(world, device.person);
    if (life === null) return;
    const { id, seats } = truthOf(life);
    const opponent = present(
      seats.find((person) => person !== device.person),
      'a match has an opponent'
    );
    world.devices.command(
      device,
      'reportMultiplayerOpponent',
      { gameId: id, userId: opponent },
      { kind: 'report', game: id }
    );
  },
});

function isChoosing({ game, person }: Seat): boolean {
  return (
    game?.ending === null &&
    setupPending(game) &&
    game.ready?.includes(person) === false
  );
}

function hasSetups({ life }: Seat): boolean {
  return life?.choice.play === 'setup';
}

const chooseMultiplayerSetup = defineAction<MatchWorld, [string, string]>({
  name: 'chooseMultiplayerSetup',
  enabled: (world) => seatsIn(world).some(hasSetups),
  weight: wantedWhen(isChoosing, 5),
  sample: (world) => {
    const device = someDevice(world, isChoosing);
    const { life } = present(seatsIn(world).find(hasSetups), 'a setup game');
    const { position } = truthOf(present(life, 'a setup game'));
    return (rng) => {
      const setup = wholeSetup(world.games, position, anyPick(rng));
      const isWhole = anyPick(rng) % 9 > 0;
      return [device(rng), isWhole ? setup : setup.slice(0, 5)];
    };
  },
  act: chooseSetup,
});

function isMover({ game, person }: Seat): boolean {
  return game?.ending === null && game.mover === person && !setupPending(game);
}

function hasTurns({ life }: Seat): boolean {
  return life !== null && life.choice.play !== 'live';
}

type Move = [device: string, action: string, movesBehind: number];

function someMoveBy(world: MatchWorld, suits: Suits): Gen<Move> {
  const seats = seatsIn(world).filter(suits);
  const movers = seats.filter(isMover);
  return (rng) => {
    const isUsual = anyPick(rng) % 9 > 0 && movers.length > 0;
    const { person, game } = anyOf(isUsual ? movers : seats, rng);
    const action = someMove(tableIn(world), game, rng);
    const isOld = anyPick(rng) % 14 === 0;
    return [anyDevice(person, world, rng), action, isOld ? 1 : 0];
  };
}

function movesInRoom({ world, life }: Seat): boolean {
  if (life?.choice.play !== 'open' || life.choice.clock.kind === 'days')
    return false;
  const { id, ending } = truthOf(life);
  const room = world.rooms.stateOf(matchRoomTopic(id));
  return ending !== null || matchRoomGame(room ?? {}) !== null;
}

const playMultiplayerMove = defineAction<MatchWorld, Move>({
  name: 'playMultiplayerMove',
  enabled: (world) => seatsIn(world).some(hasTurns),
  weight: (world) => {
    const movers = seatsIn(world).filter(isMover);
    if (movers.length === 0) return RARELY;
    return movers.every(movesInRoom) ? 3 : 8;
  },
  sample: (world) => someMoveBy(world, hasTurns),
  act: moveAt,
});

const moveInMatchRoom = defineAction<MatchWorld, Move>({
  name: 'moveInMatchRoom',
  enabled: (world) => seatsIn(world).some(movesInRoom),
  weight: wantedWhen((seat) => isMover(seat) && movesInRoom(seat), 8),
  sample: (world) => someMoveBy(world, movesInRoom),
  act: (world, deviceId, action, movesBehind) => {
    const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
    const seat = seatsIn(world).find(({ person }) => person === device.person);
    if (seat?.game == null || !movesInRoom(seat)) return;
    const { id, version } = seat.game;
    world.devices.moveInRoom(device, {
      game: id,
      version: Math.max(0, version - movesBehind),
      action,
    });
  },
});

const SHORT_WAITS_MS = [400, 1_000, 5_000, 12_000];
const LONG_WAITS_MS = [20_000, 45_000, 90_000, 10 * 60_000];
const LONGEST_SEARCH_WAIT_MS = 90_000;
const LONGEST_WAIT_MS = 7 * 24 * 60 * 60_000;

function deadlinesIn({ ledger }: MatchWorld): readonly number[] {
  return ledger.lives.all().flatMap((life) => {
    const upAtMs = timeUpAtMs(truthOf(life), life.choice.clock);
    return isUnfinished(life) && upAtMs !== null ? [upAtMs] : [];
  });
}

function longestWaitMs({ ledger }: MatchWorld): number {
  const isLooking =
    ledger.known().searches.size > 0 ||
    ledger.unanswered().some(({ wish }) => wish.kind === 'find');
  return isLooking ? LONGEST_SEARCH_WAIT_MS : LONGEST_WAIT_MS;
}

export const timePasses = defineAction<MatchWorld, [number]>({
  name: 'timePasses',
  weight: 2.5,
  sample: (world) => {
    const nowMs = world.session.ports.clock.now();
    const longest = longestWaitMs(world);
    const toDeadlines = deadlinesIn(world)
      .flatMap((atMs) => [atMs - 1, atMs, atMs + 1, atMs + 4_000])
      .map((atMs) => atMs - nowMs)
      .filter((ms) => ms > 0 && ms <= longest);
    const long = LONG_WAITS_MS.filter((ms) => ms <= longest);
    return (rng) => {
      const pick = anyPick(rng) % 7;
      if (pick < 5 || toDeadlines.length === 0)
        return anyOf(SHORT_WAITS_MS, rng);
      return anyOf(pick === 5 ? long : toDeadlines, rng);
    };
  },
  act: (world, ms) =>
    advanceWithSearches(world, Math.min(ms, longestWaitMs(world))),
});

export const SEARCH_ACTIONS: readonly CatalogAction<MatchWorld>[] = [
  findChessOpponent,
  stopFindingChessOpponent,
  timePasses,
];

const MATCH_ACTIONS: readonly CatalogAction<MatchWorld>[] = [
  findChessOpponent,
  findNewChessOpponent,
  stopFindingChessOpponent,
  chooseMultiplayerSetup,
  playMultiplayerMove,
  moveInMatchRoom,
  ...GAME_COMMANDS,
  takeMultiplayerSeatBack,
  dismissMultiplayerResultNotice,
  reportMultiplayerOpponent,
  timePasses,
];

export function matchActions(
  choices: readonly Choice[]
): readonly CatalogAction<MatchWorld>[] {
  const isChosen = choices.some(({ play }) => play === 'setup');
  const isTimed = choices.some(({ turnMs }) => turnMs !== null);
  return MATCH_ACTIONS.filter(
    ({ name }) =>
      (isChosen || name !== chooseMultiplayerSetup.name) &&
      (isTimed || name !== takeMultiplayerSeatBack.name)
  );
}

export function atTheSameTime(
  actions: readonly CatalogAction<MatchWorld>[]
): readonly string[] {
  return actions
    .map(({ name }) => name)
    .filter((name) => name !== timePasses.name);
}
