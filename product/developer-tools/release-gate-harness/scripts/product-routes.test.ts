import { expect, test } from 'bun:test';
import { routeProblems } from './product-routes';

function replay(
  events: string[],
  endsIn: string[],
  heading = 'scenario-ready'
) {
  const flow = {
    id: 'root',
    type: 'parallel',
    meta: {},
    states: {
      game: {
        id: 'game',
        meta: {},
        initial: 'idle',
        states: {
          idle: { id: 'idle', meta: {}, on: { play: { target: '#playing' } } },
          playing: { id: 'playing', meta: {} },
        },
      },
      network: {
        id: 'network',
        meta: {},
        initial: 'down',
        states: {
          down: { id: 'down', meta: {}, on: { connect: { target: '#up' } } },
          up: { id: 'up', meta: {} },
        },
      },
    },
  };
  const routes = {
    journeys: {
      match: { events, endsIn, gherkin: ['app.feature#' + heading] },
    },
  };
  return routeProblems(
    JSON.stringify(flow),
    JSON.stringify(routes),
    new Map([['app.feature', '  Scenario: Ready']])
  );
}

test('an event in one region preserves the active state in the other', () => {
  expect(replay(['play', 'connect'], ['playing', 'up'])).toEqual([]);
  expect(replay(['connect'], ['idle', 'up'])).toEqual([]);
});
test('a correct destination does not excuse an ignored event', () => {
  expect(replay(['play', 'play'], ['playing'])).toEqual([
    expect.stringContaining('event 2 "play" ignored'),
  ]);
});
test('old destinations and broken scenario references fail separately', () => {
  expect(replay(['play'], ['idle'], 'scenario-removed')).toEqual([
    expect.stringContaining('missing heading'),
    expect.stringContaining('did not reach idle'),
  ]);
});

test('malformed parallel regions and non-text events are rejected before replay', () => {
  const chart = '{"id":"root","states":{"broken":{"id":1}}}';
  const routes = '{"journeys":{"go":{"events":[7],"endsIn":[],"gherkin":[]}}}';
  expect(() => routeProblems(chart, routes, new Map())).toThrow(
    'Invalid product state machine'
  );
  expect(() => routeProblems('{"id":"root"}', routes, new Map())).toThrow(
    'Invalid product journey go'
  );
});
