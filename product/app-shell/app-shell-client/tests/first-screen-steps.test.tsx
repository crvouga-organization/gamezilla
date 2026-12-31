import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { ColdSpacesShell } from '@product/app-root-client/cold-spaces-shell';
import { createTimerAnimationFramePort } from '@product/app-root-client/in-memory-client-ports';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { BrowserOpening } from '@product/ui-shell-client/opening';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';

const pages = new Set<HTMLElement>();
afterEach(() => {
  cleanup();
  for (const page of pages) page.remove();
  pages.clear();
});

const PARTS = {
  title: 'h1',
  account: `[data-testid="${Handles.statusCurrentUser}"]`,
  topics: `[data-testid="${Handles.spacesActiveTab}"]`,
  'new space': `[data-testid="${Handles.spaceStart}"]`,
  navigation: `[data-testid="${Handles.tabSpaces}"]`,
  'empty list': '[data-component="EmptyState"]',
};

function openFirstScreen() {
  const page = document.createElement('div');
  const printed = document.createElement('div');
  printed.dataset['startupShell'] = '';
  const root = document.createElement('div');
  page.append(printed, root);
  document.body.append(page);
  pages.add(page);
  const time = createHarnessClock();
  const waiting: ((timestampMs: number) => void)[] = [];
  const frames = {
    request: (callback: (timestampMs: number) => void) =>
      waiting.push(callback),
  };
  renderWithI18n(() => (
    <BrowserOpening root={root} timers={time.timers} frames={frames}>
      <TaskSession scope="content" collection={{ width: 390, height: 844 }}>
        <ColdSpacesShell
          clock={time.clock}
          timers={time.timers}
          frame={createTimerAnimationFramePort(time.clock, time.timers)}
          onUsable={() => undefined}
          onIntent={() => undefined}
        />
      </TaskSession>
    </BrowserOpening>
  ));
  const settle = async (): Promise<void> => {
    for (let task = 0; task < 4; task += 1) {
      for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
      flush();
      time.clock.advance(0);
      flush();
    }
  };
  const drawn = (): string[] =>
    Object.entries(PARTS).flatMap(([name, selector]) =>
      document.querySelector(selector) === null ? [] : [name]
    );
  return {
    printed,
    drawn,
    settle,
    paint: async (): Promise<void> => {
      for (const callback of waiting.splice(0)) callback(0);
      await settle();
    },
  };
}

// regression: first-screen-drawn-in-one-block
test('every part of the first screen is drawn in a step of its own, behind the printed page', async () => {
  const opening = openFirstScreen();
  await opening.settle();
  const steps = [opening.drawn()];
  for (let step = 0; step < Object.keys(PARTS).length; step += 1) {
    expect(opening.printed.isConnected).toBe(true);
    await opening.paint();
    steps.push(opening.drawn());
  }
  const added = steps.map((parts, step) =>
    parts.filter((part) => !steps[step - 1]?.includes(part))
  );
  expect(added).toEqual([
    [],
    ['title'],
    ['account'],
    ['topics'],
    ['new space'],
    ['navigation'],
    ['empty list'],
  ]);
  await opening.settle();
  expect(opening.printed.isConnected).toBe(false);
});
