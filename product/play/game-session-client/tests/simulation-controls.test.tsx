import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { useRoomSimulation } from '@product/game-session-client/use-room-simulation';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { createEffect, createSignal, flush, untrack } from 'solid-js';
import { LocalFailureProviders, localFailure } from './reference-local-failure';

afterEach(cleanup);

test('a control surface reads no reactive state, so releasing input while a board is disposed re-runs nothing', async () => {
  // regression: simulation-controls-rerun-disposing-board
  const rig = await localFailure();
  const [allowed, setAllowed] = createSignal(true);
  let runs = 0;
  function Probe() {
    const simulation = useRoomSimulation(
      () => rig.game,
      () => 'alice',
      allowed
    );
    const controls = untrack(simulation.controls);
    createEffect(
      () => {
        runs += 1;
        for (const side of controls.sides)
          controls.onInput(side, { kind: 'direction', direction: 0 });
        controls.onRelease();
      },
      () => undefined
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <LocalFailureProviders rig={rig} logger={createNoopLogger()}>
      <Probe />
    </LocalFailureProviders>
  ));
  try {
    expect(runs).toBe(1);
    setAllowed(false);
    flush();
    expect(runs).toBe(1);
  } finally {
    view.unmount();
    rig.room.close();
  }
});

test('a registry with other rules reconnects the same active game exactly once, an equal one leaves it alone', async () => {
  const rig = await localFailure();
  const [rules, setRules] = createSignal(rig.rules);
  let starts = 0;
  rig.storage.loadLiveState = () => {
    starts++;
    return Promise.reject(rig.failure);
  };
  function Probe() {
    useRoomSimulation(
      () => rig.game,
      () => 'alice',
      () => true
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <LocalFailureProviders rig={rig} logger={createNoopLogger()}>
      <TurnGamesProvider rules={rules()} presentations={[]}>
        <Probe />
      </TurnGamesProvider>
    </LocalFailureProviders>
  ));
  try {
    for (let n = 0; n < 100; n++) await Promise.resolve();
    expect(starts).toBe(1);
    setRules({ ...rig.rules });
    flush();
    for (let n = 0; n < 100; n++) await Promise.resolve();
    expect(starts).toBe(1);
    setRules({
      ...rig.rules,
      forPosition: (position) => rig.rules.forPosition(position),
    });
    flush();
    for (let n = 0; n < 100; n++) await Promise.resolve();
    expect(starts).toBe(2);
  } finally {
    view.unmount();
    rig.room.close();
  }
  expect(rig.clock.pendingOneShotCount()).toBe(0);
});
