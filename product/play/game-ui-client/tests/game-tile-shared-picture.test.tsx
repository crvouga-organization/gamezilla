import { afterEach, expect, test } from 'bun:test';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  GAME_TILE_MOTIFS,
  GameEmblem,
  GameTile,
  type GameTileMotif,
  type GameTileSize,
} from '@product/game-ui-client/game-tile';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, For, flush } from 'solid-js';

afterEach(cleanup);

const sizes: readonly GameTileSize[] = ['md', 'lg', 'xl', 'hero', 'cover'];

test.each(GAME_TILE_MOTIFS)(
  '%s keeps its inline shapes and colors at every size under both themes',
  (motif) => {
    const { container } = render(() => (
      <For each={['light', 'dark'] as const}>
        {(scheme) => (
          <ThemeProvider
            colorScheme={scheme}
            fixedLayout={{ width: 390, height: 844 }}
          >
            <GameEmblem motif={motif} />
            <For each={sizes}>
              {(size) => <GameTile motif={motif} size={size} />}
            </For>
          </ThemeProvider>
        )}
      </For>
    ));
    const graphics = Array.from(
      container.querySelectorAll('svg[data-art]'),
      (image) => image.outerHTML
    );
    expect(graphics).toHaveLength((sizes.length + 1) * 2);
    expect(new Set(graphics).size).toBe(1);
    expect(container.querySelector('img, image, canvas, svg text')).toBeNull();
  }
);

test('resizing and revisiting a tile never replaces its vectors with a raster image', async () => {
  const [size, resize] = createSignal<GameTileSize>('md');
  const { container } = render(() => <GameTile motif="discs" size={size()} />);
  const svg = container.querySelector('svg[data-art]');
  expect(svg).not.toBeNull();
  for (const next of sizes) {
    resize(next);
    await Promise.resolve();
    flush();
    expect(
      container.querySelector('[data-size]')?.getAttribute('data-size')
    ).toBe(next);
    expect(container.querySelector('svg[data-art]')).toBe(svg);
    expect(container.querySelector('img, canvas')).toBeNull();
  }
});

test('a reused row swaps its artwork immediately and clears it for unknown games', () => {
  const [motif, change] = createSignal<GameTileMotif | undefined>('checkered');
  const { container } = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameTile motif={motif()} />
    </ThemeProvider>
  ));
  const picture = () =>
    container.querySelector('[data-art]')?.getAttribute('data-art');
  expect(picture()).toBe('chess');
  change('fleet');
  flush();
  expect(picture()).toBe('battleship');
  change(undefined);
  flush();
  expect(picture()).toBeUndefined();
  expect(container.querySelectorAll('svg')).toHaveLength(1);
});
