import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  LaunchContext,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import { GameVisit, VisitSession } from '@product/space-ui-client/testing';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import { disconnectedGuests } from '@product/spaces-client/use-space-device-control';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, flush } from 'solid-js';

afterEach(cleanup);

const deviceStatus = () => screen.getByTestId('space-device-control-status');
const room = () =>
  document.querySelector('[data-component="ToastStackReserve"]');
const notice = () =>
  document.querySelector('[data-component="SpaceSessionNotice"]');
const syncSpinner = () =>
  screen.queryByRole('status', { name: /Waiting for the space to sync/ });

test('only a missing last connection counts, and a missing host invalidates the roster', () => {
  const host = { id: 'host', clientId: 'phone' };
  const guest = { id: 'guest', clientId: 'laptop' };
  const seats = ['host', 'guest', 'me'];
  expect(
    disconnectedGuests(
      [host, guest, { ...guest, clientId: 'tablet' }],
      seats,
      'host',
      'me'
    )
  ).toEqual([]);
  expect(disconnectedGuests([host, guest], seats, 'host', 'me')).toEqual([]);
  expect(disconnectedGuests([host], seats, 'host', 'me')).toEqual(['guest']);
  expect(disconnectedGuests([], seats, 'host', 'me')).toEqual([]);
  expect(disconnectedGuests([host], ['me'], 'host', 'me')).toEqual([]);
});

function renderPhoneSession(content: () => JSX.Element) {
  const { clock, timers } = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          {content()}
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return { clock, i18n };
}

function renderGuestSession(initiallyFollowing = false) {
  const [online, setOnline] = createSignal(true);
  const [hostOffline, setHostOffline] = createSignal(false);
  const [checking, setChecking] = createSignal(false);
  const [following, setFollowing] = createSignal(initiallyFollowing);
  const view = renderPhoneSession(() => (
    <SpaceControlSession
      runsRoom={false}
      hostName="Alice"
      online={online()}
      following={following()}
      checking={checking()}
      hostOffline={hostOffline()}
      onTakeControl={() => {}}
    >
      <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
        <SampleAction>Move</SampleAction>
      </GameVisit>
    </SpaceControlSession>
  ));
  const disabled = () => screen.getByText('Move').closest('fieldset')?.disabled;
  return {
    ...view,
    disabled,
    setOnline,
    setHostOffline,
    setChecking,
    setFollowing,
  };
}

test.each([
  ['away', 'Control moved to another device.', 'ONqJqS', 'Contrôle transféré.'],
  ['here', 'Control moved here.', 'DrF6c2', 'Contrôle transféré ici.'],
  ['online', 'Reconnected to the space.', '_Wbcnj', 'Connexion rétablie.'],
])(
  'changing language updates the %s notice without restarting its five seconds',
  (kind, english, id, translated) => {
    const { clock, i18n, setFollowing, setOnline } = renderGuestSession();
    flush();
    if (kind === 'online') setOnline(false);
    else if (kind === 'here') setFollowing(true);
    flush();
    if (kind === 'online') setOnline(true);
    else setFollowing(kind === 'away');
    flush();
    expect(screen.getByText(english)).toBeTruthy();
    clock.advance(2000);
    i18n.loadAndActivate({ locale: 'fr', messages: { [id]: [translated] } });
    flush();
    expect(screen.queryByText(english)).toBeNull();
    expect(screen.getByText(translated)).toBeTruthy();
    clock.advance(2999);
    flush();
    expect(screen.getByText(translated)).toBeTruthy();
    clock.advance(1);
    flush();
    expect(screen.queryByText(translated)).toBeNull();
  }
);

test('sync checks leave the stage in place and an offline host gets reserved room', () => {
  const { setChecking, setHostOffline } = renderGuestSession();
  setChecking(true);
  flush();
  expect(syncSpinner()).toBeTruthy();
  expect(room()).toBeNull();
  setChecking(false);
  setHostOffline(true);
  flush();
  expect(screen.getByText(/Alice is offline/)).toBeTruthy();
  expect(room()).not.toBeNull();
});

// regression: space-session-flag-read-halts-screen
test('a board can read the session flags from an effect as control moves', () => {
  const [following, setFollowing] = createSignal(false);
  const read: boolean[] = [];
  function Court(): JSX.Element {
    const session = useSpaceSessionStatus();
    createEffect(
      () =>
        session?.liveReadOnly === true &&
        session.following === true &&
        session.paused !== true,
      (value) => {
        read.push(value);
      }
    );
    return <Observation>Court</Observation>;
  }
  renderPhoneSession(() => (
    <SpaceControlSession
      online
      following={following()}
      onTakeControl={() => {}}
    >
      <Court />
    </SpaceControlSession>
  ));
  flush();
  setFollowing(true);
  flush();
  expect(read).toEqual([false, true]);
});

test.each([
  { state: 'checking the host', checking: true, shown: 'Held' },
  { state: 'the host is offline', hostOffline: true, shown: 'Held' },
  { state: 'another device has control', following: true, shown: 'Running' },
])('a live board holds still while $state', (row) => {
  function Court(): JSX.Element {
    const session = useSpaceSessionStatus();
    return <Observation>{session?.paused ? 'Held' : 'Running'}</Observation>;
  }
  renderPhoneSession(() => (
    <SpaceControlSession
      online
      checking={row.checking === true}
      hostOffline={row.hostOffline === true}
      following={row.following === true}
      onTakeControl={() => {}}
    >
      <Court />
    </SpaceControlSession>
  ));
  flush();
  expect(screen.getByText(row.shown)).toBeTruthy();
});

// regression: space-notice-moves-page-mid-screen
test('a handoff floats and a reconnect leaves the held room alone', () => {
  const { setFollowing, setOnline } = renderGuestSession();
  const placement = () => notice()?.getAttribute('data-placement');
  flush();
  setFollowing(true);
  flush();
  expect(
    screen.getByRole('button', { name: 'Take over on this device' })
  ).toBeTruthy();
  expect(room()).toBeNull();
  expect(placement()).toBe('above-commands');
  setFollowing(false);
  flush();
  setOnline(false);
  flush();
  const held = room();
  const offlineNotice = notice();
  const offlineConnection = offlineNotice?.querySelector(
    '[data-component="StackVertical"]'
  );
  expect(held).not.toBeNull();
  expect(offlineNotice?.parentElement?.getAttribute('data-toast-host')).toBe(
    'top'
  );
  expect(offlineConnection).not.toBeNull();
  setOnline(true);
  flush();
  const reconnectedNotice = notice();
  const reconnectedConnection = reconnectedNotice?.querySelector(
    '[data-component="StackVertical"]'
  );
  expect(screen.getByText('Reconnected to the space.')).toBeTruthy();
  expect(room()).toBe(held);
  expect(reconnectedNotice).not.toBe(offlineNotice);
  expect(
    reconnectedNotice?.parentElement?.getAttribute('data-toast-host')
  ).toBe('bottom');
  expect(reconnectedConnection).not.toBeNull();
  expect(reconnectedConnection).not.toBe(offlineConnection);
});

test.each([false, true])(
  'host return remounts the notice and preserves its reserve (following %s)',
  (following) => {
    const { setHostOffline } = renderGuestSession(following);
    flush();
    setHostOffline(true);
    flush();
    const held = room();
    const hostOfflineNotice = notice();
    const hostOfflineConnection = hostOfflineNotice?.querySelector(
      '[data-component="StackVertical"]'
    );
    expect(held).not.toBeNull();
    expect(screen.getByTestId('space-host-offline')).toBeTruthy();
    expect(hostOfflineNotice?.getAttribute('data-placement')).toBe('top');

    setHostOffline(false);
    flush();

    const reconnectedNotice = notice();
    const reconnectedConnection = reconnectedNotice?.querySelector(
      '[data-component="StackVertical"]'
    );
    expect(room()).toBe(held);
    expect(screen.getByText('Reconnected to the space.')).toBeTruthy();
    expect(reconnectedNotice).not.toBe(hostOfflineNotice);
    expect(reconnectedNotice?.getAttribute('data-placement')).toBe(
      'above-commands'
    );
    expect(reconnectedConnection).not.toBeNull();
    expect(reconnectedConnection).not.toBe(hostOfflineConnection);
  }
);

test('a host keeps pressing while this device reconnects', () => {
  const time = createHarnessClock();
  let presses = 0;
  function Court(): JSX.Element {
    const session = useSpaceSessionStatus();
    return (
      <>
        <Observation>{session?.paused ? 'Held' : 'Running'}</Observation>
        <SampleAction
          run={() => {
            presses += 1;
          }}
        >
          Move
        </SampleAction>
      </>
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 414, height: 714 }}>
        <SpaceControlSession
          runsRoom
          online={false}
          checking
          following={false}
          onTakeControl={() => {}}
        >
          <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
            <Court />
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  const move = screen.getByRole('button', { name: 'Move' });
  expect(screen.getByText('Running')).toBeTruthy();
  expect(move.closest('fieldset')?.disabled).toBe(false);
  expect(screen.queryByText('Waiting to reconnect')).toBeNull();
  fireEvent.click(move);
  expect(presses).toBe(1);
});

test('a guest cannot play while disconnected, checking the host or spectating', () => {
  const { disabled, setOnline, setHostOffline, setChecking, setFollowing } =
    renderGuestSession();
  expect(disabled()).toBe(false);
  setChecking(true);
  flush();
  expect(disabled()).toBe(true);
  setChecking(false);
  setHostOffline(true);
  flush();
  expect(screen.getByText(/Alice is offline/)).toBeTruthy();
  expect(disabled()).toBe(true);
  setHostOffline(false);
  setOnline(false);
  flush();
  expect(screen.getByText('Offline')).toBeTruthy();
  expect(disabled()).toBe(true);
  setOnline(true);
  flush();
  expect(screen.getByText('Reconnected to the space.')).toBeTruthy();
  expect(disabled()).toBe(false);
  setFollowing(true);
  flush();
  expect(screen.getByText('Control moved to another device.')).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'People in this space' })
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Leave space' }).hasAttribute('disabled')
  ).toBe(true);
  expect(disabled()).toBe(true);
  setHostOffline(true);
  flush();
  expect(
    screen.getByRole('button', { name: 'Leave space' }).hasAttribute('disabled')
  ).toBe(false);
  expect(
    screen
      .getByRole('button', { name: 'Take over on this device' })
      .hasAttribute('disabled')
  ).toBe(true);
});

test.each([390, 1440])(
  'the follower has an explicit handoff and cannot take control offline at %ipx',
  (width) => {
    const time = createHarnessClock();
    const [online, setOnline] = createSignal(true);
    const [following, setFollowing] = createSignal(true);
    let claims = 0;
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width, height: 844 }}>
          <SpaceControlSession
            online={online()}
            following={following()}
            onTakeControl={() => {
              claims++;
            }}
          >
            <GameVisit members={() => {}} back={() => {}}>
              <SampleAction>Move</SampleAction>
            </GameVisit>
          </SpaceControlSession>
        </TaskContext>
      </ClockProvider>
    ));
    expect(deviceStatus().getAttribute('data-control')).toBe('following');
    fireEvent.click(
      screen.getByRole('button', { name: 'Take over on this device' })
    );
    expect(claims).toBe(1);
    setOnline(false);
    flush();
    expect(deviceStatus().getAttribute('data-control')).toBe('offline');
    expect(
      screen
        .getByRole('button', { name: 'Take over on this device' })
        .hasAttribute('disabled')
    ).toBe(true);
    setOnline(true);
    setFollowing(false);
    flush();
    expect(deviceStatus().getAttribute('data-control')).toBe('controlling');
    expect(
      screen.queryByRole('button', { name: 'Take over on this device' })
    ).toBeNull();
    expect(deviceStatus().textContent).toBe('');
  }
);

test('mirrored game status remains readable while game buttons are disabled', () => {
  const [following, setFollowing] = createSignal(true);
  renderPhoneSession(() => (
    <VisitSession access={following() ? 'mirror' : 'active'}>
      <GameVisit back={() => {}}>
        <Observation subject="result">Alice has three points</Observation>
        <SampleAction>Make a move</SampleAction>
      </GameVisit>
    </VisitSession>
  ));
  expect(
    screen.getAllByRole('status').map((node) => node.textContent)
  ).toContain('Alice has three points');
  expect(screen.getByRole('main').hasAttribute('inert')).toBe(false);
  expect(
    screen.getByRole('button', { name: 'Make a move' }).closest('fieldset')
      ?.disabled
  ).toBe(true);
  setFollowing(false);
  flush();
  expect(
    screen.getByRole('button', { name: 'Make a move' }).closest('fieldset')
      ?.disabled
  ).toBe(false);
});

// regression: spectator-back-looks-pressable
test('Back is disabled for a spectator instead of silently doing nothing', () => {
  const [following, setFollowing] = createSignal(true);
  let pressed = 0;
  renderPhoneSession(() => (
    <VisitSession access={following() ? 'mirror' : 'active'}>
      <GameVisit
        backLabel="Back to Connect Four"
        backDisabled={following()}
        back={() => {
          pressed += 1;
        }}
      >
        <Observation>Board</Observation>
      </GameVisit>
    </VisitSession>
  ));
  const back = () =>
    screen.getByRole('button', { name: 'Back to Connect Four' });
  expect(back().hasAttribute('disabled')).toBe(true);
  fireEvent.click(back());
  expect(pressed).toBe(0);
  setFollowing(false);
  flush();
  expect(back().hasAttribute('disabled')).toBe(false);
  fireEvent.click(back());
  expect(pressed).toBe(1);
});

// regression: space-session-toast-stuck-forever
test('the disconnected-guests notice can be closed, and a paused session keeps its reason on screen', () => {
  const [hostOffline, setHostOffline] = createSignal(false);
  renderPhoneSession(() => (
    <SpaceControlSession
      runsRoom
      online
      following={false}
      hostOffline={hostOffline()}
      offlineGuests="AgriculturalYak231"
      onTakeControl={() => {}}
    >
      <GameVisit back={() => {}}>
        <SampleAction>Move</SampleAction>
      </GameVisit>
    </SpaceControlSession>
  ));
  expect(screen.getByText(/Disconnected: AgriculturalYak231/)).toBeTruthy();
  expect(screen.queryByTestId('toast-dismiss')).not.toBeNull();
  setHostOffline(true);
  flush();
  expect(screen.queryByTestId('toast-dismiss')).toBeNull();
  setHostOffline(false);
  flush();
  fireEvent.click(screen.getByTestId('toast-dismiss'));
  expect(screen.queryByText(/Disconnected: AgriculturalYak231/)).toBeNull();
});

// regression: space-sync-wait-shown-as-toast
test.each([
  [390, false],
  [390, true],
  [1440, false],
  [1440, true],
])(
  'waiting for the space to sync is a spinner in the bar, never a toast, at %ipx (following %p)',
  (width, following) => {
    const time = createHarnessClock();
    const [checking, setChecking] = createSignal(true);
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width, height: 844 }}>
          <SpaceControlSession
            online={!checking()}
            following={following}
            checking={checking()}
            onTakeControl={() => {}}
          >
            <GameVisit back={() => {}}>
              <SampleAction>Move</SampleAction>
            </GameVisit>
          </SpaceControlSession>
        </TaskContext>
      </ClockProvider>
    ));
    flush();
    expect(syncSpinner()?.closest('header')).toBeTruthy();
    expect(
      syncSpinner()?.querySelector('svg')?.getAttribute('data-activity-motion')
    ).toBe('');
    expect(notice()).toBeNull();
    expect(screen.queryByText('Offline')).toBeNull();
    setChecking(false);
    flush();
    expect(syncSpinner()).toBeNull();
  }
);

// regression: space-sync-wait-drawn-over-bar
test.each([
  [414, false],
  [414, true],
  [1440, false],
  [1440, true],
])(
  'before the first tap, a sync puts a dial in the bar and no words, at %ipx (following %p)',
  (width, following) => {
    const time = createHarnessClock();
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={{ width, height: 714 }}>
          <LaunchContext opening={() => true}>
            <SpaceControlSession
              online={false}
              following={following}
              checking
              onTakeControl={() => {}}
            >
              <GameVisit back={() => {}}>
                <SampleAction>Move</SampleAction>
              </GameVisit>
            </SpaceControlSession>
          </LaunchContext>
        </TaskContext>
      </ClockProvider>
    ));
    flush();
    expect(deviceStatus().textContent).not.toContain(
      'Waiting for the space to sync'
    );
    const dial = syncSpinner()?.querySelector('svg');
    expect(dial?.getAttribute('data-activity-motion')).toBe('');
    expect(dial?.getAttribute('class')).not.toBe('size-full');
  }
);

test('an offline host on a phone keeps its quiet controlling state in the bar', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SpaceControlSession
          runsRoom
          online={false}
          following={false}
          onTakeControl={() => {}}
        >
          <GameVisit back={() => {}}>
            <SampleAction>Move</SampleAction>
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  const status = deviceStatus();
  expect(status.getAttribute('data-control')).toBe('controlling');
  expect(status.textContent).toBe('');
});

test('entering a space while checking and transitioning to controlling never shows "Control moved here."', () => {
  const { setOnline, setChecking, setFollowing } = renderGuestSession();
  setOnline(false);
  setChecking(true);
  setFollowing(false);
  flush();
  setOnline(true);
  setChecking(false);
  flush();
  expect(screen.queryByText('Control moved here.')).toBeNull();
});
