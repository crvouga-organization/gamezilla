import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { comeToRest } from '@product/command-server-harness/server-with-rooms';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import type { Account, Aspect } from './account';
import { accountOf, differencesBetween } from './account';
import { choiceNamed } from './choices';
import { timeUpAtMs } from './clock-rules';
import type { Doubt } from './doubts';
import { INVARIANT } from './doubts';
import type { Life } from './game-ledger';
import { isUnfinished, truthOf } from './game-ledger';
import { deliveryDoubts } from './notices';
import { acceptEachOther, ratingIn } from './pairing';
import { DEVICES, deviceNamed, spaceOf } from './people';
import { advanceWithSearches, type MatchWorld } from './world';

const STEP_MS = 15_000;
const LEAST_STEPS = 6;
const MOST_STEPS = 80;
const AFTER_THE_CLOCK_MS = 60_000;
const MOST_CLOCKS = 4;
const WAITED_LONG_MS = 60_000;
const QUIET_MS = 45_000;

async function pass(world: MatchWorld, ms: number): Promise<void> {
  await advanceWithSearches(world, ms);
  await comeToRest(world);
}

async function isQuiet(world: MatchWorld): Promise<boolean> {
  const { ledger, travel, server } = world;
  if (ledger.unanswered().length > 0 || travel.waiting() > 0) return false;
  const nowMs = world.session.ports.clock.now();
  if (nowMs - ledger.quietSinceMs() < QUIET_MS) return false;
  return (await server.rounds.retries()) === 0;
}

async function letTroubleEnd(world: MatchWorld): Promise<void> {
  const { calls, devices, saves, server } = world;
  saves.calm();
  calls.calm();
  server.calm();
  devices.calm();
  for (const device of DEVICES) devices.reconnect(device);
  await comeToRest(world);
  for (let step = 0; step < MOST_STEPS; step += 1) {
    if (step >= LEAST_STEPS && (await isQuiet(world))) return;
    await pass(world, STEP_MS);
  }
}

type Waiting = {
  readonly person: string;
  readonly choice: string;
  readonly rating: number;
  readonly sinceMs: number;
};

function waitingLong(world: MatchWorld): readonly Waiting[] {
  const facts = world.ledger.known();
  const nowMs = world.session.ports.clock.now();
  return world.people.flatMap((person) => {
    const search = facts.searches.get(person);
    if (search === undefined || nowMs - search.sinceMs < WAITED_LONG_MS)
      return [];
    const { choice, sinceMs } = search;
    const { rating } = ratingIn(facts, person, choiceNamed(choice).pool);
    return [{ person, choice, rating, sinceMs }];
  });
}

function groupsOf<T>(
  members: readonly T[],
  size: number
): readonly (readonly T[])[] {
  let groups: readonly (readonly T[])[] = [[]];
  for (const member of members)
    groups = groups.flatMap((group) =>
      group.length < size ? [group, [...group, member]] : [group]
    );
  return groups.filter((group) => group.length === size);
}

function overlookedDoubts(world: MatchWorld): readonly Doubt[] {
  const nowMs = world.session.ports.clock.now();
  const waiting = waitingLong(world);
  const groups = world.choices.flatMap((id) =>
    groupsOf(
      waiting.filter(({ choice }) => choice === id),
      choiceNamed(id).seats
    )
  );
  const overlooked = groups.find((group) => acceptEachOther(group, nowMs));
  return overlooked === undefined
    ? []
    : [
        {
          invariant: INVARIANT.paired,
          claim: 'people who accept each other keep waiting',
          evidence: { overlooked, nowMs },
        },
      ];
}

async function stopSearching(world: MatchWorld): Promise<void> {
  for (const [person, { id }] of world.ledger.known().searches) {
    const device = deviceNamed(`${person}-phone`);
    if (device === null) continue;
    world.devices.command(
      device,
      'stopFindingChessOpponent',
      { searchId: id, spaceId: spaceOf(person) },
      { kind: 'stop', search: id, find: null }
    );
  }
  await comeToRest(world);
}

function lastDeadlineMs(world: MatchWorld): number | null {
  const deadlines = world.ledger.lives.all().flatMap((life) => {
    const upAtMs = timeUpAtMs(truthOf(life), life.choice.clock);
    return upAtMs === null ? [] : [upAtMs];
  });
  return deadlines.length === 0 ? null : Math.max(...deadlines);
}

async function letClocksRunOut(world: MatchWorld): Promise<void> {
  const { clock } = world.session.ports;
  for (let turn = 0; turn < MOST_CLOCKS; turn += 1) {
    const upAtMs = lastDeadlineMs(world);
    if (upAtMs === null) return;
    const ms = Math.max(0, upAtMs - clock.now()) + AFTER_THE_CLOCK_MS;
    await pass(world, ms);
  }
}

type Shown = {
  readonly truth: Account;
  readonly recorded: MultiplayerGame;
  readonly seen: MultiplayerGame;
  readonly boardMovesByItself: boolean;
};

function shownGames({ client, ledger, rooms }: MatchWorld): readonly Shown[] {
  const { games } = ledger.known();
  return ledger.lives.all().flatMap((life) => {
    const truth = truthOf(life);
    const recorded = games.get(truth.id);
    if (recorded === undefined) return [];
    const room = matchRoomGame(rooms.stateOf(matchRoomTopic(truth.id)) ?? {});
    const seen = client.shown(recorded, room);
    const boardMovesByItself =
      life.choice.play === 'live' && truth.ending === null;
    return [{ truth, recorded, seen, boardMovesByItself }];
  });
}

async function letDevicesReport(world: MatchWorld): Promise<void> {
  const { client, devices, ledger, session } = world;
  const nowMs = session.ports.clock.now();
  for (const { truth, recorded, seen } of shownGames(world)) {
    const game = client.settleDue(seen, recorded, nowMs);
    if (game === null) continue;
    for (const person of truth.seats) {
      const device = deviceNamed(`${person}-phone`);
      const latest = ledger.lives.livesOf(person).at(-1);
      if (device === null || latest?.states[0]?.id !== game) continue;
      devices.command(
        device,
        'settleMultiplayerClock',
        { spaceId: spaceOf(person), gameId: game },
        { kind: 'play', game, deed: { kind: 'sync' } }
      );
    }
  }
  await comeToRest(world);
}

const SHOWN_LATER: ReadonlySet<Aspect> = new Set<Aspect>([
  'clock',
  'draw offer',
  'rematch offer',
]);

function shownDoubts(
  games: readonly Shown[],
  mayComeLater: ReadonlySet<Aspect>
): readonly Doubt[] {
  return games.flatMap(({ truth, recorded, seen, boardMovesByItself }) => {
    const shown = accountOf(seen);
    const aspect = differencesBetween(truth, shown)
      .filter((each) => each !== 'board' || !boardMovesByItself)
      .find((each) => !mayComeLater.has(each));
    return aspect === undefined
      ? []
      : [
          {
            invariant: INVARIANT.shownAlike,
            claim: `people are not shown what their matched game really has: ${aspect}`,
            evidence: { aspect, truth, shown, record: accountOf(recorded) },
          },
        ];
  });
}

function unrecordedDoubts(games: readonly Shown[]): readonly Doubt[] {
  return games
    .map(({ truth, recorded }) => ({ truth, record: accountOf(recorded) }))
    .filter(({ truth, record }) => truth.ending !== null && !record.ending)
    .map((evidence) => ({
      invariant: INVARIANT.recordCatchesUp,
      claim: 'a matched game is over, but its record never hears of it',
      evidence,
    }));
}

function wakefulRoomDoubts({ ledger, rooms }: MatchWorld): readonly Doubt[] {
  return ledger.lives.all().flatMap((life) => {
    const { id, ending } = truthOf(life);
    const topic = matchRoomTopic(id);
    const shown = matchRoomGame(rooms.stateOf(topic) ?? {});
    const alarmAtMs = rooms.alarmAtMs(topic);
    return shown === null || shown.outcome === 'ongoing' || alarmAtMs === null
      ? []
      : [
          {
            invariant: INVARIANT.roomRests,
            claim: 'the room of a matched game that is over keeps an alarm',
            evidence: { game: id, ending, alarmAtMs },
          },
        ];
  });
}

function fullRoomDoubts({ ledger, rooms }: MatchWorld): readonly Doubt[] {
  return ledger.lives.all().flatMap((life) => {
    const { id, ending } = truthOf(life);
    const entries = rooms.entriesOf(matchRoomTopic(id));
    return ending === null || entries === 0
      ? []
      : [
          {
            invariant: INVARIANT.roomEmpties,
            claim: 'the room of a matched game that is over is not emptied',
            evidence: { game: id, ending, entries },
          },
        ];
  });
}

async function leftoverDoubts({ server }: MatchWorld): Promise<Doubt[]> {
  const leftovers = await server.rounds.leftovers();
  return leftovers.length === 0
    ? []
    : [
        {
          invariant: INVARIANT.outboxEmpty,
          claim: 'work of the outbox is left although the trouble is over',
          evidence: { leftovers },
        },
      ];
}

function lookAtEverything(world: MatchWorld): void {
  const { ledger } = world;
  const facts = ledger.known();
  const records = [...facts.games.values()].map(accountOf);
  const [waits] = ledger.unanswered();
  const games = shownGames(world);
  const doubts: readonly Doubt[] = [
    ...shownDoubts(games, new Set<Aspect>()),
    ...unrecordedDoubts(games),
    ...fullRoomDoubts(world),
    ...deliveryDoubts(records, facts),
    ...(waits === undefined
      ? []
      : [
          {
            invariant: INVARIANT.alwaysAnswered,
            claim: `${waits.command} is never answered`,
            evidence: { waits },
          },
        ]),
  ];
  for (const doubt of doubts) ledger.doubts.raise(doubt);
}

function endlessDoubts(world: MatchWorld): readonly Doubt[] {
  return world.ledger.lives
    .all()
    .filter((life) => timeUpAtMs(truthOf(life), life.choice.clock) !== null)
    .map((life) => ({
      invariant: INVARIANT.endsByItself,
      claim: 'a matched game goes on long after the time is used up',
      evidence: { game: truthOf(life) },
    }));
}

export async function recover({
  surface: world,
}: ScenarioProbe<MatchWorld>): Promise<void> {
  const { doubts } = world.ledger;
  await letTroubleEnd(world);
  await letDevicesReport(world);
  lookAtEverything(world);
  for (const doubt of overlookedDoubts(world)) doubts.raise(doubt);
  for (const doubt of await leftoverDoubts(world)) doubts.raise(doubt);
  await stopSearching(world);
  await letClocksRunOut(world);
  lookAtEverything(world);
  for (const doubt of endlessDoubts(world)) doubts.raise(doubt);
  for (const doubt of await leftoverDoubts(world)) doubts.raise(doubt);
}

function stageOf(life: Life | undefined): string {
  if (life === undefined) return 'none';
  const { ending, underWay, ready } = truthOf(life);
  if (ending !== null) return ending.reason;
  if (ready !== null && !underWay) return `chosen by ${String(ready.length)}`;
  return underWay ? 'under way' : 'opening';
}

export async function observeMatches(world: MatchWorld): Promise<Observation> {
  await comeToRest(world);
  const { ledger, devices, saves, calls, server } = world;
  for (const doubt of [
    ...shownDoubts(shownGames(world), SHOWN_LATER),
    ...wakefulRoomDoubts(world),
  ])
    ledger.doubts.raise(doubt);
  const lives = ledger.lives.all();
  const last = lives.at(-1);
  const account = last === undefined ? null : truthOf(last);
  const facts = ledger.known();
  return {
    games: Math.min(4, lives.length),
    unfinished: lives.filter(isUnfinished).length,
    stage: stageOf(last),
    moves: Math.min(6, account?.version ?? 0),
    drawAsked: account?.drawBy.length ?? 0,
    rematchAsked: account?.rematchBy.length ?? 0,
    seeking: facts.searches.size,
    ...(world.begins === 'waiting'
      ? {
          pendingFaults: DEVICES.filter(
            (device) => devices.expected(device) !== null
          ).length,
          assigned: [...facts.projections.values()].filter(
            ({ standing }) => standing === 'matched'
          ).length,
        }
      : {}),
    unanswered: Math.min(3, ledger.unanswered().length),
    unrecorded: lives.some(
      ({ recorded, states }) => recorded < states.length - 1
    ),
    roomIsBehind: lives.some(
      ({ inRoom, states }) => inRoom !== null && inRoom < states.length - 1
    ),
    offline: DEVICES.filter((device) => !devices.isOnline(device)).length,
    saving: saves.expected(),
    calling: calls.expected(),
    stops: server.willStop(),
    notices: [...facts.notices.values()].filter(({ shown }) => shown).length,
  };
}
