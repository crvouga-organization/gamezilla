import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  BrowserOpening,
  OpeningContent,
  OpeningHandover,
  OpeningStep,
  useOpening,
} from '@product/ui-shell-client/opening';
import { type JSX, render } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

const openings = new Set<() => void>();
afterEach(() => {
  for (const close of openings) close();
  openings.clear();
});

const LIMIT_MS = 4_000;

function printedLanding() {
  const page = document.createElement('div');
  const landing = document.createElement('main');
  landing.dataset['freshLandingShell'] = 'compact';
  const root = document.createElement('div');
  page.append(landing, root);
  document.body.append(page);
  return { page, landing, root };
}

function heldFrames() {
  const waiting: ((timestampMs: number) => void)[] = [];
  return {
    port: {
      request: (callback: (timestampMs: number) => void) =>
        waiting.push(callback),
    },
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

function firstVisit(
  app: () => JSX.Element,
  pressReleased?: () => Promise<void>,
  behind = true
) {
  const { page, landing, root } = printedLanding();
  const time = createHarnessClock();
  const frames = heldFrames();
  const [started, setStarted] = createSignal(false);
  const [first, setFirst] = createSignal(true);
  let completed = 0;
  const complete = (): void => {
    completed += 1;
  };
  const paced = { timers: time.timers, frames: frames.port };
  const dispose = render(
    () => (
      <BrowserOpening root={root} {...paced} pressReleased={pressReleased}>
        <Show when={first()}>
          <OpeningContent>First screen</OpeningContent>
        </Show>
        <Show when={started()}>
          <OpeningHandover behind={behind} {...paced} onComplete={complete}>
            {app()}
          </OpeningHandover>
        </Show>
      </BrowserOpening>
    ),
    root
  );
  openings.add(() => {
    dispose();
    page.remove();
  });
  const after = async (act: () => void): Promise<void> => {
    act();
    for (let task = 0; task < 6; task += 1) {
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
      flush();
      time.clock.advance(0);
      flush();
    }
  };
  return {
    landing,
    root,
    after,
    completed: () => completed,
    start: () => after(() => setStarted(true)),
    paint: () => after(frames.paint),
    wait: (ms: number) => after(() => time.clock.advance(ms)),
    leave: () => after(() => setFirst(false)),
  };
}

// regression: printed-page-removed-under-a-finger
test('the printed page stays until the finger that is down on it has lifted', async () => {
  const finger = Promise.withResolvers<void>();
  const visit = firstVisit(
    () => 'Opening saved data',
    () => finger.promise
  );
  await visit.after(() => undefined);
  expect(visit.root.textContent).toBe('First screen');
  expect(visit.landing.isConnected).toBe(true);
  await visit.after(finger.resolve);
  expect(visit.landing.isConnected).toBe(false);
});

test('the fonts are looked up in a turn of their own, after the screen is drawn', async () => {
  let lookedUp = 0;
  const before = Object.getOwnPropertyDescriptor(document, 'fonts');
  const fonts = {
    ready: Promise.resolve(),
    load: () => Promise.resolve([]),
    check: () => {
      lookedUp += 1;
      return true;
    },
  };
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: fonts,
  });
  const { page, landing, root } = printedLanding();
  const time = createHarnessClock();
  const dispose = render(
    () => (
      <BrowserOpening
        root={root}
        timers={time.timers}
        frames={heldFrames().port}
      >
        <OpeningContent>First screen</OpeningContent>
      </BrowserOpening>
    ),
    root
  );
  openings.add(() => {
    dispose();
    page.remove();
    if (before === undefined) Reflect.deleteProperty(document, 'fonts');
    else Object.defineProperty(document, 'fonts', before);
  });
  flush();
  expect(root.textContent).toBe('First screen');
  expect(lookedUp).toBe(0);
  time.clock.advance(0);
  expect(lookedUp).toBeGreaterThan(0);
  expect(landing.isConnected).toBe(false);
});

test('the app takes over only once every step of it has been painted', async () => {
  const visit = firstVisit(() => (
    <OpeningContent>
      <OpeningStep afterReveal>
        Tabs
        <OpeningStep afterReveal>Spaces</OpeningStep>
      </OpeningStep>
    </OpeningContent>
  ));
  await visit.after(() => undefined);
  expect(visit.landing.isConnected).toBe(false);
  await visit.start();
  expect(visit.root.textContent).toBe('First screen');
  expect(visit.completed()).toBe(0);
  await visit.paint();
  expect(visit.root.textContent).toBe('First screenTabs');
  expect(visit.completed()).toBe(0);
  await visit.paint();
  expect(visit.root.textContent).toBe('First screenTabsSpaces');
  expect(visit.completed()).toBe(1);
  await visit.leave();
  expect(visit.root.textContent).toBe('TabsSpaces');
});

test('an app that is still waiting for its session has not taken over', async () => {
  const [session, setSession] = createSignal(false);
  const visit = firstVisit(() => (
    <Show when={session()} fallback="Opening saved data">
      <OpeningContent>Tabs</OpeningContent>
    </Show>
  ));
  await visit.start();
  await visit.paint();
  expect(visit.completed()).toBe(0);
  await visit.after(() => setSession(true));
  expect(visit.completed()).toBe(1);
});

test('the app mounts once, and starts its own work while it is still behind', async () => {
  let mounted = 0;
  let begun = 0;
  function App(): JSX.Element {
    mounted += 1;
    useOpening().afterReveal(() => {
      begun += 1;
    });
    return 'Opening saved data';
  }
  const visit = firstVisit(() => <App />);
  await visit.after(() => undefined);
  await visit.start();
  expect([mounted, begun]).toEqual([1, 1]);
  expect(visit.completed()).toBe(0);
});

test('an app that never becomes ready still takes over, once', async () => {
  const [session, setSession] = createSignal(false);
  const visit = firstVisit(() => (
    <Show when={session()} fallback="Opening saved data">
      <OpeningContent>Tabs</OpeningContent>
    </Show>
  ));
  await visit.start();
  await visit.wait(LIMIT_MS - 1);
  expect(visit.completed()).toBe(0);
  await visit.wait(1);
  expect(visit.completed()).toBe(1);
  await visit.after(() => setSession(true));
  expect(visit.completed()).toBe(1);
});

test('an app without a first screen before it takes over as it mounts', async () => {
  const visit = firstVisit(() => 'Opening saved data', undefined, false);
  await visit.start();
  expect(visit.root.textContent).toBe('First screenOpening saved data');
  expect(visit.completed()).toBe(1);
  await visit.wait(LIMIT_MS);
  expect(visit.completed()).toBe(1);
});

test('an app closed while it appears reports nothing', async () => {
  const visit = firstVisit(() => 'Opening saved data');
  await visit.start();
  for (const close of openings) close();
  openings.clear();
  await visit.wait(LIMIT_MS);
  expect(visit.completed()).toBe(0);
});

test('the opening document hides everything that waits behind the first screen', async () => {
  const css = await Bun.file(
    new URL('../src/browser-opening.css', import.meta.url)
  ).text();
  expect(css).toMatch(
    /#root\[data-opening-behind\] > :not\(:first-child\) \{[^}]*position: fixed;[^}]*visibility: hidden;/
  );
});
