import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { WriteRefusal } from '@platform/sync-engine-client/write-outcome-reads';
import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import {
  OtherRefusedChanges,
  RefusedChangeCard,
  RefusedChangeNotice,
} from '@product/app-env-client/refused-change-notice';
import { DevicePortsProvider } from '@product/app-root-client/device-ports-context';
import { OfflinePreferenceProvider } from '@product/app-root-client/offline-preference';
import { SyncScreen } from '@product/app-root-client/sync-screen';
import {
  SyncStatusLiveBridge,
  SyncStatusRoot,
} from '@product/app-root-client/sync-status-context';
import { BUG_REPORT_REQUEST_EVENT } from '@product/feedback-client/request-bug-report';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderChrome } from './render-chrome';
import { mutationClientDouble, syncEngineDouble } from './sync-engine-double';

beforeAll(() => RefusedChangeCard.preload());
afterEach(cleanup);

const RENAME_REFUSED: WriteRefusal = {
  mutationId: 'rename-1',
  mutationName: 'renameSpace',
  code: 'SPACE_TITLE_NOT_ALLOWED',
  message: 'That space name is not allowed.',
  meta: null,
};

const UNKNOWN_REFUSED: WriteRefusal = {
  mutationId: 'other-1',
  mutationName: 'somethingNew',
  code: 'UNKNOWN_REASON',
  message: 'policy denied: rule spaces.rename at depth 3',
  meta: null,
};

function refusalsEngine(initial: readonly WriteRefusal[]) {
  let rows = initial;
  const refresh = mock(async () => undefined);
  const connected = {
    ...INITIAL_SYNC_STATUS,
    connection: 'connected',
    hasSynced: true,
    hasEverSynced: true,
  } as const;
  const listeners = new Set<() => void>();
  const engine = syncEngineDouble({
    status: { getSnapshot: () => connected, subscribe: () => () => undefined },
    refreshQueries: refresh,
    unheardRefusals: () => ({
      getSnapshot: () => rows,
      getHydrated: () => true,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }),
  });
  const set = (next: readonly WriteRefusal[]): void => {
    rows = next;
    for (const listener of listeners) listener();
    flush();
  };
  return { engine, set, refresh };
}

const RENAME_AGAIN_REFUSED: WriteRefusal = {
  mutationId: 'rename-2',
  mutationName: 'renameSpace',
  code: 'FORBIDDEN',
  message: 'policy denied',
  meta: null,
};

const AVATAR_REFUSED: WriteRefusal = {
  mutationId: 'avatar-1',
  mutationName: 'patchAvatar',
  code: 'FORBIDDEN',
  message: 'policy denied',
  meta: null,
};

function renderNotices(
  engine: SyncEngine,
  toldElsewhere: readonly string[] = []
) {
  const mutate = mock(async () => ({ ok: true as const, mutationId: 'ack' }));
  const client = mutationClientDouble({ mutate });
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SyncEngineProvider value={engine}>
          <MutationClientContext value={client}>
            <Section purpose="process" testId="place-space">
              <RefusedChangeNotice
                mutations={[
                  'renameSpace',
                  'stopSpace',
                  'leaveSpace',
                  'startSpace',
                  'publishPuzzleContent',
                ]}
                toldElsewhere={toldElsewhere}
              />
            </Section>
            <Section purpose="process" testId="place-sync">
              <OtherRefusedChanges />
            </Section>
          </MutationClientContext>
        </SyncEngineProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { mutate };
}

const PLACES = {
  space: Handles.refusedChangesHere,
  sync: Handles.refusedChangesElsewhere,
};

function noticesIn(place: keyof typeof PLACES): readonly HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      `[data-testid="${PLACES[place]}"]:not([inert]) [data-testid="${Handles.refusedChange}"]`
    ),
  ];
}

function dismiss(notice: HTMLElement | undefined): void {
  const control = notice?.querySelector<HTMLElement>(
    '[data-component="NoticeDismiss"]'
  );
  if (control === null || control === undefined) throw new Error('no dismiss');
  fireEvent.click(control);
}

function renderConnectedSync(
  engine: SyncEngine,
  acknowledge: () => Promise<MutateResult> = async () => ({
    ok: true,
    mutationId: 'ack',
  })
) {
  const navigate = mock();
  const router = {
    push: navigate,
    replace: mock(),
    back: mock(),
    canGoBack: () => false,
  };
  const mutate = mock(acknowledge);
  const client = mutationClientDouble({ mutate });
  renderChrome(() => (
    <SyncEngineProvider value={engine}>
      <MutationClientContext value={client}>
        <SyncStatusRoot>
          <SyncStatusLiveBridge status={() => engine.status.getSnapshot()}>
            <TaskSession scope="application" destination={router}>
              <DevicePortsProvider
                network={createInMemoryNetworkStatePort()}
                devMenu={{ registerItems: async () => undefined }}
              >
                <OfflinePreferenceProvider
                  controller={{
                    isOffline: () => false,
                    setOffline: () => undefined,
                    subscribe: () => () => undefined,
                    ready: async () => undefined,
                    persisted: async () => undefined,
                  }}
                >
                  <SyncScreen />
                </OfflinePreferenceProvider>
              </DevicePortsProvider>
            </TaskSession>
          </SyncStatusLiveBridge>
        </SyncStatusRoot>
      </MutationClientContext>
    </SyncEngineProvider>
  ));
  return { mutate, navigate };
}

const PROFILE_REFUSED: WriteRefusal = {
  ...UNKNOWN_REFUSED,
  mutationName: 'updateProfileDetails',
  code: 'VALIDATION_FAILED',
  meta: '{"field":"private-field"}',
};
const PRIVACY_REFUSED: WriteRefusal = {
  ...UNKNOWN_REFUSED,
  mutationId: 'privacy-1',
  mutationName: 'updatePrivacySettings',
  code: 'FORBIDDEN',
};

test('Sync puts rejected work ahead of connection health and opens its own review destinations', () => {
  const { engine, set } = refusalsEngine([AVATAR_REFUSED]);
  const { mutate, navigate } = renderConnectedSync(engine);
  expect(screen.getByTestId('sync-summary').textContent).toContain('Connected');
  set([AVATAR_REFUSED, PROFILE_REFUSED, PRIVACY_REFUSED]);
  const summary = screen.getByTestId('sync-summary');
  expect(summary.textContent).toContain('2 changes weren’t saved');
  expect(summary.textContent).toContain('Sync now checks for updates');
  expect(summary.textContent).not.toContain('Connected');
  expect(summary.querySelector('[data-status="warning"]')).not.toBeNull();
  expect(noticesIn('sync')).toHaveLength(2);
  const connection = screen.getByTestId('sync-connection');
  expect(connection.textContent).toContain('Connected');
  expect(connection.querySelector('[data-status="online"]')).not.toBeNull();
  expect(screen.queryByTestId('sync-last-error')).toBeNull();
  const profile = screen.getByRole('button', { name: /Profile details/ });
  expect(
    profile.compareDocumentPosition(connection) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  fireEvent.click(profile);
  const details = screen.getByRole('link', { name: /Review profile details/ });
  expect(details.getAttribute('href')).toBe('/profile/details');
  details.focus();
  set([{ ...PROFILE_REFUSED }, { ...PRIVACY_REFUSED }]);
  expect(document.activeElement).toBe(details);
  expect(profile.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(details);
  expect(navigate).toHaveBeenCalledWith('/profile/details');
  fireEvent.click(screen.getByRole('button', { name: /Social privacy/ }));
  const privacy = screen.getByRole('link', { name: /Review social privacy/ });
  expect(privacy.getAttribute('href')).toBe('/profile/social-privacy');
  fireEvent.click(privacy);
  expect(navigate).toHaveBeenCalledWith('/profile/social-privacy');
  expect(screen.getByText(/ask for access/)).toBeTruthy();
  expect(mutate).not.toHaveBeenCalled();
  expect(document.body.innerHTML).not.toMatch(
    /private-field|policy denied|VALIDATION_FAILED|FORBIDDEN|updateProfileDetails|privacy-1/
  );
});

test('returning from a review reads the rows restored when the SQL watch opens, even without a new write', () => {
  const rows = [PROFILE_REFUSED, PRIVACY_REFUSED];
  let watching = false;
  const engine = syncEngineDouble({
    unheardRefusals: () => ({
      getSnapshot: () => (watching ? rows : []),
      getHydrated: () => watching,
      subscribe: () => {
        watching = true;
        return () => {
          watching = false;
        };
      },
    }),
  });
  renderConnectedSync(engine);
  expect(noticesIn('sync')).toHaveLength(2);
  cleanup();
  expect(watching).toBe(false);
  renderConnectedSync(engine);
  expect(noticesIn('sync')).toHaveLength(2);
});

test.each([
  ['savePuzzleContentDraft', 'Puzzle draft', '/search'],
  ['ratePuzzleAttempt', 'Puzzle progress', '/search'],
  ['completeGameLesson', 'Lesson progress', '/search'],
  ['synchronizeLiveMatch', 'Game session', '/'],
  ['turnOffPush', 'Device notifications', '/more'],
  ['performNotificationAction', 'Notification', '/notifications'],
] as const)(
  '%s leads back to its task without replaying it',
  (mutationName, task, path) => {
    const { engine } = refusalsEngine([{ ...UNKNOWN_REFUSED, mutationName }]);
    const { navigate, mutate } = renderConnectedSync(engine);
    fireEvent.click(screen.getByText(task));
    const link = screen.getByRole('link', {
      name: /Find the game|Review spaces|Review settings|Review notifications/,
    });
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith(path);
    expect(mutate).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain(mutationName);
  }
);

test('closing recovery, checking for updates and reopening Sync keep the reminders until explicitly reviewed', async () => {
  const { engine, set, refresh } = refusalsEngine([
    PROFILE_REFUSED,
    PRIVACY_REFUSED,
  ]);
  const first = renderConnectedSync(engine);
  const profile = screen.getByRole('button', { name: /Profile details/ });
  fireEvent.click(profile);
  fireEvent.click(profile);
  expect(
    screen.queryByRole('link', { name: /Review profile details/ })
  ).toBeNull();
  expect(noticesIn('sync')).toHaveLength(2);
  fireEvent.click(screen.getByTestId('sync-retry'));
  expect((await screen.findByTestId('toast')).textContent).toContain(
    'Checked for updates'
  );
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(first.mutate).not.toHaveBeenCalled();
  cleanup();
  const { mutate } = renderConnectedSync(engine);
  expect(noticesIn('sync')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: /Social privacy/ }));
  fireEvent.click(screen.getByRole('button', { name: /Mark as reviewed/ }));
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: PRIVACY_REFUSED.mutationId,
  });
  set([PROFILE_REFUSED]);
  expect(screen.getByTestId('sync-summary').textContent).toContain(
    '1 change wasn’t saved'
  );
  expect(noticesIn('sync')).toHaveLength(1);
  expect(screen.getByRole('button', { name: /Profile details/ })).toBeTruthy();
  set([]);
  expect(screen.getByTestId('sync-summary').textContent).toContain('Connected');
  expect(screen.queryByTestId('sync-connection')).toBeNull();
});

test('a failed acknowledgement keeps the change available and the private reason hidden', async () => {
  const { engine } = refusalsEngine([PROFILE_REFUSED]);
  const receipt = Promise.withResolvers<MutateResult>();
  const { mutate } = renderConnectedSync(engine, () => receipt.promise);
  const profile = screen.getByRole('button', { name: /Profile details/ });
  fireEvent.click(profile);
  const mark = screen.getByRole('button', { name: /Mark as reviewed/ });
  fireEvent.click(mark);
  fireEvent.click(mark);
  fireEvent.click(profile);
  fireEvent.click(profile);
  expect(
    screen
      .getByRole('button', { name: /Clearing reminder/ })
      .hasAttribute('disabled')
  ).toBe(true);
  expect(mutate).toHaveBeenCalledTimes(1);
  expect(noticesIn('sync')).toHaveLength(1);
  receipt.resolve({ ok: false, failures: [] });
  expect(await screen.findByText(/Couldn’t clear this reminder/)).toBeTruthy();
  expect(
    screen.getByRole('link', { name: /Review profile details/ })
  ).toBeTruthy();
  expect(document.body.textContent).not.toContain('private-field');
});

test('unnamed and unrecognized changes offer safe help without inventing a destination', () => {
  const validation = { ...PROFILE_REFUSED, mutationName: null };
  const permission = { ...PRIVACY_REFUSED, mutationName: 'private-operation' };
  const { engine } = refusalsEngine([validation, permission]);
  const { mutate } = renderConnectedSync(engine);
  fireEvent.click(
    screen.getByRole('button', { name: /Some details weren’t accepted/ })
  );
  expect(screen.getByText(/Check what you entered/)).toBeTruthy();
  const feedback = mock((_event: Event) => undefined);
  document.addEventListener(BUG_REPORT_REQUEST_EVENT, feedback, { once: true });
  fireEvent.click(screen.getByRole('button', { name: /Send feedback/ }));
  expect(feedback).toHaveBeenCalledTimes(1);
  expect(feedback.mock.calls[0]?.[0]).toMatchObject({ detail: null });
  fireEvent.click(screen.getByRole('button', { name: /Permission needed/ }));
  expect(
    screen.getByRole('link', { name: /Check account/ }).getAttribute('href')
  ).toBe('/more/account');
  expect(mutate).not.toHaveBeenCalled();
  expect(document.body.innerHTML).not.toMatch(
    /private-operation|policy denied|private-field|FORBIDDEN/
  );
});

test('a refused change is told over the page it lives on, moving none of it, says what and why, and stays until dismissed', () => {
  const { engine, set } = refusalsEngine([
    RENAME_REFUSED,
    RENAME_AGAIN_REFUSED,
  ]);
  const { mutate } = renderNotices(engine);
  const [rename, ...rest] = noticesIn('space');
  expect(rest).toHaveLength(0);
  expect(rename?.getAttribute('data-component')).toBe('Notice');
  expect(rename?.getAttribute('data-tone')).toBe('warning');
  expect(rename?.textContent).toContain("Your space wasn't renamed");
  expect(rename?.querySelector('button')?.getAttribute('aria-label')).toBe(
    "Dismiss “Your space wasn't renamed”"
  );
  expect(rename?.textContent).toContain('That space name is not allowed.');
  expect(rename?.textContent).toContain('The change was undone.');
  expect(rename?.getAttribute('data-mutation')).toBe('renameSpace');
  expect(rename?.getAttribute('data-code')).toBe('SPACE_TITLE_NOT_ALLOWED');
  expect(noticesIn('sync')).toHaveLength(0);
  expect(
    document.querySelector('[data-component="DismissibleBanner"]')
  ).toBeNull();
  expect(mutate).not.toHaveBeenCalled();

  dismiss(rename);
  expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: RENAME_REFUSED.mutationId,
  });
  const [next, ...remaining] = noticesIn('space');
  expect(remaining).toHaveLength(0);
  expect(next?.textContent).toContain("Your space wasn't renamed");
  expect(next?.textContent).toContain('ask for access');

  set([RENAME_AGAIN_REFUSED, AVATAR_REFUSED, UNKNOWN_REFUSED]);
  const sync = noticesIn('sync').map((node) => node.textContent ?? '');
  expect(sync).toEqual([expect.stringContaining("A change wasn't saved")]);
  expect(sync.join(' ')).toContain(
    'This request was not saved. Check the current details before trying again.'
  );
  expect(sync.join(' ')).not.toMatch(
    /policy denied|somethingNew|UNKNOWN_REASON/
  );
  expect(
    noticesIn('sync')[0]?.querySelector('button')?.getAttribute('aria-label')
  ).toBe("Dismiss “A change wasn't saved”");
  dismiss(noticesIn('sync')[0]);
  expect(mutate).toHaveBeenLastCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: UNKNOWN_REFUSED.mutationId,
  });
  expect(noticesIn('sync')).toHaveLength(0);
});

// regression: missing-space-refusal-claims-restoration
test.each(['stopSpace', 'leaveSpace', 'renameSpace'])(
  'a missing space refusal for %s never claims the space was restored',
  (mutationName) => {
    const { engine } = refusalsEngine([
      {
        mutationId: '01a15f12-f11a-777a-bce2-f15100106781',
        mutationName,
        code: 'SPACE_NOT_FOUND',
        message: 'Space not found.',
        meta: null,
      },
    ]);
    const { mutate } = renderNotices(engine);
    const [notice] = noticesIn('space');
    expect(notice?.textContent).toContain('That space could not be found');
    expect(notice?.textContent).toContain(
      'choose another space from the lobby'
    );
    expect(notice?.textContent).not.toContain('undone');
    expect(notice?.textContent).not.toContain("wasn't ended");
    expect(notice?.textContent).not.toContain("didn't leave");
    expect(noticesIn('sync')).toHaveLength(0);
    dismiss(notice);
    expect(noticesIn('space')).toHaveLength(0);
    expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
      mutationId: '01a15f12-f11a-777a-bce2-f15100106781',
    });
  }
);

test('publication refusal details select safe local guidance without rendering remote text', () => {
  // regression: puzzle-publication-refusal-details-lost
  const { engine } = refusalsEngine([
    {
      mutationId: 'pack-publication-after-River-withdrawal',
      mutationName: 'publishPuzzleContent',
      code: 'PUZZLE_PUBLICATION_INVALID',
      message: 'private SQL diagnostic from server',
      meta: JSON.stringify({
        issues: [
          { code: 'PACK_PUZZLE_UNAVAILABLE', message: 'untrusted issue text' },
        ],
      }),
    },
  ]);
  renderNotices(engine);
  const [notice] = noticesIn('space');
  expect(notice?.textContent).toContain('no longer available');
  expect(notice?.textContent).toContain('Your pack draft is kept.');
  expect(notice?.textContent).toContain('then choose Publish');
  expect(notice?.textContent).not.toContain('private SQL');
  expect(notice?.textContent).not.toContain('untrusted issue text');
  expect(noticesIn('sync')).toHaveLength(0);
});

test('a new space refused because its id belongs to another account says so and what to do next', () => {
  // regression: new-space-refusal-after-sign-in-says-nothing
  const { engine } = refusalsEngine([
    {
      mutationId: 'create-after-sign-in',
      mutationName: 'startSpace',
      code: 'SPACE_TAKEN',
      message: 'This space already belongs to another account.',
      meta: null,
    },
  ]);
  const { mutate } = renderNotices(engine);
  const [notice] = noticesIn('space');
  expect(notice?.textContent).toContain("Your new space wasn't created");
  expect(notice?.textContent).toContain('before signing in');
  expect(notice?.textContent).toContain('start a new space');
  expect(notice?.textContent).not.toContain('Check the current details');
  expect(noticesIn('sync')).toHaveLength(0);
  dismiss(notice);
  expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: 'create-after-sign-in',
  });
});

test('a new space refused for the hosting limit is told by the invitation, not again as an unexplained notice', () => {
  // regression: hosting-limit-refusal-reappears-every-visit
  const { engine } = refusalsEngine([
    {
      mutationId: 'create-over-limit',
      mutationName: 'startSpace',
      code: 'limit_reached',
      message: 'Limit reached: hostedSpaces',
      meta: null,
    },
  ]);
  renderNotices(engine, ['limit_reached']);
  expect(noticesIn('space')).toHaveLength(0);
  expect(noticesIn('sync')).toHaveLength(0);
});
