import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import {
  findChessOpponent,
  stopFindingChessOpponent,
  timePasses,
} from '../src/actions';
import { CHOICES, USUAL_OPENING } from '../src/choices';
import { SEARCH_FAULTS as faults } from '../src/faults';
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
