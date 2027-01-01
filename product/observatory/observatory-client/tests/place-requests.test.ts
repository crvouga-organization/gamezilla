import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { DirectMessages } from '@product/app-module-shared/direct-messages';
import { userTopic } from '@product/app-module-shared/sync';
import { listenForPlaceRequests } from '@product/observatory-client/live-session-reporter';
import {
  LIVE_CHANGE_GATHER_MS,
  placeWanted,
} from '@product/observatory-shared/live-reporting';

function device() {
  const { clock, timers } = createHarnessClock();
  const demand = createServerDemand();
  const connections: boolean[] = [];
  demand.need('signed-in');
  demand.onLiveSocketChange((open) => connections.push(open));
  let receive: ((message: unknown) => void) | undefined;
  let requests = 0;
  const directMessages: DirectMessages = {
    heardFrom: (live) => live,
    subscribe: (topic, handle) => {
      expect(topic).toBe(userTopic('bob'));
      receive = handle;
      return () => {
        receive = undefined;
      };
    },
  };
  return {
    clock,
    connections,
    demand,
    listen: () =>
      listenForPlaceRequests(
        { timers, serverDemand: demand, directMessages },
        'bob',
        () => {
          requests += 1;
        }
      ),
    ask: (account: string) => receive?.(placeWanted(account).data),
    requests: () => requests,
  };
}

test('listening for a place request opens no connection for an idle signed-in person', () => {
  const app = device();
  const stop = app.listen();
  app.clock.advance(60 * 60_000);
  stop();
  expect(app.connections).toEqual([]);
});

test('a screen transition keeps an existing connection through the first activity update only', () => {
  const app = device();
  const leaveAccount = app.demand.holdLiveSocket('account');
  const stop = app.listen();
  leaveAccount();
  app.clock.advance(LIVE_CHANGE_GATHER_MS - 1);
  expect(app.connections).toEqual([true]);
  app.ask('alice');
  expect(app.requests()).toBe(0);
  app.ask('bob');
  expect(app.requests()).toBe(1);
  app.clock.advance(1);
  expect(app.connections).toEqual([true, false]);
  stop();
});

test('a connection established during sign-in can deliver pending requests as the user leaves', () => {
  const app = device();
  const stop = app.listen();
  app.clock.advance(100);
  const leaveAccount = app.demand.holdLiveSocket('account');
  leaveAccount();
  expect(app.connections).toEqual([true]);
  app.clock.advance(LIVE_CHANGE_GATHER_MS - 100);
  expect(app.connections).toEqual([true, false]);
  const leaveGame = app.demand.holdLiveSocket('multiplayer');
  leaveGame();
  expect(app.connections).toEqual([true, false, true, false]);
  stop();
});

test('signing out ends the transition immediately and ignores later requests', () => {
  const app = device();
  const leaveAccount = app.demand.holdLiveSocket('account');
  const stop = app.listen();
  leaveAccount();
  stop();
  expect(app.connections).toEqual([true, false]);
  app.ask('bob');
  expect(app.requests()).toBe(0);
});
