import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { COMMAND_INVARIANTS } from '../src/invariants';
import type { Parts } from '../src/stage';
import { PRODUCTION_PARTS } from '../src/stage';
import { START_MS } from '../src/starting-point';
import { everybodyTarget } from '../src/targets';
import { COURSE_DEFECTS, SAVE_DEFECTS } from './command-defects';
import { RIGHTS_DEFECTS } from './rights-defects';
import { type Tampering, withTampering } from './tampered-connection';

test('every contract about commands has a controlled defect', () => {
  const planted = [...RIGHTS_DEFECTS, ...SAVE_DEFECTS, ...COURSE_DEFECTS];
  expect(new Set(planted.map(({ breaks }) => breaks))).toEqual(
    new Set(COMMAND_INVARIANTS.map(({ id }) => id))
  );
});

test('losing a committed answer and stopping its retry exposes a missing receipt on replay', async () => {
  const { faulty, correct, breaks } = present(
    SAVE_DEFECTS.find(
      (defect) => defect.breaks === 'commands.trouble-changes-no-outcome'
    ),
    'lost receipt'
  );
  const broken = await replayScenario(
    faulty,
    {
      target: faulty.id,
      fidelity: 'in-process',
      seed: 314,
      input: { leaver: null },
      network: null,
      decisions: null,
      steps: [
        { action: 'nextAnswerIsLost', args: [] },
        { action: 'nextWorkerStops', args: ['retry'] },
        { action: 'leaveSpace', args: ['ben', { spaceId: 'space-of-ada' }] },
      ],
    },
    null
  );
  expect(broken.failure?.invariant).toBe(breaks);
  const repaired = await replayScenario(correct, broken.scenario, null);
  expect(repaired.failure).toBeNull();
  for (const outcome of [broken, repaired]) {
    expect(outcome.commands.skipped).toBe(0);
    expect(outcome.features).toContain('fired:nextAnswerIsLost@before-ack');
    expect(outcome.features).toContain('fired:nextWorkerStops@retry');
  }
});

type History = {
  readonly breaks: string;
  readonly steps: readonly (readonly [string, ...JsonValue[]])[];
};

const LEASE_MS = 5 * 60_000;
const AFTER_THE_COMMIT = 40;
const HOUR_MS = 60 * 60_000;

const WORK_LEFT_BY_A_STOPPED_WORKER: History = {
  breaks: 'commands.sent-again-changes-nothing',
  steps: [
    ['nextWorkerStops', AFTER_THE_COMMIT],
    [
      'findNewChessOpponent',
      'moderator',
      {
        gameId: { '#known multiplayer_game_id': 0 },
        requestId: { '#fresh': 0 },
        spaceId: { '#known space_id': 0 },
      },
    ],
    ['elapse', LEASE_MS - 1],
    ['arrivesAgain', 0],
  ],
};

const WORK_AFTER_A_LOST_ANSWER: History = {
  breaks: 'commands.trouble-changes-no-outcome',
  steps: [
    ['signsInAgain', 'cleo'],
    ['requestPersonalDataExport', 'cleo', {}],
    ['nextAnswerIsLost'],
    [
      'startCheckout',
      'cleo',
      {
        priceKey: { '#known price_key': 0 },
        promotionCode: { '#text': 0 },
        returnUrl: 'https://app.example.test/',
      },
    ],
  ],
};

const WORK_AFTER_THE_LAST_OF_TWO_SAVES: History = {
  breaks: 'commands.overlapping-saves-act-in-turn',
  steps: [
    ['goesOffline', 'moderator'],
    [
      'acceptFriendRequest',
      'moderator',
      { requestId: { '#known request_id': 1 } },
    ],
    ['claimUsername', 'moderator', { username: { '#name': 0 } }],
    ['elapse', HOUR_MS],
  ],
};

async function breachIn(
  { breaks, steps }: History,
  parts = withTampering()
): Promise<string | null> {
  const target = everybodyTarget({ parts, invariants: [breaks] });
  const { failure, commands } = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 314,
      input: { leaver: null },
      network: null,
      decisions: null,
      steps: steps.map(([action, ...args]) => ({ action, args })),
    },
    null
  );
  expect(commands.skipped).toBe(0);
  return failure?.message ?? null;
}

const timeOf = (ms: number) => new Date(START_MS + ms).toISOString();

const ONLY_COUNTS_FOR_ONE_SECOND: Tampering = {
  on: 'UPDATE outbox_deliveries SET processed_at',
  then: ([processedAt]) => sql`
    UPDATE spaces SET title = ${'in time'}
    WHERE ${processedAt} BETWEEN ${timeOf(LEASE_MS)} AND ${timeOf(LEASE_MS + 1_000)}`,
};

const ONLY_SAYS_THAT_OLD_WORK_IS_DONE: Tampering = {
  on: 'SELECT id FROM outbox_events WHERE causation_id IN',
  then: () => sql`
    UPDATE outbox_deliveries SET processed_at = claimed_until
    WHERE processed_at IS NULL AND claimed_until >= ${timeOf(2 * LEASE_MS)}`,
};

const RENAMES_EVERY_SPACE = sql`UPDATE spaces SET title = title || ${'!'}`;

const whenArrivingAgain = (harm: Sql<unknown>): Tampering => ({
  on: 'FROM sync_engine_mutations_applied a LEFT JOIN',
  then: () => harm,
});

const WHEN_SAVED_AFTER_ANOTHER_ONE: Parts = {
  ...PRODUCTION_PARTS,
  connection: (client) => {
    const saves = { made: 0 };
    return withTampering({
      on: 'INSERT INTO sync_engine_mutations_applied',
      then: () => {
        saves.made += 1;
        return saves.made > 1 ? RENAMES_EVERY_SPACE : sql`SELECT 1 AS kept`;
      },
    }).connection(client);
  },
};

test('a command that arrives again may finish work that its first arrival left undone', async () => {
  expect(await breachIn(WORK_LEFT_BY_A_STOPPED_WORKER)).toBeNull();
  expect(
    await breachIn(
      WORK_LEFT_BY_A_STOPPED_WORKER,
      withTampering(ONLY_COUNTS_FOR_ONE_SECOND)
    )
  ).toBeNull();
});

test('a command that arrives again may neither do more than that nor only say that it did it', async () => {
  expect(
    await breachIn(
      WORK_LEFT_BY_A_STOPPED_WORKER,
      withTampering(whenArrivingAgain(RENAMES_EVERY_SPACE))
    )
  ).toContain('not expected: spaces space-of-ada is changed');
  expect(
    await breachIn(
      WORK_LEFT_BY_A_STOPPED_WORKER,
      withTampering(ONLY_SAYS_THAT_OLD_WORK_IS_DONE)
    )
  ).toContain('missing: chess_opponent_searches');
});

test('work that follows a save whose answer was lost may wait for the next background round, but not get lost', async () => {
  expect(await breachIn(WORK_AFTER_A_LOST_ANSWER)).toBeNull();
  expect(
    await breachIn(
      WORK_AFTER_A_LOST_ANSWER,
      withTampering(
        whenArrivingAgain(
          sql`DELETE FROM sync_engine_operations WHERE sync_engine_operations.status = ${'accepted'}`
        )
      )
    )
  ).toContain('missing: auth_external_accounts');
});

test('work that follows two saves of one request may wait for the last one, but the saves may not do more together', async () => {
  expect(await breachIn(WORK_AFTER_THE_LAST_OF_TWO_SAVES)).toBeNull();
  expect(
    await breachIn(
      WORK_AFTER_THE_LAST_OF_TWO_SAVES,
      WHEN_SAVED_AFTER_ANOTHER_ONE
    )
  ).toStartWith(
    'saves at the same moment had an effect that no order has: spaces: not expected: spaces'
  );
});

knownDefectSuite(SAVE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
});
