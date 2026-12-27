import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import {
  findChessOpponent,
  stopFindingChessOpponent,
  timePasses,
} from '../src/actions';
import { CHOICES, USUAL_OPENING } from '../src/choices';
import { SEARCH_FAULTS as faults, MATCH_FAULTS } from '../src/faults';
import { truthOf } from '../src/game-ledger';
import { deviceNamed, PEOPLE } from '../src/people';
import { MATCHES } from '../src/targets';
import type { MatchWorld } from '../src/world';

type Run = SystemScript<MatchWorld>;
type Inject = (run: Run, phone: string) => Promise<void>;

const failures: readonly [string, Inject][] = [
  ['lost request', (run, phone) => run.apply(faults.nextRequestIsLost, phone)],
  ['lost answer', (run, phone) => run.apply(faults.nextAnswerIsLost, phone)],
  [
    'disconnect',
    (run, phone) => run.apply(faults.connectionBreaksAfterNextAnswer, phone),
  ],
  [
    'delayed duplicate',
    (run, phone) => run.apply(faults.nextRequestArrivesAgain, phone, 20000),
  ],
  ['command conflicts', (run) => run.apply(faults.nextSavesConflict, 6)],
  ['delivery conflicts', (run) => run.apply(faults.nextDeliveriesConflict, 6)],
  ['failed command', (run) => run.apply(faults.nextSaveFails)],
  ['failed delivery', (run) => run.apply(faults.nextDeliveryFails)],
  [
    'lost command acknowledgement',
    (run) => run.apply(faults.nextSaveLosesItsAnswer),
  ],
  [
    'lost delivery acknowledgement',
    (run) => run.apply(faults.nextDeliveryLosesItsAnswer),
  ],
  [
    'restart after commit with a lost answer',
    async (run, phone) => {
      await run.apply(faults.nextAnswerIsLost, phone);
      await run.apply(faults.serverStopsAfterSaving);
    },
  ],
];

const games = [
  ...new Map(CHOICES.map((choice) => [choice.game, choice])).values(),
];

function waiting(id: string) {
  return MATCHES.search.open(
    exampleSetup('one open seat', {
      choices: [id],
      opening: USUAL_OPENING,
      begins: 'waiting',
    })
  );
}

async function expectOneMatch(
  run: Run,
  id: string,
  seats: number
): Promise<void> {
  const matches = await run.read(({ ledger }) =>
    ledger.lives.all().map(truthOf)
  );
  expect(matches).toHaveLength(1);
  const match = present(matches[0], 'the match');
  expect(match.choice).toBe(id);
  expect([...match.seats].sort()).toEqual([...PEOPLE.slice(0, seats)].sort());
  expect(await run.read(({ ledger }) => ledger.known().searches.size)).toBe(0);
  expect((await run.finish()).failure).toBeNull();
}

for (const { id, game, seats } of games) {
  const person = present(PEOPLE[seats - 1], 'last player');
  const phone = `${person}-phone`;
  test.each(failures)(
    `${game} fills the last seat once after %s`,
    async (name, inject) => {
      await using run = await waiting(id);
      expect(await run.read(({ ledger }) => ledger.known().searches.size)).toBe(
        seats - 1
      );
      const device = present(deviceNamed(phone), 'last phone');
      await inject(run, phone);
      expect(
        await run.read(
          ({ devices, saves, server }) =>
            devices.expected(device) !== null ||
            saves.expected() !== null ||
            server.willStop()
        )
      ).toBe(true);
      await run.apply(findChessOpponent, phone, id);
      if (name === 'disconnect') {
        expect(await run.read(({ devices }) => devices.isOnline(device))).toBe(
          false
        );
        await run.apply(faults.deviceComesBack, phone);
      }
      await run.apply(timePasses, 90000);
      expect(
        await run.read(({ devices, saves, server }) => [
          devices.expected(device),
          saves.expected(),
          server.willStop(),
        ])
      ).toEqual([null, null, false]);
      await expectOneMatch(run, id, seats);
    }
  );

  test(`${game} cancels a delayed Find from another device and can search again`, async () => {
    await using run = await waiting(id);
    await run.apply(faults.nextRequestIsLate, phone, 20000);
    await run.apply(findChessOpponent, phone, id);
    await run.apply(stopFindingChessOpponent, `${person}-laptop`);
    await run.apply(timePasses, 21000);
    expect(await run.read(({ ledger }) => ledger.lives.all())).toHaveLength(0);
    expect(await run.read(({ ledger }) => ledger.known().searches.size)).toBe(
      seats - 1
    );
    await run.apply(findChessOpponent, phone, id);
    await run.apply(timePasses, 90000);
    await expectOneMatch(run, id, seats);
  });
}

test('sweep reaches the request, commit, each outbox delivery and the room for the last seat', async () => {
  const { id } = present(
    CHOICES.find((choice) => choice.game === 'chess'),
    'chess'
  );
  await using run = await waiting(id);
  await run.apply(findChessOpponent, 'bob-phone', id);
  const base = await run.finish();
  expect(base.failure).toBeNull();
  const result = await exploreFaults({
    target: MATCHES.search,
    base,
    maxReplays: 200,
    expired: () => false,
    limits: null,
  });
  expect(result.failures.map((outcome) => outcome.failure)).toEqual([]);
  expect(result.byFault).toMatchObject({
    nextRequestArrivesAgain: { fired: 4 },
    nextRequestIsLate: { fired: 4 },
    nextAnswerIsLost: { fired: 1 },
    nextSaveFails: { fired: 1 },
    nextSavesConflict: { fired: 3 },
    serverStopsAfterSaving: { fired: 1 },
    nextRoomCallFails: { fired: 1 },
    matchRoomRestarts: { fired: 1 },
  });
  expect(Object.keys(result.byFault).sort()).toEqual(
    Object.keys(MATCH_FAULTS).sort()
  );
  expect(result.byFault['nextDeliveryFails']?.fired).toBe(1);
  expect(
    Object.fromEntries(
      result.byPhase.map(({ action, phase }) => [action, phase])
    )
  ).toEqual({
    nextSavesConflict: 'before-commit',
    nextSaveFails: 'before-commit',
    nextSaveLosesItsAnswer: 'before-ack',
    serverStopsAfterSaving: 'after-commit',
    nextDeliveriesConflict: 'before-commit',
    nextDeliveryFails: 'before-commit',
    nextDeliveryLosesItsAnswer: 'before-ack',
    nextRoomCallLosesItsAnswer: 'before-ack',
    nextAnswerIsLost: 'before-ack',
  });
  expect(result.complete).toBe(true);
  expect(result.fired).toBe(result.candidates);
});

test('a concurrent search can lose either commit answer, including the second', async () => {
  const { id } = present(
    CHOICES.find((choice) => choice.game === 'chess'),
    'chess'
  );
  const target = MATCHES.pairs;
  const searches = ['ann-phone', 'bob-phone'].map((phone) => ({
    action: 'findChessOpponent',
    args: [phone, id],
  }));
  const base = await replayScenario(
    target,
    {
      ...exampleSetup('concurrent searches', {
        choices: [id],
        opening: USUAL_OPENING,
        begins: 'apart',
      }),
      target: target.id,
      steps: [{ action: 'together', args: [searches] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const action = 'nextSaveLosesItsAnswer';
  const placements: unknown[] = [];
  const result = await exploreFaults({
    target,
    base,
    only: action,
    phase: 'before-ack',
    observe: (outcome) => placements.push(outcome.scenario.steps[0]?.args),
    maxReplays: 5,
    expired: () => false,
    limits: null,
  });
  expect(result.failures.map((outcome) => outcome.failure)).toEqual([]);
  expect(result).toMatchObject({ complete: true, candidates: 2, fired: 2 });
  expect(placements).toContainEqual([2]);
  expect(placements).toContainEqual([]);
});

test('a disconnected search expires, a connected seat renews, and reconnect cannot revive the missing player', async () => {
  const choice = present(
    games.find((game) => game.seats === 4),
    'a four-seat game'
  );
  await using run = await waiting(choice.id);
  await run.apply(faults.deviceGoesOffline, 'ann-phone');
  await run.apply(timePasses, 60_000);
  expect(
    await run.read(({ ledger }) => [...ledger.known().searches.keys()].sort())
  ).toEqual(['bob', 'cat']);
  await run.apply(faults.deviceComesBack, 'ann-phone');
  await run.apply(findChessOpponent, 'dan-phone', choice.id);
  expect(await run.read(({ ledger }) => ledger.lives.all())).toHaveLength(0);
  await run.apply(findChessOpponent, 'ann-phone', choice.id);
  await expectOneMatch(run, choice.id, 4);
});
