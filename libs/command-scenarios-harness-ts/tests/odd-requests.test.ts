import { expect, test } from 'bun:test';
import { executionDigest } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import { COMMAND_STEPS } from '../src/actions';
import { oneOf, recipeFor } from '../src/arguments';
import { COMMANDS, commandNamed, fieldsIn } from '../src/commands';
import { hasRight } from '../src/rights';
import { EVERYBODY_TARGET } from '../src/targets';
import {
  type Commands,
  latest,
  openCommands,
  signInAll,
} from './command-script';

const ROUNDS = 6;
const ENDS_THE_ACCOUNT = 'confirmAccountDeletion';
const NAMES = [...COMMANDS.keys()].filter((name) => name !== ENDS_THE_ACCOUNT);

const freshFieldsOf = (recipe: JsonValue): readonly string[] =>
  Object.entries(fieldsIn(JSON.stringify(recipe)))
    .filter(([, value]) => JSON.stringify(value).startsWith('{"#fresh"'))
    .map(([field]) => field);

async function sent(
  script: Commands,
  seed: string,
  name: string,
  change?: 'nul' | readonly string[]
): Promise<number> {
  const rng = createRng(seed);
  const able = await script.read(({ point }) =>
    point.devices.filter((one) => hasRight(one, name))
  );
  const device = oneOf(rng, able);
  const recipe = recipeFor(commandNamed(name), rng);
  if (change === undefined)
    await script.apply(
      COMMAND_STEPS.modifiedClientSends,
      device.name,
      name,
      recipe
    );
  else
    await script.apply(
      COMMAND_STEPS.sendsChangedFields,
      device.name,
      name,
      recipe,
      change
    );
  return (await script.read(latest)).answer.status;
}

test('an id that is already used is refused with a reason, not with a server failure', async () => {
  const failing = new Set<string>();
  for (let round = 0; round < ROUNDS; round += 1) {
    await using script = await openCommands();
    await signInAll(script);
    for (const name of NAMES) {
      const fresh = freshFieldsOf(
        recipeFor(commandNamed(name), createRng(name))
      );
      const first = await sent(script, `first ${name} ${String(round)}`, name);
      const again = await sent(
        script,
        `again ${name} ${String(round)}`,
        name,
        fresh
      );
      if (first >= 500) failing.add(`${name} as the app sends it`);
      if (again >= 500) failing.add(name);
    }
  }
  expect([...failing]).toEqual([]);
});

test('a text with a character that the database cannot store is refused, not a server failure', async () => {
  await using script = await openCommands();
  await signInAll(script);
  const failing: string[] = [];
  for (const name of NAMES) {
    const status = await sent(script, `nul ${name}`, name, 'nul');
    if (status >= 500) failing.push(name);
  }
  expect(failing).toEqual([]);
});

test('changed request fields replay on the same server without joining the random command pool', async () => {
  await using script = await openCommands();
  const name = 'offerMultiplayerDraw';
  await sent(script, 'first', name);
  await sent(script, 'repeated id', name, ['requestId']);
  await sent(script, 'unusable text', name, 'nul');
  const original = await script.finish();
  expect(original.failure).toBeNull();
  expect(original.scenario.steps.map((step) => step.action)).toEqual([
    'modifiedClientSends',
    'sendsChangedFields',
    'sendsChangedFields',
  ]);
  expect(EVERYBODY_TARGET.actions.map((action) => action.name)).not.toContain(
    'sendsChangedFields'
  );
  const replay = await replayScenario(
    EVERYBODY_TARGET,
    original.scenario,
    null
  );
  expect(replay.failure).toBeNull();
  for (const { id, trust } of EVERYBODY_TARGET.invariants) {
    expect(replay.checks[id]).toBeGreaterThan(0);
    expect(original.checks[id]).toBe(
      trust === 'provisional' ? 0 : replay.checks[id]
    );
  }
  expect(executionDigest(replay)).toBe(executionDigest(original));
});
