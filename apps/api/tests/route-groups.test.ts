import { expect, test } from 'bun:test';
import {
  explicitRouteGroup,
  ROUTE_GROUPS,
  routeGroupOf,
} from '@product/infra-observability-shared/route-groups';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { APP } from '@product/app-shell-shared/app-subs';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { mountedApi, noRooms } from './mounted-api.fixture';

const routes = [
  ...new Set((await mountedApi()).routes.map((route) => route.path)),
].sort();

test('every route the API mounts has a route group of its own, so no new route is counted by default', () => {
  const answering = routes.filter((route) => route !== '/api/*');
  expect(answering.length).toBeGreaterThan(30);
  expect(
    answering.filter((route) => explicitRouteGroup(route) === null)
  ).toEqual([]);
});

test('machines are kept apart from people on the routes only machines call', () => {
  const machine = routes.filter((route) => routeGroupOf(route) === 'machine');
  expect(machine).toContain('/api/health');
  expect(machine).toContain('/api/rewards/ready');
  expect(machine).toContain('/api/rewards/callback');
  expect(routeGroupOf('/api/rewards/start')).toBe('billing');
  expect(routeGroupOf('/api/rewards/web')).toBe('billing');
  expect(machine).toContain('/api/synthetic-population-worker/claim');
  // regression: synthetic-population-live-route-ungrouped
  expect(routes.filter((r) => routeGroupOf(r) === 'telemetry')).toEqual([
    '/api/observability/v1/:signal',
    '/api/observatory-live/*',
    '/api/observatory-live/end',
    '/api/observatory-live/frame',
    '/api/observatory-live/heartbeat',
  ]);
  for (const group of ROUTE_GROUPS) {
    expect(routes.some((route) => routeGroupOf(route) === group)).toBe(true);
  }
});

test('the product API serves no administration route and drains its puzzle loads', async () => {
  expect(routes.filter((path) => path.startsWith('/api/admin'))).toEqual([]);
  expect(
    routes.filter((path) => path.startsWith('/api/puzzle-management'))
  ).toEqual([]);
  expect(
    composeSubServers(
      appSubServers({ billing: null, rooms: noRooms })
    ).outboxConsumers.get('chess.import-puzzles')
  ).toBeDefined();
  expect(await APP.mutations()).toHaveProperty('startPuzzleImport');
  expect(await APP.mutations()).toHaveProperty('stopPuzzleImport');
  expect(APP.queries).toHaveProperty('chessPuzzleImport');
});
