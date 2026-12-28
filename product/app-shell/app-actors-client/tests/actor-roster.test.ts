import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { actorName } from '@platform/browser-client/actor-transport';
import { Glob } from 'bun';

test('ACTOR_NAMES in actor-host matches every *.actor.ts entry in platform and product', async () => {
  const root = join(import.meta.dir, '../../../..');
  const source = await Bun.file(
    join(import.meta.dir, '../src/actor-host.ts')
  ).text();
  const discovered = new Set<string>();
  for (const dir of ['platform', 'product']) {
    for await (const path of new Glob('**/src/*.actor.ts').scan(
      join(root, dir)
    )) {
      discovered.add(actorName(path));
    }
  }
  const declared = new Set<string>();
  for (const match of source.matchAll(
    /'([a-z0-9-]+(?: [a-z0-9-]+)*)'\.split/g
  )) {
    for (const name of (match[1] ?? '').split(' ')) {
      if (name) declared.add(name);
    }
  }
  expect([...declared].sort()).toEqual([...discovered].sort());
});
