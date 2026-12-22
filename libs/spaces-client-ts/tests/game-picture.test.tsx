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
      <GamePicture game="first" />
      <GamePicture game="second" meanwhile={meanwhile} />
    </>
  ));
  expect(picture(container)).toBeNull();
  expect(container.querySelectorAll('[data-size="md"]')).toHaveLength(1);
  expect(container.querySelectorAll('[data-printed="second"]')).toHaveLength(1);

  await loadGamePictures();
  flush();
  expect(
    container.querySelectorAll('[data-component="GameTile"] svg')
  ).toHaveLength(2);
  expect(container.querySelector('[data-printed]')).toBeNull();
});

test('a picture already downloaded is whole on its first paint', async () => {
  await loadGamePictures();
  const { container } = render(() => <GamePicture game="third" />);
  expect(picture(container)?.querySelector('svg')).not.toBeNull();
  expect(picture(container)?.getAttribute('data-size')).toBe('md');
});
