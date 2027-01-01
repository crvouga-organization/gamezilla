import { expect, test } from 'bun:test';
import type { Player } from '@product/walkthrough-harness/director';
import {
  seeSearchClock,
  seeWatchedSearch,
} from '../../scripts/walkthroughs/actions/match-board';

function search(visible: Record<string, string>) {
  const checks: string[] = [];
  const see: Player['see'] = async (id, text) => {
    if (!visible[id]) throw Error('Missing ' + id);
    if (text && !visible[id].includes(text)) throw Error('Wrong ' + id);
    checks.push(id);
  };
  const hit: Player['hit'] = async (id) => {
    expect(id).toBe('multiplayer-search-details');
    visible['multiplayer-search-observer'] =
      'Watching the host search for a Chess match.';
    checks.push(id);
  };
  return { see, hit, checks };
}

test('a running timer and the selected match clock are separate checkpoints', async () => {
  const p = search({
    'multiplayer-waiting': '12 seconds',
    'multiplayer-time-control': '5+0',
  });
  await seeSearchClock(p, '5+0');
  expect(p.checks).toEqual(['multiplayer-waiting', 'multiplayer-time-control']);
  await expect(seeSearchClock(p, '3+0')).rejects.toThrow('Wrong multiplayer-time-control');
});

test('the clock alone cannot prove a pending search', async () => {
  const p = search({ 'multiplayer-time-control': '5+0' });
  await expect(seeSearchClock(p, '5+0')).rejects.toThrow('Missing multiplayer-waiting');
});

test('a guest opens match details to verify whose search they are watching', async () => {
  const p = search({ 'multiplayer-watching-search': '2 seconds' });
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
