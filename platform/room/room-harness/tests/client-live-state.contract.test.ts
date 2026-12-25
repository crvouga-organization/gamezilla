import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { isPlainRecord } from '@platform/message-shared/message';
import { assertProperty } from '@platform/property-shared/assert-property';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import { WebClientStorage } from '@platform/room-adapter-web-shared/client-storage';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { AddOne, TallyChanged } from '@platform/room-harness/game-room';
import type { ClientRoomStorage } from '@platform/room-shared/core-storage';
import { ROOM_LIVE_STATE_MAX_BYTES } from '@platform/room-shared/live-state';
import fc from 'fast-check';

type StoreKind = 'memory' | 'web' | 'kv';

function stores(kind: StoreKind) {
  const bytes = new Map<string, string>();
  const web = {
    getItem: (key: string) => bytes.get(key) ?? null,
    setItem: (key: string, value: string) => {
      bytes.set(key, value);
    },
    removeItem: (key: string) => {
      bytes.delete(key);
    },
  };
  const kv = new KvImplInMemory();
  const keys = keyValueRoomClientKeywords('client-recovery');
  const memory = new InMemoryClientStorage();
  const reopen = (): ClientRoomStorage =>
    kind === 'memory'
      ? memory
      : kind === 'web'
        ? new WebClientStorage('client-recovery', web)
        : new KeyValueClientRoomStorage(kv, keys.committed, keys.queue);
  return { storage: reopen(), reopen, bytes, kv };
}

function replacesFramesWithoutTouchingHistory(kind: StoreKind): void {
  test('live frames replace one bounded value without changing committed history or queued choices', async () => {
    await assertProperty(
      `client live state replacement ${kind}`,
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 1000 }), {
          minLength: 1,
          maxLength: 60,
        }),
        async (frames) => {
          const { storage, reopen, bytes } = stores(kind);
          const entries = [{ seq: 1, event: TallyChanged({ by: 1 }) }];
          const queue = [{ id: 'choice', ts: 0, payload: AddOne({}) }];
          await storage.appendCommitted(entries);
          await storage.saveQueued(queue);
          for (const by of frames)
            expect(
              await storage.replaceLiveState(1, TallyChanged({ by }))
            ).toBe(true);
          const loaded = reopen();
          expect((await loaded.loadLiveState())?.payload).toEqual(
            TallyChanged({ by: present(frames.at(-1), 'frames.at(-1)') })
          );
          expect(await loaded.loadCommitted()).toEqual({
            lastSeq: 1,
            entries,
          });
          expect(await loaded.loadQueued()).toEqual(queue);
          if (kind === 'web') expect(bytes.size).toBe(4);
        }
      )
    );
  });
}

function refusesOlderDurableTip(kind: StoreKind): void {
  test('a writer with an older durable tip cannot overwrite the current frame', async () => {
    const { storage, reopen } = stores(kind);
    await storage.replaceLiveState(0, TallyChanged({ by: 3 }));
    const next = reopen();
    await next.appendCommitted([{ seq: 1, event: TallyChanged({ by: 1 }) }]);
    await next.replaceLiveState(1, TallyChanged({ by: 6 }));
    expect(await storage.replaceLiveState(0, TallyChanged({ by: 0 }))).toBe(
      false
    );
    expect((await reopen().loadLiveState())?.payload).toEqual(
      TallyChanged({ by: 6 })
    );
  });
}

function keepsSavedFrameIsolated(kind: StoreKind): void {
  test('oversized UTF-8 replacements and external aliases cannot damage the saved frame', async () => {
    const { storage } = stores(kind);
    const payload = { type: TallyChanged.type, payload: { by: 6 } };
    await storage.replaceLiveState(0, payload);
    payload.payload.by = 0;
    const read = await storage.loadLiveState();
    const readPayload = present(read, 'read').payload.payload;
    if (!isPlainRecord(readPayload)) {
      throw new Error('saved live state payload is not a record');
    }
    readPayload['by'] = 1;
    await expect(
      storage.replaceLiveState(0, {
        type: TallyChanged.type,
        payload: '🌕'.repeat(ROOM_LIVE_STATE_MAX_BYTES / 4),
      })
    ).rejects.toThrow('byte limit');
    expect((await storage.loadLiveState())?.payload).toEqual(
      TallyChanged({ by: 6 })
    );
  });
}

function resetsDiscardedCache(kind: StoreKind): void {
  test('resetting a discarded cache removes live bytes while retaining unsent choices', async () => {
    const { storage, reopen } = stores(kind);
    const queue = [{ id: 'choice', ts: 0, payload: AddOne({}) }];
    await storage.saveQueued(queue);
    await storage.replaceLiveState(0, TallyChanged({ by: 6 }));
    await storage.resetCommitted();
    expect(await reopen().loadLiveState()).toBeNull();
    expect(await reopen().loadQueued()).toEqual(queue);
  });
}

for (const kind of ['memory', 'web', 'kv'] as const)
  describe(kind, () => {
    replacesFramesWithoutTouchingHistory(kind);
    refusesOlderDurableTip(kind);
    keepsSavedFrameIsolated(kind);
    resetsDiscardedCache(kind);
  });

test('an interrupted KV transaction retains the previous live frame', async () => {
  const { storage, kv, reopen } = stores('kv');
  await storage.replaceLiveState(0, TallyChanged({ by: 6 }));
  kv.armFault(new Error('storage unavailable'));
  await expect(
    storage.replaceLiveState(0, TallyChanged({ by: 9 }))
  ).rejects.toThrow('storage unavailable');
  expect((await reopen().loadLiveState())?.payload).toEqual(
    TallyChanged({ by: 6 })
  );
});
