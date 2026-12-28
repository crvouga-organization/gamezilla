import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { useCloseGame } from '@product/game-session-client/close-game-dialog';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const alone = newGameSession({
  id: 'table',
  creator: 'alice',
  position: 'start',
});
const joined: GameSession = {
  ...alone,
  black: { kind: 'person', person: 'bob' },
};
const invited: GameSession = {
  ...alone,
  black: { kind: 'invitation', person: 'bob' },
};

function pressBack(first: GameSession, fail = false) {
  const [game, setGame] = createSignal<GameSession | null>(first);
  const closed: string[] = [];
  const time = createHarnessClock();
  function Back() {
    const closing = useCloseGame({
      game,
      me: () => 'alice',
      close: async (id) => {
        closed.push(id);
        if (fail) throw new Error('offline');
        setGame(null);
      },
    });
    return (
      <>
        <SampleAction run={() => closing.leave(first)}>Back</SampleAction>
        <closing.Dialog />
      </>
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <Back />
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  flush();
  return { closed, setGame };
}

const noDialog = () =>
  waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0));

// regression: back-closes-joined-game-without-asking
test.each([
  ['joined', joined],
  ['been invited', invited],
] as const)(
  'the host is asked before closing a game a friend has %s',
  async (_how, game) => {
    const { closed } = pressBack(game);
    expect(closed).toEqual([]);
    expect(screen.getByRole('dialog').textContent).toContain(
      'Players who joined go back to the menu, and invitations end.'
    );
    fireEvent.click(screen.getByTestId('game-back-stay'));
    await noDialog();
    expect(closed).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByTestId('game-back-confirm'));
    await waitFor(() => expect(closed).toEqual(['table']));
    await noDialog();
  }
);

test.each([false, true])(
  'a host alone at the table leaves at once (offline: %p)',
  (fail) => {
    const { closed } = pressBack(alone, fail);
    expect(closed).toEqual(['table']);
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);

test('a game that could not be closed says it is still open', async () => {
  const { closed } = pressBack(joined, true);
  fireEvent.click(screen.getByTestId('game-back-confirm'));
  await waitFor(() =>
    expect(screen.getByRole('dialog').textContent).toContain(
      'The game is still open.'
    )
  );
  expect(closed).toEqual(['table']);
});

test('the question goes away when the game starts from another device', async () => {
  const { closed, setGame } = pressBack(joined);
  setGame({ ...joined, status: 'active' });
  flush();
  await noDialog();
  expect(closed).toEqual([]);
});
