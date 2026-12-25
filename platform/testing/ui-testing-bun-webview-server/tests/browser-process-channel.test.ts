import { expect, test } from 'bun:test';
import { reviveBrowserError } from '@platform/ui-testing-bun-webview-server/browser-process-channel';
import { ElementNotFoundError } from '@platform/ui-testing-shared/element-not-found-error';
import { NotImplementedError } from '@platform/ui-testing-shared/not-implemented-error';
import { TimeoutError } from '@platform/ui-testing-shared/timeout-error';
import { UiTestError } from '@platform/ui-testing-shared/ui-test-error';

for (const original of [
  new TimeoutError('Timed out waiting for the account screen', 15000),
  new UiTestError('The browser disconnected'),
  new ElementNotFoundError('sign-in'),
  new NotImplementedError('browser', 'tap'),
]) {
  test(`restores ${original.name} with the worker diagnostic and caller cause`, () => {
    const error = reviveBrowserError(original.name, original.message);
    expect(error).toBeInstanceOf(original.constructor);
    expect(error.name).toBe(original.name);
    expect(error.message).toBe(original.message);
    const context = 'node account: ' + error.message;
    const wrapped = reviveBrowserError(error.name, context, { cause: error });
    expect(wrapped).toBeInstanceOf(original.constructor);
    expect(wrapped.message).toBe(context);
    expect(wrapped.cause).toBe(error);
  });
}

test('an empty worker diagnostic cannot throw while rejecting a call', () => {
  const error = reviveBrowserError('TimeoutError', '');
  expect(error).toBeInstanceOf(TimeoutError);
  expect(error.message).toContain('TimeoutError');
});
