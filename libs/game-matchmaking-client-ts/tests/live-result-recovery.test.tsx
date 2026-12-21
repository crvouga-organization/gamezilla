import { afterEach, expect, test } from 'bun:test';
import { useDeadlineSettle } from '@libs/game-matchmaking-client-ts/use-deadline-settle';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { MATCH } from './multiplayer-presentation-fixture';

afterEach(cleanup);

// regression: matched-resignation-stale-device-results
test.each([
  ['98523e2c-445a-4f00-86fb-e21862a503cd', 7],
  ['ee023e85-0db6-4d63-9a59-f1182cb85067', 11],
] as const)(
  'both devices recover the committed resignation of %s at revision %i',
  async (id, revision) => {
    const time = createHarnessClock();
    const initial = { ...MATCH, id, revision: 0, turn: '' };
    const winner = {
      ...initial,
      revision,
      outcome: 'black',
      reason: 'resignation',
    } as const;
    const accepted = Promise.withResolvers<void>();
    const copies: (() => MultiplayerGame)[] = [];
    const localGames = () => copies.map((read) => read());
    const requests: string[] = [];
    function Device(props: { person: string }) {
      const [stored, setStored] = createSignal<MultiplayerGame>(initial);
      copies.push(stored);
      useDeadlineSettle({
        stored,
        game: () => winner,
        online: () => true,
        settle: async () => {
          requests.push(props.person);
          await accepted.promise;
        },
        refresh: () =>
          new Promise<void>((resolve) => {
            setStored(winner);

            resolve();
          }),
      });
      return null;
    }
    render(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <Device person="alice" />
        <Device person="bob" />
      </ClockProvider>
    ));
    flush();
    expect(requests).toEqual(['alice', 'bob']);
    time.clock.advance(5_000);
    flush();
    expect(requests).toEqual(['alice', 'bob']);
    expect(localGames()).toEqual([initial, initial]);
    accepted.resolve();
    await accepted.promise;
    await Promise.resolve();
    flush();
    expect(localGames()).toEqual([winner, winner]);
    time.clock.advance(5_000);
    flush();
    expect(requests).toEqual(['alice', 'bob']);
  }
);

test('a refreshed copy of the same unsettled result waits for the next retry', async () => {
  const time = createHarnessClock();
  const initial = { ...MATCH, turn: '' };
  const result = {
    ...initial,
    outcome: 'black',
    reason: 'resignation',
  } as const;
  const [stored, write] = createSignal<MultiplayerGame>(initial);
  const requests: string[] = [];
  function Device() {
    useDeadlineSettle({
      stored,
      game: () => result,
      online: () => true,
      settle: (id) =>
        new Promise<void>((resolve) => {
          requests.push(id);

          resolve();
        }),
      refresh: () => Promise.resolve(),
    });
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Device />
    </ClockProvider>
  ));
  flush();
  for (let i = 0; i < 10 && time.clock.nextDueAt() === null; i++)
    await Promise.resolve();
  expect(time.clock.nextDueAt()).toBe(2000);
  write({ ...initial });
  flush();
  expect(requests).toEqual([initial.id]);
  time.clock.advance(1999);
  flush();
  expect(requests).toHaveLength(1);
  time.clock.advance(1);
  await Promise.resolve();
  flush();
  expect(requests).toEqual([initial.id, initial.id]);
  write(result);
  flush();
  time.clock.advance(5000);
  await Promise.resolve();
  expect(requests).toHaveLength(2);
});

test('returning from idle at zero refreshes the settled turn board even without room delivery', async () => {
  const time = createHarnessClock();
  const [online, connect] = createSignal(false);
  const [game, write] = createSignal<MultiplayerGame>({
    ...MATCH,
    revision: 0,
    clock_at_ms: 0,
    time_control: '5+0',
    white_ms: 300000,
    black_ms: 300000,
  });
  const requests: string[] = [];
  function Device() {
    useDeadlineSettle({
      stored: game,
      game,
      online,
      settle: (id) =>
        new Promise<void>((resolve) => {
          requests.push(id);

          resolve();
        }),
      refresh: () =>
        new Promise<void>((resolve) => {
          write({ ...game(), outcome: 'aborted', turn: '' });

          resolve();
        }),
    });
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Device />
    </ClockProvider>
  ));
  flush();
  time.clock.advance(30000);
  flush();
  expect(requests).toEqual([]);
  connect(true);
  flush();
  await Promise.resolve();
  flush();
  expect(game().outcome).toBe('aborted');
  time.clock.advance(5000);
  flush();
  expect(requests).toEqual([MATCH.id]);
});
