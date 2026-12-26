import { expect, test } from 'bun:test';
import {
  installActorHost,
  openActor,
  prepareActor,
} from '@platform/actor-shared/actor';
import { browserActorHost } from '@platform/browser-client/actor-transport';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

const url = new URL('./actor-fixture.ts', import.meta.url).href;
const number = (value: unknown): value is number => typeof value === 'number';
function definition(name: string) {
  return {
    name,
    input: number,
    output: number,
    event: number,
    create: () => () => -1,
  };
}

test('installed host routes early asks and events to a dedicated worker and keeps unregistered actors local', async () => {
  const uninstall = installActorHost(
    browserActorHost(url, new Set(['counter']), createHarnessClock().timers)
  );
  const counter = openActor(definition('counter'));
  const local = openActor(definition('local'));
  try {
    expect(counter.remote).toBe(true);
    const events: number[] = [];
    counter.subscribe((value) => events.push(value));
    expect(await Promise.all([counter.ask(3), counter.ask(4)])).toEqual([3, 7]);
    expect(events).toEqual([0, 3]);
    expect(local.remote).toBe(false);
    expect(await local.ask(0)).toBe(-1);
  } finally {
    counter.stop();
    local.stop();
    uninstall();
  }
});

for (const [name, reason] of [
  ['missing', 'closed'],
  ['silent', 'timed out'],
  ['mismatch', 'Unexpected actor reply'],
] as const) {
  test(`worker startup rejects pending calls for ${name}`, async () => {
    const { clock, timers } = createHarnessClock();
    const actor = openActor(definition(name), {
      host: browserActorHost(url, new Set([name]), timers, {
        timeoutMs: name === 'silent' ? 100 : 3000,
      }),
    });
    try {
      const request = actor.ask(1);
      if (name === 'silent') clock.advance(100);
      await expect(request).rejects.toThrow(reason);
      expect(actor.pending()).toBe(0);
      await expect(actor.ask(2)).rejects.toThrow('stopped');
    } finally {
      actor.stop();
    }
  });
}

test('a reused computation worker gets a fresh mailbox and isolated state', async () => {
  const names = new Set(['counter']);
  const host = browserActorHost(url, names, createHarnessClock().timers, {
    timeoutMs: 3000,
    pooled: names,
  });
  const remove = installActorHost(host, host.warm);
  try {
    prepareActor('counter');
    for (const value of [2, 7, 9]) {
      const ref = openActor(definition('counter'));
      expect(ref.remote).toBe(true);
      expect(await ref.ask(value)).toBe(value);
      ref.stop();
    }
    const active = openActor(definition('counter'), { host });
    const pending = active.ask(1);
    host.dispose();
    await expect(pending).rejects.toThrow('disposed');
  } finally {
    remove();
    host.dispose();
  }
});
