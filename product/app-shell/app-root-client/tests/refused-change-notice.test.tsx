import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { WriteRefusal } from '@platform/sync-engine-client/write-outcome-reads';
import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  OtherRefusedChanges,
  RefusedChangeCard,
  RefusedChangeNotice,
} from '@product/app-env-client/refused-change-notice';
import { SyncScreen } from '@product/app-root-client/sync-screen';
import {
  SyncStatusLiveBridge,
  SyncStatusRoot,
} from '@product/app-root-client/sync-status-context';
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
  const listeners = new Set<() => void>();
  const engine = syncEngineDouble({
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
  return { engine, set };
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

function renderConnectedSync(engine: SyncEngine) {
  const mutate = mock(async () => ({ ok: true as const, mutationId: 'ack' }));
  const client = mutationClientDouble({ mutate });
  const connected = {
    ...INITIAL_SYNC_STATUS,
    connection: 'connected',
    hasSynced: true,
  } as const;
  renderChrome(() => (
    <SyncEngineProvider value={engine}>
      <MutationClientContext value={client}>
        <SyncStatusRoot>
          <SyncStatusLiveBridge status={() => connected}>
            <SyncScreen />
          </SyncStatusLiveBridge>
        </SyncStatusRoot>
      </MutationClientContext>
    </SyncEngineProvider>
  ));
  return { mutate };
}

test('Sync counts only its own notices and explains each unnamed refusal until dismissed', () => {
  const validation = {
    ...UNKNOWN_REFUSED,
    mutationId: 'invalid-1',
    mutationName: null,
    code: 'VALIDATION_FAILED',
    meta: '{"field":"private-field"}',
  };
  const permission = {
    ...UNKNOWN_REFUSED,
    mutationName: null,
    code: 'FORBIDDEN',
  };
  const { engine, set } = refusalsEngine([AVATAR_REFUSED]);
  const { mutate } = renderConnectedSync(engine);
  const summary = screen.getByTestId('sync-summary');
  expect(summary.querySelector('[data-status="online"]')).not.toBeNull();
  set([AVATAR_REFUSED, validation, permission]);
  expect(summary.textContent).toContain('Connected');
  expect(summary.textContent).toContain('2 changes weren’t saved');
  expect(summary.querySelector('[data-status="warning"]')).not.toBeNull();
  expect(screen.getByTestId('sync-last-error').textContent).toContain('None');
  const [invalid, forbidden] = noticesIn('sync');
  expect(noticesIn('sync')).toHaveLength(2);
  expect(invalid?.textContent).toContain('Some details weren’t accepted');
  expect(invalid?.textContent).toContain('Check what you entered');
  expect(forbidden?.textContent).toContain('Permission needed');
  expect(forbidden?.textContent).toContain('ask for access');
  expect(document.body.textContent).not.toMatch(
    /private-field|policy denied|VALIDATION_FAILED|FORBIDDEN/
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Dismiss “Permission needed”' })
  );
  expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: permission.mutationId,
  });
  expect(summary.textContent).toContain('1 change wasn’t saved');
  expect(noticesIn('sync')).toHaveLength(1);
  expect(noticesIn('sync')[0]).toBe(invalid);
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Dismiss “Some details weren’t accepted”',
    })
  );
  expect(mutate).toHaveBeenLastCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: validation.mutationId,
  });
  expect(noticesIn('sync')).toHaveLength(0);
  expect(summary.querySelector('[data-status="online"]')).not.toBeNull();
  expect(summary.textContent).not.toContain('saved and shared');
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
