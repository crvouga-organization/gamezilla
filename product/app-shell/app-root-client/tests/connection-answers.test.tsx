import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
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
test.each<[string, ConnectionCause, SyncEngineStatus, string]>([
  ['a sync that finished', 'connected', SYNCED, 'Checked for updates'],
  [
    'a device without network',
    'deviceOffline',
    { ...SYNCED, online: false },
    'This device is offline',
  ],
  [
    'a sync that failed',
    'connected',
    { ...SYNCED, lastError: 'POST /api/query failed' },
    'Sync couldn’t finish',
  ],
])(
  'syncing now answers %s although nothing else changes',
  async (_, cause, status, answer) => {
    renderWithNotices(() => (
      <SyncScreenView
        cause={cause}
        status={status}
        onRetry={() => Promise.resolve(status)}
      />
    ));
    expect(await answerTo('sync-retry')).toContain(answer);
  }
);

test('a failed update check never reports a connection or exposes the server response', async () => {
  renderWithNotices(() => (
    <SyncScreenView
      cause="connected"
      status={SYNCED}
      refusedCount={1}
      onRetry={() => Promise.reject(new Error('private diagnostic'))}
    />
  ));
  expect(await answerTo('sync-retry')).toContain('Sync couldn’t finish');
  expect(screen.getByTestId('sync-summary').textContent).toContain(
    '1 change wasn’t saved'
  );
  expect(screen.getByTestId('sync-connection').textContent).toContain(
    'Sync couldn’t finish'
  );
  expect(screen.getByTestId('sync-server').textContent).not.toContain(
    'Connected'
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
  expect(screen.queryByTestId('connection-state-connected')).toBeNull();
});

test('a lost service beats a late successful sync, then recovery clears the warning', async () => {
  const [cause, setCause] = createSignal<ConnectionCause>('connected');
  const attempt = Promise.withResolvers<SyncEngineStatus>();
  renderWithNotices(() => (
    <SyncScreenView
      cause={cause()}
      status={SYNCED}
      onRetry={() => attempt.promise}
    />
  ));
  fireEvent.click(screen.getByTestId('sync-retry'));
  setCause('unreachable');
  flush();
  attempt.resolve(SYNCED);
  const notice = await screen.findByTestId('toast');
  expect(notice.textContent).toContain('Can’t reach');
  expect(notice.textContent).not.toContain('Checked for updates');
  expect(screen.getByTestId('sync-server').textContent).toContain(
    'Unavailable'
  );
  setCause('connected');
  flush();
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(await answerTo('sync-retry')).toContain('Checked for updates');
  setCause('deviceOffline');
  flush();
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByTestId('sync-online').textContent).toContain('No');
});

test('a newer confirmed sync supersedes a delayed error even when the label never changed', async () => {
  const [status, setStatus] = createSignal(SYNCED);
  const old = Promise.withResolvers<SyncEngineStatus>();
  renderWithNotices(() => (
    <SyncScreenView
      cause="connected"
      status={status()}
      onRetry={() => old.promise}
    />
  ));
  fireEvent.click(screen.getByTestId('sync-retry'));
  setStatus({ ...SYNCED, lastSyncedAtMs: 1_700_000_000_000 });
  flush();
  old.reject(new Error('old failure'));
  await old.promise.catch(() => undefined);
  flush();
  expect(screen.getByText(/2023/)).toBeTruthy();
  expect(screen.getByTestId('sync-server').textContent).toContain('Connected');
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a check from a previous visit cannot replace the new screen’s answer', async () => {
  const [active, setActive] = createSignal(true);
  const old = Promise.withResolvers<ConnectionCause>();
  renderWithNotices(() => (
    <>
      <ScreenActivityContext value={{ active }}>
        <ConnectionScreenView
          cause="connected"
          lastSyncedAtMs={null}
          perfEnabled={false}
          onCheckAgain={() => old.promise}
          onNavigate={() => undefined}
        />
      </ScreenActivityContext>
      <SyncScreenView
        cause="connected"
        status={SYNCED}
        onRetry={async () => SYNCED}
      />
    </>
  ));
  fireEvent.click(screen.getByTestId('connection-check-again'));
  setActive(false);
  flush();
  expect(await answerTo('sync-retry')).toContain('Checked for updates');
  setActive(true);
  flush();
  old.resolve('unreachable');
  await old.promise;
  flush();
  expect(screen.getByTestId('toast').textContent).toContain(
    'Checked for updates'
  );
});

test('voluntary offline mode offers one way back without trying to sync', () => {
  const retry = mock(async () => SYNCED);
  const workOnline = mock();
  renderWithNotices(() => (
    <SyncScreenView
      cause="workingOffline"
      status={SYNCED}
      onRetry={retry}
      onWorkOnline={workOnline}
    />
  ));
  expect(screen.queryByTestId('sync-retry')).toBeNull();
  expect(screen.getByTestId('sync-online').textContent).toContain(
    'Not checked'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Work online' }));
  expect(workOnline).toHaveBeenCalledTimes(1);
  expect(retry).not.toHaveBeenCalled();
});

test('the explicit update result supplies the timestamp, session and error together', async () => {
  const savedAt = 1_700_000_000_000;
  renderWithNotices(() => (
    <SyncScreenView
      cause="connected"
      status={{ ...INITIAL_SYNC_STATUS, lastError: 'old failure' }}
      onRetry={async () => ({ ...SYNCED, lastSyncedAtMs: savedAt })}
    />
  ));
  expect(await answerTo('sync-retry')).toContain('Checked for updates');
  expect(screen.getByTestId('sync-server').textContent).toContain('Connected');
  expect(screen.getByTestId('sync-has-synced').textContent).toContain('Yes');
  expect(screen.getByTestId('sync-last-error').textContent).toContain('None');
  expect(screen.getByText(/2023/)).toBeTruthy();
});
