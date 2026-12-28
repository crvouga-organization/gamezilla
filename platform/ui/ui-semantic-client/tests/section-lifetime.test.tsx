import { expect, spyOn, test } from 'bun:test';
import { render } from '@solidjs/web';
import { createSignal, flush, onCleanup, Show } from 'solid-js';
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

test('a confirmation that opens past the end of its region is scrolled whole into view', () => {
  const region = document.createElement('div');
  region.style.overflowY = 'auto';
  Object.defineProperty(region, 'clientHeight', { value: 400 });
  Object.defineProperty(region, 'scrollHeight', { value: 700 });
  const places = spyOn(
    HTMLElement.prototype,
    'getBoundingClientRect'
  ).mockImplementation(function (this: HTMLElement) {
    return this === region
      ? new DOMRect(0, 0, 320, 400)
      : new DOMRect(0, 360, 320, 90);
  });
  document.body.append(region);
  const [asked, ask] = createSignal(false);
  const dispose = render(
    () => (
      <Show
        when={asked()}
        fallback={<Section purpose="workflow">Cancel registration</Section>}
      >
        <Section purpose="confirmation">
          Cancel registration for everyone?
        </Section>
      </Show>
    ),
    region
  );
  try {
    flush();
    expect(region.scrollTop).toBe(0);
    ask(true);
    flush();
    expect(region.scrollTop).toBe(50);
  } finally {
    dispose();
    places.mockRestore();
    region.remove();
  }
});
