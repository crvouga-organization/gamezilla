import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import { oneOf, recipeFor } from '@product/product-server-harness/arguments';
import {
  COMMANDS,
  commandNamed,
  fieldsIn,
} from '@product/product-server-harness/commands';
import { hasRight } from '@product/product-server-harness/rights';
import { COMMAND_STEPS } from '../src/actions';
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
) {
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
  const { delivery, answer } = await script.read(latest);
  const envelope = present(delivery.envelopes[0], 'the submitted request');
  return { args: fieldsIn(envelope.args), status: answer.status };
}

test('board examples cover toggles and volume', () => {
  const command = commandNamed('updateProfileAppearance');
  const rng = createRng('board preferences');
  const draws = Array.from({ length: 1000 }, () => recipeFor(command, rng));
  for (const key of [
    'chess:premoves',
    'chess:legal-moves',
    'chess:last-move',
    'sound:muted',
  ]) {
    for (const value of ['on', 'off'])
      expect(draws).toContainEqual({ board: { key, value } });
  }
  expect(draws).toContainEqual({
    board: { key: 'sound:volume', value: expect.any(String) },
  });
});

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
      if (first.status >= 500) failing.add(`${name} as the app sends it`);
      if (again.status >= 500) failing.add(name);
    }
  }
  expect([...failing]).toEqual([]);
});

test('a text with a character that the database cannot store is refused, not a server failure', async () => {
  await using script = await openCommands();
  await signInAll(script);
  const failing: string[] = [];
  for (const name of NAMES) {
    const { args, status } = await sent(script, `nul ${name}`, name, 'nul');
    if (status >= 500) failing.push(name);
    if (
      Object.values(args).some(
        (value) => typeof value === 'string' && value.includes('\0')
      ) &&
      commandNamed(name).isValid(args)
    )
      failing.push(`${name} counted as valid with NUL`);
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
  for (const { id } of EVERYBODY_TARGET.invariants) {
    expect(replay.checks[id]).toBeGreaterThan(0);
    expect(original.checks[id]).toBe(replay.checks[id]);
  }
  expect(executionDigest(replay)).toBe(executionDigest(original));
});

test('nested NUL characters, lone surrogates, and keys are rejected as invalid arguments, while escaped text and valid surrogate pairs stay valid', () => {
  const upload = commandNamed('uploadCatalogueSource');
  const validArgs = {
    key: 'lichess',
    filename: 'puzzles.csv',
    file: {
      id: '00000000-0000-4000-8000-000000000000',
      size: 1,
      contentType: 'text/csv',
      sha256: 'a'.repeat(64),
    },
  };
  expect(upload.isValid(validArgs)).toBe(true);
  expect(upload.isValid({ ...validArgs, filename: 'puzzles\\u0000.csv' })).toBe(
    true
  );
  expect(upload.isValid({ ...validArgs, filename: 'puzzles\\ud83d.csv' })).toBe(
    true
  );
  expect(upload.isValid({ ...validArgs, filename: 'puzzles😀.csv' })).toBe(
    true
  );
  expect(upload.isValid({ ...validArgs, filename: 'puzzles\0.csv' })).toBe(
    false
  );
  expect(upload.isValid({ ...validArgs, filename: 'puzzles\ud83d.csv' })).toBe(
    false
  );
  expect(upload.isValid({ ...validArgs, filename: 'puzzles\ude00.csv' })).toBe(
    false
  );
  expect(
    upload.isValid({
      ...validArgs,
      file: { ...validArgs.file, contentType: 'text/\0csv' },
    })
  ).toBe(false);
  expect(
    upload.isValid({
      ...validArgs,
      file: { ...validArgs.file, contentType: 'text/\ud83dcsv' },
    })
  ).toBe(false);
  expect(upload.isValid({ ...validArgs, 'extra\0key': 'ignored' })).toBe(false);
  expect(upload.isValid({ ...validArgs, 'extra\ud83dkey': 'ignored' })).toBe(
    false
  );
});

const LONE_SURROGATE_TEXT: JsonValue = { '#text': 10 };

function withLoneSurrogates(recipe: JsonValue): JsonValue {
  const rewritten: unknown = JSON.parse(
    JSON.stringify(recipe),
    (_key, value: unknown) => {
      if (typeof value === 'string') return `${value}\ud83d`;
      if (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value)
      ) {
        const keys = Object.keys(value);
        if (
          keys.length === 1 &&
          (keys[0] === '#text' || keys[0] === '#long' || keys[0] === '#name')
        )
          return LONE_SURROGATE_TEXT;
      }
      return value;
    }
  );
  return assertJsonValue(rewritten);
}

test('a text with a lone UTF-16 surrogate is refused before acceptance and never crashes or stalls background work', async () => {
  await using script = await openCommands();
  await signInAll(script);
  const failing: string[] = [];
  for (const name of NAMES) {
    const rng = createRng(`surrogate ${name}`);
    const able = await script.read(({ point }) =>
      point.devices.filter((one) => hasRight(one, name))
    );
    const device = oneOf(rng, able);
    const recipe = withLoneSurrogates(recipeFor(commandNamed(name), rng));
    await script.apply(
      COMMAND_STEPS.modifiedClientSends,
      device.name,
      name,
      recipe
    );
    const { answer } = await script.read(latest);
    if (answer.status >= 500) failing.push(name);
  }
  const finished = await script.finish();
  expect(failing).toEqual([]);
  expect(finished.failure).toBeNull();
});
