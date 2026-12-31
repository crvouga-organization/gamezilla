import { afterEach, expect, test } from 'bun:test';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { mountSpaceGames } from './space-games-menu';
import { SAMPLE_GAMES } from './space-home-games';

afterEach(cleanup);

const HOST_ID = '22222222-2222-4222-8222-222222222222';

function puzzleGame(): GameClientDefinition {
  const game = SAMPLE_GAMES.find(({ id }) => id === 'example-puzzle');
  if (game === undefined) throw new Error('the sample games have a puzzle');
  return game;
}

const DECIDED_BY_THE_HOST = [
  {
    control: 'dummy-open-puzzles',
    answer: Handles.spaceHostLeads,
    words: 'The host leads this space. You follow along.',
  },
  {
    control: 'dummy-back-to-games',
    answer: Handles.spaceHostChoosesGame,
    words: 'The host picks the game for this space.',
  },
] as const;

// regression: a-guest-was-told-only-once-that-the-host-leads
test.each(DECIDED_BY_THE_HOST)(
  'every tap on $control by a guest is answered',
  async ({ control, answer, words }) => {
    const { room } = await mountSpaceGames({
      online: true,
      game: puzzleGame(),
      openedBy: HOST_ID,
    });
    const before = new Set<Element | null>([null]);
    for (const _tap of ['first', 'second', 'third']) {
      fireEvent.click(await screen.findByTestId(control));
      flush();
      const told = screen.getByText(words).closest(`[data-testid="${answer}"]`);
      expect(before.has(told)).toBe(false);
      before.add(told);
    }
    expect(room.selections).toEqual([]);
    expect(screen.getByTestId('opened-example-puzzle-choices')).toBeTruthy();
  }
);
