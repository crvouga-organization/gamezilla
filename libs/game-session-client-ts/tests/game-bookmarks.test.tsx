import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { createSignal, flush, Show } from 'solid-js';
import { useGameBookmarks } from '../src/game-bookmarks';

const key = asKeyword('game.archive/bookmarks-v1');
const attr = asKeyword('game.archive/entries');
const saved = { owner: 'alice', id: 'chess/1' };

function mount(storage?: Kv) {
  const { clock, timers } = createHarnessClock();
  const [owner, setOwner] = createSignal('alice');
  let marks: ReturnType<typeof useGameBookmarks> | undefined;
  function Probe() {
    marks = useGameBookmarks(owner);
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Show when={storage} fallback={<Probe />}>
        {(kv) => (
          <KvProvider value={kv()}>
            <Probe />
          </KvProvider>
        )}
      </Show>
    </ClockProvider>
  ));
  if (!marks) throw new Error('Missing bookmarks');
  return { ...marks, close: view.unmount, setOwner };
}

async function settle(storage: Kv) {
  const record = await storage.get(key);
  flush();
  return record?.[attr];
}

test('toggles before hydration merge with existing bookmarks and survive immediate exit', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, {
    [attr]: [saved, { owner: 'alice', id: 'chess/2' }],
  });
  const first = mount(storage);
  expect(first.ready()).toBe(false);
  first.toggle('chess/1');
  first.toggle('chess/3');
  first.toggle('chess/3');
  first.toggle('chess/4');
  first.close();
  const next = mount(storage);
  await settle(storage);
  expect(next.ready()).toBe(true);
  expect(next.has('chess/1')).toBe(false);
  expect(next.has('chess/2')).toBe(true);
  expect(next.has('chess/3')).toBe(false);
  expect(next.has('chess/4')).toBe(true);
  next.close();
});

test('switching owners during writes keeps identical game IDs private across reloads', async () => {
  const storage = new KvImplInMemory();
  const first = mount(storage);
  await settle(storage);
  first.toggle('chess/1');
  flush();
  expect(first.has('chess/1')).toBe(true);
  first.setOwner('bob');
  flush();
  expect(first.has('chess/1')).toBe(false);
  first.toggle('chess/1');
  first.toggle('chess/2');
  first.setOwner('alice');
  flush();
  first.toggle('chess/1');
  first.close();
  const next = mount(storage);
  await settle(storage);
  expect(next.has('chess/1')).toBe(false);
  expect(next.has('chess/2')).toBe(false);
  expect(next.ids()).toEqual([]);
  next.setOwner('bob');
  flush();
  expect(next.has('chess/1')).toBe(true);
  expect(next.ids()).toEqual(['chess/1', 'chess/2']);
  expect(next.has('chess/2')).toBe(true);
  next.close();
});

test('overlapping archive views merge committed changes and ignore invalid IDs', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, { [attr]: [null, saved, { owner: 'alice', id: 42 }] });
  const first = mount(storage);
  const second = mount(storage);
  await settle(storage);
  expect(first.has(saved.id)).toBe(true);
  first.toggle('chess/2');
  second.toggle('chess/3');
  first.toggle('chess/1');
  first.toggle(' ');
  first.setOwner('');
  flush();
  first.toggle('chess/4');
  expect(await settle(storage)).toEqual([
    { owner: 'alice', id: 'chess/2' },
    { owner: 'alice', id: 'chess/3' },
  ]);
  first.close();
  second.close();
});

test('failed saves roll back, report to the right owner and recover on retry', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, { [attr]: [saved] });
  const view = mount(storage);
  await settle(storage);
  storage.armFault(new Error('Full disk'));
  view.toggle(saved.id);
  view.setOwner('bob');
  expect(await settle(storage)).toEqual([saved]);
  expect(view.failed()).toBe(false);
  view.setOwner('alice');
  flush();
  expect(view.failed()).toBe(true);
  expect(view.has(saved.id)).toBe(true);
  view.toggle(saved.id);
  expect(await settle(storage)).toEqual([]);
  expect(view.failed()).toBe(false);
  expect(view.has(saved.id)).toBe(false);
  view.close();
});

test('missing storage does not claim to have saved a bookmark', async () => {
  const view = mount();
  await Promise.resolve();
  flush();
  expect(view.ready()).toBe(true);
  view.toggle(saved.id);
  expect(view.failed()).toBe(true);
  expect(view.has(saved.id)).toBe(false);
  view.close();
});

test('two views saving the same game both leave it saved, and both can remove it', async () => {
  const storage = new KvImplInMemory();
  const first = mount(storage);
  const second = mount(storage);
  await settle(storage);
  first.toggle(saved.id);
  second.toggle(saved.id);
  expect(await settle(storage)).toEqual([saved]);
  expect(first.has(saved.id)).toBe(true);
  expect(second.has(saved.id)).toBe(true);
  first.toggle(saved.id);
  second.toggle(saved.id);
  expect(await settle(storage)).toEqual([]);
  first.close();
  second.close();
});

test('a rapid undo stays removed when the initial save failed', async () => {
  const storage = new KvImplInMemory();
  const view = mount(storage);
  await settle(storage);
  storage.armFault(new Error('Temporary error'));
  view.toggle(saved.id);
  view.toggle(saved.id);
  expect(await settle(storage)).toEqual([]);
  expect(view.has(saved.id)).toBe(false);
  expect(view.failed()).toBe(false);
  view.toggle(saved.id);
  view.toggle(saved.id);
  expect(await settle(storage)).toEqual([]);
  view.close();
});

test('a failed read blocks changes until a successful retry restores prior marks', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, { [attr]: [saved] });
  storage.armFault(new Error('Storage busy'));
  const view = mount(storage);
  view.toggle(saved.id);
  expect(await settle(storage)).toEqual([saved]);
  expect(view.ready()).toBe(true);
  expect(view.loadFailed()).toBe(true);
  expect(view.failed()).toBe(false);
  view.toggle('chess/2');
  expect(await settle(storage)).toEqual([saved]);
  storage.armFault(new Error('Still busy'));
  view.retry();
  view.retry();
  flush();
  expect(view.ready()).toBe(false);
  view.toggle(saved.id);
  expect(await settle(storage)).toEqual([saved]);
  expect(view.loadFailed()).toBe(true);
  view.retry();
  await settle(storage);
  expect(view.ready()).toBe(true);
  expect(view.loadFailed()).toBe(false);
  expect(view.ids()).toEqual([saved.id]);
  view.toggle('chess/2');
  expect(await settle(storage)).toEqual([
    saved,
    { owner: 'alice', id: 'chess/2' },
  ]);
  view.close();
});

test('saving a different game cannot hide a failed removal before retry', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, { [attr]: [saved] });
  const view = mount(storage);
  try {
    await settle(storage);
    storage.armFault(new Error('Removal failed'));
    view.toggle(saved.id);
    view.toggle('chess/2');
    expect(await settle(storage)).toEqual([
      saved,
      { owner: 'alice', id: 'chess/2' },
    ]);
    expect(view.failed()).toBe(true);
    expect(view.failed((id) => id === saved.id)).toBe(true);
    expect(view.failed((id) => id === 'chess/2')).toBe(false);
    expect(view.has(saved.id)).toBe(true);
    view.toggle(saved.id);
    expect(await settle(storage)).toEqual([{ owner: 'alice', id: 'chess/2' }]);
    expect(view.failed()).toBe(false);
  } finally {
    view.close();
  }
});
