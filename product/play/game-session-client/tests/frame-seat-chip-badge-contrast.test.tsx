import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FrameSeatChipView } from '@product/game-session-client/game-frame-table-view';
import type { FramePlaySeat } from '@product/game-session-client/game-frame-view-types';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function mountOwn(
  deciding: boolean,
  choosing = false,
  privateSetup = false
): void {
  const time = createHarnessClock();
  const seat: FramePlaySeat = {
    side: 'white',
    sideLabel: 'white',
    holder: { kind: 'person', person: 'white' },
    plainName: 'Avery',
    participant: { gameId: 'race', side: 'white' as const },
    clock: null,
    stat: { label: 'Score', value: '12' },
    state: null,
    standIn: false,
    privateSetup,
    committed: privateSetup && !choosing,
    choosing,
    facts: [],
    deciding,
    reclaim: false,
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content">
        <FrameSeatChipView seat={seat} own />
      </TaskContext>
    </ClockProvider>
  ));
}

function ownChip(deciding: boolean): HTMLElement | null {
  mountOwn(deciding);
  return screen.getByText('You').closest('[data-component="Badge"]');
}

// regression: game-frame-active-own-chip-badge-contrast
test('the own seat chip fills its You badge whatever the turn, legible on the dark turn tint', () => {
  expect(ownChip(true)?.getAttribute('data-tone')).toBe('solid');
  cleanup();
  expect(ownChip(false)?.getAttribute('data-tone')).toBe('solid');
});

test('the own chip says You after its name, and its choice as every seat does', () => {
  mountOwn(true, true);
  const name = screen.getByTestId('game-session-white-person');
  const you = screen.getByText('You').closest('[data-component="Badge"]');
  expect(you?.parentElement?.contains(name)).toBe(true);
  expect(screen.getByText('Choosing')).toBeInTheDocument();
  expect(screen.queryByText('You: choosing')).toBeNull();
});

test('private setups show Setup while arranging and Ready once confirmed', () => {
  mountOwn(true, true, true);
  expect(screen.getByTestId('game-session-white-setup')).toHaveTextContent(
    'Setup — Getting ready'
  );
  expect(screen.queryByText('Choosing')).toBeNull();
  cleanup();
  mountOwn(false, false, true);
  expect(screen.getByTestId('game-session-white-committed')).toHaveTextContent(
    /^Ready$/
  );
  expect(screen.queryByText('Chosen')).toBeNull();
});
