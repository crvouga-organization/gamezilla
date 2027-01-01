import { expect, test } from 'bun:test';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { assertGameSettings } from '@product/game-menu-client/game-settings';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsGameClient } from '@product/hearts-client/hearts-game-client';
import {
  heartsPreferences,
  heartsSettings,
} from '@product/hearts-client/hearts-preferences';
import {
  preferenceKv,
  type SavedPreferences,
} from '@product/hearts-client/hearts-saved-preferences';
import { encodeHearts } from '@product/hearts-shared/hearts-position';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { fireEvent } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

const CLUBS = '2C3C4C5C6C7C8C9CTCJCQCKCAC';
const MIXED = 'QS2H3H4H5H6H7H2C3C4C5C6C7C8C';
const OUT_OF_ORDER = '3C4C2C5C';
const LEADING = encodeHearts({
  deal: 4,
  phase: 'play',
  scores: [10, 20, 30, 40],
  lead: 0,
  plays: [],
  last: [0, 0, 0, 0],
});

async function board(
  saved: SavedPreferences,
  overrides: Partial<GameBoardProps>,
  played: string[] = []
) {
  const initialState: GameBoardProps = {
    position: heartsRules.initial(),
    orientation: 'white',
    interactive: true,
    sound: false,
    syncKey: 0,
    setup: null,
    hand: CLUBS,
    committed: [],
    commitment: null,
    testId: 'hearts',
    onAction: (action) => played.push(action),
  };
  const state = mergeProps(initialState, overrides);
  const view = renderBoard(
    () => (
      <HeartsBoard
        onBrowse={state.onBrowse}
        simulation={state.simulation}
        position={state.position}
        lastAction={state.lastAction}
        orientation={state.orientation}
        interactive={state.interactive}
        sound={state.sound}
        syncKey={state.syncKey}
        onAction={state.onAction}
        testId={state.testId}
        setup={state.setup}
        hand={state.hand}
        committed={state.committed}
        commitment={state.commitment}
        drawToAnswer={state.drawToAnswer}
        arrival={state.arrival}
        suggested={state.suggested}
      />
    ),
    { width: 390, height: 844 },
    preferenceKv(saved)
  );
  await Promise.resolve();
  await Promise.resolve();
  flush();
  return view;
}

function handOrder(): string[] {
  return [
    ...byTestId('hearts-hand').querySelectorAll<HTMLElement>('[data-card]'),
  ].map((card) => card.getAttribute('data-card') ?? '');
}

function buttonOf(testId: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    `[data-testid="${testId}"]`
  );
  if (button === null) throw new Error(`No element ${testId}`);
  return button;
}

const marked = (card: string) =>
  byTestId(`hearts-card-${card}`).querySelector('[data-hearts-points]')
    ?.textContent ?? null;

test("the game's client defines with its settings and shared preferences", () => {
  expect(heartsGameClient.id).toBe('hearts');
  expect(() => assertGameSettings('hearts', heartsSettings)).not.toThrow();
  expect(heartsSettings.rows.map((row) => row.key)).toEqual(['table', 'hand']);
  const games = Object.values(heartsPreferences).map(
    (preference) => preference.gameId
  );
  expect(new Set(games)).toEqual(new Set(['hearts']));
});

test('penalty points are marked on cards unless turned off', async () => {
  await board({}, { hand: MIXED });
  expect(marked('QS')).toBe('+13');
  expect(marked('2H')).toBe('+1');
  expect(marked('2C')).toBeNull();
});

test('turning penalty points off leaves the cards unmarked', async () => {
  await board({ penaltyMarks: false }, { hand: MIXED });
  expect(marked('QS')).toBeNull();
  expect(marked('2H')).toBeNull();
});

test('deal points are shown at each seat unless turned off', async () => {
  await board({}, { position: LEADING });
  expect(byTestId('hearts-seat-blue').textContent).toContain('This deal +0');
});

test('turning deal points off hides them from every seat', async () => {
  await board({ dealPoints: false }, { position: LEADING });
  expect(byTestId('hearts-seat-blue').textContent).toContain('Score 40');
  expect(byTestId('hearts-seat-blue').textContent).not.toContain('This deal');
});

test('cards that cannot be played go to the end of the hand unless turned off', async () => {
  const first = await board({}, { position: LEADING, hand: OUT_OF_ORDER });
  expect(handOrder()).toEqual(['2C', '3C', '4C', '5C']);
  first.unmount();
  await board(
    { playableFirst: false },
    {
      position: LEADING,
      hand: OUT_OF_ORDER,
    }
  );
  expect(handOrder()).toEqual(['3C', '4C', '2C', '5C']);
});

test('a card is played at once unless confirmation is on', async () => {
  const played: string[] = [];
  await board({}, { position: LEADING }, played);
  expect(document.querySelector('[data-testid="hearts-play"]')).toBeNull();
  fireEvent.click(byTestId('hearts-card-2C'));
  expect(played).toEqual(['2C']);
});

test('with confirmation on, a card is picked first and played at its table position', async () => {
  const played: string[] = [];
  await board({ confirmPlay: true }, { position: LEADING }, played);
  const play = () => buttonOf('hearts-play');
  expect(play().disabled).toBe(true);
  fireEvent.click(byTestId('hearts-card-2C'));
  flush();
  expect(played).toEqual([]);
  expect(byTestId('hearts-card-2C').getAttribute('aria-pressed')).toBe('true');
  expect(play().disabled).toBe(false);
  expect(play().textContent).toBe('Play 2♣');
  expect(play().getAttribute('aria-label')).toBe('Play 2♣');
  expect(play().getAttribute('aria-description')).toBe('Two of clubs chosen.');
  expect(play().closest('[data-position]')?.getAttribute('data-position')).toBe(
    'bottom'
  );
  fireEvent.click(play());
  expect(played).toEqual(['2C']);
});

test('with confirmation on, pressing the picked card again puts it back', async () => {
  const played: string[] = [];
  await board({ confirmPlay: true }, { position: LEADING }, played);
  fireEvent.click(byTestId('hearts-card-2C'));
  flush();
  fireEvent.click(byTestId('hearts-card-2C'));
  flush();
  expect(byTestId('hearts-card-2C').getAttribute('aria-pressed')).toBe('false');
  expect(buttonOf('hearts-play').disabled).toBe(true);
  expect(played).toEqual([]);
});

test('confirmation never changes how cards are passed', async () => {
  const played: string[] = [];
  await board({ confirmPlay: true }, {}, played);
  expect(document.querySelector('[data-testid="hearts-play"]')).toBeNull();
  for (const card of ['AC', 'KC', 'QC'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  flush();
  fireEvent.click(byTestId('hearts-pass'));
  expect(played).toEqual(['QCKCAC']);
});

test('forced cards play once unless confirmation takes priority', async () => {
  const actions: string[] = [];
  await board({ forced: true }, { position: LEADING }, actions);
  expect(actions).toEqual(['2C']);
  await board(
    { forced: true, confirmPlay: true },
    { position: LEADING },
    actions
  );
  expect(actions).toEqual(['2C']);
});
test('guide reads only played cards for remaining hearts and voids', async () => {
  const view = await board(
    { guide: true },
    { position: 'hearts:1:play:0,0,0,0:0:2C3C4C5C2D3D4D2H:-', hand: 'QS' }
  );
  fireEvent.click(view.getByText('Table guide'));
  const notes = view.getByRole('region', { name: 'Table guide' });
  expect(notes.tabIndex).toBe(0);
  expect(notes.textContent).toContain('12 remaining');
  expect(notes.textContent).not.toContain('is winning');
  expect(view.container.textContent).toContain('North is out of diamonds');
});

test('high cards first keeps suits together and sorts each suit', async () => {
  await board({ highFirst: true }, { hand: '2CACKSAS' });
  expect(handOrder()).toEqual(['AC', '2C', 'AS', 'KS']);
});

test('the table guide explains an unfinished trick using public cards only', async () => {
  const view = await board(
    { guide: true },
    {
      position: 'hearts:1:play:0,0,0,0:0:2C3C4C5C6DJD2H:-:jd',
      hand: null,
      interactive: false,
    }
  );
  fireEvent.click(view.getByText('Table guide'));
  const notes = view.getByRole('region', { name: 'Table guide' });
  expect(notes.textContent).toContain('Jack of diamonds is winning for South');
  expect(notes.textContent).toContain('-9 points so far');
  expect(notes.textContent).not.toContain('Queen of diamonds');
});
