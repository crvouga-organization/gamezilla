import { afterEach, expect, test } from 'bun:test';
import { printedPicture } from '@libs/app-root-client-ts/printed-picture';

afterEach(() => document.body.replaceChildren());

const board = (game: string) =>
  `<button data-game="${game}"><span data-component="GameTile"><svg data-art="${game}"></svg></span></button>`;

test('the printed board is copied for its own game and left in place', () => {
  document.body.innerHTML = `<div data-fresh-landing-shell="compact">${board('chess')}${board('hearts')}</div>`;
  const copy = printedPicture('hearts');
  if (!(copy instanceof Element)) throw new Error('Expected a copied board');
  expect(copy.isConnected).toBe(false);
  expect(copy.querySelector('svg')?.getAttribute('data-art')).toBe('hearts');
  expect(document.querySelectorAll('[data-art]')).toHaveLength(2);
});

test('nothing is copied once the printed page has gone', () => {
  document.body.innerHTML = `<div id="root">${board('chess')}</div>`;
  expect(printedPicture('chess')).toBeUndefined();
});
