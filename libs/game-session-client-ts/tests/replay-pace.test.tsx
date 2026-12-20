import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ReviewMoves } from '@pkgs/game-ui-client-ts/game-subject';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceTransaction } from '@pkgs/kv-root-client-ts/device-transaction';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { useReplayPace } from '../src/replay-pace';

afterEach(cleanup);
const key = asKeyword('game.archive/replay-speed');
const attr = asKeyword('game.archive/choices');

function open(storage: KvImplInMemory) {
  const { clock, timers } = createHarnessClock();
  const [ply, seek] = createSignal(0);
  const [owner, user] = createSignal('alice');
  const [game, select] = createSignal('board-one');
  function Controls() {
    const pace = useReplayPace(owner, game);
    return (
      <ReviewMoves
        source="replay"
        pace={pace}
        total={3}
        ply={ply()}
        onSeek={seek}
      />
    );
  }
  const ui = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={storage}>
        <TaskContext scope="content">
          <Controls />
        </TaskContext>
      </KvProvider>
    </ClockProvider>
  ));
  const press = (name: string) => {
    fireEvent.click(screen.getByTestId(`game-history-review-${name}`));
    flush();
  };
  const speed = () => {
    flush();
    return screen
      .getByTestId('game-history-review-speed')
      .getAttribute('aria-label');
  };
  return { clock, speed, user, select, ply, press, close: ui.unmount };
}

test('replay remembers explicit speeds independently per game and player without starting playback', async () => {
  const first = new KvImplInMemory();
  const ui = open(first);
  expect(ui.speed()).toContain('1×');
  ui.press('speed');
  ui.select('board-two');
  expect(ui.speed()).toContain('1×');
  ui.press('speed');
  ui.press('speed');
  ui.user('bob');
  expect(ui.speed()).toContain('1×');
  ui.close();
  const saved = await deviceTransaction(first, key, (tx) => tx.get(key));
  if (!saved) throw new Error('Speed was not saved');
  const relaunch = new KvImplInMemory();
  await relaunch.put(key, saved);
  const next = open(relaunch);
  await relaunch.get(key);
  expect(next.speed()).toContain('2×');
  next.clock.advance(3000);
  flush();
  expect(next.ply()).toBe(0);
  next.press('play');
  next.clock.advance(600);
  flush();
  expect(next.ply()).toBe(1);
  next.press('play');
  next.select('board-two');
  expect(next.speed()).toContain('0.5×');
  next.user('bob');
  expect(next.speed()).toContain('1×');
});

test('immediate changes survive a late read and retain other players’ settings', async () => {
  const storage = new KvImplInMemory();
  const alice = JSON.stringify(['alice', 'board-one']);
  const bob = JSON.stringify(['bob', 'board-one']);
  await storage.put(key, { [attr]: { [alice]: 0.5, [bob]: 2 } });
  const ui = open(storage);
  ui.press('speed');
  expect(
    (await deviceTransaction(storage, key, (tx) => tx.get(key)))?.[attr]
  ).toEqual({ [alice]: 2, [bob]: 2 });
  expect(ui.speed()).toContain('2×');
  ui.user('bob');
  expect(ui.speed()).toContain('2×');
});
