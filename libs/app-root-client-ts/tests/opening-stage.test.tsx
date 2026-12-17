import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import {
  BrowserOpening,
  OpeningContent,
  OpeningStage,
  OpeningStep,
} from '@pkgs/ui-shell-client-ts/opening';
import { render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

function heldFrames() {
  const waiting: Array<(timestampMs: number) => void> = [];
  return {
    request: (callback: (timestampMs: number) => void) =>
      waiting.push(callback),
    cancel: () => {},
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

async function drain(): Promise<void> {
  for (let step = 0; step < 4; step++) await Promise.resolve();
}

function openDocument() {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  const root = document.createElement('div');
  document.body.append(shell, root);
  const time = createHarnessClock();
  const frames = heldFrames();
  const view = render(
    () => (
      <BrowserOpening root={root} timers={time.timers} frames={frames}>
        <OpeningContent>
          <Observation>Spaces</Observation>
          <OpeningStage>
            <Observation subject="navigation">Tabs</Observation>
          </OpeningStage>
          <OpeningStage>
            <Observation>Directory</Observation>
          </OpeningStage>
        </OpeningContent>
      </BrowserOpening>
    ),
    { container: root }
  );
  const nextTask = (): void => {
    flush();
    time.clock.advance(0);
    flush();
  };
  const dispose = (): void => {
    view.unmount();
    shell.remove();
    root.remove();
  };
  return { shell, root, frames, nextTask, dispose };
}

test('sibling stages share the next paint and the opening waits for both', async () => {
  const opening = openDocument();
  try {
    opening.nextTask();
    expect(opening.root.querySelector('nav')).toBeNull();
    expect(opening.root.textContent).not.toContain('Directory');
    expect(opening.shell.isConnected).toBe(true);
    await drain();
    opening.frames.paint();
    opening.nextTask();
    await drain();
    opening.nextTask();
    expect(opening.root.querySelector('nav')?.textContent).toBe('Tabs');
    expect(opening.root.textContent).toContain('Directory');
    opening.nextTask();
    expect(opening.shell.isConnected).toBe(false);
  } finally {
    opening.dispose();
  }
});

// regression: opening-steps-run-back-to-back-in-one-frame
test('each step waits for the one before it to be painted', async () => {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  const root = document.createElement('div');
  document.body.append(shell, root);
  const time = createHarnessClock();
  const frames = heldFrames();
  const view = render(
    () => (
      <BrowserOpening root={root} timers={time.timers} frames={frames}>
        <OpeningStep>
          <Observation>Session</Observation>
          <OpeningStep>
            <Observation>Directory</Observation>
          </OpeningStep>
        </OpeningStep>
        <OpeningStep>
          <Observation subject="navigation">Tabs</Observation>
        </OpeningStep>
      </BrowserOpening>
    ),
    { container: root }
  );
  const runQueued = async (): Promise<void> => {
    for (let task = 0; task < 4; task++) {
      await drain();
      flush();
      time.clock.advance(0);
      flush();
    }
  };
  try {
    await runQueued();
    expect(root.textContent).toBe('');
    frames.paint();
    await runQueued();
    expect(root.textContent).toBe('Session');
    frames.paint();
    await runQueued();
    expect(root.textContent).toBe('SessionTabs');
    frames.paint();
    await runQueued();
    expect(root.textContent).toBe('SessionDirectoryTabs');
  } finally {
    view.unmount();
    shell.remove();
    root.remove();
  }
});

test('without an opening the children mount at once', () => {
  const view = render(() => (
    <OpeningStage>
      <Observation subject="navigation">Tabs</Observation>
    </OpeningStage>
  ));
  try {
    expect(view.container.textContent).toBe('Tabs');
  } finally {
    view.unmount();
  }
});
