import { expect, spyOn, test } from 'bun:test';
import { AssertCrashError } from '@platform/assert-shared/assert-crash-error';
import { assert } from '@platform/assert-shared/singleton';
import '../src/polyfill-entry';

test('browser startup installs disposal symbols and renders assertion failures', () => {
  expect(typeof Symbol.dispose).toBe('symbol');
  expect(typeof Symbol.asyncDispose).toBe('symbol');
  const errors: unknown[] = [];
  const record = (event: Event) => {
    if (event instanceof CustomEvent) errors.push(event.detail);
  };
  let opened = false;
  const open = () => {
    opened = !document.getElementById('assert-crash-overlay');
  };
  document.addEventListener('product-crash', record);
  document.addEventListener('bug-report:open', open);
  const report = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(() => assert.ok(false, 'startup assertion')).toThrow(
      AssertCrashError
    );
    expect(
      document.getElementById('assert-crash-overlay')?.textContent
    ).toContain('startup assertion');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      name: 'AssertCrashError',
      message: 'startup assertion',
    });
    const feedback = Array.from(
      document.querySelectorAll('#assert-crash-overlay button')
    ).find((button) => button.textContent === 'Send feedback');
    if (feedback instanceof HTMLButtonElement) feedback.click();
    expect(opened).toBe(true);
  } finally {
    document.removeEventListener('product-crash', record);
    document.removeEventListener('bug-report:open', open);
    document.getElementById('assert-crash-overlay')?.remove();
    report.mockRestore();
  }
});
