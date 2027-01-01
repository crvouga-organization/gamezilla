import { expect, test } from 'bun:test';
import type { Player } from '@product/walkthrough-harness/director';
import { expectConnectFourReply } from '../../scripts/walkthroughs/quick-play';

function connectFour(reply: boolean) {
  const events: string[] = [];
  let open = false;
  const unused = (): never => {
    throw new Error('Unexpected control');
  };
  const ui: Player['ui'] = {
    kind: 'connect-four',
    launch: unused,
    close: unused,
    snapshotHtml: unused,
    async key(key) {
      expect(key).toBe('escape');
      open = false;
      events.push('close');
    },
    get: (id) => ({
      isVisible: async () => id === 'board-moves',
      attribute: async (key) => (key === 'aria-expanded' ? String(open) : null),
      async tap() {
        expect(id).toBe('board-moves');
        open = !open;
        events.push(open ? 'open' : 'close');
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
    if (id === 'game-session-status') {
      expect(open).toBe(false);
      expect(text).toBe('Your turn.');
    } else {
      if (!open) throw new Error('Move history is closed');
      if (id === 'game-session-review-move-2' && !reply)
        throw new Error('No reply');
    }
    events.push(id);
  };
  return { player: { ui, see }, events };
}

test('the guest reads both drops in move history, then sees their turn on the board', async () => {
  const { player, events } = connectFour(true);
  await expectConnectFourReply(player);
  expect(events).toEqual([
    'open',
    'game-session-review-move-1',
    'game-session-review-move-2',
    'close',
    'game-session-status',
  ]);
});

test('a missing bot reply fails the checkpoint and still closes history', async () => {
  const { player, events } = connectFour(false);
  await expect(expectConnectFourReply(player)).rejects.toThrow('No reply');
  expect(events).toEqual(['open', 'game-session-review-move-1', 'close']);
});
