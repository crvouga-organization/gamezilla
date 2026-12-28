import { afterEach, describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { LeaveSpaceConfirmModal } from '../src/leave-space-confirm-modal';
import { StopSpaceConfirmModal } from '../src/stop-space-confirm-modal';

const MOST_WORDS = 12;
const SPACE = 'Friday game night';

type Exit = {
  readonly dialog: (operation: () => Promise<void>) => JSX.Element;
  readonly confirm: string;
  readonly title: string;
  readonly button: string;
  readonly consequence: RegExp;
  readonly done: RegExp;
};

const STOPPING = {
  title: `Stop ${SPACE}?`,
  button: 'Stop',
  consequence: /everyone leaves and can't rejoin/i,
  done: /everyone is back in spaces/i,
};

const EXITS: Readonly<Record<string, Exit>> = {
  'the host stopping': {
    ...STOPPING,
    confirm: Handles.spaceStopConfirm,
    dialog: (operation) => (
      <StopSpaceConfirmModal
        visible
        onClose={() => undefined}
        operation={operation}
        spaceName={SPACE}
      />
    ),
  },
  'the host leaving': {
    ...STOPPING,
    confirm: Handles.spaceLeaveConfirm,
    dialog: (operation) => (
      <LeaveSpaceConfirmModal
        visible
        asHost
        onClose={() => undefined}
        operation={operation}
        spaceName={SPACE}
      />
    ),
  },
  'a guest leaving': {
    title: `Leave ${SPACE}?`,
    button: 'Leave',
    consequence: /leave on all your devices.*can rejoin while it's live/i,
    done: /can rejoin while it's live/i,
    confirm: Handles.spaceLeaveConfirm,
    dialog: (operation) => (
      <LeaveSpaceConfirmModal
        visible
        onClose={() => undefined}
        operation={operation}
        spaceName={SPACE}
      />
    ),
  },
};

afterEach(cleanup);

function open(exit: Exit, operation: () => Promise<void>): void {
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="application" viewport={{ width: 414, height: 714 }}>
        {exit.dialog(operation)}
      </TaskContext>
    </ClockProvider>
  ));
}

async function expectShort(words: RegExp): Promise<void> {
  const told = (await screen.findByText(words)).textContent ?? '';
  expect(told.trim().split(/\s+/).length).toBeLessThanOrEqual(MOST_WORDS);
}

describe.each(Object.entries(EXITS))('%s', (_who, exit) => {
  test('is asked in one short question that names the space and the consequence', async () => {
    open(exit, () => Promise.resolve());
    const dialog = screen.getByRole('dialog', { name: exit.title });
    expect(within(dialog).getByTestId(exit.confirm).textContent).toBe(
      exit.button
    );
    await expectShort(exit.consequence);
  });

  test('hears that it worked in as few words', async () => {
    open(exit, () => Promise.resolve());
    fireEvent.click(screen.getByTestId(exit.confirm));
    await expectShort(exit.done);
  });

  test('hears in as few words that it failed, what still holds and what to do', async () => {
    open(exit, () => Promise.reject(new Error('network down')));
    fireEvent.click(screen.getByTestId(exit.confirm));
    await expectShort(/still.*try again/i);
  });
});
