import { afterEach, expect, test } from 'bun:test';
import { labelInName } from '@platform/a11y-shared/name-rules';
import WordTileBoardExample from '@platform/game-board-ui-client/word-tile-board/word-tile-board.example';
import { GameTile } from '@platform/game-ui-client/game-tile';
import paint from '@platform/game-ui-client/game-tile/game-tile.module.css';
import { SpaceLauncher } from '@platform/space-ui-client/space-launcher';
import { cleanup, screen } from '@solidjs/testing-library';
import { renderUi } from './render';
import { HOST_CAN } from './space-test-fixtures';

afterEach(cleanup);

test('Word Tiles artwork stays decorative and resolves its own materials beside another icon', () => {
  const { container } = renderUi(() => (
    <>
      <GameTile motif="letters" size="md" />
      <GameTile motif="letters" size="hero" />
    </>
  ));
  const icons = container.querySelectorAll('[data-component="GameTile"]');
  expect(icons).toHaveLength(2);
  const ids = new Set<string>();
  for (const icon of icons) {
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.querySelectorAll('svg text')).toHaveLength(0);
    expect(icon.querySelectorAll('rect[data-state="committed"]')).toHaveLength(
      3
    );
    expect(
      icon.querySelectorAll('g[fill="var(--word-ink)"] path')
    ).toHaveLength(6);
    for (const gradient of icon.querySelectorAll('linearGradient')) {
      expect(ids.has(gradient.id)).toBe(false);
      ids.add(gradient.id);
    }
    for (const piece of icon.querySelectorAll('[fill^="url(#"]')) {
      const id = piece.getAttribute('fill')?.slice(5, -1);
      expect(icon.querySelector(`[id="${id}"]`)).not.toBeNull();
    }
  }
});

test('Word Tiles artwork, board and rack share their palette and square geometry', () => {
  const { container } = renderUi(() => (
    <>
      <WordTileBoardExample />
      <GameTile motif="letters" />
    </>
  ));
  for (const selector of [
    '[data-component="WordTileBoard"]',
    '[data-component="TileRack"]',
    '[data-motif="letters"] svg > g',
  ]) {
    expect(container.querySelector(selector)).toHaveClass(
      paint['wordSurface'] ?? ''
    );
  }
  const art = container.querySelector('[data-motif="letters"]');
  expect(art?.querySelectorAll('rect[data-state]')).toHaveLength(9);
  for (const kind of [
    '[data-state="committed"]',
    ...['DL', 'DW', 'TL', 'TW'].map((bonus) => `[data-square="${bonus}"]`),
  ]) {
    expect(art?.querySelector(kind)).toHaveClass(paint['wordSquare'] ?? '');
    expect(container.querySelector(`[data-cell]${kind}`)).toHaveClass(
      paint['wordSquare'] ?? ''
    );
  }
});

test('the launcher names the Word Tiles game and its player count beside the letter illustration', () => {
  renderUi(() => (
    <SpaceLauncher
      can={HOST_CAN}
      hostName="bob"
      present={2}
      games={[
        {
          key: 'word-tiles',
          name: 'Word Tiles',
          players: { counts: [2, 3, 4], bots: false },
        },
      ]}
      onChoose={() => {}}
    />
  ));
  const game = screen.getByRole('button', { name: 'Word Tiles 2–4 players' });
  const tile = game.querySelector('[data-motif="letters"] svg');
  expect(tile?.querySelectorAll('text')).toHaveLength(0);
  expect(tile?.querySelectorAll('rect[data-state="committed"]')).toHaveLength(
    3
  );
  expect(tile?.querySelectorAll('g[fill="var(--word-ink)"] path')).toHaveLength(
    6
  );
  expect(labelInName.applicable(game)).toBe(true);
  expect(labelInName.passes(game)).toBe(true);
});
