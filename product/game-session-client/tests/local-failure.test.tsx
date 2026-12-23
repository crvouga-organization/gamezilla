import { afterEach, expect, test } from 'bun:test';
import { useRoomSimulation } from '@product/game-session-client/use-room-simulation';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createNoopLogger, type Logger } from '@platform/logger-shared/logger';
import { cleanup } from '@solidjs/testing-library';
import { LocalFailureProviders, localFailure } from './reference-local-failure';

afterEach(cleanup);

test.each(['available', 'unavailable'] as const)(
  'a stopped local game forwards its error and keeps recovery with %s logging',
  async (sink) => {
    // regression: local-simulation-failure-not-observed
    const rig = await localFailure();
    const errors: unknown[] = [];
    const logger: Logger = {
      ...createNoopLogger(),
      child: () => logger,
      error: (_message, detail) => {
        errors.push(detail?.['error']);
        if (sink === 'unavailable')
          throw new Error('diagnostic sink unavailable');
      },
    };
    const probe: { controller: ReturnType<typeof useRoomSimulation> | null } = {
      controller: null,
    };
    function Probe() {
      probe.controller = useRoomSimulation(
        () => rig.game,
        () => 'alice',
        () => true
      );
      return null;
    }
    const view = renderWithI18n(() => (
      <LocalFailureProviders rig={rig} logger={logger}>
        <Probe />
      </LocalFailureProviders>
    ));
    try {
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      if (probe.controller === null)
        throw new Error('The simulation hook did not mount');
      expect(probe.controller.error()).toBe(true);
      expect(errors).toContain(rig.failure);
      expect(GameSessionsAttr.from(rig.room.state.read()).current?.status).toBe(
        'active'
      );
      expect(await rig.storage.loadQueued()).toEqual([]);
    } finally {
      view.unmount();
      rig.room.close();
    }
    expect(rig.clock.pendingOneShotCount()).toBe(0);
  }
);
