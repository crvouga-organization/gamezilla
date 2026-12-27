import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { createRng } from '@platform/test-runtime-shared/rng';
import { COMMAND_STEPS } from '../src/actions';
import { oneOf, recipeFor } from '../src/arguments';
import { COMMANDS } from '../src/commands';
import { MEMBERS } from '../src/people';
import { hasRight, LEAVING } from '../src/rights';
import { EVERYBODY_TARGET, RIGHTS_TARGET } from '../src/targets';
import { ask, type Commands, openCommands, signInAll } from './command-script';

const DURING_SAVE = 8;

const strikes: readonly [string, (script: Commands) => Promise<void>][] = [
  ['duplicate request', (s) => s.apply(COMMAND_STEPS.nextRequestArrivesTwice)],
  ['lost commit answer', (s) => s.apply(COMMAND_STEPS.nextAnswerIsLost)],
  ['refused commit', (s) => s.apply(COMMAND_STEPS.nextCommitIsRefused)],
  [
    'deadlock',
    (s) => s.apply(COMMAND_STEPS.nextStatementMeetsDeadlock, DURING_SAVE),
  ],
  [
    'stopped worker',
    (s) => s.apply(COMMAND_STEPS.nextWorkerStops, DURING_SAVE),
  ],
];

test.each(strikes)('every command survives a %s', async (label, inject) => {
  const missed: string[] = [];
  for (const command of COMMANDS.values()) {
    const { name } = command;
    const rng = createRng(`fault matrix ${name} ${label}`);
    await using script = await openCommands();
    await signInAll(script);
    const device = oneOf(
      rng,
      await script.read(({ point }) =>
        point.devices.filter((d) => hasRight(d, name))
      )
    );
    await inject(script);
    const reaction = await ask(script, device.name, {
      name,
      recipe: recipeFor(command, rng),
    });
    const { struck, gone } = await script.read(({ moments, gone }) => ({
      struck: moments.at(-1)?.struck,
      gone: gone.has(device.person),
    }));
    const deleted = name === LEAVING && gone && reaction.answer.status === 401;
    if (!struck || (reaction.verdicts.size === 0 && !deleted))
      missed.push(name);
  }
  expect(missed).toEqual([]);
});

test('the final SQL statement, later commits and a delayed redelivery remain reachable', async () => {
  const target = EVERYBODY_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 2147483632,
      input: { leaver: null },
      network: null,
      decisions: null,
      steps: [
        { action: 'signsInAgain', args: ['ada'] },
        {
          action: 'confirmAccountDeletion',
          args: ['ada-tablet', { confirmed: true }],
        },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  const sites = base.timeline.at(-1)?.sites;
  expect(sites?.['nextWorkerStops']?.length).toBeGreaterThan(48);
  expect(sites?.['nextAnswerIsLost']?.length).toBeGreaterThan(1);
  for (const action of [
    'nextWorkerStops',
    'nextAnswerIsLost',
    'nextCommitIsRefused',
  ]) {
    const args = sites?.[action]?.at(-1)?.args;
    if (!args) throw new Error(action);
    const steps = [...base.scenario.steps];
    steps.splice(1, 0, { action, args });
    const result = await replayScenario(
      target,
      { ...base.scenario, steps },
      null
    );
    expect(result.failure).toBeNull();
    expect(result.features).toContain('fired:' + action);
    expect(result.timeline.at(-1)?.sites?.[action]).toContainEqual(
      expect.objectContaining({ args, fired: true })
    );
  }
  const report = await exploreFaults({
    target,
    base,
    only: 'arrivesAgain',
    maxReplays: 10,
    expired: () => false,
    limits: null,
  });
  expect(report).toMatchObject({
    fired: 1,
    skipped: 0,
    unconfirmed: 0,
    failures: [],
  });
}, 30_000);

test('future sign-ins reach each private command with both clock offsets for every member', async () => {
  const target = RIGHTS_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 314,
      network: null,
      decisions: null,
      input: null,
      steps: [
        {
          action: 'asksAfterSigningIn',
          args: ['ada', 'requestPersonalDataExport', 0],
        },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  const action = 'asksWithASignInFromTheFuture';
  const count = MEMBERS.length * 2 * 2 * 2;
  const result = await exploreFaults({
    target,
    base,
    only: action,
    maxReplays: count,
    expired: () => false,
    limits: null,
  });
  expect(result.failures.map((o) => o.failure)).toEqual([]);
  expect(result).toMatchObject({
    complete: true,
    candidates: count,
    fired: count,
  });
}, 60000);
