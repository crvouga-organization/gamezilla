import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import type { FramePlay } from '@libs/game-session-client-ts/game-frame-view-types';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { frameProps, mountFrame, record } from './frame-fixture';
import { shown } from './frame-place-fixture';

afterEach(cleanup);

type Undo = NonNullable<FramePlay['undo']>;
const vote = (action: Undo['action'], accepted: number): Undo => ({
  action,
  accepted,
  total: 3,
  ply: 4,
});

function mountVote(initial: Undo, width: 390 | 1440) {
  const chosen: unknown[] = [];
  const [undo, setUndo] = createSignal<Undo | undefined>(initial);
  untrack(() =>
    mountFrame(
      () =>
        frameProps({
          record: record(['1', '2', '3', '4'], { history: false }),
          play: {
            ...FRAME_NO_PLAY,
            canResign: true,
            undo: undo(),
            boardActions: [
              {
                id: 'move',
                intent: 'move',
                testId: 'play-on',
                label: 'Play on',
                enabled: true,
                run: () => setUndo(undefined),
              },
            ],
          },
          onChoose: (input) =>
            new Promise<void>((resolve) => {
              chosen.push(input);

              resolve();
            }),
        }),
      width
    )
  );
  return { chosen, setUndo };
}

test.each([390, 1440] as const)(
  'at %ipx only the request goes through the menu and the requester can withdraw on the board',
  async (width) => {
    const { chosen, setUndo } = mountVote(vote('request', 0), width);
    if (width === 390)
      fireEvent.click(screen.getByTestId('game-session-commands'));
    const request = screen.getByTestId('game-session-request-undo');
    expect(request.textContent).toContain('Request takeback');
    expect(request.textContent).toContain('Everyone must agree');
    expect(request.textContent).toContain('Playing on cancels');
    expect(screen.queryByTestId('game-session-takeback')).toBeNull();
    fireEvent.click(request);
    await waitFor(() => expect(shown('game-session-stage-menu')).toBe(false));
    expect(chosen).toEqual([{ operation: 'requestUndo', ply: 4 }]);
    setUndo(vote('withdraw', 1));
    flush();
    expect(shown('game-session-request-undo')).toBe(false);
    expect(shown('game-session-withdraw-undo')).toBe(true);
    expect(shown('game-session-approve-undo')).toBe(false);
    expect(
      screen.getByTestId('game-session-undo-request').textContent
    ).toContain('1/3 agreed');
    fireEvent.click(screen.getByTestId('game-session-withdraw-undo'));
    expect(chosen.at(-1)).toEqual({ operation: 'withdrawUndo', ply: 4 });
  }
);

test.each([390, 1440] as const)(
  'at %ipx approving shows progress until play resumes and leaves the board usable',
  (width) =>
    new Promise<void>((resolve) => {
      const { chosen, setUndo } = mountVote(vote('answer', 1), width);
      const line = () => screen.getByTestId('game-session-undo-request');
      expect(line().textContent).toContain('Undo last move?');
      expect(line().textContent).toContain('All must agree');
      expect(line().textContent).toContain('Moving cancels');
      expect(shown('story-board')).toBe(true);
      expect(shown('game-session-withdraw-undo')).toBe(false);
      expect(shown('game-session-decline-undo')).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Approve takeback' }));
      expect(chosen).toEqual([{ operation: 'approveUndo', ply: 4 }]);
      setUndo(vote('waiting', 2));
      flush();
      expect(line().textContent).toContain('2/3 agreed');
      expect(shown('game-session-approve-undo')).toBe(false);
      expect(shown('game-session-decline-undo')).toBe(false);
      expect(shown('story-board')).toBe(true);
      fireEvent.click(screen.getByTestId('play-on'));
      expect(shown('game-session-undo-request')).toBe(false);
      expect(shown('game-session-status')).toBe(true);

      resolve();
    })
);

test('declining answers the current request directly from the stage', () => {
  const { chosen } = mountVote(vote('answer', 1), 390);
  fireEvent.click(screen.getByTestId('game-session-decline-undo'));
  expect(chosen).toEqual([{ operation: 'declineUndo', ply: 4 }]);
});

test('playing on instead of answering closes the request without voting', () => {
  const { chosen } = mountVote(vote('answer', 1), 390);
  fireEvent.click(screen.getByTestId('play-on'));
  expect(chosen).toEqual([]);
  expect(shown('game-session-undo-request')).toBe(false);
  expect(shown('game-session-approve-undo')).toBe(false);
  expect(shown('game-session-decline-undo')).toBe(false);
});
