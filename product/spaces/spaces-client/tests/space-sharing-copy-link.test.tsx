import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SharingExample } from '@product/spaces-client/space-management.example';
import { SpaceManagementView } from '@product/spaces-client/space-management-view';
import { SpaceShareAddPeopleView } from '@product/spaces-client/space-share-add-people-view';
import {
  type SpaceShareMode,
  SpaceSharingPanel,
} from '@product/spaces-client/space-sharing-panel';
import {
  AVERY,
  JORDAN,
  MORGAN,
} from '@product/spaces-client/spaces-story.example';
import { createSpaceLink } from '@product/spaces-client/use-space-link';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mountShare(
  onShare: () => Promise<void>,
  shareMode: SpaceShareMode,
  prepare?: () => (() => Promise<void>) | undefined
) {
  const time = createHarnessClock();
  const { unmount } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <SpaceSharingPanel
          onPrepare={prepare?.()}
          onShare={onShare}
          shareMode={shareMode}
          canManage={prepare !== undefined}
          youHost={prepare !== undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const press = () =>
    fireEvent.click(screen.getByTestId(Handles.spaceCopyLink));
  const pass = async (ms: number) => {
    time.clock.advance(ms);
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    flush();
  };
  return { press, pass, unmount };
}

async function triggerShare(
  onShare: () => Promise<void>,
  shareMode: SpaceShareMode = 'copy'
): Promise<(ms: number) => Promise<void>> {
  const { press, pass } = mountShare(onShare, shareMode);
  press();
  await pass(0);
  return pass;
}

function localInvitation(shareMode: SpaceShareMode) {
  const [local, setLocal] = createSignal(true);
  const first = Promise.withResolvers<void>();
  const promote = mock(async () => {
    if (promote.mock.calls.length === 1) await first.promise;
    setLocal(false);
  });
  const hand = mock(async (_url: string) => undefined);
  const link = createSpaceLink(
    {
      origin: () => 'https://example.test',
      clipboard: { writeText: hand },
      ...(shareMode === 'native' ? { shareLink: hand } : {}),
    },
    promote,
    { ready: () => true, whenReady: async () => undefined, isLocal: local }
  );
  const panel = mountShare(
    () => link.share('space-a', 'share-link', { text: 'Join my space' }),
    shareMode,
    () => link.prepare('space-a', 'share-link')
  );
  return { ...panel, first, promote, hand };
}

test.each(['copy', 'native'] as const)(
  'People waits for a deliberate %s press after preparing a local space',
  async (mode) => {
    const { press, pass, promote, hand, first } = localInvitation(mode);
    await pass(0);
    expect(promote).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Prepare link' })).toBeTruthy();
    press();
    press();
    expect(promote).toHaveBeenCalledTimes(1);
    expect(hand).not.toHaveBeenCalled();
    first.resolve();
    await pass(0);
    expect(screen.getByText('Link ready')).toBeTruthy();
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(hand).not.toHaveBeenCalled();
    const native = mode === 'native';
    const label = native ? 'Share link' : 'Copy link';
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(hand).toHaveBeenCalledTimes(1);
    await pass(0);
    expect(hand).toHaveBeenCalledTimes(1);
    if (native) expect(screen.queryByTestId('toast')).toBeNull();
    else
      expect(screen.getByTestId('toast').textContent).toContain('Link copied');
  }
);

test('retrying a refused invitation only prepares the link and leaves the final press to the host', async () => {
  const { press, pass, promote, hand, first } = localInvitation('native');
  press();
  first.reject(new Error('Hosting limit'));
  await pass(0);
  expect(hand).not.toHaveBeenCalled();
  expect(screen.getByTestId('toast').textContent).toContain("Couldn't prepare");
  fireEvent.click(screen.getByTestId('toast-retry'));
  await pass(0);
  expect(promote).toHaveBeenCalledTimes(2);
  expect(hand).not.toHaveBeenCalled();
  expect(screen.getByText('Link ready')).toBeTruthy();
  press();
  expect(hand).toHaveBeenCalledTimes(1);
  await pass(0);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('closing People while preparing a link leaves no late handoff or retry', async () => {
  const { press, pass, first, hand, unmount } = localInvitation('native');
  press();
  unmount();
  first.resolve();
  await pass(0);
  expect(hand).not.toHaveBeenCalled();
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('Copy link copies the link with a toast when no built-in share API is available', async () => {
  await triggerShare(() => Promise.resolve(), 'copy');
  expect(screen.getByTestId('toast').textContent).toContain('Link copied');
  expect(screen.getByTestId(Handles.spaceCopyLink).textContent).toContain(
    'Copy link'
  );
  expect(screen.queryByTestId('toast-retry')).toBeNull();
});

test('a link that could not be copied is a toast with a way to try again', async () => {
  await triggerShare(
    () => Promise.reject(new Error('Clipboard access denied')),
    'copy'
  );
  expect(screen.getByTestId('toast').textContent).toContain("Couldn't copy");
  expect(screen.getByTestId('toast-retry')).toBeTruthy();
  expect(screen.getByTestId(Handles.spaceCopyLink).textContent).toContain(
    'Copy link'
  );
});

test('Share link uses the built-in share API without showing a Link copied toast', async () => {
  const onShare = mock(() => Promise.resolve());
  await triggerShare(onShare, 'native');
  expect(onShare).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByTestId(Handles.spaceCopyLink).textContent).toContain(
    'Share link'
  );
});

test('somebody may look for the right friend for ten minutes before anything is called unanswered', async () => {
  const chosen = Promise.withResolvers<undefined>();
  const pass = await triggerShare(() => chosen.promise, 'native');
  await pass(600_000);
  expect(screen.queryByTestId('toast')).toBeNull();
  chosen.resolve(undefined);
  await pass(0);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('a built-in share failure reports Couldn’t share with a retry action', async () => {
  await triggerShare(
    () => Promise.reject(new Error('Share unavailable')),
    'native'
  );
  expect(screen.getByTestId('toast').textContent).toContain("Couldn't share");
  expect(screen.getByTestId('toast-retry')).toBeTruthy();
});

function mountHostRoster() {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 359, height: 844 }}>
        <SharingExample
          onClose={() => undefined}
          onShare={() => Promise.resolve()}
          shareMode="native"
          canManage
          peopleStatus="ready"
          people={[AVERY, JORDAN]}
          hostId={AVERY.id}
          viewerId={AVERY.id}
          onRemovePerson={() => undefined}
          addPeople={
            <SpaceShareAddPeopleView
              query=""
              onQueryChange={() => undefined}
              candidates={[{ ...MORGAN, searchText: MORGAN.name }]}
              searching={false}
              adding={false}
              access={{ allowed: true }}
              onPick={() => undefined}
              onRetry={() => undefined}
            />
          }
        />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
}

test('People puts names first and offers Add person and Share link only inside Invite', () => {
  mountHostRoster();
  expect(screen.queryAllByRole('tab')).toHaveLength(0);
  expect(screen.getByTestId(Handles.spaceMemberRow(AVERY.id))).toBeDefined();
  expect(screen.getByTestId(Handles.spaceMemberRow(JORDAN.id))).toBeDefined();
  const roster = screen.getByRole('dialog', { name: 'People in this space' });
  const invite = screen.getByRole('button', { name: 'Invite people' });
  expect(roster).toHaveTextContent(JORDAN.name);
  expect(roster.textContent?.indexOf('Invite people')).toBeGreaterThan(
    roster.textContent?.indexOf(JORDAN.name) ?? -1
  );
  expect(screen.queryByTestId(Handles.spaceAddTrigger)).toBeNull();
  expect(screen.queryByTestId(Handles.spaceCopyLink)).toBeNull();
  expect(screen.queryByTestId(Handles.spaceLetAnyoneFind)).toBeNull();
  fireEvent.click(invite);
  flush();
  expect(screen.getByRole('dialog', { name: 'Invite people' })).toBeVisible();
  expect(screen.queryByTestId(Handles.spaceLetAnyoneFind)).toBeNull();
  const actions = screen.getByRole('group', { name: 'Share this space' });
  expect(actions.getAttribute('data-component')).toBe('StackVertical');
  expect(actions.contains(screen.getByTestId(Handles.spaceAddTrigger))).toBe(
    true
  );
  expect(actions.contains(screen.getByTestId(Handles.spaceCopyLink))).toBe(
    true
  );
  expect(screen.getByTestId(Handles.spaceAddTrigger).textContent).toContain(
    'Add person'
  );
  expect(screen.getByTestId(Handles.spaceCopyLink).textContent).toContain(
    'Share link'
  );
});

test('the host is told what letting anyone find the space means, in words that stay put', () => {
  const time = createHarnessClock();
  const asked: boolean[] = [];
  const [anyone, setAnyone] = createSignal(false);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <SpaceManagementView
          page={{ area: 'settings', tab: 'general' }}
          onNavigate={mock()}
          onClose={mock()}
          spaceName="Friday night"
          people={null}
          canManage
          discovery={{
            visibility: 'public',
            anyone: anyone(),
            change: (next) => asked.push(next),
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const toggle = screen.getByRole('switch', {
    name: 'Show to people you may know',
  });
  const meaning =
    'When this is on, friends of friends and people you share a space with see it in Explore and can join.';
  expect(toggle).not.toBeChecked();
  expect(document.body.textContent).toContain(meaning);
  fireEvent.click(toggle);
  expect(asked).toEqual([true]);
  const before = document.body.textContent;
  setAnyone(true);
  flush();
  expect(toggle).toBeChecked();
  expect(document.body.textContent).toBe(before);
});

test('someone who does not run the space is offered no such choice', async () => {
  await triggerShare(() => Promise.resolve());
  expect(screen.queryByTestId(Handles.spaceLetAnyoneFind)).toBeNull();
});
