import { afterEach, expect, test } from 'bun:test';
import {
  GamePicture,
  loadGamePictures,
} from '@pkgs/collab-ui-client-ts/game-picture';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function meanwhile(game: string): HTMLElement {
  const printed = document.createElement('i');
  printed.dataset['printed'] = game;
  return printed;
}

const picture = (page: Element) =>
  page.querySelector('[data-component="GameTile"]');

test('a picture on its way holds its square, or shows the printed one', async () => {
  const { container } = render(() => (
    <>
      <GamePicture game="chess" size="cover" />
      <GamePicture game="hearts" size="cover" meanwhile={meanwhile} />
    </>
  ));
  expect(picture(container)).toBeNull();
  expect(container.querySelectorAll('[data-size="cover"]')).toHaveLength(1);
  expect(container.querySelectorAll('[data-printed="hearts"]')).toHaveLength(1);

  await loadGamePictures();
  flush();
  const drawn = [...container.querySelectorAll('[data-component="GameTile"]')];
  expect(drawn.map((tile) => tile.getAttribute('data-motif'))).toEqual([
    'checkered',
    'cards',
  ]);
  expect(container.querySelector('[data-printed]')).toBeNull();
});

test('a picture already downloaded is whole on its first paint', async () => {
  await loadGamePictures();
  const { container } = render(() => <GamePicture game="sokoban" />);
  expect(picture(container)?.querySelector('svg')).not.toBeNull();
  expect(picture(container)?.getAttribute('data-size')).toBe('md');
});
