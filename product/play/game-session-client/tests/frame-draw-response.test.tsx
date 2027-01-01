import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, playSeat, record } from './frame-fixture';
import { shown } from './frame-place-fixture';

afterEach(cleanup);

const by = { person: 'jordan-id', plainName: 'jordan' };
const offered = {
  ...FRAME_NO_PLAY,
  canResign: true,
  drawOffered: true,
  canAnswerDraw: true,
  drawOfferer: by,
};

test.each([390, 1440] as const)(
  'at %ipx a draw leaves both choices in reach and resignation behind confirmation',
  (width) => {
    const [pending, setPending] = createSignal(true);
    const chosen: unknown[] = [];
    mountFrame(
      () =>
        frameProps({
          play: pending()
            ? {
                ...offered,
                drawVotes: { agreed: 1, total: 2 },
                away: { ...by, twoSided: true },
                canClaimWin: true,
              }
            : { ...FRAME_NO_PLAY, canResign: true, canOfferDraw: true },
          onChoose: async (choice) => {
            chosen.push(choice);
          },
        }),
      width
    );
    const line = screen.getByTestId('game-session-draw-offer');
    expect(line).toHaveTextContent('jordan offered you a draw. 1/2 agreed.');
    expect(line).toHaveTextContent('A move cancels the offer.');
    expect(screen.getByRole('button', { name: 'Accept draw' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Decline draw' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Resign' })).toBeNull();
    expect(shown('game-session-claim-win')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(screen.getByTestId('game-session-resign'));
    expect(screen.getByTestId('game-session-resign-confirm')).toBeVisible();
    expect(chosen).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Keep playing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decline draw' }));
    expect(chosen).toEqual([{ operation: 'reject' }]);
    setPending(false);
    flush();
    expect(shown('game-session-draw-offer')).toBe(false);
    expect(shown('game-session-agree')).toBe(false);
    expect(shown('game-session-reject')).toBe(false);
    expect(screen.getByRole('button', { name: 'Resign' })).toBeVisible();
    expect(shown('story-board')).toBe(true);
  }
);

test('the four-player vote stays visible after accepting until the offer clears', () => {
  const [agreed, setAgreed] = createSignal(2);
  const chosen: unknown[] = [];
  mountFrame(() =>
    frameProps({
      sides: ['white', 'black', 'red', 'blue'],
      table: {
        shape: 'rail',
        near: playSeat('white', 'avery'),
        others: [
          playSeat('black', 'jordan'),
          playSeat('red', 'morgan'),
          playSeat('blue', 'robin'),
        ],
      },
      play: {
        ...offered,
        canAnswerDraw: agreed() === 2,
        drawVotes: { agreed: agreed(), total: 4 },
      },
      onChoose: async (choice) => {
        chosen.push(choice);
        setAgreed(3);
      },
    })
  );
  const line = () => screen.getByTestId('game-session-draw-offer');
  expect(line()).toHaveTextContent('2/4 agreed');
  fireEvent.click(screen.getByRole('button', { name: 'Accept draw' }));
  flush();
  expect(chosen).toEqual([{ operation: 'agree' }]);
  expect(line()).toHaveTextContent('jordan offered a draw. 3/4 agreed.');
  expect(shown('game-session-agree')).toBe(false);
  expect(shown('game-session-reject')).toBe(false);
  expect(shown('story-board')).toBe(true);
});

test('a game without turns never says a move cancels the offer', () => {
  mountFrame(() =>
    frameProps({ play: offered, record: record([], { turns: false }) })
  );
  expect(screen.getByTestId('game-session-draw-offer')).not.toHaveTextContent(
    'move'
  );
});
