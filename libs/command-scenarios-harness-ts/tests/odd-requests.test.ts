import { expect, test } from 'bun:test';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { oneOf, recipeFor } from '../src/arguments';
import { COMMANDS, commandNamed, fieldsIn } from '../src/commands';
import { sendQuietly } from '../src/moments';
import { MEMBERS } from '../src/people';
import { signInAt } from '../src/personal-data';
import { hasRight } from '../src/rights';
import { PRODUCTION_PARTS } from '../src/stage';
import { START_MS, startingPoint } from '../src/starting-point';
import type { World } from '../src/world';
import { envelopeFor, openWorld, signInOf } from '../src/world';

const ROUNDS = 6;
const ENDS_THE_ACCOUNT = 'confirmAccountDeletion';
const NAMES = [...COMMANDS.keys()].filter((name) => name !== ENDS_THE_ACCOUNT);

type Fields = Readonly<Record<string, unknown>>;
type Sent = { readonly args: Fields; readonly status: number };

async function inWorld<T>(work: (world: World) => Promise<T>): Promise<T> {
  const point = await startingPoint();
  const session = await virtualTimeRuntime({ startTime: START_MS }).open('odd');
  try {
    const setting = { point, parts: PRODUCTION_PARTS };
    const world = await openWorld(session, setting, null);
    for (const person of MEMBERS) await signInAt(world, person, START_MS);
    return await work(world);
  } finally {
    await session.dispose();
  }
}

const freshFieldsOf = (recipe: JsonValue): readonly string[] =>
  Object.entries(fieldsIn(JSON.stringify(recipe)))
    .filter(([, value]) => JSON.stringify(value).startsWith('{"#fresh"'))
    .map(([field]) => field);

async function sent(
  world: World,
  seed: string,
  { name, changed }: { name: string; changed: (args: Fields) => Fields }
): Promise<Sent> {
  const rng = createRng(seed);
  const able = world.point.devices.filter((one) => hasRight(one, name));
  const device = oneOf(rng, able);
  const recipe = recipeFor(commandNamed(name), rng);
  const envelope = envelopeFor(world, device, { name, recipe });
  const args = changed(fieldsIn(envelope.args));
  const { answer } = await sendQuietly(world, {
    device,
    signIn: signInOf(world, device),
    envelopes: [{ ...envelope, args: JSON.stringify(args) }],
    isModified: true,
  });
  return { args, status: answer.status };
}

test('an id that is already used is refused with a reason, not with a server failure', async () => {
  const failing = new Set<string>();
  for (let round = 0; round < ROUNDS; round += 1)
    await inWorld(async (world) => {
      for (const name of NAMES) {
        const fresh = freshFieldsOf(
          recipeFor(commandNamed(name), createRng(name))
        );
        const first = await sent(world, `first ${name} ${String(round)}`, {
          name,
          changed: (args) => args,
        });
        const again = await sent(world, `again ${name} ${String(round)}`, {
          name,
          changed: (args) => ({
            ...args,
            ...Object.fromEntries(
              fresh.map((field) => [field, first.args[field]])
            ),
          }),
        });
        if (first.status >= 500) failing.add(`${name} as the app sends it`);
        if (again.status >= 500) failing.add(name);
      }
    });
  expect([...failing]).toEqual([]);
});

test('a text with a character that the database cannot store is refused, not a server failure', () =>
  inWorld(async (world) => {
    const failing: string[] = [];
    for (const name of NAMES) {
      const { status } = await sent(world, `nul ${name}`, {
        name,
        changed: (args) =>
          Object.fromEntries(
            Object.entries(args).map(([field, value]) => [
              field,
              typeof value === 'string' ? `${value}\0` : value,
            ])
          ),
      });
      if (status >= 500) failing.push(name);
    }
    expect(failing).toEqual([]);
  }));
