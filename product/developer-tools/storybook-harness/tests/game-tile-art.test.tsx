import { expect, test } from 'bun:test';
import {
  GAME_TILE_MOTIFS,
  GameEmblem,
  GameTile,
} from '@product/game-ui-client/game-tile';
import { For } from 'solid-js';
import { renderUi } from './render';

// regression: game-picker-board-art-replaced-with-emoji
test('each game has its own decorative board miniature in the picker', () => {
  const { container } = renderUi(() => (
    <For each={GAME_TILE_MOTIFS}>
      {(motif) => <GameTile motif={motif} size="xl" />}
    </For>
  ));
  const tiles = container.querySelectorAll('[data-component="GameTile"]');
  expect(tiles).toHaveLength(10);
  const drawings = new Set<string>();
  for (const tile of tiles) {
    expect(tile).toHaveAttribute('aria-hidden', 'true');
    const board = tile.querySelector('svg');
    if (!board)
      throw new Error(`Missing board for ${tile.getAttribute('data-motif')}`);
    expect(board.querySelectorAll('path, rect, circle').length).toBeGreaterThan(
      1
    );
    drawings.add(board.innerHTML);
  }
  expect(drawings.size).toBe(tiles.length);
});

test('game menus give each game a distinct decorative piece without a board', () => {
  const { container } = renderUi(() => (
    <For each={GAME_TILE_MOTIFS}>
      {(motif) => <GameEmblem motif={motif} size="lg" />}
    </For>
  ));
  const tiles = container.querySelectorAll('[data-component="GameTile"]');
  expect(tiles).toHaveLength(GAME_TILE_MOTIFS.length);
  const images = new Set<string>();
  for (const tile of tiles) {
    expect(tile).toHaveAttribute('aria-hidden', 'true');
    const piece = tile.querySelector('svg[data-art]');
    expect(piece).toHaveAttribute('aria-hidden', 'true');
    expect(tile.querySelector('img, image')).toBeNull();
    expect(piece?.querySelector('path, rect, circle')).toBeTruthy();
    if (piece) images.add(piece.innerHTML);
  }
  expect(images.size).toBe(GAME_TILE_MOTIFS.length);
});

test('an unregistered game keeps a decorative fallback without fetching an image', () => {
  const { container } = renderUi(() => <GameEmblem motif={undefined} />);
  const tile = container.querySelector('[data-component="GameTile"]');
  expect(tile).toHaveAttribute('aria-hidden', 'true');
  expect(tile?.querySelector('svg')).toBeTruthy();
  expect(tile?.querySelector('img')).toBeNull();
});
