import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import { createSignal, untrack } from 'solid-js';
import { frameProps, mountFrame, record } from './frame-fixture';

afterEach(cleanup);

test('the menu omits undo unless the game permits it', () => {
  mountFrame(() => frameProps(), 1440);
  expect(screen.getByTestId('game-session-resign')).toBeInTheDocument();
  expect(screen.queryByTestId('game-session-takeback')).toBeNull();
});

test.each([390, 1440] as const)(
  'at %ipx undo asks for agreement and returns to the shared board',
  async (width) => {
    const chosen: unknown[] = [];
    const [played, setPlayed] = createSignal(true);
    untrack(() =>
      mountFrame(
        () =>
          frameProps({
            record: record(played() ? ['1'] : []),
            play: { ...FRAME_NO_PLAY, canResign: true, canTakeBack: played() },
            onChoose: (input) =>
              new Promise<void>((resolve) => {
                chosen.push(input);
                setPlayed(false);

                resolve();
              }),
          }),
        width
      )
    );
    const ask = () => {
      if (width === 390)
        fireEvent.click(screen.getByTestId('game-session-commands'));
      fireEvent.click(screen.getByTestId('game-session-takeback'));
      return screen.getByRole('dialog', { name: 'Undo last move?' });
    };

    const prompt = ask();
    expect(prompt.textContent).toContain(
      'Check that everyone agrees before changing the shared board.'
    );
    fireEvent.click(within(prompt).getByRole('button', { name: 'Keep move' }));
    expect(chosen).toEqual([]);
    expect(screen.queryByTestId('game-session-takeback-confirm')).toBeNull();

    const confirmation = within(ask()).getByTestId(
      'game-session-takeback-confirm'
    );
    expect(chosen).toEqual([]);
    fireEvent.click(confirmation);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(chosen).toEqual([{ operation: 'takeback' }]);
    expect(screen.getByTestId('story-board')).toBeInTheDocument();
    if (width === 390)
      fireEvent.click(screen.getByTestId('game-session-commands'));
    expect(screen.queryByTestId('game-session-takeback')).toBeNull();
    expect(screen.getByTestId('game-session-resign')).toBeInTheDocument();
  }
);

test('a failed undo remains visible until the player retries successfully', async () => {
  let attempts = 0;
  mountFrame(
    () =>
      frameProps({
        play: { ...FRAME_NO_PLAY, canTakeBack: true },
        onChoose: () => {
          attempts += 1;
          if (attempts === 1)
            return Promise.reject(new Error('Move unavailable'));
          return Promise.resolve();
        },
      }),
    1440
  );
  fireEvent.click(screen.getByTestId('game-session-takeback'));
  fireEvent.click(screen.getByTestId('game-session-takeback-confirm'));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.getByText('Could not undo the last move')).toBeInTheDocument();
  expect(attempts).toBe(1);
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(attempts).toBe(2);
});
