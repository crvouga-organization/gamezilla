import { expect, test } from 'bun:test';
import { useLessonReview } from '@libs/game-menu-client-ts/lesson-review';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { createSignal, flush } from 'solid-js';

const key = asKeyword('lessons.review/results-v1');
const attr = asKeyword('lessons.review/entries');
const saved = {
  owner: 'alice',
  game: 'race',
  id: 'opening',
  status: 'assisted',
};

function mount(storage?: Kv) {
  const { clock, timers } = createHarnessClock();
  const [owner, setOwner] = createSignal('alice');
  const [game, setGame] = createSignal('race');
  let review: ReturnType<typeof useLessonReview> | undefined;
  function Probe() {
    review = useLessonReview(owner, game);
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      {storage ? (
        <KvProvider value={storage}>
          <Probe />
        </KvProvider>
      ) : (
        <Probe />
      )}
    </ClockProvider>
  ));
  if (!review) throw new Error('Missing lesson review');
  return { ...review, close: view.unmount, setOwner, setGame };
}

async function settle(storage: Kv) {
  const record = await storage.get(key);
  flush();
  return record?.[attr];
}

test('status updates before hydration merge into existing lessons even after immediate exit', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, { [attr]: [saved] });
  const first = mount(storage);
  first.recordReview('finish', 'assisted');
  first.recordReview('finish', 'clean');
  flush();
  expect(first.reviewStatus('finish')).toBe('clean');
  first.close();
  const next = mount(storage);
  await settle(storage);
  expect(next.reviewStatus('finish')).toBe('clean');
  expect(next.reviewStatus('opening')).toBe('assisted');
  next.recordReview('opening', 'clean');
  next.recordReview('finish', 'assisted');
  expect(await settle(storage)).toEqual([
    { ...saved, status: 'clean' },
    { ...saved, id: 'finish' },
  ]);
  next.close();
});

test('owner and game changes isolate both pending and stored results', async () => {
  const storage = new KvImplInMemory();
  const first = mount(storage);
  first.recordReview('step', 'assisted');
  first.setOwner('bob');
  flush();
  expect(first.reviewStatus('step')).toBeUndefined();
  first.recordReview('step', 'clean');
  first.setGame('sprint');
  flush();
  expect(first.reviewStatus('step')).toBeUndefined();
  first.recordReview('start', 'clean');
  first.close();
  const next = mount(storage);
  await settle(storage);
  expect(next.reviewStatus('step')).toBe('assisted');
  expect(next.reviewStatus('start')).toBeUndefined();
  next.setOwner('bob');
  flush();
  expect(next.reviewStatus('step')).toBe('clean');
  next.setGame('sprint');
  flush();
  expect(next.reviewStatus('start')).toBe('clean');
  expect(next.reviewStatus('step')).toBeUndefined();
  next.close();
});

test('malformed entries do not hide valid progress and anonymous writes are ignored', async () => {
  const storage = new KvImplInMemory();
  await storage.put(key, {
    [attr]: [
      null,
      saved,
      { ...saved, status: 'unknown' },
      { ...saved, owner: '' },
      { ...saved, game: 42 },
    ],
  });
  const probe = mount(storage);
  await settle(storage);
  expect(probe.reviewStatus('opening')).toBe('assisted');
  probe.setOwner('');
  flush();
  expect(probe.reviewStatus('opening')).toBeUndefined();
  probe.recordReview('opening', 'clean');
  probe.setOwner('alice');
  probe.setGame('');
  flush();
  probe.recordReview('opening', 'clean');
  probe.setGame('race');
  flush();
  probe.recordReview('', 'clean');
  probe.recordReview('opening', 'clean');
  expect(await settle(storage)).toEqual([{ ...saved, status: 'clean' }]);
  probe.close();
});

test('unavailable device storage keeps the status local and a failed save can recover on the next check', async () => {
  const local = mount();
  local.recordReview('opening', 'assisted');
  flush();
  expect(local.reviewStatus('opening')).toBe('assisted');
  local.close();
  const storage = new KvImplInMemory();
  const probe = mount(storage);
  await settle(storage);
  storage.armFault(new Error('Disk full'));
  probe.recordReview('opening', 'assisted');
  expect(await settle(storage)).toBeUndefined();
  expect(probe.reviewStatus('opening')).toBe('assisted');
  probe.recordReview('finish', 'clean');
  expect(await settle(storage)).toEqual([
    saved,
    { ...saved, id: 'finish', status: 'clean' },
  ]);
  probe.close();
});

test('overlapping classroom writes cannot restore a superseded result while saving another lesson', async () => {
  const storage = new KvImplInMemory();
  const first = mount(storage);
  const second = mount(storage);
  first.recordReview('opening', 'assisted');
  second.recordReview('opening', 'clean');
  first.recordReview('finish', 'clean');
  first.close();
  second.close();
  const restored = mount(storage);
  await settle(storage);
  expect(restored.reviewStatus('opening')).toBe('clean');
  expect(restored.reviewStatus('finish')).toBe('clean');
  restored.close();
});
