import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { deviceTransaction } from '@platform/kv-client/device-transaction';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { MatchmakingHomeView } from '@product/game-matchmaking-client/matchmaking-home-view';
import { usePreferredClock } from '@product/game-matchmaking-client/use-preferred-clock';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { MATCH } from './multiplayer-presentation-fixture';

afterEach(cleanup);

const KEY = asKeyword('chess.multiplayer/chosen-time-control');

function mount(kv: KvImplInMemory) {
  const [myId, account] = createSignal('alice');
  const [gameId, game] = createSignal('fixture');
  const [timed, clocks] = createSignal(true);
  const [options, configure] = createSignal<{
    namespace: string;
    customIncrement?: boolean;
    presets?: readonly { id: string }[];
  }>({ namespace: 'fixture/' });
  const [match, current] = createSignal<typeof MATCH | null>(null);
  let preference: ReturnType<typeof usePreferredClock> | undefined;
  function Setup() {
    preference = usePreferredClock(
      { myId, gameId, current: match },
      timed,
      options
    );
    return null;
  }
  const { unmount } = render(() => (
    <KvProvider value={kv}>
      <Setup />
    </KvProvider>
  ));
  if (!preference) throw new Error('Setup failed to mount');
  return { ...preference, account, game, clocks, configure, current, unmount };
}

async function reopen(kv: KvImplInMemory) {
  const saved = await deviceTransaction(kv, KEY, (tx) => tx.get(KEY));
  if (!saved) throw new Error('Missing saved clocks');
  const next = new KvImplInMemory();
  await next.put(KEY, saved);
  const view = mount(next);
  await next.get(KEY);
  flush();
  expect(view.hydrated()).toBe(true);
  return view;
}

test('a shared device remembers separate clocks by account and game across restarts', async () => {
  const kv = new KvImplInMemory();
  const first = mount(kv);
  first.choose('3+2');
  first.game('second');
  flush();
  expect(first.timeControl()).toBe('5+0');
  first.choose('7d');
  first.game('fixture');
  first.account('bob');
  flush();
  expect(first.timeControl()).toBe('5+0');
  first.choose('10+5');
  first.unmount();
  const view = await reopen(kv);
  expect(view.timeControl()).toBe('3+2');
  view.game('second');
  flush();
  expect(view.timeControl()).toBe('7d');
  view.game('fixture');
  view.account('bob');
  flush();
  expect(view.timeControl()).toBe('10+5');
});

test('a choice during loading wins without erasing preferences saved by other players', async () => {
  const kv = new KvImplInMemory();
  await kv.put(KEY, {
    [KEY]: {
      '["alice","fixture"]': '15+10',
      '["bob","fixture"]': '1d',
    },
  });
  const first = mount(kv);
  first.choose('3+0');
  first.unmount();
  const view = await reopen(kv);
  expect(view.timeControl()).toBe('3+0');
  view.account('bob');
  flush();
  expect(view.timeControl()).toBe('1d');
});

test('only available clocks and the player’s own match can supply a preference', async () => {
  const kv = new KvImplInMemory();
  await kv.put(KEY, {
    [KEY]: { fixture: '1+0', '["alice","fixture"]': '4+0' },
  });
  const view = mount(kv);
  await kv.get(KEY);
  flush();
  expect(view.timeControl()).toBe('5+0');
  view.current({ ...MATCH, time_control: 'fixture/3d' });
  flush();
  expect(view.timeControl()).toBe('3d');
  view.choose('10+0');
  view.choose('4+0');
  view.choose('other/5+3');
  flush();
  expect(view.timeControl()).toBe('10+0');
  view.clocks(false);
  flush();
  view.choose('5+3');
  expect(view.timeControl()).toBe('5+0');
  view.clocks(true);
  flush();
  expect(view.timeControl()).toBe('10+0');
  view.account('watcher');
  flush();
  expect(view.timeControl()).toBe('5+0');
});

test('manual setup submits the selected daily clock and switches players through sign-out', async () => {
  const kv = new KvImplInMemory();
  const view = mount(kv);
  const find = mock((_clock: string | undefined) => Promise.resolve());
  const time = createHarnessClock();
  const setup = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <MatchmakingHomeView
          stage="idle"
          title="Chess"
          notices={null}
          ratings={[]}
          find={{ players: 2, timed: true, timeControl: view.timeControl() }}
          onChooseTimeControl={view.choose}
          onChooseStakes={() => undefined}
          onFind={find}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const clock = (id: string) =>
    screen.getByTestId(`multiplayer-time-control-${id}`);
  const picker = () => screen.getByTestId('multiplayer-clock-select');
  picker().click();
  clock('3d').click();
  expect(picker()).toHaveAttribute('data-value', '3d');
  screen.getByTestId('multiplayer-find').click();
  expect(find).toHaveBeenCalledWith('3d');
  view.account('');
  flush();
  expect(picker()).toHaveAttribute('data-value', '5+0');
  picker().click();
  clock('1d').click();
  view.account('bob');
  flush();
  expect(picker()).toHaveAttribute('data-value', '5+0');
  picker().click();
  screen.getByTestId('multiplayer-more-clocks').click();
  clock('5-3').click();
  view.account('alice');
  flush();
  expect(picker()).toHaveAttribute('data-value', '3d');
  setup.unmount();
  view.unmount();
  const restarted = await reopen(kv);
  expect(restarted.timeControl()).toBe('3d');
  restarted.account('bob');
  flush();
  expect(restarted.timeControl()).toBe('5+3');
  expect((await kv.get(KEY))?.[KEY]).toEqual({
    '["alice","fixture"]': '3d',
    '["bob","fixture"]': '5+3',
  });
});

test('only offered presets and custom increments survive selection, saved choices and match fallback', async () => {
  const kv = new KvImplInMemory();
  const fleet = {
    namespace: 'fixture/',
    presets: [{ id: 'quick/3+2' }],
    customIncrement: false,
  };
  const adjustable = { namespace: '', presets: [], customIncrement: true };
  const view = mount(kv);
  view.configure(fleet);
  view.current({ ...MATCH, time_control: 'fixture/quick/3+2' });
  flush();
  expect(view.timeControl()).toBe('quick/3+2');
  view.current(null);
  view.choose('quick/3+2');
  view.choose('unknown/3+2');
  view.choose('3+7');
  flush();
  expect(view.timeControl()).toBe('quick/3+2');
  view.game('second');
  view.configure(adjustable);
  flush();
  view.choose('3+7');
  view.choose('3+31');
  view.choose('quick/3+2');
  flush();
  expect(view.timeControl()).toBe('3+7');
  view.unmount();

  const restored = await reopen(kv);
  expect(restored.timeControl()).toBe('5+0');
  restored.configure(fleet);
  flush();
  expect(restored.timeControl()).toBe('quick/3+2');
  restored.game('second');
  restored.configure(adjustable);
  flush();
  expect(restored.timeControl()).toBe('3+7');
});
