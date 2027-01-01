import { afterEach, expect, test } from 'bun:test';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { SyncScreenView } from '@product/app-root-client/sync-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test.each([390, 1440])(
  'sync keeps its value columns in place as live data arrives at %ipx',
  (width) => {
    const [status, setStatus] = createSignal(INITIAL_SYNC_STATUS);
    renderChrome(
      () => (
        <SyncScreenView
          cause="connected"
          status={status()}
          onRetry={() => Promise.resolve(INITIAL_SYNC_STATUS)}
        />
      ),
      { width, height: 844 }
    );
    const columns = () => [
      ...document.querySelectorAll('[data-current-value]'),
    ];
    const initial = columns();
    expect(initial.map((column) => column.textContent)).toEqual([
      'Not yet',
      'Disconnected',
      'Yes',
      'No',
      'None',
    ]);
    const firstTimestamp = screen.getByText('Not yet');
    setStatus({
      ...INITIAL_SYNC_STATUS,
      connection: 'connected',
      hasSynced: true,
      lastSyncedAtMs: 1_700_000_000_000,
    });
    flush();
    const updated = columns();
    expect(updated).toHaveLength(initial.length);
    for (const [index, column] of initial.entries()) {
      expect(updated[index]).toBe(column);
      expect(
        column
          .querySelector('[data-current-value-label]')
          ?.classList.contains('text-end')
      ).toBe(true);
    }
    expect(firstTimestamp.isConnected).toBe(false);
    expect(updated[0]?.textContent).toContain('2023');
    expect(updated[1]?.textContent).toBe('Connected');
    expect(updated[3]?.textContent).toBe('Yes');
  }
);

test('a successful sync describes the connection without promising that every edit was saved', () => {
  renderChrome(() => (
    <SyncScreenView
      cause="connected"
      status={{
        ...INITIAL_SYNC_STATUS,
        connection: 'connected',
        hasSynced: true,
      }}
      onRetry={() => Promise.resolve(INITIAL_SYNC_STATUS)}
    />
  ));
  const summary = screen.getByTestId('sync-summary');
  expect(summary.textContent).toContain('Connected');
  expect(summary.textContent).not.toContain('Up to date');
  expect(summary.textContent).not.toContain('saved and shared');
  expect(summary.querySelector('[data-status="online"]')).not.toBeNull();
  const error = screen.getByTestId('sync-last-error');
  expect(error.textContent).toContain('Last sync error');
  expect(error.textContent).toContain('None');
});

test('an error arriving later does not push the retry button down', () => {
  const [status, setStatus] = createSignal(INITIAL_SYNC_STATUS);
  renderChrome(() => (
    <SyncScreenView
      cause="connected"
      status={status()}
      onRetry={() => Promise.resolve(INITIAL_SYNC_STATUS)}
    />
  ));
  const retry = screen.getByTestId('sync-retry');

  setStatus({
    ...INITIAL_SYNC_STATUS,
    lastError: 'POST /api/query?cursor=private-data failed',
  });
  flush();

  const error = screen.getByTestId('sync-last-error');
  expect(error.textContent).toContain('Sync couldn’t finish');
  expect(document.body.textContent).not.toContain('/api/query');
  expect(document.body.textContent).not.toContain('private-data');
  expect(
    retry.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('recovering from a sync error leaves the refused edit visible', () => {
  const [error, setError] = createSignal<string | null>('private diagnostic');
  renderChrome(() => (
    <SyncScreenView
      cause="connected"
      status={{
        ...INITIAL_SYNC_STATUS,
        connection: 'connected',
        hasSynced: true,
        lastError: error(),
      }}
      refusedCount={1}
      onRetry={() => Promise.resolve(INITIAL_SYNC_STATUS)}
    />
  ));
  const summary = screen.getByTestId('sync-summary');
  const lastError = screen.getByTestId('sync-last-error');
  const connection = screen.getByTestId('sync-connection');
  expect(connection.textContent).toContain('Sync couldn’t finish');
  expect(summary.textContent).not.toContain('Sync couldn’t finish');
  expect(summary.textContent).toContain('1 change wasn’t saved');
  expect(lastError.textContent).toContain('Sync couldn’t finish');
  setError(null);
  flush();
  expect(connection.textContent).toContain('Connected');
  expect(summary.textContent).toContain('1 change wasn’t saved');
  expect(screen.queryByTestId('sync-last-error')).toBeNull();
});

test.each([true, false])(
  'a service outage leaves the device online and preserves its sync history (engine online %s)',
  (online) => {
    const previous = {
      ...INITIAL_SYNC_STATUS,
      online,
      connection: 'connected',
      hasSynced: true,
      hasEverSynced: true,
      lastSyncedAtMs: 1_700_000_000_000,
      lastError: online ? null : 'POST /api/query?cursor=private failed',
    } as const;
    renderChrome(() => (
      <SyncScreenView
        cause="unreachable"
        status={previous}
        onRetry={async () => previous}
      />
    ));
    const summary = screen.getByTestId('sync-summary');
    expect(summary.textContent).toContain('Can’t reach');
    expect(summary.querySelector('[data-status="warning"]')).not.toBeNull();
    expect(
      screen
        .getByText(/Pending changes stay on this device until the server/)
        .getAttribute('aria-hidden')
    ).toBe('false');
    expect(screen.getByTestId('sync-online').textContent).toContain('Yes');
    expect(screen.getByTestId('sync-server').textContent).toContain(
      'Unavailable'
    );
    expect(screen.getByTestId('sync-has-synced').textContent).toContain('Yes');
    expect(screen.getByText(/2023/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('cursor=private');
  }
);
