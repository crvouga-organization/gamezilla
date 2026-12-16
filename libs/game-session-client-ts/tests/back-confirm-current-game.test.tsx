import { expect, test } from 'bun:test';
import { FrameConfirmDialog } from '@libs/game-session-client-ts/game-frame-shell';
import { useLeavePlay } from '@libs/game-session-client-ts/game-session-screen';
import { useGameSessionChoices } from '@libs/game-session-client-ts/use-game-session-choices';
import type { GameSessionChoice } from '@libs/game-session-shared-ts/game-session-choice';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createMemo, createSignal, flush } from 'solid-js';

function activeGame(id: string): GameSession {
  return {
    ...newGameSession({ id, creator: 'alice', position: 'initial' }),
    status: 'active',
  };
}

function mountBack(first: GameSession) {
  const [current, setCurrent] = createSignal(first);
  const sent: GameSessionChoice[] = [];
  const time = createHarnessClock();
  const exits: boolean[] = [];
  function Back() {
    const choices = useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'counting-race',
      current,
      latest: current,
      privateSetup: {
        has: () => false,
        draft: createMemo(() => ''),
        complete: () => true,
      },
      send: async (choice) => {
        sent.push(choice);
        if (choice.operation === 'resign' && choice.gameId === current().id)
          setCurrent((game) => ({ ...game, status: 'completed' }));
        return null;
      },
    });
    const { confirm, leave } = useLeavePlay(
      { current, myId: () => 'alice', ...choices },
      () => true,
      (personal) => exits.push(personal)
    );
    return (
      <>
        <SampleAction run={leave}>Back</SampleAction>
        <FrameConfirmDialog confirm={confirm} onChoose={choices.choose} />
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
  return { current, setCurrent, sent, exits };
}

test('confirming Back after a new round starts closes the dialog and leaves that round active', async () => {
  const roundA = activeGame('round-a');
  const roundB = activeGame('round-b');
  const { current, setCurrent, sent, exits } = mountBack(roundA);

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByTestId('game-back-confirm')).toBeDefined();

  setCurrent(roundB);
  flush();
  fireEvent.click(screen.getByTestId('game-back-confirm'));

  await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBe(0));
  expect(sent).toEqual([]);
  expect(current()).toBe(roundB);
  expect(exits).toEqual([]);
});

test('Keep playing leaves the round active, and confirming a later resignation keeps the friend setup open', async () => {
  const round = activeGame('round-a');
  const { current, setCurrent, sent, exits } = mountBack(round);

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(screen.getByTestId('game-back-stay'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(sent).toEqual([]);
  expect(current()).toBe(round);
  expect(exits).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  setCurrent({ ...round, revision: 1 });
  flush();
  fireEvent.click(screen.getByTestId('game-back-confirm'));

  await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBe(0));
  expect(sent).toEqual([
    { operation: 'resign', gameId: round.id, revision: 1 },
  ]);
  expect(current().status).toBe('completed');
  expect(exits).toEqual([]);
});

test('resigning with Back against a bot stays in the setup for that game', async () => {
  const round = newGameSession({
    id: 'bot-round',
    creator: 'alice',
    position: 'initial',
    mode: 'vs-bot',
  });
  const { current, sent, exits } = mountBack({ ...round, status: 'active' });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(screen.getByTestId('game-back-confirm'));
  await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBe(0));
  expect(sent).toEqual([
    { operation: 'resign', gameId: round.id, revision: round.revision },
  ]);
  expect(current().status).toBe('completed');
  expect(exits).toEqual([]);
});
