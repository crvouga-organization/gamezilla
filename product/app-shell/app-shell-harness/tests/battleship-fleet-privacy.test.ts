import { describe, expect, test } from 'bun:test';
import {
  battleshipFleetsSeenBeyondShots,
  fireBattleshipShot,
} from '@product/app-shell-harness/battleship-journey';
import {
  boardsShownIn,
  fleetSeenBeyondShots,
  wholeFleetShown,
} from '@product/battleship-harness/battleship-boards-shown';
import { journeyDiagnosticDriver } from './journey-diagnostic-driver';

const BOARD = 'multiplayer-board';

type Cell = { readonly tone: string; readonly label: string };

function button(view: 'own' | 'target', cell: string, shown: Cell): string {
  return `<button data-testid="${BOARD}-${view}-${cell}" data-tone="${shown.tone}" aria-label="${shown.label}" aria-disabled="true">x</button>`;
}

const FLEET: Readonly<Record<string, string>> = {
  a1: 'carrier',
  b1: 'carrier',
  c1: 'carrier',
  d1: 'carrier',
  e1: 'carrier',
  a2: 'battleship',
  b2: 'battleship',
  c2: 'battleship',
  d2: 'battleship',
  f1: 'cruiser',
  g1: 'cruiser',
  h1: 'cruiser',
  f2: 'submarine',
  g2: 'submarine',
  h2: 'submarine',
  i1: 'destroyer',
  i2: 'destroyer',
};

function ownHtml(): string {
  return Object.entries(FLEET)
    .map(([cell, ship]) =>
      button('own', cell, { tone: 'occupied', label: `${cell}: your ${ship}` })
    )
    .join('');
}

function screen(target: Readonly<Record<string, Cell>>, extra = ''): string {
  return (
    ownHtml() +
    Object.entries(target)
      .map(([cell, shown]) => button('target', cell, shown))
      .join('') +
    extra
  );
}

const rival = boardsShownIn(ownHtml(), BOARD).own;

describe('what a Battleship screen shows of the rival fleet', () => {
  test('a screen with its own whole fleet reads as one', () => {
    expect(wholeFleetShown(rival)).toBe(true);
  });

  test('marks the viewer’s shots found are not seen beyond them', () => {
    const html = screen({
      a1: { tone: 'alert', label: 'A1: hit' },
      j9: { tone: 'quiet', label: 'J9: miss' },
      b1: { tone: 'open', label: 'Fire at B1' },
    });
    expect(
      fleetSeenBeyondShots({
        viewerHtml: html,
        viewer: boardsShownIn(html, BOARD),
        rivalOwn: rival,
      })
    ).toBe(0);
  });

  test('a targeting cell drawn as a ship no shot struck is seen', () => {
    const html = screen({
      b1: { tone: 'occupied', label: 'B1' },
      c1: { tone: 'open', label: 'C1: the carrier' },
    });
    expect(
      fleetSeenBeyondShots({
        viewerHtml: html,
        viewer: boardsShownIn(html, BOARD),
        rivalOwn: rival,
      })
    ).toBe(2);
  });

  test('a placement of an unsunk rival ship anywhere on the screen is seen', () => {
    const html = screen({}, '<div data-setup="fleet:cruiser@f1h"></div>');
    expect(
      fleetSeenBeyondShots({
        viewerHtml: html,
        viewer: { ...boardsShownIn(html, BOARD), own: {} },
        rivalOwn: rival,
      })
    ).toBe(1);
  });
});

test('a wide board and a phone on Targeting check both fleets without changing views', async () => {
  const wide = journeyDiagnosticDriver({
    html: screen({ a1: { tone: 'alert', label: 'A1: hit' } }),
    visible: [BOARD, BOARD + '-own-key'],
    texts: { [BOARD + '-own-key']: 'Ship Miss Hit Sunk' },
    captions: {},
  });
  const phone = journeyDiagnosticDriver({
    html: screen({ b1: { tone: 'occupied', label: 'B1: carrier' } }),
    visible: [BOARD, BOARD + '-view-own'],
    texts: { [BOARD + '-view-own']: 'Your fleet' },
    captions: {},
  });
  const seen = await battleshipFleetsSeenBeyondShots({
    act: (_name, read) => read(wide.ui),
    actAsGuest: (_name, read) => read(phone.ui),
  });
  expect(seen).toEqual({ host: 0, guest: 1 });
  expect(wide.taps).toEqual([]);
  expect(phone.taps).toEqual([]);
});

test('the next captain waits for the target panel before firing once', async () => {
  const { ui } = journeyDiagnosticDriver({
    html: null,
    visible: [],
    texts: {},
    captions: {},
  });
  const events: string[] = [];
  const get = ui.get.bind(ui);
  ui.get = (id) => ({
    ...get(id),
    wait: async (state) => {
      events.push(`${id} ${state}`);
    },
    key: async (key) => {
      events.push(`${id} ${key}`);
    },
  });
  await fireBattleshipShot(ui, 'a2');
  expect(events).toEqual([
    'multiplayer-board-confirmation visible',
    'multiplayer-board-target-a2 enabled',
    'multiplayer-board-target-a2 enter',
    'multiplayer-board-lock-on visible',
    'multiplayer-board-lock-on hidden',
  ]);
});
