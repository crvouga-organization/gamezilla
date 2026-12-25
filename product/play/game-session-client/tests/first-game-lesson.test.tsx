import { afterEach, expect, test } from 'bun:test';
import { settleLessonOffer } from '@libs/game-session-client-ts/use-first-game';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

const WIDTHS = [390, 1440] as const;

test.each(WIDTHS)(
  'at %ipx a first game against the computer offers its lesson in the bar',
  (width) => {
    let opened = 0;
    const lesson = {
      onLearn: () => {
        opened += 1;
      },
    };
    mountFrame(() => frameProps(lesson), width, 'vs-bot', true);
    fireEvent.click(screen.getByRole('button', { name: 'How to play' }));
    expect(opened).toBe(1);
    expect(screen.getByTestId('story-board')).toBeVisible();
  }
);

test.each(WIDTHS)('at %ipx a later game offers no lesson', (width) => {
  mountFrame(() => frameProps(), width, 'vs-bot', true);
  expect(screen.queryByRole('button', { name: 'How to play' })).toBeNull();
});

const NEW_GAME = { gameId: 'game', first: undefined, drawn: false } as const;
const OFFERED = { gameId: 'game', lesson: true };
const NOTHING = { gameId: 'game', lesson: false };

test('the first game of a kind offers its lesson until the game is left', () => {
  const newcomer = settleLessonOffer({ ...NEW_GAME, learned: false });
  expect(newcomer).toEqual(OFFERED);
  const cameBack = { ...NEW_GAME, first: 'game', learned: true };
  expect(settleLessonOffer(cameBack)).toEqual(OFFERED);
});

test('a later game and a lesson already begun offer nothing', () => {
  const later = { ...NEW_GAME, first: 'earlier', learned: false };
  expect(settleLessonOffer(later)).toEqual(NOTHING);
  const learned = { ...NEW_GAME, learned: true };
  expect(settleLessonOffer(learned)).toEqual(NOTHING);
});

test('a bar already drawn never gains the lesson afterwards', () => {
  const reading = { ...NEW_GAME, learned: undefined };
  expect(settleLessonOffer(reading)).toBeNull();
  expect(settleLessonOffer({ ...reading, drawn: true })).toEqual(NOTHING);
});
