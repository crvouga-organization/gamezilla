import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { notebookKey } from '../src/analysis-notebook';
import {
  type AnalysisSource,
  createAnalysisLine,
} from '../src/companion-analysis';
import { PracticeBoard } from '../src/companion-analysis-board';

afterEach(cleanup);

const source: AnalysisSource = {
  viewer: 'white',
  suggest: () => null,
  game: {
    Board: (props) => (
      <Narrative purpose="metadata">{props.position}</Narrative>
    ),
    canFlip: false,
    sideLabel: (side) => side,
    endingDescription: (reason) => reason,
  },
  moves: [{ action: 'a', before: 'start', after: 'a', label: 'A' }],
  rules: {
    initial: () => 'start',
    legal: () => ['a', 'b'],
    play: (position, action) => ({
      position: position + action,
      label: action.toUpperCase(),
      history: '',
      turn: position === 'start' ? 'black' : 'white',
      winner: null,
      reason: null,
    }),
  },
};

function mount(kv = new KvImplInMemory(), bots?: AnalysisSource['bots']) {
  const ids = createHarnessIds('practice-board');
  const { clock, timers } = createHarnessClock();
  const line = present(
    createAnalysisLine(
      { ...source, bots, notebook: { owner: 'alice', record: 'one' } },
      0,
      () => null
    ),
    'First move'
  );
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="task" viewport={{ width: 320, height: 454 }}>
        <KvProvider value={kv}>
          <IdProvider random={ids.random} createId={ids.createId}>
            <PracticeBoard
              original={line}
              rootSide="white"
              flipped={false}
              restore={line.restore}
              onFlip={() => undefined}
            />
          </IdProvider>
        </KvProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return line;
}

function click(name: string) {
  fireEvent.click(screen.getByTestId('companion-' + name));
  flush();
}

test('computer practice starts directly at the opening and uses the current turn inside a branch', () => {
  const line = mount(undefined, {
    choose: () => 'a',
    difficulties: ['easy', 'medium', 'hard'],
  });
  expect(screen.queryByTestId('companion-practice-open')).toBeNull();
  click('opponent-start');
  expect(screen.getByTestId('companion-opponent-seat-white')).toHaveFocus();
  click('opponent-hard');
  click('opponent-stop');
  expect(screen.getByTestId('companion-opponent-start')).toHaveFocus();
  expect(line.play('a')).toBe(true);
  flush();
  expect(line.play('b')).toBe(true);
  flush();
  click('analysis-undo');
  expect(screen.queryByTestId('companion-opponent-start')).toBeNull();
  click('practice-open');
  const dialog = screen.getByRole('dialog', { name: 'Practice' });
  expect(dialog).toContainElement(
    screen.getByRole('button', { name: 'Play computer from here' })
  );
  click('opponent-start');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('companion-opponent-seat-black')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(screen.getByTestId('companion-opponent-hard')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(screen.getByText('starta')).toBeVisible();
  click('practice-open');
  expect(screen.queryByTestId('companion-opponent-start')).toBeNull();
  click('practice-close');
  click('opponent-stop');
  expect(screen.getByTestId('companion-practice-open')).toHaveFocus();
  expect(screen.getByText('starta')).toBeVisible();
  click('analysis-next');
  expect(screen.getByText('startab')).toBeVisible();
});

test('a due exercise opened without a branch returns to the saved lines control', async () => {
  const kv = new KvImplInMemory();
  const scope = JSON.stringify(['alice', 'one']);
  await kv.put(notebookKey(scope), {
    [asKeyword('game.analysis/variations')]: {
      [scope]: [
        {
          index: 0,
          before: 'start',
          actions: ['b'],
          practice: { white: { due: 0, last: 0, streak: 1, misses: 0 } },
        },
      ],
    },
  });
  mount(kv);
  await waitFor(() => {
    flush();
    expect(screen.getByTestId('companion-practice-due')).toBeEnabled();
  });
  expect(screen.queryByTestId('companion-practice-open')).toBeNull();
  click('practice-due');
  expect(screen.queryByTestId('companion-line-saved')).toBeNull();
  click('rehearse-exit');
  expect(screen.getByTestId('companion-line-saved')).toHaveFocus();
  expect(screen.getByText('start')).toBeVisible();
});

test('closing practice returns to the selected reply and rehearsing hides the line until exit', async () => {
  const line = mount();
  expect(screen.queryByTestId('companion-practice-open')).toBeNull();
  expect(line.play('a')).toBe(true);
  flush();
  expect(line.play('b')).toBe(true);
  flush();
  click('analysis-undo');
  expect(line.play('a')).toBe(true);
  flush();
  click('analysis-undo');
  expect(screen.queryByTestId('companion-rehearse-start')).toBeNull();
  click('practice-open');
  const dialog = screen.getByRole('dialog', { name: 'Practice' });
  expect(dialog).toContainElement(
    screen.getByTestId('companion-rehearse-start')
  );
  expect(dialog).toContainElement(
    screen.getByTestId('companion-rehearse-start-black')
  );
  fireEvent.keyDown(dialog, { key: 'Escape' });
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('starta')).toBeVisible();
  expect(screen.getAllByTestId('companion-analysis-reply')).toHaveLength(2);
  click('practice-open');
  await waitFor(() => {
    flush();
    expect(screen.getByTestId('companion-rehearse-start-black')).toBeEnabled();
  });
  click('rehearse-start-black');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('companion-analysis-path')).toBeNull();
  expect(screen.getByTestId('companion-rehearse-prompt')).toHaveTextContent(
    'Play as black. Move 2 of 2.'
  );
  click('rehearse-exit');
  expect(screen.getByText('starta')).toBeVisible();
  expect(screen.getByTestId('companion-practice-open')).toHaveFocus();
  expect(screen.getAllByTestId('companion-analysis-reply')).toHaveLength(2);
  click('analysis-next');
  expect(screen.getByText('startaa')).toBeVisible();
});

test('a single continuation has one control and stays reachable after shortening the line', () => {
  const line = mount();
  expect(line.play('a')).toBe(true);
  flush();
  expect(line.play('b')).toBe(true);
  flush();
  click('analysis-undo');
  expect(screen.queryByTestId('companion-analysis-reply')).toBeNull();
  expect(screen.getByText('Recorded move 1 · A')).toBeVisible();
  expect(screen.getByTestId('companion-analysis-turn')).toHaveTextContent(
    'black to move'
  );
  const next = screen.getByTestId('companion-analysis-next');
  expect(next).toHaveAccessibleName('Next in line · B');
  click('analysis-next');
  expect(screen.getByText('startab')).toBeVisible();
  expect(line.restore(['a'])).toBe(true);
  flush();
  expect(next).toBeDisabled();
  expect(screen.getByTestId('companion-analysis-reply')).toHaveAccessibleName(
    'B'
  );
  click('analysis-reply');
  expect(screen.getByText('startab')).toBeVisible();
});

test('a long line keeps every move available without repeating its whole path above the record', () => {
  const line = mount();
  for (const move of ['a', 'b', 'a', 'b', 'a', 'b', 'a']) {
    expect(line.play(move)).toBe(true);
    flush();
  }
  const path = () => screen.getByTestId('companion-analysis-path').textContent;
  expect(path()).toBe('Move 7 · A');
  const record = screen.getByRole('list', { name: 'Moves in this line' });
  expect(record).toContainElement(
    screen.getByRole('button', { name: 'Line move 2 · B, black' })
  );
  click('analysis-step-2');
  expect(path()).toBe('A · B');
  expect(screen.getByTestId('companion-analysis-step-2')).toHaveAttribute(
    'aria-current',
    'step'
  );
  click('analysis-end');
  expect(path()).toBe('Move 7 · A');
  click('analysis-reset');
  expect(path()).toBe('Try a move on the board.');
  expect(screen.getByTestId('companion-analysis-step-7')).toBeVisible();
});
