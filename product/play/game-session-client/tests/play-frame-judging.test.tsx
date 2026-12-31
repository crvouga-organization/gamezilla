import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  createExperienceRecorder,
  EXPERIENCE_TARGET_DIMENSION,
  installExperience,
} from '@platform/observability-shared/experience-metrics';
import { useRoomSimulation } from '@product/game-session-client/use-room-simulation';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { deviceSimulation } from './reference-device-simulation';
import { LocalFailureProviders, localFailure } from './reference-local-failure';

afterEach(cleanup);

async function runningCourt() {
  const court = deviceSimulation();
  court.transfer('alice-tab', 'initial');
  const offline = await localFailure();
  const { state, status, live, command, persistence } =
    court.device('alice-tab').room;
  for (const [key, value] of Object.entries({
    state,
    status,
    live,
    command,
    persistence,
  }))
    Object.defineProperty(offline.room, key, { value });
  return {
    court,
    rig: { ...offline, ...court.time, createId: court.nextId },
  };
}

test('a refresh is judged while this person plays, and not while they only watch', async () => {
  const { court, rig } = await runningCourt();
  let judged = 0;
  const uninstall = installExperience(
    createExperienceRecorder({
      os: 'desktop',
      now: rig.clock.now,
      metric: (_, dimensions) => {
        if (dimensions[EXPERIENCE_TARGET_DIMENSION] === 'play-frame') judged++;
        return true;
      },
    })
  );
  const [allowed, setAllowed] = createSignal(true);
  function Probe() {
    useRoomSimulation(
      () => court.game,
      () => 'alice',
      allowed
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <LocalFailureProviders
      rig={rig}
      logger={createNoopLogger()}
      frame={createHarnessFrames(rig)}
    >
      <Probe />
    </LocalFailureProviders>
  ));
  const show = async (ms: number) => {
    for (let at = 0; at < ms; at += 10) {
      await court.settle();
      rig.clock.advance(10);
      flush();
    }
  };
  try {
    await show(400);
    expect(judged).toBeGreaterThan(10);
    setAllowed(false);
    flush();
    await show(50);
    const whilePlaying = judged;
    await show(300);
    expect(judged).toBe(whilePlaying);
    expect(court.errors).toEqual([]);
  } finally {
    view.unmount();
    uninstall();
    rig.room.close();
  }
});
