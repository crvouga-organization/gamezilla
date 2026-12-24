import { expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createFailureHandler } from '../src/recovery';

test('fatal faults are announced once, render untrusted text literally and recover after close', () => {
  const handler = createFailureHandler(createHarnessClock().timers);
  const report = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(handler.match()).toBe(true);
    const context: Record<string, unknown> = {};
    context['circular'] = context;
    handler.crash('<img src="bad">', context);
    handler.crash('second');
    handler.crash('third');
    const failure = document.querySelector('[role="alertdialog"]');
    expect(failure?.querySelector('img')).toBeNull();
    expect(failure?.querySelector('p')?.textContent).toBe('<img src="bad">');
    expect(failure?.querySelector('pre')?.textContent).toBe(
      'Details unavailable'
    );
    expect(
      failure?.querySelector('#assert-suppressed-count')?.textContent
    ).toBe('+2 more');
    expect(failure?.querySelector('button')?.textContent).toBe('Reload');
    failure?.dispatchEvent(new Event('close'));
    expect(failure?.isConnected).toBe(false);
    handler.crash('new failure', { reason: '<input>' });
    expect(
      document.querySelector('#assert-suppressed-count')?.textContent
    ).toBe('');
    expect(
      document.querySelector('#assert-crash-overlay pre')?.textContent
    ).toContain('<input>');
  } finally {
    document.getElementById('assert-crash-overlay')?.remove();
    report.mockRestore();
  }
});
