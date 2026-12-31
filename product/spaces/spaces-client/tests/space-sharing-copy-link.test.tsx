import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SharingExample } from '@product/spaces-client/space-management.example';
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
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

async function triggerShare(
  onShare: () => Promise<void>,
  shareMode: SpaceShareMode = 'copy'
): Promise<(ms: number) => Promise<void>> {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <SpaceSharingPanel
          onShare={onShare}
          shareMode={shareMode}
          canManage={false}
          youHost={false}
        />
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByTestId(Handles.spaceCopyLink));
  const pass = async (ms: number) => {
    time.clock.advance(ms);
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    flush();
  };
  await pass(0);
  return pass;
}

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

test('People sheet combines the people list and Add person + Share link action bar with no tabs', () => {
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
  expect(screen.queryAllByRole('tab')).toHaveLength(0);
  expect(screen.getByTestId(Handles.spaceMemberRow(AVERY.id))).toBeDefined();
  expect(screen.getByTestId(Handles.spaceMemberRow(JORDAN.id))).toBeDefined();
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
        <SpaceSharingPanel
          onShare={() => Promise.resolve()}
          canManage
          youHost
          discovery={{ anyone: anyone(), change: (next) => asked.push(next) }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const toggle = screen.getByRole('switch', {
    name: 'Let anyone find this space',
  });
  const meaning =
    "When this is on, people you don't know see it under Discover and can join.";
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
