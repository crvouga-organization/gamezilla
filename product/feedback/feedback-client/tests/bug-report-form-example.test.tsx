import { expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { EditableBugReport } from '@product/feedback-client/bug-report-form.example';

import { flush } from 'solid-js';
import { renderBugReportSurface } from '../src/bug-report-surface';
import { createDevice, PNG, settle } from './support';

test('retrying queued feedback shows progress and explains when it stays queued', async () => {
  const attempt = Promise.withResolvers<void>();
  const retry = mock(() => attempt.promise);
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <EditableBugReport
          description="Current draft"
          screenshots={[]}
          attachments={[]}
          adding={0}
          phase="draft"
          notice={null}
          waiting={1}
          onRetryWaiting={retry}
          onDescribe={() => {}}
          onSend={() => {}}
          onAddFiles={() => {}}
          onRemoveScreenshot={() => {}}
          onRemoveAttachment={() => {}}
          onDiscard={() => {}}
          onClose={() => {}}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const action = view.getByTestId('bug-report-retry-waiting');
  action.click();
  flush();
  expect(action).toBeDisabled();
  action.click();
  expect(retry).toHaveBeenCalledTimes(1);
  attempt.resolve();
  await attempt.promise;
  flush();
  expect(action).toBeEnabled();
  expect(view.getByText(/try again automatically/)).toBeTruthy();
  expect(view.getByRole('textbox', { name: 'Your feedback' })).toHaveValue(
    'Current draft'
  );
});

// regression: feedback-story-drops-typed-description
test('the feedback example retains each keystroke through submission', async () => {
  const describe = mock();
  const send = mock();
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <EditableBugReport
        description=""
        screenshots={[]}
        attachments={[]}
        adding={0}
        phase="draft"
        notice={null}
        waiting={0}
        onDescribe={describe}
        onSend={send}
        onAddFiles={() => {}}
        onRemoveScreenshot={() => {}}
        onRemoveAttachment={() => {}}
        onDiscard={() => {}}
        onClose={() => {}}
      />
    </TaskContext>
  ));
  const field = view.getByRole('textbox', {
    name: 'Your feedback',
  });
  if (!(field instanceof HTMLTextAreaElement))
    throw new Error('the description is not a text area');
  for (const letter of 'It froze') {
    field.value += letter;
    field.dispatchEvent(
      new InputEvent('input', { bubbles: true, data: letter })
    );
    await Promise.resolve();
    flush();
  }
  expect(field.value).toBe('It froze');
  expect(describe).toHaveBeenLastCalledWith('It froze');
  view.getByRole('button', { name: 'Send feedback' }).click();
  expect(send).toHaveBeenCalledTimes(1);
});

// regression: feedback-drop-files-onto-bug-report
test('files dropped anywhere on the draft reach the bug report together, whatever their type', async () => {
  const added =
    mock<(files: readonly { name: string; contentType: string }[]) => void>();
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <EditableBugReport
        description=""
        screenshots={[]}
        attachments={[]}
        adding={0}
        phase="draft"
        notice={null}
        waiting={0}
        onDescribe={() => {}}
        onSend={() => {}}
        onAddFiles={added}
        onRemoveScreenshot={() => {}}
        onRemoveAttachment={() => {}}
        onDiscard={() => {}}
        onClose={() => {}}
      />
    </TaskContext>
  ));
  const zone = view.getByTestId('bug-report-drop-zone');
  const video = new File(['v'], 'froze.mp4', { type: 'video/mp4' });
  const log = new File(['l'], 'console.log', { type: '' });
  const carrying = {
    types: ['Files'],
    items: [
      { kind: 'file', type: 'video/mp4' },
      { kind: 'file', type: '' },
    ],
    files: [video, log],
  };
  const dragEnter = new Event('dragenter', { bubbles: true, cancelable: true });
  Object.defineProperty(dragEnter, 'dataTransfer', { value: carrying });
  view.getByRole('textbox', { name: 'Your feedback' }).dispatchEvent(dragEnter);
  expect(zone).toHaveAttribute('data-dragging');
  expect(view.getByText('Drop to add to your feedback')).toBeVisible();
  const drop = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: carrying });
  view.getByRole('textbox', { name: 'Your feedback' }).dispatchEvent(drop);
  await Promise.resolve();
  expect(added).toHaveBeenCalledTimes(1);
  const [files = []] = added.mock.calls[0] ?? [];
  expect(files.map(({ name, contentType }) => [name, contentType])).toEqual([
    ['froze.mp4', 'video/mp4'],
    ['console.log', ''],
  ]);
});

function byTestId(testId: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`
  );
  if (found === null) throw new Error(`Expected ${testId} to be rendered`);
  return found;
}

test('attachments are listed by name and size, and each can be removed', () => {
  const removed = mock();
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <EditableBugReport
          description=""
          screenshots={[]}
          attachments={[{ id: 'video', name: 'froze.mp4', size: 3_400_000 }]}
          adding={0}
          phase="draft"
          notice="too-many-attachments"
          waiting={0}
          onDescribe={() => {}}
          onSend={() => {}}
          onAddFiles={() => {}}
          onRemoveScreenshot={() => {}}
          onRemoveAttachment={removed}
          onDiscard={() => {}}
          onClose={() => {}}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(view.getByText('froze.mp4 · 3.2 MB')).toBeVisible();
  const notice = byTestId('bug-report-notice');
  expect(notice).toHaveTextContent('Remove one to add another.');
  expect(notice.closest('[data-component="ToastStack"]')).not.toBeNull();
  view.getByRole('button', { name: 'Remove froze.mp4' }).click();
  expect(removed).toHaveBeenCalledWith('video');
});

test('a sent bug report leaves no success block behind in the form', () => {
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <EditableBugReport
        description=""
        screenshots={[]}
        attachments={[]}
        adding={0}
        phase="done"
        notice="sent"
        waiting={0}
        onDescribe={() => {}}
        onSend={() => {}}
        onAddFiles={() => {}}
        onRemoveScreenshot={() => {}}
        onRemoveAttachment={() => {}}
        onDiscard={() => {}}
        onClose={() => {}}
      />
    </TaskContext>
  ));
  expect(document.querySelector('[data-testid="bug-report-done"]')).toBeNull();
  expect(
    document.querySelector('[data-testid="bug-report-notice"]')
  ).toBeNull();
  expect(
    view.container.querySelector('[data-component="SuccessState"]')
  ).toBeNull();
  expect(view.getByTestId('bug-report-form')).toBeVisible();
});

test('the bug report file input enables multi-select and forwards all chosen files together', async () => {
  const added =
    mock<(files: readonly { name: string; contentType: string }[]) => void>();
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <EditableBugReport
        description=""
        screenshots={[]}
        attachments={[]}
        adding={0}
        phase="draft"
        notice={null}
        waiting={0}
        onDescribe={() => {}}
        onSend={() => {}}
        onAddFiles={added}
        onRemoveScreenshot={() => {}}
        onRemoveAttachment={() => {}}
        onDiscard={() => {}}
        onClose={() => {}}
      />
    </TaskContext>
  ));
  const input = view.getByTestId('bug-report-files');
  if (!(input instanceof HTMLInputElement))
    throw new Error('bug-report-files is not an input element');
  expect(input.multiple).toBe(true);
  expect(input.hasAttribute('multiple')).toBe(true);
  const first = new File(['a'], 'screen-1.png', { type: 'image/png' });
  const second = new File(['b'], 'screen-2.png', { type: 'image/png' });
  const third = new File(['c'], 'trace.log', { type: 'text/plain' });
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [first, second, third],
  });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await Promise.resolve();
  expect(added).toHaveBeenCalledTimes(1);
  const [files = []] = added.mock.calls[0] ?? [];
  expect(files.map(({ name }) => name)).toEqual([
    'screen-1.png',
    'screen-2.png',
    'trace.log',
  ]);
});

test('the draft announces capture on open and file progress when adding notes after removal', async () => {
  const device = createDevice();
  const { controller } = device;
  const capture = Promise.withResolvers<Uint8Array>();
  device.capture = async () => ({
    contentType: 'image/png',
    bytes: await capture.promise,
  });
  const host = document.createElement('div');
  document.body.append(host);
  const unmount = renderBugReportSurface(host, controller, device);
  try {
    await controller.open();
    flush();
    expect(byTestId('bug-report-capturing')).toHaveTextContent(
      'Taking screenshot…'
    );
    expect(byTestId('bug-report-form')).not.toHaveTextContent(
      'No screenshot will be sent.'
    );
    capture.resolve(PNG);
    await controller.settled();
    flush();
    byTestId('bug-report-remove-screenshot').click();
    flush();
    expect(byTestId('bug-report-form')).toHaveTextContent(
      'No screenshot will be sent.'
    );
    const notes = Promise.withResolvers<Uint8Array>();
    const adding = controller.addFiles([
      {
        name: 'notes.txt',
        size: 4,
        contentType: 'text/plain',
        read: () => notes.promise,
      },
    ]);
    await settle();
    flush();
    expect(byTestId('bug-report-form')).not.toHaveTextContent(
      'Taking screenshot…'
    );
    expect(byTestId('bug-report-form')).toHaveTextContent('Adding files…');
    notes.resolve(new TextEncoder().encode('test'));
    await adding;
    flush();
    expect(byTestId('bug-report-form')).toHaveTextContent(
      'No screenshot will be sent.'
    );
    expect(byTestId('bug-report-attachment')).toHaveTextContent('notes.txt');
  } finally {
    unmount();
    controller.dispose();
    host.remove();
  }
});

test('compressing a video shows a compressing status instead of taking screenshot', () => {
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <EditableBugReport
        description=""
        screenshots={[]}
        attachments={[]}
        adding={1}
        compressing
        phase="draft"
        notice={null}
        waiting={0}
        onDescribe={() => {}}
        onSend={() => {}}
        onAddFiles={() => {}}
        onRemoveScreenshot={() => {}}
        onRemoveAttachment={() => {}}
        onDiscard={() => {}}
        onClose={() => {}}
      />
    </TaskContext>
  ));
  expect(view.getByTestId('bug-report-compressing')).toHaveTextContent(
    'Compressing video…'
  );
  expect(view.queryByTestId('bug-report-capturing')).toBeNull();
});
