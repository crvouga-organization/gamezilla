import { expect, test } from 'bun:test';
import { QuoridorBoard } from '@libs/quoridor-client-ts/quoridor-board';
import {
  quoridorGameClient,
  quoridorHillGameClient,
} from '@libs/quoridor-client-ts/quoridor-game-client';
import {
  QuoridorClassicStudy,
  QuoridorHillStudy,
} from '@libs/quoridor-client-ts/quoridor-trials';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

async function settled(): Promise<void> {
  for (let tick = 0; tick < 50; tick++) await Promise.resolve();
  flush();
}

test('QuoridorBoard highlights suggested pawn step and wall groove even when read-only', async () => {
  const { clock, timers } = createHarnessClock();
  const [suggested, setSuggested] = createSignal<string | null>('e5');
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        <QuoridorBoard
          position="quoridor:1:hill:e2,b5,e8,h5,e3,c5,e7,g5,e4,d5,e6,f5"
          interactive={false}
          orientation="white"
          syncKey={0}
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          testId="q-review"
          suggested={suggested()}
          onAction={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  await settled();
  const hillCell = view.getByTestId('q-review-action-e5');
  expect(hillCell.getAttribute('data-outlined')).toBe('true');
  expect(hillCell.getAttribute('data-emphasis')).toBe('pending');
  expect(hillCell.getAttribute('aria-label')).toContain('suggested move');

  setSuggested('d6h');
  flush();
  expect(hillCell.getAttribute('data-outlined')).toBe('false');
  const anchor = view.getByTestId('q-review-action-d6');
  expect(anchor.getAttribute('data-outlined')).toBe('false');
  expect(anchor.getAttribute('data-emphasis')).toBe('pending');
  expect(anchor.getAttribute('data-preview-wall')).toBe('h');
  expect(anchor.getAttribute('data-preview-edge-top')).toBe('true');
  expect(anchor.getAttribute('aria-label')).toContain('suggested wall');
  expect(
    view.getByTestId('q-review-action-e6').getAttribute('data-preview-edge-top')
  ).toBe('true');
  expect(
    view
      .getByTestId('q-review-action-d7')
      .getAttribute('data-preview-edge-bottom')
  ).toBe('true');
  view.unmount();
});

test('Quoridor clients declare quickActions and lazy Study components with tactical exercises', async () => {
  expect(
    quoridorGameClient.actions.find((action) => action.kind === 'matchmaking')
      ?.featured
  ).toBe(true);
  expect(
    quoridorHillGameClient.actions.find(
      (action) => action.kind === 'matchmaking'
    )?.featured
  ).toBe(true);
  expect(quoridorGameClient.presentation.Study).toBeDefined();
  expect(quoridorHillGameClient.presentation.Study).toBeDefined();

  const { clock, timers } = createHarnessClock();
  let exits = 0;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <QuoridorClassicStudy
          exercises={[
            {
              position:
                'quoridor:1:classic:e2,d9,e3,d8,e4,d7,e5,d6,e6,d5,e7,d4,e8',
              actions: ['d8h'],
              title: 'Retry move 7',
              explanation: 'Closing d8h stops the winning step onto e9.',
            },
          ]}
          onExit={() => {
            exits += 1;
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  await view.findByTestId('quoridor-study-board');
  await settled();
  expect(view.container.textContent).toContain('Retry move 7');
  fireEvent.click(view.getByTestId('quoridor-study-hint'));
  await settled();
  expect(
    view
      .getByTestId('quoridor-study-board-action-d8')
      .getAttribute('data-preview-wall')
  ).toBe('h');
  fireEvent.click(view.getByTestId('rematch-exit'));
  expect(exits).toBe(1);
  view.unmount();
});

test('QuoridorHillStudy opens 4P Hill tactical drills with hint and multi-seat rotation', async () => {
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <QuoridorHillStudy onExit={() => undefined} />
      </TaskContext>
    </ClockProvider>
  ));
  await view.findByTestId('quoridor-study-board');
  await settled();
  expect(view.container.textContent).toContain('Block a hill threat · 1 of 3');
  fireEvent.click(view.getByTestId('quoridor-study-hint'));
  await settled();
  expect(
    view
      .getByTestId('quoridor-study-board-action-d5')
      .getAttribute('data-preview-wall')
  ).toBe('h');
  fireEvent.click(view.getByTestId('quoridor-study-next'));
  await settled();
  expect(view.container.textContent).toContain(
    'Force a four-step detour · 2 of 3'
  );
  view.unmount();
});
