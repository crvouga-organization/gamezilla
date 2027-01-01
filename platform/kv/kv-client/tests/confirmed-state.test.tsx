import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createConfirmedKvState } from '@platform/kv-client/confirmed-state';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { render, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';

const key = asKeyword('prefs/favorite');
const codec = jsonKvCodec(
  asKeyword('prefs/value'),
  (value): value is string => typeof value === 'string'
);

function mount(kv?: Kv) {
  let result: ReturnType<typeof createConfirmedKvState<string>> | undefined;
  function Settings() {
    result = createConfirmedKvState({ key, codec, default: '' });
    return null;
  }
  const view = render(() =>
    kv ? (
      <KvProvider value={kv}>
        <Settings />
      </KvProvider>
    ) : (
      <Settings />
    )
  );
  if (!result) throw new Error('Settings did not mount');
  return { ...result, unmount: view.unmount };
}

function delayedStorage() {
  const device = new KvImplInMemory();
  const release = Promise.withResolvers<void>();
  const writing = Promise.withResolvers<void>();
  const kv: Kv = {
    get: (key) => device.get(key),
    async put(key, record) {
      writing.resolve();
      await release.promise;
      await device.put(key, record);
    },
    zap: (key) => device.zap(key),
    tx: (edit) => edit(kv),
  };
  return { kv, release, writing, device };
}

test('keeps the previous value through a rejected write and a retry', async () => {
  const { kv, release, writing, device } = delayedStorage();
  await device.put(key, codec.encode('before'));
  const state = mount(kv);
  await waitFor(() => expect(state.value()).toBe('before'));
  const result = state.update('after');
  await writing.promise;
  expect(state.pending()).toBe(true);
  expect(state.value()).toBe('before');
  device.armFault(new Error('device full'));
  release.resolve();
  expect(await result).toBe(false);
  flush();
  expect(state.pending()).toBe(false);
  expect(state.value()).toBe('before');
  expect(await device.get(key)).toEqual(codec.encode('before'));
  expect(await state.update('retry')).toBe(true);
  flush();
  expect(state.value()).toBe('retry');
  const reopened = mount(device);
  await waitFor(() => expect(reopened.value()).toBe('retry'));
});

test('orders read-modify-write, clear and remount for the same device key', async () => {
  const { kv, release, writing, device } = delayedStorage();
  const first = mount(kv);
  const save = first.update('older');
  await writing.promise;
  const second = mount(kv);
  const append = second.update((previous) => previous + '-newer');
  const clear = first.update('');
  first.unmount();
  const reopened = mount(kv);
  const seen: string[] = [];
  const final = reopened.update((previous) => {
    seen.push(previous);
    return 'last';
  });
  release.resolve();
  expect(await Promise.all([save, append, clear, final])).toEqual([
    true,
    true,
    true,
    true,
  ]);
  flush();
  expect(second.value()).toBe('older-newer');
  expect(seen).toEqual(['']);
  expect(await device.get(key)).toEqual(codec.encode('last'));
  expect(await first.update('stale')).toBe(false);
});

test('failed reads stay visible until recovery and do not prevent an explicit clear', async () => {
  const kv = new KvImplInMemory();
  await kv.put(key, codec.encode('previous'));
  kv.armFault(new Error('unreadable'));
  const state = mount(kv);
  await waitFor(() => expect(state.loadFailed()).toBe(true));
  expect(await state.update('')).toBe(true);
  flush();
  expect(state.loadFailed()).toBe(false);
  expect(await kv.get(key)).toEqual(codec.encode(''));
});

test('without storage a write never returns a false confirmation', async () => {
  const state = mount();
  expect(state.available).toBe(false);
  expect(await state.update('unsaved')).toBe(false);
  expect(state.value()).toBe('');
});
