import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ClipboardProvider } from '@platform/device-client/solid';
import {
  type ClipboardPort,
  createRecordingClipboard,
} from '@platform/device-shared/clipboard';
import {
  FeedbackRecorder,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import type { SqlStatementResult } from '@product/test-console-client/run-sql-cell';
import { SqlCellResults } from '@product/test-console-client/sql-cell-results';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

const empty: SqlStatementResult = {
  kind: 'rows',
  sql: 'SELECT 1 WHERE 0',
  rows: [],
  columns: [],
  truncated: false,
};

function show(...results: SqlStatementResult[]) {
  return showWithClipboard(createRecordingClipboard(), ...results).view;
}

function showWithClipboard(
  clipboard: ClipboardPort,
  ...results: SqlStatementResult[]
) {
  const time = createHarnessClock();
  const cues: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ClipboardProvider value={clipboard}>
        <FeedbackRecorder record={(cue) => cues.push(cue)}>
          <TaskContext
            scope="application"
            viewport={{ width: 390, height: 844 }}
          >
            <SqlCellResults
              results={() => results}
              elapsedMs={() => 12}
              error={() => null}
            />
          </TaskContext>
        </FeedbackRecorder>
      </ClipboardProvider>
    </ClockProvider>
  ));
  return { view, cues };
}

test('JSON copy waits for the device, offers a retry on failure and confirms once', async () => {
  const first = Promise.withResolvers<void>();
  const writes: string[] = [];
  const { cues } = showWithClipboard(
    {
      writeText(text) {
        writes.push(text);
        return writes.length === 1 ? first.promise : Promise.resolve();
      },
    },
    empty
  );
  screen.getByRole('button', { name: 'Result actions' }).click();
  (await screen.findByText('Copy as JSON')).click();
  expect(cues).not.toContain('copy');
  expect(screen.queryByTestId('toast')).toBeNull();
  const json = JSON.stringify([empty], null, 2);
  expect(writes).toEqual([json]);
  first.reject(new Error('clipboard unavailable'));
  expect(await screen.findByTestId('toast')).toHaveTextContent(
    "Couldn't copy results as JSON"
  );
  expect(cues).not.toContain('copy');
  expect(cues).toContain('error');
  screen.getByRole('button', { name: 'Try again' }).click();
  expect(await screen.findByText('Copied results as JSON')).toBeVisible();
  expect(writes).toEqual([json, json]);
  expect(screen.queryByTestId('toast-retry')).toBeNull();
  expect(cues.filter((cue) => cue === 'copy' || cue === 'success')).toEqual([
    'copy',
  ]);
});

test('CSV copy preserves escaped values and confirms one device write', async () => {
  const clipboard = createRecordingClipboard();
  const { cues } = showWithClipboard(clipboard, {
    ...empty,
    columns: ['name', 'n'],
    rows: [{ name: 'one, "two"', n: 3 }],
  });
  screen.getByRole('button', { name: 'Result actions' }).click();
  (await screen.findByText('Copy as CSV')).click();
  expect(await screen.findByText('Copied results as CSV')).toBeVisible();
  expect(clipboard.writes).toEqual(['name,n\n"one, ""two""",3']);
  expect(cues.filter((cue) => cue === 'copy')).toHaveLength(1);
});

test('an empty result has one count and keeps its timing', () => {
  const view = show(empty);
  expect(view.container.textContent).toContain('0 rows · 12 ms');
  expect(screen.getAllByText(/0 rows/)).toHaveLength(1);
});

test('a single result shows its truncation warning next to the count', () => {
  const view = show({
    ...empty,
    rows: [{ n: 1 }],
    columns: ['n'],
    truncated: true,
  });
  expect(view.container.textContent).toContain('1 row (truncated) · 12 ms');
  expect(screen.getAllByText(/1 row/)).toHaveLength(1);
});

test('multiple statements retain their separate row and change counts', () => {
  show(empty, {
    kind: 'changes',
    sql: 'UPDATE t SET n = 1 WHERE 0',
    changes: 0,
  });
  expect(screen.getByText('#1 · 0 rows')).toBeVisible();
  expect(screen.getByText('#2 · 0 changes')).toBeVisible();
});

test('collapsed batches keep totals and warn that some results were truncated', async () => {
  const view = show(
    { ...empty, columns: ['n'], rows: [{ n: 1 }], truncated: true },
    { ...empty, columns: ['n'], rows: [{ n: 2 }] },
    { kind: 'changes', sql: 'UPDATE t SET n = 1', changes: 1 }
  );
  screen.getByRole('button', { name: 'Result actions' }).click();
  (await screen.findByText('Collapse results')).click();
  await waitFor(() => expect(screen.queryByText('#3 · 1 change')).toBeNull());
  expect(view.container.textContent).toContain(
    '2 rows (truncated) · 1 change · 12 ms'
  );
});
