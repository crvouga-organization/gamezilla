import { expect, test } from 'bun:test';
import { createFrameConfirm } from '@product/game-session-client/game-frame-shell';
import { useFriendLobbyExit } from '@product/game-session-client/use-friend-lobby-exit';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { createRoot, createSignal, flush } from 'solid-js';

function lobby() {
  return createRoot((dispose) => {
    const game = newGameSession({
      id: 'first',
      mode: 'vs-human',
      creator: 'alice',
      position: 'initial',
    });
    const [current, setCurrent] = createSignal<GameSession>(game);
    const events: string[] = [];
    let receipt = Promise.withResolvers<string | null>();
    const exit = useFriendLobbyExit(
      {
        current,
        canCancel: () => true,
        attempt: (choice) => {
          events.push(choice.operation);
          return receipt.promise;
        },
        choose: async () => {
          events.push('board');
        },
        dismiss: (id) => events.push(id),
        back: () => events.push('choices'),
      },
      createFrameConfirm()
    );
    return {
      dispose,
      events,
      exit,
      game,
      setCurrent,
      accept: () => receipt.resolve('ok'),
      refuse: () => {
        receipt.reject(new Error('refused'));
        receipt = Promise.withResolvers<string | null>();
      },
    };
  });
}

test('a refused cancellation can be retried, and Back cannot send a duplicate', async () => {
  const table = lobby();
  table.exit.confirm.ask('cancel');
  try {
    const first = table.exit.choose({ operation: 'cancel' });
    table.refuse();
    await expect(first).rejects.toThrow('refused');
    expect(table.exit.confirm.asked()?.operation).toBe('cancel');
    expect(table.events).toEqual(['cancel']);
    const retry = table.exit.choose({ operation: 'cancel' });
    table.exit.back();
    table.setCurrent({ ...table.game, status: 'cancelled' });
    flush();
    expect(table.exit.leaving()).toBe(true);
    expect(table.events).toEqual(['cancel', 'cancel']);
    table.accept();
    await retry;
    expect(table.events).toEqual(['cancel', 'cancel', 'first', 'choices']);
    expect(table.exit.confirm.asked()).toBeNull();
  } finally {
    table.dispose();
  }
});

test('an outstanding lobby confirmation cannot cancel an active game', async () => {
  const table = lobby();
  table.exit.confirm.ask('cancel');
  try {
    table.setCurrent({ ...table.game, status: 'active' });
    flush();
    expect(table.exit.confirm.asked()).toBeNull();
    await table.exit.choose({ operation: 'cancel' });
    expect(table.events).toEqual([]);
    expect(table.exit.back()).toBe(false);
  } finally {
    table.dispose();
  }
});

test('a late acknowledgement cannot navigate away from a replacement table', async () => {
  const table = lobby();
  table.exit.confirm.ask('cancel');
  try {
    const sent = table.exit.choose({ operation: 'cancel' });
    table.setCurrent({ ...table.game, id: 'next' });
    table.accept();
    await sent;
    expect(table.events).toEqual(['cancel']);
  } finally {
    table.dispose();
  }
});
