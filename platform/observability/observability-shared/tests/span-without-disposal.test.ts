import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const FIXTURE = resolve(import.meta.dir, 'span-without-disposal.fixture.ts');

const OLDER_SYMBOL = `
const Symbol = Object.assign((text) => globalThis.Symbol(text), {
  for: globalThis.Symbol.for,
  iterator: globalThis.Symbol.iterator,
  asyncIterator: globalThis.Symbol.asyncIterator,
  toPrimitive: globalThis.Symbol.toPrimitive,
  toStringTag: globalThis.Symbol.toStringTag,
});
`;

test('measured work runs in a worker of a browser without Symbol.dispose', async () => {
  const built = await Bun.build({ entrypoints: [FIXTURE], target: 'browser' });
  const code = await built.outputs[0]?.text();
  const ran = Bun.spawnSync([process.execPath, 'run', '-'], {
    stdin: new TextEncoder().encode(`${OLDER_SYMBOL}${code}`),
  });
  expect(ran.stderr.toString()).toBe('');
  expect(JSON.parse(ran.stdout.toString())).toEqual([
    'merged',
    'Error: the work failed',
  ]);
});
