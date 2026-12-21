import { expect, test } from 'bun:test';
import { SyntheticUserApplication } from '@libs/synthetic-population-behavior-shared-ts/synthetic-user-application';
import type { ApplicationEvent } from '@libs/synthetic-population-shared-ts/application-events';
import type { OpponentDemand } from '@libs/synthetic-population-shared-ts/decision-policy';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { automationDriver } from './automation-driver';

const WAITING: OpponentDemand = {
  gameId: 'counting',
  timeControl: 'counting/5+0',
};

async function activityOn(
  visible: Set<string>,
  waiting: readonly OpponentDemand[],
  nextScreen?: () => void
): Promise<ApplicationEvent[]> {
  const events: ApplicationEvent[] = [];
  const application = new SyntheticUserApplication(
    automationDriver({ visible }).driver,
    {
      clock: { now: () => 0 },
      random: () => 0.5,
      username: 'cedar',
      games: [],
      emit: (event) => events.push(event),
    }
  );
  application.authenticated();
  try {
    const tick = () =>
      application.tick({
        paused: false,
        draining: false,
        elapsedMs: 0,
        sessionMs: 60_000,
        waitingOpponents: waiting,
      });
    await tick();
    if (nextScreen) {
      nextScreen();
      await tick();
    }
  } finally {
    application.close();
  }
  return events;
}

test('a transition with no controls does not start a browsing pause', async () => {
  const visible = new Set<string>();
  const events = await activityOn(visible, [], () =>
    visible.add('multiplayer-find')
  );
  expect(events.at(-1)?.name).toBe('EnteredMatchmaking');
});

// regression: synthetic-user-stuck-screen-reports-opened-spaces
test('a Synthetic User on a screen with none of its controls says which one it lacked, and for what', async () => {
  const events = await activityOn(new Set(), [WAITING]);
  expect(events.map((event) => event.name)).not.toContain('OpenedSpaces');
  expect(events.at(-1)).toMatchObject({
    name: 'ControlUnavailable',
    action: Handles.tabSpaces,
    context: { decision: 'matchmaking', game: 'counting' },
  });
});

test('a Synthetic User that does get back to Spaces says it opened Spaces', async () => {
  const events = await activityOn(new Set([Handles.tabSpaces]), []);
  expect(events.map((event) => event.name)).not.toContain('ControlUnavailable');
  expect(events.at(-1)).toMatchObject({
    name: 'OpenedSpaces',
    action: Handles.tabSpaces,
  });
});

test("a Synthetic User that cannot look for a waiting person's game and match choice says so before it does anything else", async () => {
  const events = await activityOn(new Set([Handles.tabSpaces]), [WAITING]);
  expect(events.slice(-2)).toMatchObject([
    {
      name: 'ControlUnavailable',
      action: Handles.gameMenu('counting'),
      context: {
        decision: 'matchmaking',
        game: 'counting',
        timeControl: 'counting/5+0',
      },
    },
    { name: 'OpenedSpaces', action: Handles.tabSpaces },
  ]);
});

// regression: synthetic-user-leaves-match-before-its-board-is-drawn
test('a Synthetic User whose match is on screen without its board yet stays with it', async () => {
  const { driver, actions } = automationDriver({
    visible: new Set(['multiplayer-screen', Handles.tabSpaces]),
    attributes: new Map([['multiplayer-screen:data-stage', 'playing']]),
  });
  const events: ApplicationEvent[] = [];
  const application = new SyntheticUserApplication(driver, {
    clock: { now: () => 0 },
    random: () => 0.5,
    username: 'cedar',
    games: [],
    emit: (event) => events.push(event),
  });
  application.authenticated();
  expect(
    await application.tick({
      paused: false,
      draining: false,
      elapsedMs: 0,
      sessionMs: 60_000,
    })
  ).toBe(true);
  application.close();
  expect(actions).toEqual([]);
  expect(events.map((event) => event.name)).not.toContain('OpenedSpaces');
});
