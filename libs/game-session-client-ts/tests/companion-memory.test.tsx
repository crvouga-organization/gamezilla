import { expect, test } from 'bun:test';
import { useCompanionMemory } from '@libs/game-session-client-ts/use-companion-memory';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  type CompanionMemory,
  isCompanionMemory,
  NEW_MEMORY,
} from '@pkgs/game-companion-shared-ts/companion-conversation';
import { asKeyword, type Keyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import type { Kv, KvRecord } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { waitFor } from '@solidjs/testing-library';

const EARLIER = asKeyword('coach/memory');
const CURRENT = asKeyword('companion/memory');
const told: CompanionMemory = { ...NEW_MEMORY, told: { opening: 2 } };
const newer: CompanionMemory = { ...NEW_MEMORY, game: 'chess' };
const earlierRecord = (memory: CompanionMemory) =>
  jsonKvCodec(asKeyword('coach/value'), isCompanionMemory).encode(memory);
const currentRecord = (memory: CompanionMemory) =>
  jsonKvCodec(asKeyword('companion/value'), isCompanionMemory).encode(memory);

function device(entries: readonly (readonly [Keyword, KvRecord])[]) {
  const saved = new Map<Keyword, KvRecord>(entries);
  const kv: Kv = {
    get: (key) => Promise.resolve(saved.get(key) ?? null),
    put: (key, value) => {
      saved.set(key, value);
      return Promise.resolve();
    },
    zap: (key) => {
      saved.delete(key);
      return Promise.resolve();
    },
    tx: (fn) => fn(kv),
  };
  return { kv, saved };
}

async function open(kv: Kv) {
  let store: ReturnType<typeof useCompanionMemory> | undefined;
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        {(() => {
          store = useCompanionMemory();
          return null;
        })()}
      </KvProvider>
    </ClockProvider>
  ));
  await waitFor(() => expect(store?.ready()).toBe(true));
  if (store === undefined) throw new Error('memory never mounted');
  return store;
}

test('memory a device saved before the companion was named is kept', async () => {
  const { kv, saved } = device([[EARLIER, earlierRecord(told)]]);
  const store = await open(kv);
  expect(store.read()).toEqual(told);
  expect(saved.get(CURRENT)).toEqual(currentRecord(told));
  expect(saved.has(EARLIER)).toBe(false);
});

test('newer memory wins over the earlier copy, which is cleared', async () => {
  const { kv, saved } = device([
    [EARLIER, earlierRecord(told)],
    [CURRENT, currentRecord(newer)],
  ]);
  const store = await open(kv);
  expect(store.read()).toEqual(newer);
  expect(saved.has(EARLIER)).toBe(false);
});

test('a device with no earlier memory starts fresh', async () => {
  const { kv, saved } = device([]);
  const store = await open(kv);
  expect(store.read()).toEqual(NEW_MEMORY);
  expect(saved.size).toBe(0);
});
