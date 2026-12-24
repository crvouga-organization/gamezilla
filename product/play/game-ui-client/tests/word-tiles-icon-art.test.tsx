import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { cleanup } from '@solidjs/testing-library';
import { Letters } from '../src/game-tile/puzzle-art';

afterEach(cleanup);

test('Word Tiles landing icon draws C/A/T tiles as vector paths without SVG text nodes', () => {
  const view = render(() => (
    <svg viewBox="0 0 40 40">
      <Letters />
    </svg>
  ));

  expect(view.container.querySelectorAll('text').length).toBe(0);
  expect(
    view.container.querySelectorAll('rect[data-state="committed"]').length
  ).toBe(3);
  expect(
    view.container.querySelectorAll('rect[data-state="empty"]').length
  ).toBe(6);
  expect(
    view.container.querySelectorAll('g[fill="var(--word-ink)"] path').length
  ).toBe(6);
});
