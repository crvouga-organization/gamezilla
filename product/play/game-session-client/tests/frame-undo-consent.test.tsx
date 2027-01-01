import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { FramePlay } from '@product/game-session-client/game-frame-view-types';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, playSeat, record } from './frame-fixture';
import { shown } from './frame-place-fixture';

afterEach(cleanup);

type Undo = NonNullable<FramePlay['undo']>;
const vote = (action: Undo['action'], accepted: number, total = 4): Undo => ({
  action,
  accepted,
  total,
  ply: 4,
  requester: action === 'withdraw' ? 'avery-id' : 'jordan-id',
});

function mountVote(initial: Undo, width: 390 | 1440) {
  const chosen: unknown[] = [];
  const [undo, setUndo] = createSignal<Undo | undefined>(initial);
  mountFrame(
    () =>
      frameProps({
        sides:
          initial.total === 4
            ? ['white', 'black', 'red', 'blue']
            : ['white', 'black'],
        table: {
          shape: 'strip',
          near: playSeat('white', 'avery', { deciding: true }),
          others: [
            playSeat('black', 'jordan'),
            ...(initial.total === 4
              ? [playSeat('red', 'morgan'), playSeat('blue', 'robin')]
              : []),
          ],
        },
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
        onChoose: async (input) => {
          chosen.push(input);
        },
      }),
    width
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
    const actions = screen.getByRole('group', { name: 'Game actions' });
    expect(actions).toHaveAttribute('data-offer-pending', 'true');
    expect(shown('game-session-approve-undo')).toBe(false);
    expect(
      screen.getByTestId('game-session-undo-request').textContent
    ).toContain('1/4 agreed');
    expect(shown('game-session-resign')).toBe(false);
    expect(shown('game-session-commands')).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-withdraw-undo'));
    expect(chosen.at(-1)).toEqual({ operation: 'withdrawUndo', ply: 4 });
    setUndo(undefined);
    flush();
    expect(shown('game-session-withdraw-undo')).toBe(false);
    expect(actions).toHaveAttribute('data-offer-pending', 'false');
    expect(screen.getByRole('button', { name: 'Resign' })).toBeVisible();
  }
);

test.each([390, 1440] as const)(
  'at %ipx approving shows progress until play resumes and leaves the board usable',
  (width) => {
    const { chosen, setUndo } = mountVote(vote('answer', 1), width);
    const line = () => screen.getByTestId('game-session-undo-request');
    expect(line()).toHaveTextContent('jordan');
    expect(line()).toHaveTextContent('undo the last move');
    expect(line()).toHaveTextContent('1/4 agreed');
    expect(line().textContent).toContain('Moving cancels');
    expect(shown('game-session-resign')).toBe(false);
    expect(shown('game-session-resign-now')).toBe(false);
    expect(shown('game-session-commands')).toBe(true);
    expect(shown('story-board')).toBe(true);
    expect(shown('game-session-withdraw-undo')).toBe(false);
    expect(shown('game-session-decline-undo')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Approve takeback' }));
    expect(chosen).toEqual([{ operation: 'approveUndo', ply: 4 }]);
    setUndo(vote('waiting', 2));
    flush();
    expect(line().textContent).toContain('2/4 agreed');
    expect(line()).toHaveTextContent('jordan');
    expect(shown('game-session-approve-undo')).toBe(false);
    expect(shown('game-session-decline-undo')).toBe(false);
    expect(shown('story-board')).toBe(true);
    fireEvent.click(screen.getByTestId('play-on'));
    expect(shown('game-session-undo-request')).toBe(false);
    expect(shown('game-session-status')).toBe(true);
    expect(screen.getByRole('button', { name: 'Resign' })).toBeVisible();
  }
);

test('declining a two-player request restores the usual commands', () => {
  const { chosen, setUndo } = mountVote(vote('answer', 1, 2), 390);
  expect(screen.getByTestId('game-session-undo-request')).toHaveTextContent(
    '1/2 agreed'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Decline takeback' }));
  expect(chosen).toEqual([{ operation: 'declineUndo', ply: 4 }]);
  setUndo(undefined);
  flush();
  expect(shown('game-session-approve-undo')).toBe(false);
  expect(screen.getByRole('button', { name: 'Resign' })).toBeVisible();
});

test('playing on instead of answering closes the request without voting', () => {
  const { chosen } = mountVote(vote('answer', 1), 390);
  fireEvent.click(screen.getByTestId('play-on'));
  expect(chosen).toEqual([]);
  expect(shown('game-session-undo-request')).toBe(false);
  expect(shown('game-session-approve-undo')).toBe(false);
  expect(shown('game-session-decline-undo')).toBe(false);
});
