import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GamePlayerChip,
  GamePlayerRail,
} from '@product/game-ui-client/game-player-rail';
import { cleanup, screen } from '@solidjs/testing-library';
import { renderUi } from './render';

afterEach(cleanup);

const RAIL_CSS = join(
  import.meta.dirname,
  '../../../play/game-ui-client/src/game-player-rail/game-player-rail.module.css'
);

function rule(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`no rule ${selector}`);
  const open = css.indexOf('{', start);
  return css.slice(open + 1, css.indexOf('}', open));
}

// regression: game-player-rail-name-breaks-mid-word
test('a long underscore name stays on one line and keeps the full name readable', () => {
  const name = 'jordan_plays_every_friday_night';
  const chipName = rule(
    readFileSync(RAIL_CSS, 'utf8'),
    '.chipName,\n.chipName > *'
  );
  expect(chipName).toContain('white-space: nowrap');
  expect(chipName).toContain('text-overflow: ellipsis');
  expect(chipName).toContain('overflow: hidden');
  expect(chipName).not.toContain('overflow-wrap: anywhere');
  renderUi(() => (
    <GamePlayerRail aria-label="Players">
      <GamePlayerChip name={name} />
      <GamePlayerChip name="avery" />
      <GamePlayerChip name="morgan" />
    </GamePlayerRail>
  ));
  const shown = screen.getByText(name);
  expect(shown.textContent).toBe(name);
  expect(shown.getAttribute('title')).toBe(name);
});

test('seat count attributes mark 3- and 4-player rails on initial mount without placeTestId', () => {
  renderUi(() => (
    <>
      <GamePlayerRail aria-label="Three seats" dataSet={{ testid: 'rail-3' }}>
        <GamePlayerChip name="a" />
        <GamePlayerChip name="b" />
        <GamePlayerChip name="c" />
      </GamePlayerRail>
      <GamePlayerRail aria-label="Four seats" dataSet={{ testid: 'rail-4' }}>
        <GamePlayerChip name="a" />
        <GamePlayerChip name="b" />
        <GamePlayerChip name="c" />
        <GamePlayerChip name="d" />
      </GamePlayerRail>
    </>
  ));
  const rail3 = screen.getByTestId('rail-3');
  expect(rail3.getAttribute('data-seats-3plus')).toBe('true');
  expect(rail3.getAttribute('data-seats-4plus')).toBeNull();
  const rail4 = screen.getByTestId('rail-4');
  expect(rail4.getAttribute('data-seats-3plus')).toBe('true');
  expect(rail4.getAttribute('data-seats-4plus')).toBe('true');
});
