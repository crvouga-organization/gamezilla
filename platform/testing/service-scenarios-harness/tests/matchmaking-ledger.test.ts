import { expect, test } from 'bun:test';
import {
  noteAccepted,
  noteBegin,
  noteChange,
  openLedger,
  waitsOf,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-ledger';

const WISH = { rating: 1000, range: 50, pool: null, groupSize: 2 } as const;

function aliceAsks(ledger: ReturnType<typeof openLedger>, requestId: string) {
  ledger.asked.set(requestId, {
    kind: 'begin',
    person: 'alice',
    input: {
      ownerId: 'alice',
      requestId,
      data: {},
      formulas: [],
      groupSize: WISH.groupSize,
    },
    wish: WISH,
  });
}

function aliceChanges(
  ledger: ReturnType<typeof openLedger>,
  requestId: string,
  range: number
) {
  ledger.asked.set(requestId, {
    kind: 'change',
    person: 'alice',
    waitId: 'wait-1',
    range,
  });
}

const started = (participantId: string) =>
  ({ participantId, outcome: 'started' }) as const;

test('the range accepted last counts, although the answer to an earlier change is heard later', () => {
  const ledger = openLedger();
  aliceAsks(ledger, 'begin');
  noteBegin(ledger, 'begin', started('wait-1'), 0);
  aliceChanges(ledger, 'wide', 400);
  aliceChanges(ledger, 'narrow', 10);

  noteAccepted(ledger, 'wide');
  noteChange(ledger, 'narrow', { updated: true });
  noteChange(ledger, 'wide', { updated: true });

  expect(waitsOf(ledger, 'alice').map(({ wait }) => wait.range)).toEqual([10]);
});

test('the wait accepted last is the current one, although the answer to an earlier request is heard later', () => {
  const ledger = openLedger();
  aliceAsks(ledger, 'first');
  aliceAsks(ledger, 'second');

  noteAccepted(ledger, 'first');
  noteBegin(ledger, 'second', started('wait-2'), 0);
  noteBegin(ledger, 'first', started('wait-1'), 0);

  expect(waitsOf(ledger, 'alice').map(({ wait }) => wait.id)).toEqual([
    'wait-1',
    'wait-2',
  ]);
});
