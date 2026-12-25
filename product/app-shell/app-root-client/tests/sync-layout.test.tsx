import { afterEach, expect, test } from 'bun:test';
import { SyncScreenView } from '@libs/app-root-client-ts/sync-screen-view';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('an error arriving later does not push the retry button down', () => {
  const [status, setStatus] = createSignal(INITIAL_SYNC_STATUS);
  renderChrome(() => (
    <SyncScreenView status={status()} onRetry={() => undefined} />
  ));
  const retry = screen.getByTestId('sync-retry');

  setStatus({ ...INITIAL_SYNC_STATUS, lastError: 'the server went away' });
  flush();

  const error = screen.getByTestId('sync-last-error');
  expect(
    retry.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});
