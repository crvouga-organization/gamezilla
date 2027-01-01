import { expect, test } from 'bun:test';
import type { Player } from '@product/walkthrough-harness/director';
import {
  seeOfflineSearch,
  seeSearchClock,
  seeSearchRange,
  seeWatchedSearch,
} from '../../scripts/walkthroughs/actions/match-board';

function search(
  visible: Record<string, string>,
  details: Record<string, string> = {}
) {
  const checks: string[] = [];
  const see: Player['see'] = async (id, text) => {
    const value = visible[id];
    if (!value) throw Error('Missing ' + id);
    if (text && !value.includes(text)) throw Error('Wrong ' + id);
    checks.push(id);
  };
  const hit: Player['hit'] = async (id) => {
    expect(id).toBe('multiplayer-search-details');
    Object.assign(visible, details);
    checks.push(id);
  };
  const loc = (id: string) => ({ isVisible: async () => !!visible[id] });
  return { see, hit, loc, checks };
}

test('a running timer and the selected match clock are separate checkpoints', async () => {
  const p = search({
    'multiplayer-waiting': '12 seconds',
    'multiplayer-time-control': '5+0',
  });
  await seeSearchClock(p, '5+0');
  expect(p.checks).toEqual(['multiplayer-waiting', 'multiplayer-time-control']);
  await expect(seeSearchClock(p, '3+0')).rejects.toThrow(
    'Wrong multiplayer-time-control'
  );
});

test('the clock alone cannot prove a pending search', async () => {
  const p = search({ 'multiplayer-time-control': '5+0' });
  await expect(seeSearchClock(p, '5+0')).rejects.toThrow(
    'Missing multiplayer-waiting'
  );
});

test('a guest opens match details to verify whose search they are watching', async () => {
  const p = search(
    { 'multiplayer-watching-search': '2 seconds' },
    {
      'multiplayer-search-observer':
        'Watching the host search for a Chess match.',
    }
  );
  await seeWatchedSearch(p);
  expect(p.checks).toEqual([
    'multiplayer-watching-search',
    'multiplayer-search-details',
    'multiplayer-search-observer',
  ]);
});

test('a guest without a live spectator search cannot continue', async () => {
  await expect(seeWatchedSearch(search({}))).rejects.toThrow(
    'Missing multiplayer-watching-search'
  );
});

test('the automatic range must be visible after opening Match details', async () => {
  const p = search(
    {},
    { 'multiplayer-waiting-range': 'Matching within ±50 rating' }
  );
  await seeSearchRange(p);
  expect(p.checks).toEqual([
    'multiplayer-search-details',
    'multiplayer-waiting-range',
  ]);
  await expect(seeSearchRange(search({}))).rejects.toThrow(
    'Missing multiplayer-waiting-range'
  );
});

test('going offline keeps an open range panel open and reveals reconnection guidance', async () => {
  const details = {
    'multiplayer-search-disconnected':
      'Offline. Reconnect to check your match.',
  };
  const offline = { 'multiplayer-waiting-offline': 'after 12 seconds' };
  const open = search({ ...offline, ...details });
  await seeOfflineSearch(open);
  expect(open.checks).toEqual([
    'multiplayer-waiting-offline',
    'multiplayer-search-disconnected',
  ]);
  const closed = search(offline, details);
  await seeOfflineSearch(closed);
  expect(closed.checks).toEqual([
    'multiplayer-waiting-offline',
    'multiplayer-search-details',
    'multiplayer-search-disconnected',
  ]);
});
