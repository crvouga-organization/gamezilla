import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameVisit } from '@product/space-ui-client/testing';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const spaceBar = () =>
  document.querySelector('header[data-component="SpaceBar"]');
const floatingBanner = () =>
  document.querySelector('[data-component="SpaceSessionBanner"]');
const reserve = () =>
  document.querySelector('[data-component="ToastStackReserve"]');

type InitialSession = {
  readonly width: number;
  readonly checking?: boolean;
  readonly online?: boolean;
  readonly following?: boolean;
  readonly controllerAbsent?: boolean;
};

function renderControlSession(initial: InitialSession) {
  const { clock, timers } = createHarnessClock();
  const [checking, setChecking] = createSignal(initial.checking ?? false);
  const [online, setOnline] = createSignal(initial.online ?? true);
  const [following, setFollowing] = createSignal(initial.following ?? false);
  const [controllerAbsent, setControllerAbsent] = createSignal(
    initial.controllerAbsent ?? false
  );
  let takeovers = 0;

  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        scope="content"
        viewport={{ width: initial.width, height: 757 }}
      >
        <SpaceControlSession
          runsRoom
          hostName="Bob"
          checking={checking()}
          online={online()}
          following={following()}
          controllerAbsent={controllerAbsent()}
          onTakeControl={() => {
            takeovers += 1;
          }}
        >
          <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
            <SampleAction>Open history</SampleAction>
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  flush();

  return {
    setChecking,
    setOnline,
    setFollowing,
    setControllerAbsent,
    takeovers: () => takeovers,
    passTime: (ms: number) => {
      clock.advance(ms);
      flush();
    },
  };
}

// regression: space-spectator-banner-shifts-bar-after-sync
test.each([390, 1440])(
  'finishing space sync as a spectator floats the takeover banner instead of growing SpaceBar at %ipx',
  (width) => {
    const session = renderControlSession({
      width,
      checking: true,
      online: false,
      following: false,
    });

    expect(spaceBar()?.querySelector('[data-control="following"]')).toBeNull();
    expect(floatingBanner()).toBeNull();
    expect(reserve()).toBeNull();

    session.setChecking(false);
    session.setOnline(true);
    session.setFollowing(true);
    session.setControllerAbsent(true);
    flush();

    expect(spaceBar()?.querySelector('[data-control="following"]')).toBeNull();
    expect(
      spaceBar()?.querySelector('[data-testid="space-use-this-device"]')
    ).toBeNull();
    expect(reserve()).toBeNull();

    const banner = floatingBanner();
    expect(banner?.getAttribute('data-placement')).toBe('above-commands');
    expect(banner?.querySelector('[data-testid="toast-dismiss"]')).toBeNull();
    const status = screen.getByTestId('space-device-control-status');
    expect(banner?.contains(status)).toBe(true);
    expect(status.getAttribute('data-control')).toBe('following');
    expect(status).toHaveTextContent('Spectating');
    expect(status).toHaveTextContent('Your other device is disconnected.');

    fireEvent.click(screen.getByTestId('space-use-this-device'));
    expect(session.takeovers()).toBe(1);

    session.setFollowing(false);
    session.setControllerAbsent(false);
    flush();

    expect(floatingBanner()).toBeNull();
    expect(
      screen
        .getByTestId('space-device-control-status')
        .getAttribute('data-control')
    ).toBe('controlling');
  }
);

test.each([390, 1440])(
  'losing control mid-session floats the spectator banner without growing SpaceBar at %ipx',
  (width) => {
    const session = renderControlSession({ width, following: false });

    session.setFollowing(true);
    flush();

    expect(spaceBar()?.querySelector('[data-control="following"]')).toBeNull();
    expect(reserve()).toBeNull();
    const banner = floatingBanner();
    expect(banner?.getAttribute('data-placement')).toBe('above-commands');
    expect(banner?.contains(screen.getByTestId('space-use-this-device'))).toBe(
      true
    );
  }
);

test('a space that opens already spectating keeps the banner in SpaceBar until it leaves, then floats on return', () => {
  const session = renderControlSession({ width: 390, following: true });

  expect(spaceBar()?.firstElementChild).toBe(
    screen.getByTestId('space-device-control-status')
  );
  expect(floatingBanner()).toBeNull();

  session.setOnline(false);
  flush();
  expect(spaceBar()?.querySelector('[data-control="following"]')).toBeNull();

  session.setOnline(true);
  flush();
  expect(spaceBar()?.querySelector('[data-control="following"]')).toBeNull();
  expect(
    floatingBanner()?.contains(
      screen.getByTestId('space-device-control-status')
    )
  ).toBe(true);
});

// regression: the-spectating-bar-stayed-over-the-board
test('a floating spectator banner moves into SpaceBar once the watcher taps the page', () => {
  const session = renderControlSession({ width: 390, following: false });
  session.setFollowing(true);
  flush();
  session.passTime(60_000);
  expect(floatingBanner()).not.toBeNull();

  fireEvent.pointerUp(screen.getByText('Open history'));
  session.passTime(1_000);
  const status = screen.getByTestId('space-device-control-status');
  expect(spaceBar()?.firstElementChild).toBe(status);
  expect(floatingBanner()?.contains(status) ?? false).toBe(false);
  fireEvent.click(screen.getByTestId('space-use-this-device'));
  expect(session.takeovers()).toBe(1);

  session.setFollowing(false);
  flush();
  session.setFollowing(true);
  flush();
  expect(spaceBar()?.querySelector('[data-control="following"]')).toBeNull();
  expect(
    floatingBanner()?.contains(
      screen.getByTestId('space-device-control-status')
    )
  ).toBe(true);
});
