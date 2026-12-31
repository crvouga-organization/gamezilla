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

const room = () =>
  document.querySelector('[data-component="ToastStackReserve"]');

function stage(): HTMLElement {
  const found = document.querySelector('[data-space-row="stage"]');
  if (!(found instanceof HTMLElement)) throw new Error('no stage');
  return found;
}

function openWhileConnecting() {
  const { clock, timers } = createHarnessClock();
  const [online, setOnline] = createSignal(false);
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 414, height: 896 }}>
        <SpaceControlSession
          runsRoom={false}
          hostName="Alice"
          checking={false}
          online={online()}
          following={false}
          onTakeControl={() => {}}
        >
          <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
            <SampleAction>Chess</SampleAction>
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  const scroller = stage();
  scroller.style.overflowY = 'auto';
  scroller.getBoundingClientRect = () =>
    new DOMRect(0, room() === null ? 100 : 180, 414, 700);
  const held = room();
  if (held === null) throw new Error('the notice holds no room');
  held.getBoundingClientRect = () => new DOMRect(0, 100, 414, 72);
  const pass = (ms: number): void => {
    clock.advance(ms);
    flush();
  };
  return {
    scroller,
    pass,
    connect: () => {
      setOnline(true);
      flush();
      pass(10_000);
    },
    scrollTo: (top: number) => {
      scroller.scrollTop = top;
      fireEvent.scroll(scroller);
      pass(1_000);
    },
  };
}

// regression: a-dead-strip-stayed-under-the-space-bar
test('the room a connection notice held goes back at the first tap once the space is connected', () => {
  const space = openWhileConnecting();
  fireEvent.pointerUp(screen.getByText('Chess'));
  space.pass(1_000);
  expect(room()).not.toBeNull();
  space.connect();
  expect(room()).not.toBeNull();
  fireEvent.pointerUp(screen.getByText('Chess'));
  space.pass(1_000);
  expect(room()).toBeNull();
});

test('scrolling past the room gives it back without moving what the person reads', () => {
  const space = openWhileConnecting();
  space.connect();
  space.scrollTo(30);
  expect(room()).not.toBeNull();
  space.scrollTo(200);
  expect(room()).toBeNull();
  expect(space.scroller.scrollTop).toBe(120);
});

test('giving the room back at the very end of the page moves nothing either', () => {
  const space = openWhileConnecting();
  space.connect();
  let scrolled = 0;
  Object.defineProperty(space.scroller, 'scrollTop', {
    get: () => Math.min(scrolled, room() === null ? 1078 : 1158),
    set: (top: number) => {
      scrolled = top;
    },
  });
  space.scrollTo(1158);
  expect(room()).toBeNull();
  expect(space.scroller.scrollTop).toBe(1078);
});
