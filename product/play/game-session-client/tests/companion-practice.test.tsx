import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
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

function mount() {
  const { clock, timers } = createHarnessClock();
  const line = present(
    createAnalysisLine(source, 0, () => null),
    'First move'
  );
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="task" viewport={{ width: 320, height: 454 }}>
        <PracticeBoard
          original={line}
          rootSide="white"
          flipped={false}
          restore={line.restore}
          onFlip={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return line;
}

function click(name: string) {
  fireEvent.click(screen.getByTestId('companion-' + name));
  flush();
}

test('closing practice returns to the selected reply and rehearsing hides the line until exit', () => {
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
  click('rehearse-start-black');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('companion-analysis-path')).toBeNull();
  expect(screen.getByTestId('companion-rehearse-prompt')).toHaveTextContent(
    'Play as black. Move 2 of 2.'
  );
  click('rehearse-exit');
  expect(screen.getByText('starta')).toBeVisible();
  expect(screen.getAllByTestId('companion-analysis-reply')).toHaveLength(2);
  click('analysis-next');
  expect(screen.getByText('startaa')).toBeVisible();
});
