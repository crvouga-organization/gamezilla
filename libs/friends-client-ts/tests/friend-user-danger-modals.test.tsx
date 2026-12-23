import { afterEach, expect, test } from 'bun:test';
import { FriendUserDangerModals } from '@libs/friends-client-ts/friend-user-danger-modals';
import { useFriendOptions } from '@libs/friends-client-ts/use-friend-options';
import type { ReportReason } from '@libs/friends-shared-ts/block-user-mutation';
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
import { createSignal } from 'solid-js';

afterEach(cleanup);

async function textShown(text: string): Promise<void> {
  await waitFor(() => expect(screen.queryByText(text) !== null).toBe(true));
}

const USERNAME = 'alex';

function renderModals(input: {
  readonly removeOpen: boolean;
  readonly blockOpen: boolean;
  readonly reportOpen?: boolean;
  readonly onRemove: () => Promise<void>;
  readonly onBlock: () => Promise<void>;
  readonly onReport?: (reason: ReportReason) => Promise<void>;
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
              reportOpen={input.reportOpen ?? false}
              onCloseRemove={input.onClose}
              onCloseBlock={input.onClose}
              onCloseReport={input.onClose}
              onRemove={input.onRemove}
              onBlock={input.onBlock}
              onReport={input.onReport ?? (() => Promise.resolve())}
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
    onRemove: () => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(new Error('network down'));
      return Promise.resolve();
    },
    onBlock: () => Promise.resolve(),
    onClose: () => {
      closes += 1;
    },
  });
  const confirm = screen.getByTestId(Handles.friendRemoveConfirm(USERNAME));
  fireEvent.click(confirm);
  await textShown("Couldn't remove @alex");
  expect(
    screen.getByTestId(Handles.friendRemoveConfirm(USERNAME))
  ).not.toBeDisabled();
  expect(closes).toBe(0);

  fireEvent.click(screen.getByTestId(Handles.friendRemoveConfirm(USERNAME)));
  await waitFor(() => expect(attempts).toBe(2));
  await waitFor(() =>
    expect(screen.queryByText("Couldn't remove @alex") === null).toBe(true)
  );
});

test('a failed block shows a retryable error and keeps the confirmation open', async () => {
  // regression: friend-remove-block-silent-failure
  let attempts = 0;
  let closes = 0;
  renderModals({
    removeOpen: false,
    blockOpen: true,
    onRemove: () => Promise.resolve(),
    onBlock: () =>
      new Promise<never>(() => {
        attempts += 1;
        throw new Error('network down');
      }),
    onClose: () => {
      closes += 1;
    },
  });
  const confirm = screen.getByTestId(Handles.friendBlockConfirm(USERNAME));
  fireEvent.click(confirm);
  await textShown("Couldn't block @alex");
  expect(
    screen.getByTestId(Handles.friendBlockConfirm(USERNAME))
  ).not.toBeDisabled();
  expect(closes).toBe(0);

  fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  await waitFor(() => expect(attempts).toBe(2));
  await textShown("Couldn't block @alex");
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
    await textShown(kind === 'remove' ? 'Removing friend…' : 'Blocking…');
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
    onRemove: () => Promise.resolve(),
    onBlock: () => Promise.resolve(),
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
    onRemove: () => Promise.resolve(),
    onBlock: () => Promise.resolve(),
    onClose: () => {},
    cues: blocked,
  });
  fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  await screen.findByText('@alex is blocked');
  expect(blocked).not.toContain('delete');
});

test('report and block requires choosing a reason in the unified dialog and only confirms queuing', async () => {
  const sent: ReportReason[] = [];
  const pending = Promise.withResolvers<undefined>();
  const harness = renderModals({
    removeOpen: false,
    blockOpen: false,
    reportOpen: true,
    onRemove: () => Promise.resolve(),
    onBlock: () => Promise.resolve(),
    onReport: async (reason) => {
      sent.push(reason);
      await pending.promise;
    },
    onClose: () => {},
  });
  await textShown('Report and block @alex?');
  const submit = screen.getByTestId(Handles.friendBlockConfirm(USERNAME));
  expect(submit).toBeDisabled();
  expect(sent).toEqual([]);

  fireEvent.click(screen.getByTestId(Handles.friendReportReason('harassment')));
  expect(submit).not.toBeDisabled();

  fireEvent.click(submit);
  reachPendingState(harness.clock);
  await textShown('Queuing report and block request…');
  expect(screen.queryByTestId(Handles.friendBlockSuccess(USERNAME))).toBeNull();
  pending.resolve(undefined);
  await textShown('Report and block request queued');
  expect(screen.queryByText(/is blocked/i)).toBeNull();
  expect(sent).toEqual(['harassment']);
});

test('a failed report offers standalone blocking and retries with the chosen reason', async () => {
  const attempts: ReportReason[] = [];
  renderModals({
    removeOpen: false,
    blockOpen: false,
    reportOpen: true,
    onRemove: () => Promise.resolve(),
    onBlock: () => Promise.resolve(),
    onReport: (reason) => {
      attempts.push(reason);
      if (attempts.length === 1) {
        return Promise.reject(new Error('storage full'));
      }
      return Promise.resolve();
    },
    onClose: () => {},
  });
  fireEvent.click(screen.getByTestId(Handles.friendReportReason('spam')));
  const confirm = () =>
    fireEvent.click(screen.getByTestId(Handles.friendBlockConfirm(USERNAME)));
  confirm();
  await textShown('Try again, or block them without reporting.');
  expect(screen.queryByTestId(Handles.friendBlockSuccess(USERNAME))).toBeNull();
  confirm();
  await textShown('Report and block request queued');
  expect(attempts).toEqual(['spam', 'spam']);
});

test('reopening the report dialog resets the previously chosen reason', async () => {
  const harness = createHarnessClock();
  let setOpen: ((open: boolean) => void) | undefined;
  renderWithI18n(() => {
    const [open, updateOpen] = createSignal(true);
    setOpen = updateOpen;
    return (
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <TaskSession>
            <FriendUserDangerModals
              username={USERNAME}
              name={`@${USERNAME}`}
              removeOpen={false}
              blockOpen={false}
              reportOpen={open()}
              onCloseRemove={() => {}}
              onCloseBlock={() => {}}
              onCloseReport={() => updateOpen(false)}
              onRemove={() => Promise.resolve()}
              onBlock={() => Promise.resolve()}
              onReport={() => Promise.resolve()}
            />
          </TaskSession>
        </TaskContext>
      </ClockProvider>
    );
  });
  fireEvent.click(screen.getByTestId(Handles.friendReportReason('content')));
  expect(
    screen.getByTestId(Handles.friendBlockConfirm(USERNAME))
  ).not.toBeDisabled();

  setOpen?.(false);
  await waitFor(() =>
    expect(
      screen.queryByTestId(Handles.friendBlockConfirm(USERNAME))
    ).toBeNull()
  );

  setOpen?.(true);
  await textShown('Report and block @alex?');
  expect(
    screen.getByTestId(Handles.friendBlockConfirm(USERNAME))
  ).toBeDisabled();
});

test('friend profile options expose a single unified Report and block entry', () => {
  let reported = 0;
  let captured: readonly { label: string; task: string }[] = [];
  renderWithI18n(() => {
    const options = useFriendOptions({
      status: () => 'friends',
      onRemove: () => {},
      onBlock: () => {},
      onReport: () => {
        reported += 1;
      },
      username: () => USERNAME,
      onShare: () => undefined,
    });
    captured = options().map((option) => ({
      label: option.label,
      task: option.task,
    }));
    options()
      .find((option) => option.task === 'report')
      ?.run();
    return null;
  });
  expect(captured).toEqual([
    { label: 'Remove friend', task: 'unfriend' },
    { label: 'Block', task: 'block' },
    { label: 'Report and block', task: 'report' },
  ]);
  expect(reported).toBe(1);
});
