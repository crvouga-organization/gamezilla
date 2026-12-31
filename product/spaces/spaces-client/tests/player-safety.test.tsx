import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import {
  PlayerSafety,
  type SafetyChoice,
} from '@product/spaces-client/player-safety';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

test.each(['block', 'cheating', 'harassment', 'content', 'spam'] as const)(
  'the player action submits only %s for the selected player',
  async (choice) => {
    const sent: SafetyChoice[] = [];
    const harness = createHarnessClock();
    renderWithI18n(() => (
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <TaskSession>
            <PlayerSafety
              compact
              userId="bob"
              name="Bob"
              submit={async (id, selected) => {
                expect(id).toBe('bob');
                sent.push(selected);
              }}
            />
          </TaskSession>
        </TaskContext>
      </ClockProvider>
    ));
    fireEvent.click(screen.getByTestId('player-safety-bob'));
    if (choice !== 'block')
      fireEvent.click(
        await screen.findByTestId(Handles.friendReportReason(choice))
      );
    const submit = await screen.findByTestId('player-safety-submit');
    await waitFor(() =>
      expect(submit.textContent).toContain(
        choice === 'block' ? 'Block' : 'Send report'
      )
    );
    expect(sent).toEqual([]);
    fireEvent.click(submit);
    await waitFor(() => expect(sent).toEqual([choice]));
  }
);
