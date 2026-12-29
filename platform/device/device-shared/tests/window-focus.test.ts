import { expect, test } from 'bun:test';
import { createControllableWindowFocus } from '@platform/device-shared/window-focus';

test('a window tells its listeners when it loses and regains focus, once each', () => {
  const { windowFocus, setFocused } = createControllableWindowFocus();
  const heard: boolean[] = [];
  const stop = windowFocus.subscribe((focused) => heard.push(focused));
  setFocused(true);
  setFocused(false);
  setFocused(false);
  setFocused(true);
  expect(heard).toEqual([false, true]);
  stop();
  setFocused(false);
  expect(heard).toEqual([false, true]);
});
