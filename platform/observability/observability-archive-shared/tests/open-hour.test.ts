import { describe, expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { createArchiveMetricSource } from '@platform/observability-archive-shared/metric-archive';
import {
  counterDoc,
  createArchiveWriter,
  ENV,
  MIN,
  T0,
} from './metric-documents';

async function openHour() {
  const objects = new ObjectStoreImplInMemory();
  const asked = { listings: 0, documents: 0 };
  const store: ObjectStore = {
    get: (key) => {
      asked.documents += 1;
      return objects.get(key);
    },
    put: (key, bytes, contentType) => objects.put(key, bytes, contentType),
    head: (key) => objects.head(key),
    delete: (key) => objects.delete(key),
    deleteMany: (keys) => objects.deleteMany(keys),
    getUri: (key) => objects.getUri(key),
    listKeys: (prefix) => {
      asked.listings += 1;
      return objects.listKeys(prefix);
    },
    withPrefix: (prefix) => objects.withPrefix(prefix),
  };
  const write = createArchiveWriter(objects);
  let now = T0 + 30 * MIN;
  const source = createArchiveMetricSource({
    store,
    environment: ENV,
    now: () => now,
    compact: false,
  });
  for (let minute = 1; minute <= 10; minute++) {
    const at = T0 + minute * MIN;
    await write(at, counterDoc('app.target', at, minute));
  }
  return {
    asked,
    write,
    passTime: (ms: number) => {
      now += ms;
    },
    ask: async (name: string, toMs: number) =>
      (await source.points({ fromMs: T0, toMs }, [name])).length,
  };
}
describe('reading the hours that are still being written', () => {
  test('many questions about one moment read each document once', async () => {
    const hour = await openHour();
    const until = T0 + 30 * MIN;
    for (let question = 0; question < 50; question++)
      await hour.ask(`app.other.${String(question)}`, until);
    expect(await hour.ask('app.target', until)).toBe(10);
    expect(hour.asked).toEqual({ listings: 2, documents: 10 });
  });

  test('a question about a later moment finds what arrived since and reads only that', async () => {
    const hour = await openHour();
    await hour.ask('app.target', T0 + 30 * MIN);
    hour.passTime(5 * MIN);
    const at = T0 + 34 * MIN;
    await hour.write(at, counterDoc('app.target', at, 11));
    expect(await hour.ask('app.target', T0 + 30 * MIN)).toBe(10);
    expect(await hour.ask('app.target', T0 + 35 * MIN)).toBe(11);
    expect(hour.asked.documents).toBe(11);
  });
});
