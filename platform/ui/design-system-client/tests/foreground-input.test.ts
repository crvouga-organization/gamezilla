import { expect, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { followForegroundInput } from '../src/app-preferences-internal';

test('passive foreground pressure spans a held pointer, releases on blur and stops after teardown', () => {
  const { clock, timers } = createHarnessClock();
  const work = installForegroundWork(clock, timers, () => undefined);
  const view = document.defaultView;
  if (!view) throw new Error('missing document window');
  const PageEvent = eventConstructor(view);
  const stop = followForegroundInput(document);
  try {
    clock.advance(800);
    view.dispatchEvent(new PageEvent('keydown'));
    expect(work.limited()).toBe(true);
    clock.advance(250);
    expect(work.limited()).toBe(false);
    view.dispatchEvent(new PageEvent('pointerdown'));
    clock.advance(500);
    expect(work.limited()).toBe(true);
    view.dispatchEvent(new PageEvent('blur'));
    expect(work.limited()).toBe(false);
    view.dispatchEvent(new PageEvent('scroll'));
    expect(work.limited()).toBe(true);
    stop();
    clock.advance(300);
    view.dispatchEvent(new PageEvent('keydown'));
    expect(work.limited()).toBe(false);
  } finally {
    stop();
    work.dispose();
  }
});
