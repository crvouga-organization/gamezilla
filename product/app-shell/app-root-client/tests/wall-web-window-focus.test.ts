import { expect, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { wallWebWindowFocus } from '@platform/device-client/wall-web-device';

test('a browser window tells when it loses and regains focus, until nobody listens', () => {
  const heard: boolean[] = [];
  const WindowEvent = eventConstructor(window);
  const stop = wallWebWindowFocus().subscribe((focused) => heard.push(focused));
  window.dispatchEvent(new WindowEvent('blur'));
  window.dispatchEvent(new WindowEvent('focus'));
  expect(heard).toEqual([false, true]);
  stop();
  window.dispatchEvent(new WindowEvent('blur'));
  expect(heard).toEqual([false, true]);
});
