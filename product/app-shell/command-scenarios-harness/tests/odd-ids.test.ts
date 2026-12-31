import { expect, test } from 'bun:test';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import { oneOf, recipeFor } from '@product/product-server-harness/arguments';
import {
  COMMANDS,
  type Command,
} from '@product/product-server-harness/commands';
import { token } from '@product/product-server-harness/recipes';
import { hasRight, LEAVING } from '@product/product-server-harness/rights';
import { COMMAND_STEPS } from '../src/actions';
import type { Proposal } from '../src/rehearsal';
import { effectOf } from '../src/rehearsal';
import { type Commands, openCommands, signInAll } from './command-script';

const DRAWS = 16;
const REHEARSED_UNTIL_ACCEPTED = 3;
const ODD_IDS = [1, 3, 7] as const;
const ID = /"(\w+)":\[?(\{"#(?:known|fresh|oneself)[^"]*":\d+\})/g;

type Place = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
};

function idsIn(text: string): readonly Place[] {
  return [...text.matchAll(ID)].map((found) => {
    const [whole, name = '', id = ''] = found;
    const to = found.index + whole.length;
    return { name, from: to - id.length, to };
  });
}

function withIdAt(text: string, { from, to }: Place, id: JsonValue): JsonValue {
  const changed: unknown = JSON.parse(
    `${text.slice(0, from)}${JSON.stringify(id)}${text.slice(to)}`
  );
  return assertJsonValue(changed);
}

async function acceptedOnesFirst(
  script: Commands,
  command: Command
): Promise<readonly Proposal[]> {
  const { name } = command;
  const devices = await script.read(({ point }) =>
    point.devices.filter((one) => hasRight(one, name))
  );
  const accepted: Proposal[] = [];
  const others: Proposal[] = [];
  for (let draw = 0; draw < DRAWS; draw += 1) {
    const rng = createRng(`odd ids ${name} ${String(draw)}`);
    const device = oneOf(rng, devices);
    const recipe = recipeFor(command, rng);
    const proposal = { name, recipe, device, isModified: false };
    const isAccepted =
      accepted.length < REHEARSED_UNTIL_ACCEPTED &&
      (await script.read((world) => effectOf(world, proposal))) !== null;
    (isAccepted ? accepted : others).push(proposal);
  }
  return [...accepted, ...others];
}

async function triesOddIds(
  script: Commands,
  command: Command
): Promise<ReadonlySet<string>> {
  const tried = new Set<string>();
  for (const { name, recipe, device } of await acceptedOnesFirst(
    script,
    command
  )) {
    const text = JSON.stringify(recipe);
    for (const place of idsIn(text)) {
      if (tried.has(place.name)) continue;
      tried.add(place.name);
      for (const odd of ODD_IDS)
        await script.apply(
          COMMAND_STEPS.modifiedClientSends,
          device.name,
          name,
          withIdAt(text, place, token('odd', odd))
        );
    }
  }
  return tried;
}

test('whatever id a modified app makes up, everybody else still hears of every change', async () => {
  await using script = await openCommands();
  await signInAll(script);
  const tried: string[] = [];
  for (const command of COMMANDS.values()) {
    if (command.name === LEAVING) continue;
    for (const id of await triesOddIds(script, command))
      tried.push(`${command.name}.${id}`);
  }
  for (const id of ['startSpace.spaceId', 'blockUser.userId'])
    expect(tried).toContain(id);
  expect((await script.finish()).failure).toBeNull();
});
