import { expect, test } from 'bun:test';
import { render } from '@solidjs/web';
import { createSignal, flush, onCleanup } from 'solid-js';
import { Section } from '../src/semantic-section';

test('lesson feedback and availability changes preserve the active board instance', () => {
  const [attempt, report] = createSignal({ step: 0, complete: false });
  const host = document.createElement('div');
  let mounts = 0;
  let disposed = 0;
  function Board() {
    mounts++;
    onCleanup(() => {
      disposed++;
    });
    return <input aria-label="Selection" />;
  }
  const dispose = render(
    () => (
      <Section purpose="lesson" unavailable={attempt().complete}>
        <Board />
      </Section>
    ),
    host
  );
  try {
    flush();
    const input = host.querySelector('input');
    if (!input) throw new Error('Missing selection');
    input.value = 'e2';
    for (const [step, complete] of [false, false, true, false].entries()) {
      report({ step: step + 1, complete });
      flush();
      expect(host.querySelector('input')).toBe(input);
      expect(input.value).toBe('e2');
      expect(host.firstElementChild?.hasAttribute('inert')).toBe(complete);
      expect(mounts).toBe(1);
      expect(disposed).toBe(0);
    }
  } finally {
    dispose();
  }
  expect(disposed).toBe(1);
});
