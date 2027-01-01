import { expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createSolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsGameClient } from '@product/hearts-client/hearts-game-client';
import { heartsGameShared } from '@product/hearts-shared/hearts-game';
import {
  encodeHearts,
  INITIAL_HEARTS,
} from '@product/hearts-shared/hearts-position';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { MATCHED_HEARTS_RULES } from '@product/hearts-shared/hearts-variants';
import { fireEvent } from '@solidjs/testing-library';
import { mergeProps } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

const CLUBS = '2C3C4C5C6C7C8C9CTCJCQCKCAC';
const HOLD_START = encodeHearts({
  deal: 4,
  phase: 'play',
  scores: [10, 20, 30, 40],
  lead: 0,
  plays: [],
  last: [0, 0, 0, 0],
});

function board(overrides: Partial<GameBoardProps>, played: string[] = []) {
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
  return renderBoard(() => (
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
  ));
}

const disabled = (card: string) =>
  byTestId(`hearts-card-${card}`).getAttribute('aria-disabled') === 'true';

function passButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    '[data-testid="hearts-pass"]'
  );
  if (button === null) throw new Error('No element hearts-pass');
  return button;
}

await prefetchDeferred();

test('the viewer sits nearest, named as their own seat, with every seat around the table', () => {
  board({ orientation: 'red' });
  expect(byTestId('hearts-seat-red').getAttribute('data-position')).toBe(
    'bottom'
  );
  expect(byTestId('hearts-seat-red').getAttribute('aria-label')).toBe(
    'North (you)'
  );
  expect(byTestId('hearts-seat-blue').getAttribute('data-position')).toBe(
    'left'
  );
  expect(byTestId('hearts-seat-white').getAttribute('data-position')).toBe(
    'top'
  );
  expect(byTestId('hearts-seat-black').getAttribute('data-position')).toBe(
    'right'
  );
});

test("a watcher sees the table, every seat's hand size and score, and no hand", () => {
  board({ hand: null, position: HOLD_START, interactive: false });
  // regression: hearts-empty-hand-toolbar
  expect(document.querySelector('[data-testid="hearts-hand"]')).toBeNull();
  expect(byTestId('hearts-seat-white').getAttribute('aria-label')).toBe(
    'South'
  );
  expect(byTestId('hearts-seat-blue').textContent).toContain('13 cards');
  expect(byTestId('hearts-seat-blue').textContent).toContain('Score 40');
});

test('only the cards the rules allow can be played; the two of clubs leads', () => {
  const played: string[] = [];
  board({ position: HOLD_START }, played);
  expect(disabled('2C')).toBe(false);
  expect(disabled('3C')).toBe(true);
  fireEvent.click(byTestId('hearts-card-3C'));
  expect(played).toEqual([]);
  fireEvent.click(byTestId('hearts-card-2C'));
  expect(played).toEqual(['2C']);
});

test('open rules let the queen lead and explain why hearts still cannot lead', () => {
  const position = encodeHearts({
    ...INITIAL_HEARTS,
    phase: 'play',
    lead: 0,
    rules: { ...MATCHED_HEARTS_RULES, breaking: 'open' },
  });
  const played: string[] = [];
  board({ position, hand: '3C6CAC2D7DJDKD2SQSAS4H5HKH' }, played);
  const heart = byTestId('hearts-card-4H');
  expect(disabled('4H')).toBe(true);
  const id = heart.getAttribute('aria-describedby');
  expect(document.getElementById(id ?? '')?.textContent).toBe(
    'Hearts are not broken yet. Lead another suit.'
  );
  expect(disabled('QS')).toBe(false);
  fireEvent.click(byTestId('hearts-card-QS'));
  expect(played).toEqual(['QS']);
});

test('three cards are chosen, then passed together; passing progress shows who has passed, never what', () => {
  const played: string[] = [];
  board({ committed: ['black'] }, played);
  expect(byTestId('hearts-seat-black').textContent).toContain('Passed');
  expect(byTestId('hearts-seat-red').textContent).toContain('Choosing');
  const pass = passButton;
  expect(pass().disabled).toBe(true);
  for (const card of ['AC', 'KC', 'QC'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  fireEvent.click(byTestId('hearts-card-JC'));
  expect(byTestId('hearts-card-JC').getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(pass());
  expect(played).toEqual(['QCKCAC']);
});

test('once passed, the cards stay chosen and nothing more can be passed', () => {
  board({ commitment: 'QCKCAC', committed: ['white'] });
  expect(byTestId('hearts-card-QC').getAttribute('aria-pressed')).toBe('true');
  expect(disabled('2C')).toBe(true);
  expect(document.querySelector('[data-testid="hearts-pass"]')).toBeNull();
  expect(byTestId('hearts-center').textContent).toContain(
    'Waiting for every player to pass'
  );
});

test('the game automation passes three dealt cards once the hand becomes interactive', async () => {
  const played: string[] = [];
  const time = createHarnessClock();
  const Board = heartsGameClient.presentation.Board;
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  const [interactive, setInteractive] = createSignal(false);
  const driver = createSolidDomDriver({
    clock: time.clock,
    pump: async () => {
      time.clock.advance(1);
      setInteractive(true);
      flush();
    },
    harness: {
      createRoot: () => () => (
        <I18nProvider i18n={i18n}>
          <ClockProvider clock={time.clock} timers={time.timers}>
            <TaskContext scope="content">
              <Board
                position={heartsRules.initial()}
                orientation="white"
                interactive={interactive()}
                sound={false}
                syncKey={0}
                hand="4CJCAC2D6DTDQD6SJSQS6H9HAH"
                committed={[]}
                commitment={null}
                setup={null}
                testId="board"
                onAction={(action) => played.push(action)}
              />
            </TaskContext>
          </ClockProvider>
        </I18nProvider>
      ),
    },
  });
  try {
    await driver.launch();
    expect(await driver.get('board-card-4C').attribute('aria-disabled')).toBe(
      'true'
    );
    await heartsGameShared.automation.turns.perform(driver, 'board', '4CJCAC');
    expect(played).toEqual(['4CJCAC']);
  } finally {
    await driver.close();
  }
});

test('the presentation names the game, its seats and its ending', () => {
  const presentation = heartsGameClient.presentation;
  expect(heartsGameClient.id).toBe('hearts');
  expect(presentation.name()).toBe('Hearts');
  expect(presentation.canFlip).toBe(false);
  expect(presentation.SetupBoard).toBeUndefined();
  expect(GAME_SIDES.map((side) => presentation.sideLabel(side))).toEqual([
    'South',
    'West',
    'North',
    'East',
  ]);
  expect(presentation.endingLabel('lowest score')).toBe('the lowest score');
  expect(presentation.endingDescription('lowest score')).toBe(
    'A score reached 100, and the lowest score wins.'
  );
});
