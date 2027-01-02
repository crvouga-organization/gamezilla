import { expect, test } from 'bun:test';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { Gather, type SpaceModeChoice } from '@product/space-ui-client/visit';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  createSignal,
  flush,
  isPending,
  Loading,
  latest,
  Show,
} from 'solid-js';

const noop = (): void => undefined;

const HOST_CAN = {
  chooseGame: true,
  setUpGame: true,
  managePeople: true,
};

const VISIT = {
  spaceName: 'Host’s space',
  title: 'Host’s space',
  hostName: 'Host',
  onBack: noop,
  onMembers: noop,
  onSettings: noop,
  onMinimize: noop,
  onLeave: noop,
  onStop: noop,
  onPersonAction: noop,
  personCapabilities: [],
  testIds: {
    back: Handles.spaceBackToSpaces,
    title: Handles.spaceTitle,
    people: Handles.spaceMembersButton,
    settings: Handles.spaceSettings,
    minimize: Handles.spaceClose,
    leave: Handles.spaceLeave,
    stop: Handles.spaceStop,
  },
};

const REFERENCES = {
  waiting: Handles.spaceHostChoosesGame,
  modes: Handles.spaceModes,
  loading: Handles.spaceLoading,
};

const MODES: readonly SpaceModeChoice[] = [
  {
    key: 'vs-bot',
    group: 'play',
    subject: 'automation',
    title: 'Play a bot',
    testId: Handles.spaceMode('vs-bot'),
  },
  {
    key: 'history',
    group: 'support',
    subject: 'history',
    title: 'History',
    testId: Handles.spaceMode('history'),
  },
];

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

function launcher({ painted = true } = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const opened: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={screen.port}>
      <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
        <Gather
          visit={VISIT}
          notice={null}
          roleKnown
          offer={null}
          permissions={HOST_CAN}
          modes={MODES}
          choose={(modeId) => opened.push(modeId)}
          references={REFERENCES}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const tap = (modeId: string): void => {
    view.getByTestId(Handles.spaceMode(modeId)).click();
    flush();
  };
  const busy = (modeId: string): string | null =>
    view.getByTestId(Handles.spaceMode(modeId)).getAttribute('aria-busy');
  const paintThenRun = (): void => {
    screen.paint();
    clock.advance(0);
    flush();
  };
  if (painted) paintThenRun();
  return { view, opened, tap, busy, paintThenRun };
}

test('each group of modes after the first is built in a later paint', () => {
  const { view, paintThenRun } = launcher({ painted: false });
  expect(view.queryByTestId(Handles.spaceMode('vs-bot'))).not.toBeNull();
  expect(view.queryByTestId(Handles.spaceMode('history'))).toBeNull();

  paintThenRun();

  expect(view.queryByTestId(Handles.spaceMode('history'))).not.toBeNull();
  view.unmount();
});

// regression: game-screen-built-before-the-tap-showed
test('a tapped mode shows it is opening before the screen is built', () => {
  const { view, opened, tap, busy, paintThenRun } = launcher();

  tap('vs-bot');

  expect(busy('vs-bot')).toBe('true');
  expect(busy('history')).toBeNull();
  expect(opened).toEqual([]);

  paintThenRun();

  expect(opened).toEqual(['vs-bot']);
  expect(busy('vs-bot')).toBeNull();
  view.unmount();
});

test('only the last mode tapped before the frame opens', () => {
  const { view, opened, tap, paintThenRun } = launcher();

  tap('vs-bot');
  tap('history');
  paintThenRun();

  expect(opened).toEqual(['history']);
  view.unmount();
});

test('tapping the same pending mode before paint keeps its scheduled frame', () => {
  const { view, opened, tap, busy, paintThenRun } = launcher();

  tap('vs-bot');
  expect(busy('vs-bot')).toBe('true');

  tap('vs-bot');
  expect(busy('vs-bot')).toBe('true');
  expect(opened).toEqual([]);

  paintThenRun();
  expect(opened).toEqual(['vs-bot']);
  expect(busy('vs-bot')).toBeNull();
  view.unmount();
});

test('a tapped mode stays on screen and busy until its screen is downloaded', async () => {
  const { clock, timers } = createHarnessClock();
  const painted = paintedScreen();
  const download = Promise.withResolvers<{ Board: () => JSX.Element }>();
  const Board = deferredComponent(() => download.promise, 'Board');
  const room = { answer: (): void => undefined };
  function Launcher() {
    const [screen, setScreen] = createSignal('home');
    const opening = () => (isPending(screen) ? latest(screen) : undefined);
    return (
      <Loading fallback={<Observation testId="blank" />}>
        <Show when={screen() === 'home'} fallback={<Board />}>
          <Gather
            visit={VISIT}
            notice={null}
            roleKnown
            offer={null}
            permissions={HOST_CAN}
            modes={MODES}
            choose={(modeId) => {
              room.answer = () => setScreen(modeId);
            }}
            opening={opening()}
            references={REFERENCES}
          />
        </Show>
      </Loading>
    );
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={painted.port}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <Launcher />
      </TaskContext>
    </ClockProvider>
  ));
  const busy = (modeId: string): string | null =>
    view.getByTestId(Handles.spaceMode(modeId)).getAttribute('aria-busy');
  view.getByTestId(Handles.spaceMode('vs-bot')).click();
  flush();
  painted.paint();
  clock.advance(0);
  flush();
  room.answer();
  flush();

  expect(busy('vs-bot')).toBe('true');
  expect(busy('history')).toBeNull();
  expect(view.queryByTestId('blank')).toBeNull();

  download.resolve({ Board: () => <Observation testId="board" /> });
  await view.findByTestId('board');
  expect(view.queryByTestId(Handles.spaceMode('vs-bot'))).toBeNull();
  view.unmount();
});
