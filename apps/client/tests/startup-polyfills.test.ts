import { expect, spyOn, test } from 'bun:test';
import { AssertCrashError } from '@platform/assert-shared/assert-crash-error';
import { assert } from '@platform/assert-shared/singleton';
import '../src/polyfill-entry';

test('browser startup installs disposal symbols and renders assertion failures', () => {
  expect(typeof Symbol.dispose).toBe('symbol');
  expect(typeof Symbol.asyncDispose).toBe('symbol');
  const report = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(() => assert.ok(false, 'startup assertion')).toThrow(
      AssertCrashError
    );
    expect(
      document.getElementById('assert-crash-overlay')?.textContent
    ).toContain('startup assertion');
  } finally {
    document.getElementById('assert-crash-overlay')?.remove();
    report.mockRestore();
  }
});
