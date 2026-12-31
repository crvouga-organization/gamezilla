import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  Application,
  Navigation,
} from '@platform/ui-semantic-client/semantic-page';
import {
  FeedbackRecorder,
  LaunchContext,
  TaskContext,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import type {
  SpaceJoinConnection,
  SpaceJoinStatus,
} from '@product/spaces-client/space-join-screen-view';
import { SpaceJoinScreenView } from '@product/spaces-client/space-join-screen-view';
import { SpaceStoppedScreenView } from '@product/spaces-client/space-stopped-screen-view';
import { SpaceUnreachableScreenView } from '@product/spaces-client/space-unreachable-screen-view';
import { JOINED_SPACE } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(child: () => JSX.Element, width = 390) {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        scope="content"
        viewport={{ width, height: 844 }}
        destination={{
          push: () => undefined,
          replace: () => undefined,
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        {child()}
      </TaskContext>
    </ClockProvider>
  ));
}

function Join(props: {
  status: SpaceJoinStatus;
  connection: SpaceJoinConnection;
  needsConnection: boolean;
  waitingForCard?: boolean;
  joinPending?: boolean;
  canLeave?: boolean;
  title?: string;
  onBackToSpaces?: () => void;
  onRetry?: () => Promise<void>;
}) {
  return (
    <SpaceJoinScreenView
      title={props.title ?? JOINED_SPACE.title}
      status={props.status}
      connection={props.connection}
      needsConnection={props.needsConnection}
      space={props.waitingForCard ? null : JOINED_SPACE}
      canLeave={props.canLeave === true}
      joinPending={props.joinPending === true}
      joinDisabled={false}
      onJoin={() => Promise.resolve()}
      onLeave={() => undefined}
      onBackToSpaces={props.onBackToSpaces ?? (() => undefined)}
      onRetry={props.onRetry ?? (() => Promise.resolve())}
    />
  );
}

test.each([
  ['offline', 390],
  ['offline', 1440],
  ['unreachable', 390],
  ['unreachable', 1440],
] as const)(
  '%s space recovery puts retry first at %i px and signals each action',
  (state, width) => {
    const cues: UiCue[] = [];
    const actions: string[] = [];
    const onRetry = () => {
      actions.push('retry');
    };
    const onBackToSpaces = () => actions.push('back');
    mount(
      () => (
        <FeedbackRecorder record={(cue) => cues.push(cue)}>
          {state === 'offline' ? (
            <Join
              status="offline"
              connection="offline"
              needsConnection
              onRetry={async () => onRetry()}
              onBackToSpaces={onBackToSpaces}
            />
          ) : (
            <SpaceUnreachableScreenView
              title={JOINED_SPACE.title}
              onRetry={onRetry}
              onBackToSpaces={onBackToSpaces}
            />
          )}
        </FeedbackRecorder>
      ),
      width
    );
    const retry = screen.getByRole('button', { name: 'Try again' });
    const back = screen.getByRole('button', { name: 'Back to Spaces' });
    expect(retry).toHaveAttribute('data-variant', 'solid');
    expect(back).toHaveAttribute('data-variant', 'outline');
    expect(retry.tabIndex).toBe(0);
    expect(back.tabIndex).toBe(0);
    expect(
      retry.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(retry);
    fireEvent.click(back);
    expect(actions).toEqual(['retry', 'back']);
    expect(cues).toEqual(['retry', 'back']);
  }
);

test.each(['missing', 'unavailable'] as const)(
  '%s keeps Back to Spaces as the only primary recovery',
  (status) => {
    mount(() => (
      <Join status={status} connection="ready" needsConnection={false} />
    ));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Back to Spaces' })
    ).toHaveAttribute('data-variant', 'solid');
  }
);

test('a live link shows progress while the invitation arrives without moving Join', () => {
  const [waiting, setWaiting] = createSignal(true);
  mount(() => (
    <Join
      status="live"
      connection="ready"
      needsConnection={false}
      waitingForCard={waiting()}
    />
  ));
  expect(screen.getByTestId(Handles.spaceJoinOpening)).toBeVisible();
  const join = screen.getByTestId(Handles.spaceJoin);
  expect(join).toBeEnabled();
  setWaiting(false);
  flush();
  expect(screen.queryByTestId(Handles.spaceJoinOpening)).toBeNull();
  expect(
    screen.getByRole('heading', { name: JOINED_SPACE.title })
  ).toBeVisible();
  expect(screen.getByTestId(Handles.spaceJoin)).toBe(join);
});

function roomOfInvitation(): string | undefined {
  const card = document.querySelector('[data-component="Card"]');
  return [...(card?.firstElementChild?.classList ?? [])].find((name) =>
    name.startsWith('min-h-')
  );
}

// regression: join-button-moves-when-invitation-arrives
test.each([390, 1440])(
  'at %i px the wait for an invitation holds the room the invitation takes, so nothing under it moves',
  (width) => {
    const [waiting, setWaiting] = createSignal(true);
    mount(
      () => (
        <Join
          status="live"
          connection="ready"
          needsConnection={false}
          waitingForCard={waiting()}
        />
      ),
      width
    );
    const held = roomOfInvitation();
    expect(held).toBeDefined();
    const guidance = screen.getByTestId('space-join-what-next').textContent;
    setWaiting(false);
    flush();
    expect(roomOfInvitation()).toBe(held);
    expect(screen.getByTestId('space-join-what-next').textContent).toBe(
      guidance
    );
  }
);

test('an offline invitation keeps recovery available even without a saved card', () => {
  mount(() => (
    <Join status="live" connection="offline" needsConnection waitingForCard />
  ));
  expect(screen.getByRole('button', { name: 'Back to Spaces' })).toBeVisible();
  expect(screen.getByTestId(Handles.spaceJoin)).toHaveTextContent(
    'Reconnect and join'
  );
  expect(screen.queryByTestId(Handles.spaceJoinOpening)).toBeNull();
});

test('checking a host explains the wait, then offers Join when ready (regression: space-host-check-has-no-feedback)', () => {
  const [connection, setConnection] =
    createSignal<SpaceJoinConnection>('loading');
  mount(() => (
    <Join status="live" connection={connection()} needsConnection={false} />
  ));
  expect(screen.getByText('Checking the host’s connection…')).toBeTruthy();
  expect(
    screen.queryByText('Join to see who is here and hang out.')
  ).toBeNull();
  expect(screen.queryByTestId(Handles.spaceJoin)).toBeNull();
  setConnection('ready');
  flush();
  expect(screen.queryByText('Checking the host’s connection…')).toBeNull();
  expect(screen.getByTestId(Handles.spaceJoin)).toBeTruthy();
});

test('a live invitation says what joining leads to, except while a join is being checked', () => {
  const [pending, setPending] = createSignal(false);
  mount(() => (
    <Join
      status="live"
      connection="ready"
      needsConnection={false}
      joinPending={pending()}
    />
  ));
  expect(screen.getByTestId('space-join-what-next').textContent).toBe(
    'The host chooses what everyone plays. You can leave any time.'
  );
  setPending(true);
  flush();
  expect(screen.queryByTestId('space-join-what-next')).toBeNull();
});

test('a space whose host is away says on its card when a person can join it, or return to it', () => {
  const [onList, setOnList] = createSignal(false);
  mount(() => (
    <Join
      status="live"
      connection="host-offline"
      needsConnection={false}
      canLeave={onList()}
    />
  ));
  expect(screen.getByTestId('space-join-host-away').textContent).toBe(
    'You can join when the host is back online.'
  );
  expect(screen.queryByTestId('space-join-what-next')).toBeNull();
  expect(screen.queryByTestId(Handles.spaceJoin)).toBeNull();
  setOnList(true);
  flush();
  expect(screen.getByTestId('space-join-host-away').textContent).toBe(
    'You can return when the host is back online.'
  );
});

test('renaming a live space keeps the invitation header full-width and replaces its centered heading instead of shifting it', () => {
  const [title, setTitle] = createSignal("PlayfulDolphin123's space");
  mount(() => (
    <SpaceJoinScreenView
      title={title()}
      status="live"
      connection="ready"
      needsConnection={false}
      space={{ ...JOINED_SPACE, title: title() }}
      canLeave={false}
      joinPending={false}
      joinDisabled={false}
      onJoin={() => Promise.resolve()}
      onLeave={() => undefined}
      onBackToSpaces={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  ));
  const initialHeading = screen.getByRole('heading', {
    name: "PlayfulDolphin123's space",
  });
  const headerSection = initialHeading.parentElement;
  expect(headerSection?.classList.contains('w-full')).toBe(true);

  setTitle('Quoridor club');
  flush();

  const renamedHeading = screen.getByRole('heading', { name: 'Quoridor club' });
  expect(renamedHeading).not.toBe(initialHeading);
  expect(renamedHeading.parentElement).toBe(headerSection);
  expect(headerSection?.classList.contains('w-full')).toBe(true);
});

test('an offline invitation explains the connection requirement once (regression: space-offline-notice-duplicated)', () => {
  const view = mount(() => (
    <Join status="offline" connection="offline" needsConnection />
  ));
  expect(
    view.container.querySelectorAll('[data-testid="spaces-need-connection"]')
  ).toHaveLength(1);
  expect(
    view.container.querySelectorAll('[data-component="Notice"]')
  ).toHaveLength(0);
  expect(view.container.textContent).toContain('Back to Spaces');
});

test('a join that cannot go on heads its centred message with the screen title, once', () => {
  const states: readonly SpaceJoinStatus[] = [
    'loading',
    'unavailable',
    'missing',
    'offline',
  ];
  for (const width of [390, 1280]) {
    for (const status of states) {
      const view = mount(
        () => (
          <Join status={status} connection="offline" needsConnection={false} />
        ),
        width
      );
      const headings = view.container.querySelectorAll('h1');
      expect(headings).toHaveLength(1);
      const heading = headings[0];
      expect(
        heading?.closest('[data-component="SpaceRecoveryState"]')
      ).not.toBeNull();
      const title = heading?.textContent ?? '';
      expect(view.container.textContent?.split(title)).toHaveLength(2);
      cleanup();
    }
  }
});

// regression: invitation-title-jumps-when-the-space-is-renamed
test('a space renamed while its invitation waits keeps the title in place', () => {
  const [title, setTitle] = createSignal('Nova and the long way round');
  mount(() => (
    <Join
      status="live"
      connection="loading"
      needsConnection={false}
      waitingForCard
      title={title()}
    />
  ));
  const before = screen.getByText('Nova and the long way round');
  const line = before.closest('p');
  expect(line?.parentElement?.className).toContain('w-full');
  setTitle('Quoridor club');
  flush();
  expect(before.isConnected).toBe(false);
  expect(screen.getByText('Quoridor club').closest('p')).toBe(line);
});

test('an unanswered join floats beside the check action and clears when confirmed (regression: space-unconfirmed-join-inline)', () => {
  const [pending, setPending] = createSignal(true);
  mount(() => (
    <Join
      status="live"
      connection="ready"
      needsConnection={false}
      joinPending={pending()}
    />
  ));
  const notice = screen.getByTestId(Handles.spaceJoinNotConfirmed);
  expect(notice.closest('[data-component="ToastStack"]')).not.toBeNull();
  expect(screen.getByTestId(Handles.spaceJoin).textContent).toContain(
    "Check if I'm in"
  );
  setPending(false);
  flush();
  expect(screen.queryByTestId(Handles.spaceJoinNotConfirmed)).toBeNull();
});

test('a stopped space says so like every space that cannot go on, with a way back', () => {
  let returned = false;
  const cues: UiCue[] = [];
  mount(() => (
    <FeedbackRecorder record={(cue) => cues.push(cue)}>
      <SpaceStoppedScreenView
        items={[]}
        describe={() => ({ text: '', event: 'stopped' })}
        title="Friday game night"
        hostName="Avery"
        onBackToSpaces={() => {
          returned = true;
        }}
      />
    </FeedbackRecorder>
  ));

  const recoveryState = screen
    .getByText('Friday game night, hosted by Avery')
    .closest('[data-component="SpaceRecoveryState"]');
  const heading = screen.getByRole('heading', {
    level: 1,
    name: 'This space has stopped',
  });
  const back = screen.getByTestId(Handles.spaceStoppedBack);
  expect(recoveryState).not.toBeNull();
  expect(recoveryState?.contains(heading)).toBe(true);
  expect(recoveryState?.contains(back)).toBe(true);
  const bar = screen
    .getByTestId(Handles.spaceStopped)
    .querySelector('[data-component="SpaceBar"]');
  expect(bar).not.toBeNull();
  expect(bar?.contains(screen.getByTestId(Handles.spaceBackToSpaces))).toBe(
    true
  );
  fireEvent.click(back);
  expect(cues).toEqual(['back']);
  expect(returned).toBe(true);
  returned = false;
  fireEvent.click(screen.getByTestId(Handles.spaceBackToSpaces));
  expect(returned).toBe(true);
});

test('the wide join breadcrumb stays put while the lookup resolves', () => {
  const [status, setStatus] = createSignal<SpaceJoinStatus>('loading');
  mount(
    () => (
      <Application
        navigation={
          <Navigation
            scope="application"
            product="App"
            mark="/mark.svg"
            routes={[]}
            current={() => false}
            open={() => undefined}
          />
        }
        status={null}
        account={null}
        notifications={null}
      >
        <LaunchContext opening={() => true}>
          <Join status={status()} connection="ready" needsConnection={false} />
        </LaunchContext>
      </Application>
    ),
    1280
  );
  const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
  expect(trail.textContent).toContain('Join space');
  const initial = trail.textContent;
  for (const answer of ['missing', 'offline', 'unavailable', 'live'] as const) {
    setStatus(answer);
    flush();
    expect(
      screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent
    ).toBe(initial);
  }
});

test('an unanswered space is replaced whole, in the same slots, by a missing space', () => {
  const [status, setStatus] = createSignal<SpaceJoinStatus>('loading');
  const view = mount(() => (
    <LaunchContext opening={() => true}>
      <Join status={status()} connection="ready" needsConnection={false} />
    </LaunchContext>
  ));
  const icon = view.container.querySelector(
    '[data-component="StateBlockIcon"]'
  );
  const heading = screen.getByRole('heading', { name: 'Opening the space…' });
  expect(icon).not.toBeNull();
  expect(heading.parentElement?.classList.contains('w-full')).toBe(true);
  expect(heading.classList.contains('text-center')).toBe(true);

  setStatus('missing');
  flush();

  expect(
    view.container.querySelector('[data-component="StateBlockIcon"]')
  ).not.toBeNull();
  const settled = screen.getByRole('heading', {
    name: "This space can't be found",
  });
  expect(settled.className).toBe(heading.className);
  expect(heading.isConnected).toBe(false);
});
