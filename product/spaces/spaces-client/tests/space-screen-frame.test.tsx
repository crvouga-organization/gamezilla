import { afterEach, expect, test } from 'bun:test';
import {
  DeferredFallback,
  deferredComponent,
} from '@platform/async-client/deferred-component';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { Application } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ClaimSpaceShell } from '@product/space-ui-client/testing';
import type { SpaceUpdate } from '@product/space-ui-client/visit';
import {
  type SpaceDetailStatus,
  type SpaceScreenChromeValue,
  SpaceScreenChromeValueProvider,
} from '@product/spaces-client/space-screen-chrome';
import { SpaceScreenFrame } from '@product/spaces-client/space-screen-frame';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { paintedFrame } from './painted-frame';

afterEach(cleanup);

const noop = (): void => {};

function chrome(status: SpaceDetailStatus): SpaceScreenChromeValue {
  return {
    spaceId: 'space-1',
    spaceName: 'Friday game night',
    title: 'Chess',
    runsRoom: false,
    hostName: 'avery',
    people: [{ id: 'me', kind: 'person', name: 'sam', you: true }],
    hostOffline: false,
    status,
    onBack: noop,
    backLabel: undefined,
    backTarget: 'Spaces',
    onMembers: noop,
    onSettings: undefined,
    onMinimize: noop,
    onLeave: noop,
    onStop: undefined,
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
}

function renderFrame(
  status: SpaceDetailStatus | (() => SpaceDetailStatus),
  screen: () => JSX.Element,
  activity: () => SpaceUpdate | null = () => null,
  time: ReturnType<typeof createHarnessClock> & {
    readonly frame?: FramePort;
  } = createHarnessClock()
) {
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={time.frame}>
      <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
        <SpaceScreenChromeValueProvider
          value={{
            ...chrome('ready'),
            get activity() {
              return activity();
            },
            get status() {
              return typeof status === 'string' ? status : status();
            },
          }}
        >
          <DeferredFallback value={() => <Observation testId="app-loading" />}>
            <SpaceScreenFrame>{screen()}</SpaceScreenFrame>
          </DeferredFallback>
        </SpaceScreenChromeValueProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

function byTestId(container: HTMLElement, id: string): Element | null {
  return container.querySelector(`[data-testid="${id}"]`);
}

// regression: space-root-no-way-out
test('at the space’s root back leads to Spaces and says so, over the screen', () => {
  const { container } = renderFrame('ready', () => (
    <Section purpose="process" testId="games">
      {null}
    </Section>
  ));
  const back = byTestId(container, Handles.spaceBackToSpaces);
  expect(back?.getAttribute('aria-label')).toBe('Back to spaces');
  expect(byTestId(container, Handles.spaceTitle)?.textContent).toBe('Chess');
  const stage = container.querySelector('[data-space-row="stage"]');
  expect(stage?.contains(byTestId(container, 'games'))).toBe(true);
});

// regression: opening-a-space-freezes-the-page
test('a space shows its bar first and builds what is in it after that has painted', () => {
  const time = createHarnessClock();
  const frame = paintedFrame();
  let built = 0;
  const { container } = renderFrame(
    'ready',
    () => {
      built += 1;
      return (
        <Section purpose="process" testId="games">
          {null}
        </Section>
      );
    },
    undefined,
    { ...time, frame: frame.port }
  );
  expect(byTestId(container, Handles.spaceTitle)?.textContent).toBe('Chess');
  expect(byTestId(container, Handles.spaceLoading)).toBeNull();
  expect(built).toBe(0);

  const paint = (): void => {
    frame.paint();
    time.clock.advance(0);
    flush();
  };
  paint();
  expect(built).toBe(0);
  paint();
  const stage = container.querySelector('[data-space-row="stage"]');
  expect(stage?.contains(byTestId(container, 'games'))).toBe(true);
  expect(built).toBe(1);
});

test('while the space is reached the stage loads under the space’s rows', () => {
  const { container } = renderFrame('loading', () => (
    <Section purpose="process" testId="games">
      {null}
    </Section>
  ));
  const stage = container.querySelector('[data-space-row="stage"]');
  expect(stage?.contains(byTestId(container, Handles.spaceLoading))).toBe(true);
  expect(byTestId(container, Handles.spaceClose)).not.toBeNull();
  expect(byTestId(container, 'games')).toBeNull();
});

function renderInApp(width: number, arriving: () => boolean) {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width, height: 900 }}>
        <Application
          navigation={<Observation testId="app-bar" />}
          status={null}
          account={null}
          notifications={null}
        >
          <SpaceScreenChromeValueProvider value={chrome('loading')}>
            <SpaceScreenFrame arriving={arriving()}>{null}</SpaceScreenFrame>
          </SpaceScreenChromeValueProvider>
        </Application>
      </TaskContext>
    </ClockProvider>
  )).container;
}

function barsOn(container: HTMLElement): string[] {
  return ['app-bar', Handles.spaceClose].filter(
    (id) => byTestId(container, id) !== null
  );
}

// regression: app-bar-blinks-before-invitation
test('a wide screen keeps the app’s bar until the viewer is known to be in the space', () => {
  const [arriving, setArriving] = createSignal(true);
  const container = renderInApp(1440, arriving);
  const wait = byTestId(container, Handles.spaceLoading);
  expect(wait).not.toBeNull();
  expect(barsOn(container)).toEqual(['app-bar']);
  setArriving(false);
  flush();
  expect(barsOn(container)).toEqual([Handles.spaceClose]);
  expect(byTestId(container, Handles.spaceLoading)).toBe(wait);
});

test('a phone, which has no app bar, shows the space’s own way back from the start', () => {
  const container = renderInApp(390, () => true);
  expect(barsOn(container)).toEqual([Handles.spaceClose]);
});

test('a screen that draws its own shell is rendered bare, once', () => {
  const { container } = renderFrame('ready', () => (
    <>
      <ClaimSpaceShell />
      <Section purpose="process" testId="own-template">
        {null}
      </Section>
    </>
  ));
  expect(container.querySelector('[data-space-row="stage"]')).toBeNull();
  expect(byTestId(container, 'own-template')).not.toBeNull();
});

test('a screen not on a template sits under the space’s top bar, with no row of people', () => {
  const { container } = renderFrame('ready', () => (
    <Section purpose="process" testId="board">
      {null}
    </Section>
  ));
  expect(container.querySelector('[data-space-row="people"]')).toBeNull();
  expect(
    container.querySelector('[data-component="SpacePeopleRow"]')
  ).toBeNull();
  expect(
    byTestId(container, Handles.spaceMembersButton)?.closest(
      '[data-space-row="tools"]'
    )
  ).not.toBeNull();
  const stage = container.querySelector('[data-space-row="stage"]');
  expect(stage?.getAttribute('data-scroll')).toBe('fixed');
  expect(stage?.contains(byTestId(container, 'board'))).toBe(true);
  expect(container.querySelector('h1, h2, [role="heading"]')).toBeNull();
  expect(byTestId(container, Handles.spaceTitle)?.textContent).toBe('Chess');
});

// regression: space-screen-code-loading-covers-space
test('while a screen in the space is still arriving, only the stage loads and the space’s rows stay', async () => {
  let arrive = (): void => {};
  const Board = deferredComponent(
    () =>
      new Promise<{ readonly Board: () => JSX.Element }>((resolve) => {
        arrive = () =>
          resolve({
            Board: () => (
              <Section purpose="process" testId="board">
                {null}
              </Section>
            ),
          });
      }),
    'Board'
  );
  const { container } = renderFrame('ready', () => <Board />);
  const stage = container.querySelector('[data-space-row="stage"]');
  const close = byTestId(container, Handles.spaceClose);
  expect(close).not.toBeNull();
  expect(stage?.contains(byTestId(container, Handles.spaceLoading))).toBe(true);
  arrive();
  await waitFor(() => expect(byTestId(container, 'board')).not.toBeNull());
  expect(byTestId(container, Handles.spaceLoading)).toBeNull();
  expect(
    container
      .querySelector('[data-space-row="stage"]')
      ?.contains(byTestId(container, 'board'))
  ).toBe(true);
  expect(byTestId(container, Handles.spaceClose)).toBe(close);
});

// regression: space-rows-remount-when-stage-changes
test('the space’s rows are the same rows when the stage goes from loading to ready', () => {
  const time = createHarnessClock();
  const [status, setStatus] = createSignal<SpaceDetailStatus>('loading');
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
        <SpaceScreenChromeValueProvider
          value={{
            ...chrome('ready'),
            get status() {
              return status();
            },
          }}
        >
          <SpaceScreenFrame>
            <Section purpose="process" testId="games">
              {null}
            </Section>
          </SpaceScreenFrame>
        </SpaceScreenChromeValueProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const close = byTestId(container, Handles.spaceClose);
  expect(close).not.toBeNull();
  setStatus('ready');
  flush();
  expect(byTestId(container, 'games')).not.toBeNull();
  expect(byTestId(container, Handles.spaceClose)).toBe(close);
});

test('the same spinner and space bar stay visible until a game with its own shell finishes loading', async () => {
  const [status, setStatus] = createSignal<SpaceDetailStatus>('loading');
  const module = Promise.withResolvers<{ default: () => JSX.Element }>();
  const Board = deferredComponent(() => module.promise);
  const view = renderFrame(status, () => (
    <>
      <ClaimSpaceShell />
      <Board />
    </>
  ));
  const spinner = view.getByTestId(Handles.spaceLoading);
  const close = view.getByTestId(Handles.spaceClose);
  setStatus('ready');
  flush();
  expect(view.queryByTestId('app-loading')).toBeNull();
  expect(view.queryByTestId(Handles.spaceLoading)).toBe(spinner);
  expect(view.queryByTestId(Handles.spaceClose)).toBe(close);
  module.resolve({ default: () => <Observation testId="chess-board" /> });
  await waitFor(() => expect(view.queryByTestId('chess-board')).not.toBeNull());
  expect(view.queryByTestId(Handles.spaceLoading)).toBeNull();
  expect(view.container.querySelector('[data-space-row="stage"]')).toBeNull();
});

function calloutsShown(): (string | null)[] {
  return [
    ...document.querySelectorAll('[role="tooltip"]:not([aria-hidden])'),
  ].map((callout) => callout.textContent);
}

// regression: joined-callout-keeps-placeholder-name
test('an arrival is shown by name once the name is known, then goes away', () => {
  const time = createHarnessClock();
  const [activity, setActivity] = createSignal<SpaceUpdate | null>(null);
  const view = renderFrame('ready', () => null, activity, time);
  flush();
  setActivity({ id: '7:0', text: 'Someone joined', event: 'arrived' });
  flush();
  const named = { id: '7:0', text: 'Jordan joined', event: 'arrived' } as const;
  setActivity(named);
  flush();
  expect(calloutsShown()).toEqual(['Jordan joined']);
  time.clock.advance(2000);
  setActivity(named);
  flush();
  time.clock.advance(2000);
  flush();
  expect(calloutsShown()).toEqual([]);
  view.unmount();
});

test('People shows arrivals and departures without stealing focus, and nothing for a return', () => {
  const time = createHarnessClock();
  const [activity, setActivity] = createSignal<SpaceUpdate | null>(null);
  const view = renderFrame('ready', () => null, activity, time);
  flush();
  const focus = document.activeElement;
  setActivity({ id: '7:0', text: 'Jo is back', event: 'back' });
  flush();
  expect(calloutsShown()).toEqual([]);
  setActivity({ id: '8:0', text: 'Jo left', event: 'left' });
  flush();
  expect(calloutsShown()).toEqual(['Jo left']);
  setActivity({ id: '9:0', text: 'Jordan joined', event: 'arrived' });
  flush();
  expect(calloutsShown()).toEqual(['Jordan joined']);
  setActivity({ id: '10:0', text: 'The game started', event: 'started' });
  flush();
  expect(calloutsShown()).toEqual(['Jordan joined']);
  expect(document.activeElement).toBe(focus);
  time.clock.advance(4000);
  flush();
  expect(calloutsShown()).toEqual([]);
  view.unmount();
});
