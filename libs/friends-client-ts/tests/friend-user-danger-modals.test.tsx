import { afterEach, expect, test } from 'bun:test';
import { FriendUserDangerModals } from '@libs/friends-client-ts/friend-user-danger-modals';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  FeedbackRecorder,
  reachPendingState,
  TaskContext,
  TaskSession,
  type UiCue,
} from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

async function textShown(text: string): Promise<void> {
  await waitFor(() => expect(screen.queryByText(text) !== null).toBe(true));
}

const USERNAME = 'alex';

function renderModals(input: {
  readonly removeOpen: boolean;
  readonly blockOpen: boolean;
  readonly reporting?: boolean;
  readonly onRemove: () => Promise<void>;
  readonly onBlock: () => Promise<void>;
  readonly onClose: () => void;
  readonly cues?: UiCue[];
}): ReturnType<typeof createHarnessClock> {
  const harness = createHarnessClock();
  const heard = input.cues ?? [];
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <FeedbackRecorder record={(cue) => heard.push(cue)}>
          <TaskSession>
            <FriendUserDangerModals
              username={USERNAME}
              name={`@${USERNAME}`}
              removeOpen={input.removeOpen}
              blockOpen={input.blockOpen}
              reporting={input.reporting ?? false}
              onCloseRemove={input.onClose}
              onCloseBlock={input.onClose}
              onRemove={input.onRemove}
              onBlock={input.onBlock}
            />
          </TaskSession>
        </FeedbackRecorder>
      </TaskContext>
    </ClockProvider>
  ));
  return harness;
}

test('a failed remove shows a retryable error and keeps the confirmation open', async () => {
  // regression: friend-remove-block-silent-failure
  let attempts = 0;
  let closes = 0;
  renderModals({
    removeOpen: true,
    blockOpen: false,
    onRemove: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('network down');
    },
    onBlock: async () => {},
    onClose: () => {
      closes += 1;
    },
  });
  const confirm = screen.getByTestId(Handles.friendRemoveConfirm(USERNAME));
  fireEvent.click(confirm);
  await textShown('This friend could not be removed. Try again.');
  expect(
    screen.getByTestId(Handles.friendRemoveConfirm(USERNAME))
  ).not.toBeDisabled();
  expect(closes).toBe(0);

  fireEvent.click(screen.getByTestId(Handles.friendRemoveConfirm(USERNAME)));
  await waitFor(() => expect(attempts).toBe(2));
  await waitFor(() =>
    expect(
      screen.queryByText('This friend could not be removed. Try again.') ===
        null
    ).toBe(true)
  );
});

test('a failed block shows a retryable error and keeps the confirmation open', async () => {
  // regression: friend-remove-block-silent-failure
  let attempts = 0;
  let closes = 0;
  renderModals({
    removeOpen: false,
    blockOpen: true,
    onRemove: async () => {},
    onBlock: async () => {
      attempts += 1;
      throw new Error('network down');
    },
    onClose: () => {
      closes += 1;
    },
  });
  const confirm = screen.getByTestId(Handles.friendBlockConfirm(USERNAME));
  fireEvent.click(confirm);
  await textShown('@alex could not be blocked. Try again.');
  expect(
    screen.getByTestId(Handles.friendBlockConfirm(USERNAME))
  ).not.toBeDisabled();
  expect(closes).toBe(0);

  fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  await waitFor(() => expect(attempts).toBe(2));
  await textShown('@alex could not be blocked. Try again.');
});

for (const kind of ['remove', 'block'] as const) {
  test(`${kind} shows progress and success until explicitly dismissed`, async () => {
    // regression: friend-danger-success-navigates-away
    // regression: friend-danger-harness-vacuous-success
    let finish: (() => void) | undefined;
    let calls = 0;
    let closes = 0;
    const operation = () => {
      calls += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    };
    const harness = renderModals({
      removeOpen: kind === 'remove',
      blockOpen: kind === 'block',
      onRemove: operation,
      onBlock: operation,
      onClose: () => {
        closes += 1;
      },
    });
    const id =
      kind === 'remove'
        ? Handles.friendRemoveConfirm(USERNAME)
        : Handles.friendBlockConfirm(USERNAME);
    fireEvent.click(screen.getByTestId(id));
    reachPendingState(harness.clock);
    await textShown(kind === 'remove' ? 'Removing friend…' : 'Blocking user…');
    expect(screen.queryByTestId(id)).toBeNull();
    expect(calls).toBe(1);
    expect(closes).toBe(0);
    finish?.();
    await textShown(kind === 'remove' ? 'Friend removed' : '@alex is blocked');
    expect(closes).toBe(0);
    const successId =
      kind === 'remove'
        ? Handles.friendRemoveSuccess(USERNAME)
        : Handles.friendBlockSuccess(USERNAME);
    const doneId =
      kind === 'remove'
        ? Handles.friendRemoveDone(USERNAME)
        : Handles.friendBlockDone(USERNAME);
    expect(screen.getByTestId(successId)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(doneId));
    expect(closes).toBe(1);
  });
}

test('removing a friend is heard as a deletion and blocking is not', async () => {
  const removed: UiCue[] = [];
  renderModals({
    removeOpen: true,
    blockOpen: false,
    onRemove: async () => {},
    onBlock: async () => {},
    onClose: () => {},
    cues: removed,
  });
  fireEvent.click(screen.getByTestId(Handles.friendRemoveConfirm(USERNAME)));
  await screen.findByText('Friend removed');
  expect(removed).toContain('delete');
  cleanup();

  const blocked: UiCue[] = [];
  renderModals({
    removeOpen: false,
    blockOpen: true,
    onRemove: async () => {},
    onBlock: async () => {},
    onClose: () => {},
    cues: blocked,
  });
  fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  await screen.findByText('@alex is blocked');
  expect(blocked).not.toContain('delete');
});

test('report and block requires confirmation and only confirms queuing', async () => {
  let sent = 0;
  const pending = Promise.withResolvers<void>();
  const harness = renderModals({
    removeOpen: false,
    blockOpen: true,
    reporting: true,
    onRemove: async () => {},
    onBlock: async () => {
      sent++;
      await pending.promise;
    },
    onClose: () => {},
  });
  await textShown('Report and block @alex?');
  expect(sent).toBe(0);
  fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  reachPendingState(harness.clock);
  await textShown('Queuing report and block request…');
  expect(screen.queryByTestId(Handles.friendBlockSuccess(USERNAME))).toBeNull();
  pending.resolve();
  await textShown('Report and block request queued');
  expect(screen.queryByText(/is blocked/i)).toBeNull();
  expect(sent).toBe(1);
});

test('a failed report offers standalone blocking and allows a retry', async () => {
  let attempts = 0;
  renderModals({
    removeOpen: false,
    blockOpen: true,
    reporting: true,
    onRemove: async () => {},
    onBlock: async () => {
      if (++attempts === 1) throw new Error('storage full');
    },
    onClose: () => {},
  });
  const retry = () =>
    fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  retry();
  await textShown(
    'Could not queue your request. Try again or block them without reporting.'
  );
  expect(screen.queryByTestId(Handles.friendBlockSuccess(USERNAME))).toBeNull();
  retry();
  await textShown('Report and block request queued');
  expect(attempts).toBe(2);
});
