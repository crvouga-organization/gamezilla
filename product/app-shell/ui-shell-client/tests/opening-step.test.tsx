import { expect, test } from 'bun:test';
import { OpeningContext } from '@pkgs/ui-root-client-ts/render-application';
import { OpeningStep } from '@pkgs/ui-shell-client-ts/opening';
import { render } from '@solidjs/web';
import { flush } from 'solid-js';

test('after the landing page opens, session setup still waits for the toolbar to paint', () => {
  const steps: (() => void)[] = [];
  const host = document.createElement('div');
  const dispose = render(
    () => (
      <OpeningContext
        value={{
          queryTimers: () => null,
          ready: () => undefined,
          afterReveal: (run) => run(),
          quietActivity: () => false,
          stage: (run) => run(),
          step: (run) => steps.push(run),
        }}
      >
        <OpeningStep>Toolbar</OpeningStep>
        <OpeningStep afterReveal>Session</OpeningStep>
      </OpeningContext>
    ),
    host
  );
  flush();
  try {
    expect(host.textContent).toBe('Toolbar');
    expect(steps).toHaveLength(1);
    steps[0]?.();
    flush();
    expect(host.textContent).toBe('ToolbarSession');
  } finally {
    dispose();
  }
});

test('a host without a browser opening mounts the session immediately', () => {
  const host = document.createElement('div');
  const dispose = render(
    () => <OpeningStep afterReveal>Session</OpeningStep>,
    host
  );
  try {
    flush();
    expect(host.textContent).toBe('Session');
  } finally {
    dispose();
  }
});
