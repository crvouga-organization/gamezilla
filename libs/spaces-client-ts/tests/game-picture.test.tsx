import { afterEach, expect, test } from 'bun:test';
import {
  GamePicture,
  loadGamePictures,
} from '@pkgs/collab-ui-client-ts/game-picture';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

const PHONE = { width: 390, height: 844 };

afterEach(cleanup);

function meanwhile(game: string): HTMLElement {
  const printed = document.createElement('i');
  printed.dataset['printed'] = game;
  return printed;
}

const picture = (page: Element) =>
  page.querySelector('[data-component="GameTile"]');

/** Another test in this package may have loaded the pictures already. */
async function beforeAnyPicture() {
  for (const path of Object.keys(require.cache))
    if (path.endsWith('/src/game-picture/index.tsx'))
      delete require.cache[path];
  return import('@pkgs/collab-ui-client-ts/game-picture');
}

test('a picture on its way holds its square, or shows the printed one', async () => {
  const fresh = await beforeAnyPicture();
  const { container } = render(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <fresh.GamePicture game="first" />
      <fresh.GamePicture game="second" meanwhile={meanwhile} />
    </TaskContext>
  ));
  expect(picture(container)).toBeNull();
  expect(container.querySelectorAll('[data-size="md"]')).toHaveLength(1);
  expect(container.querySelectorAll('[data-printed="second"]')).toHaveLength(1);

  await fresh.loadGamePictures();
  flush();
  expect(
    container.querySelectorAll('[data-component="GameTile"] svg')
  ).toHaveLength(2);
  expect(container.querySelector('[data-printed]')).toBeNull();
});

test('a picture already downloaded is whole on its first paint', async () => {
  await loadGamePictures();
  const { container } = render(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <GamePicture game="third" />
    </TaskContext>
  ));
  expect(picture(container)?.querySelector('svg')).not.toBeNull();
  expect(picture(container)?.getAttribute('data-size')).toBe('md');
});
