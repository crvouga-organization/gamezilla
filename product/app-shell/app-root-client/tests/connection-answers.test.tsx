import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { ConnectionCause } from '@product/app-root-client/connection-cause';
import { ConnectionScreenView } from '@product/app-root-client/connection-screen-view';
import { SyncScreenView } from '@product/app-root-client/sync-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const SYNCED: SyncEngineStatus = {
  ...INITIAL_SYNC_STATUS,
  connection: 'connected',
  hasSynced: true,
  hasEverSynced: true,
};

function renderWithNotices(ui: () => JSX.Element): void {
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="application" viewport={{ width: 390, height: 844 }}>
        {ui()}
      </TaskContext>
    </ClockProvider>
  ));
}

async function answerTo(press: string): Promise<string> {
  const button = screen.getByTestId(press);
  fireEvent.click(button);
  const notice = await screen.findByTestId('toast');
  expect(button.hasAttribute('disabled')).toBe(false);
  return notice.textContent;
}

// regression: checking-the-connection-said-nothing
test.each<[ConnectionCause, string]>([
  ['connected', 'Connected'],
  ['deviceOffline', 'This device is offline'],
  ['unreachable', 'Can’t reach'],
])(
  'checking the connection again answers %s although nothing else changes',
  async (cause, answer) => {
    renderWithNotices(() => (
      <ConnectionScreenView
        cause={cause}
        lastSyncedAtMs={null}
        perfEnabled={false}
        onCheckAgain={() => Promise.resolve(cause)}
        onNavigate={() => undefined}
      />
    ));
    expect(await answerTo('connection-check-again')).toContain(answer);
  }
);

// regression: syncing-now-said-nothing
test.each<[string, SyncEngineStatus, string]>([
  ['a sync that finished', SYNCED, 'Checked for updates'],
  [
    'a device without network',
    { ...SYNCED, online: false },
    'This device is offline',
  ],
  [
    'a sync that failed',
    { ...SYNCED, lastError: 'POST /api/query failed' },
    'Sync hit a problem',
  ],
])(
  'syncing now answers %s although nothing else changes',
  async (_, status, answer) => {
    renderWithNotices(() => (
      <SyncScreenView status={status} onRetry={() => Promise.resolve(status)} />
    ));
    expect(await answerTo('sync-retry')).toContain(answer);
  }
);

test('a failed update check never reports a connection or exposes the server response', async () => {
  renderWithNotices(() => (
    <SyncScreenView
      status={SYNCED}
      refusedCount={1}
      onRetry={() => Promise.reject(new Error('private diagnostic'))}
    />
  ));
  expect(await answerTo('sync-retry')).toContain('Sync hit a problem');
  expect(screen.getByTestId('sync-summary').textContent).toContain(
    '1 change wasn’t saved'
  );
  expect(document.body.textContent).not.toContain('private diagnostic');
});

test('a late check reflects the current connection and its message expires when that changes', async () => {
  const [cause, setCause] = createSignal<ConnectionCause>('connected');
  const answer = Promise.withResolvers<ConnectionCause>();
  renderWithNotices(() => (
    <ConnectionScreenView
      cause={cause()}
      lastSyncedAtMs={null}
      perfEnabled={false}
      onCheckAgain={() => answer.promise}
      onNavigate={() => undefined}
    />
  ));
  fireEvent.click(screen.getByTestId('connection-check-again'));
  setCause('unreachable');
  flush();
  answer.resolve('connected');
  expect((await screen.findByTestId('toast')).textContent).toContain(
    'Can’t reach'
  );
  setCause('connected');
  flush();
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a rejected check cannot repeat the previous success or leak the response', async () => {
  renderWithNotices(() => (
    <ConnectionScreenView
      cause="connected"
      lastSyncedAtMs={null}
      perfEnabled={false}
      onCheckAgain={() => Promise.reject(new Error('private diagnostic'))}
      onNavigate={() => undefined}
    />
  ));
  const message = await answerTo('connection-check-again');
  expect(message).not.toContain('Connected');
  expect(message).not.toContain('private diagnostic');
});
