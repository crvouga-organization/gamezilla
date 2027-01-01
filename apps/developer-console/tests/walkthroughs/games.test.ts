import { expect, test } from 'bun:test';
import type { Player } from '@product/walkthrough-harness/director';
import { expectStarterPacks } from '../../scripts/walkthroughs/actions/content';
import {
  expectHeartsTrick,
  expectQuoridorMove,
} from '../../scripts/walkthroughs/actions/games';

function quoridor(move: string) {
  let open = false;
  const unused = (): never => {
    throw new Error('Unexpected control');
  };
  const ui: Player['ui'] = {
    kind: 'quoridor',
    launch: unused,
    close: unused,
    snapshotHtml: unused,
    async key(key) {
      expect(key).toBe('escape');
      open = false;
    },
    get: (id) => ({
      isVisible: async () => id === 'board-moves',
      attribute: async (key) => (key === 'aria-expanded' ? String(open) : null),
      async tap() {
        expect(id).toBe('board-moves');
        open = !open;
      },
      get: unused,
      tapAt: unused,
      drag: unused,
      layout: unused,
      input: unused,
      selectFile: unused,
      clear: unused,
      key: unused,
      scroll: unused,
      wait: unused,
      expect: { visible: unused, hidden: unused, text: unused },
      text: unused,
    }),
  };
  const see: Player['see'] = async (id, text) => {
    if (!open) throw new Error('History is closed');
    expect(id).toBe('game-session-review-move-1');
    if (move !== text) throw new Error('Wrong move');
  };
  return { ui, see, isOpen: () => open };
}

test('Quoridor reads e2 inside move history and returns to the board', async () => {
  const player = quoridor('e2');
  await expectQuoridorMove(player);
  expect(player.isOpen()).toBe(false);
});

test('Quoridor fails on a different move and still closes history', async () => {
  const player = quoridor('d1');
  await expect(expectQuoridorMove(player)).rejects.toThrow('Wrong move');
  expect(player.isOpen()).toBe(false);
});

test('Hearts waits for trick play after the pass control disappears', async () => {
  let status = 'Secret choices 3 of 4 made';
  const absent: Player['absent'] = async (id) => {
    expect(id).toBe('game-session-board-pass');
  };
  const see: Player['see'] = async (id, text) => {
    if (id === 'game-session-content') return;
    expect(id).toBe('game-session-status');
    expect(text).toBe('Your turn.');
    if (status !== text) throw new Error('Still passing');
  };
  await expect(expectHeartsTrick({ absent, see })).rejects.toThrow(
    'Still passing'
  );
  status = 'Your turn.';
  await expectHeartsTrick({ absent, see });
});

for (const [game, pack, title] of [
  ['numberlink', 'numberlink-first-threads', 'First threads'],
  ['sokoban', 'sokoban-starter', 'Warehouse basics'],
] as const) {
  test(`${game} requires a visible, named starter in the pack list`, async () => {
    const checks: [string, string | undefined][] = [];
    const see: Player['see'] = async (id, text) => {
      checks.push([id, text]);
    };
    await expectStarterPacks({ see }, game);
    expect(checks).toEqual([
      ['content-starter-packs', undefined],
      [`content-bundled-bundled:${game}:${pack}`, title],
    ]);
  });

  test(`${game} cannot pass while only the loading shell is visible`, async () => {
    const see: Player['see'] = async (id) => {
      if (id !== 'content-play-packs') throw new Error('Still loading');
    };
    await expect(expectStarterPacks({ see }, game)).rejects.toThrow(
      'Still loading'
    );
  });
}
