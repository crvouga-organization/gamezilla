import { expect, test } from 'bun:test';
import type { Player } from '@product/walkthrough-harness/director';
import {
  noMatchMove,
  noSessionMove,
  seeMatchMove,
  seeSessionMove,
  selectMatchMove,
} from '../../scripts/walkthroughs/actions/board-moves';

function board(expanded = false) {
  const events: string[] = [];
  const unavailable = (): never => {
    throw Error('Unexpected control');
  };
  const moves = new Map([
    ['multiplayer-move-1', 'e4'],
    ['game-session-review-move-2', 'e5'],
  ]);
  const hit: Player['hit'] = async (...ids) => {
    for (const id of ids) {
      if (id === 'board-moves') expanded = !expanded;
      else {
        if (!expanded || !moves.has(id)) throw Error('Move unavailable');
        expanded = false;
      }
      events.push(id);
    }
  };
  const ui: Player['ui'] = {
    kind: 'move-list',
    launch: unavailable,
    close: unavailable,
    snapshotHtml: unavailable,
    async key(key) {
      expect(key).toBe('escape');
      events.push('close');
      expanded = false;
    },
    get: (id) => ({
      isVisible: async () =>
        id === 'board-moves' || (expanded && moves.has(id)),
      attribute: async (key) =>
        key === 'aria-expanded' ? String(expanded) : null,
      tap: async () => hit(id),
      get: unavailable,
      tapAt: unavailable,
      drag: unavailable,
      layout: unavailable,
      input: unavailable,
      selectFile: unavailable,
      clear: unavailable,
      key: unavailable,
      scroll: unavailable,
      wait: unavailable,
      expect: { visible: unavailable, hidden: unavailable, text: unavailable },
      text: unavailable,
    }),
  };
  const see: Player['see'] = async (id, expected) => {
    if (!expanded) throw Error('Closed history');
    if (!moves.has(id) || (expected && moves.get(id) !== expected))
      throw Error('Wrong move');
    events.push(id);
  };
  const absent: Player['absent'] = async (id) => {
    if (expanded && moves.has(id)) throw Error('Unexpected move');
    events.push('absent ' + id);
  };
  return { ui, hit, see, absent, events };
}

test('a spectator checks the actual e4 row and returns to the board', async () => {
  const p = board();
  await seeMatchMove(p, 1, 'e4');
  expect(p.events).toEqual(['board-moves', 'multiplayer-move-1', 'close']);
});

test('the wrong session reply still fails and closes the popover', async () => {
  const p = board();
  await expect(seeSessionMove(p, 2, 'c5')).rejects.toThrow('Wrong move');
  expect(p.events).toEqual(['board-moves', 'close']);
});

test('a closed popover cannot make an existing move count as absent', async () => {
  const p = board();
  await expect(noMatchMove(p, 1)).rejects.toThrow('Unexpected move');
  await expect(noSessionMove(p, 2)).rejects.toThrow('Unexpected move');
  await noMatchMove(p, 2);
  expect(p.events.slice(-3)).toEqual([
    'board-moves',
    'absent multiplayer-move-2',
    'close',
  ]);
});

test('reading an already open move list preserves it', async () => {
  const p = board(true);
  await seeSessionMove(p, 2, 'e5');
  expect(p.events).toEqual(['game-session-review-move-2']);
});

test('selecting a match move leaves the resulting review screen open', async () => {
  const p = board();
  await selectMatchMove(p, 1);
  expect(p.events).toEqual(['board-moves', 'multiplayer-move-1']);
});
