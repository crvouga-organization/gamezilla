import { expect, test } from 'bun:test';
import { createRng } from '@platform/test-runtime-shared/rng';
import { oneOf, recipeFor } from '@product/product-server-harness/arguments';
import {
  COMMANDS,
  type Command,
} from '@product/product-server-harness/commands';
import { hasRight, LEAVING } from '@product/product-server-harness/rights';
import {
  ask,
  type Commands,
  openCommands,
  prepareFor,
  signInAll,
} from './command-script';

export const DURING_SAVE = 3;

type Strike = (script: Commands) => Promise<void>;

async function survives(
  command: Command,
  label: string,
  strike: Strike
): Promise<boolean> {
  const { name } = command;
  const rng = createRng(`fault matrix ${name} ${label}`);
  await using script = await openCommands();
  await signInAll(script);
  const device = oneOf(
    rng,
    await script.read(({ point }) =>
      point.devices.filter((one) => hasRight(one, name))
    )
  );
  await prepareFor(script, name, device.name);
  await strike(script);
  const { answer, verdicts } = await ask(script, device.name, {
    name,
    recipe: recipeFor(command, rng),
  });
  const { struck, gone } = await script.read(({ moments, gone }) => ({
    struck: moments.at(-1)?.struck === true,
    gone: gone.has(device.person),
  }));
  const deleted = name === LEAVING && gone && answer.status === 401;
  return struck && (verdicts.size > 0 || deleted);
}

export function testCommandFault(label: string, strike: Strike): void {
  test(`every command survives a ${label}`, async () => {
    const missed: string[] = [];
    for (const command of COMMANDS.values())
      if (!(await survives(command, label, strike))) missed.push(command.name);
    expect(missed).toEqual([]);
  });
}
