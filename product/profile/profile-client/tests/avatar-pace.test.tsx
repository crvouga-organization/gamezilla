import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import {
  prefetchAvatarStyles,
  renderAvatarSvg,
} from '@product/profile-client/avatar-style';
import { loadAvatarStyle } from '@product/profile-shared/dicebear-styles';
import { render } from '@solidjs/testing-library';
import { createMemo, flush } from 'solid-js';

function scheduled(seed: string) {
  let paint: ((at: number) => void) | undefined;
  let output: (() => string | undefined) | undefined;
  const frame = {
    synchronizedWithPaint: true,
    request(run: (at: number) => void) {
      paint = run;
      return 1;
    },
    cancel() {
      paint = undefined;
    },
  };
  const noop = () => undefined;
  const timers = {
    setTimeout: noop,
    setInterval: noop,
    clearTimeout: noop,
    clearInterval: noop,
  };
  function Probe() {
    output = createMemo(() =>
      renderAvatarSvg({ style: 'initials', seed, options: {} }, 48)
    );
    return null;
  }
  const view = render(() => (
    <ClockProvider frame={frame} clock={{ now: () => 0 }} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  return {
    dispose: view.unmount,
    read: () => output?.(),
    paint: () => paint?.(16),
    pending: () => !!paint,
  };
}

test('local portrait work waits for a frame and drops an unmounted reader', async () => {
  await Promise.all([prefetchAvatarStyles(), loadAvatarStyle('initials')]);
  const gone = scheduled('cancel local frame');
  expect(gone.read()).toBeUndefined();
  expect(gone.pending()).toBe(true);
  gone.dispose();
  expect(gone.pending()).toBe(false);
  const current = scheduled('local after frame');
  try {
    expect(current.read()).toBeUndefined();
    expect(current.pending()).toBe(true);
    current.paint();
    await Promise.resolve();
    flush();
    expect(current.read()).toContain('<svg');
  } finally {
    current.dispose();
  }
});
