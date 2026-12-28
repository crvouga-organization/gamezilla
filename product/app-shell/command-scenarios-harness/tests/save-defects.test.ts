import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { COMMAND_STEPS } from '../src/actions';
import { COMMAND_INVARIANTS } from '../src/invariants';
import type { Parts } from '../src/stage';
import { START_MS } from '../src/starting-point';
import { everybodyTarget } from '../src/targets';
import { COURSE_DEFECTS, SAVE_DEFECTS } from './command-defects';
import { ask, type Commands } from './command-script';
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

const LEASE_MS = 5 * 60_000;
const AFTER_THE_CLAIM = 40;

const unlikeInTheEnd = (script: Commands) =>
  script.read(({ moments }) => moments.at(-1)?.unlike);

const openWith = (parts: Parts, breaks: string) =>
  everybodyTarget({ parts, invariants: [breaks] }).open(
    exampleSetup(breaks, { leaver: null })
  );

async function finishesOldWork(...tamperings: readonly Tampering[]) {
  await using script = await openWith(
    withTampering(...tamperings),
    'commands.sent-again-changes-nothing'
  );
  await script.apply(COMMAND_STEPS.nextWorkerStops, AFTER_THE_CLAIM);
  await ask(script, 'moderator', {
    name: 'findNewChessOpponent',
    recipe: {
      gameId: { '#known multiplayer_game_id': 0 },
      requestId: { '#fresh': 0 },
      spaceId: { '#known space_id': 0 },
    },
  });
  await script.advanceTime(LEASE_MS - 1);
  await script.apply(COMMAND_STEPS.arrivesAgain, 0);
  return unlikeInTheEnd(script);
}

async function waitsForTheNextRound(...tamperings: readonly Tampering[]) {
  await using script = await openWith(
    withTampering(...tamperings),
    'commands.trouble-changes-no-outcome'
  );
  await script.apply(COMMAND_STEPS.signsInAgain, 'cleo');
  await ask(script, 'cleo', { name: 'requestPersonalDataExport', recipe: {} });
  await script.apply(COMMAND_STEPS.nextAnswerIsLost);
  await ask(script, 'cleo', {
    name: 'startCheckout',
    recipe: {
      priceKey: { '#known price_key': 0 },
      promotionCode: { '#text': 0 },
      returnUrl: 'https://app.example.test/',
    },
  });
  return unlikeInTheEnd(script);
}

const timeOf = (ms: number) => new Date(START_MS + ms).toISOString();

const ONLY_COUNTS_FOR_ONE_SECOND: Tampering = {
  on: 'UPDATE outbox_deliveries SET processed_at',
  then: () => sql`
    UPDATE spaces SET title = ${'in time'}
    WHERE CURRENT_TIMESTAMP BETWEEN ${timeOf(LEASE_MS)} AND ${timeOf(LEASE_MS + 1_000)}`,
};

const whenArrivingAgain = (harm: Sql<unknown>): Tampering => ({
  on: 'FROM sync_engine_mutations_applied a LEFT JOIN',
  then: () => harm,
});

test('a command that arrives again may finish work that its first arrival left undone', async () => {
  expect(await finishesOldWork()).toEqual([]);
  expect(await finishesOldWork(ONLY_COUNTS_FOR_ONE_SECOND)).toEqual([]);
});

test('a command that arrives again may neither do more than that nor only say that it did it', async () => {
  await expect(
    finishesOldWork(
      whenArrivingAgain(sql`UPDATE spaces SET title = title || ${'!'}`)
    )
  ).rejects.toThrow('not expected: spaces space-of-ada is changed');
  await expect(
    finishesOldWork(
      whenArrivingAgain(sql`
        UPDATE outbox_deliveries SET processed_at = CURRENT_TIMESTAMP
        WHERE claimed_until <= CURRENT_TIMESTAMP`)
    )
  ).rejects.toThrow('missing: chess_opponent_searches');
});

test('work that follows a save whose answer was lost may wait for the next background round, but not get lost', async () => {
  expect(await waitsForTheNextRound()).toEqual([]);
  await expect(
    waitsForTheNextRound(
      whenArrivingAgain(
        sql`DELETE FROM sync_engine_operations WHERE status = ${'accepted'}`
      )
    )
  ).rejects.toThrow('missing: auth_external_accounts');
});

knownDefectSuite(SAVE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
});
