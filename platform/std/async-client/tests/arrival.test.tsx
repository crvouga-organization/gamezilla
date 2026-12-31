import { afterEach, describe, expect, test } from 'bun:test';
import { deferredModule } from '@platform/async-client/deferred-component';
import { createArrival } from '@platform/async-client/live-read';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { cleanup, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

type Part = { readonly name: string };

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  flush();
}

function partFailing(times: number) {
  let asked = 0;
  const part = deferredModule<Part>(async () => {
    asked += 1;
    if (asked <= times) throw new Error('offline');
    return { name: 'the picture' };
  });
  return { part, asked: () => asked };
}

function mount(
  part: ReturnType<typeof partFailing>['part'],
  options: Parameters<typeof createArrival>[1] = {},
  timed = true
) {
  const { clock, timers } = createHarnessClock();
  function Shown(): JSX.Element {
    const arrived = createArrival(part, options);
    return (
      <Observation testId="shown">
        {arrived()?.name ?? 'nothing yet'}
      </Observation>
    );
  }
  const view = render(() => (
    <Show when={timed} fallback={<Shown />}>
      <ClockProvider clock={clock} timers={timers}>
        <Shown />
      </ClockProvider>
    </Show>
  ));
  flush();
  return {
    view,
    after: async (ms: number): Promise<void> => {
      clock.advance(ms);
      await settle();
    },
  };
}

const shown = () => screen.getByTestId('shown').textContent;

describe('a part of the app that arrives later', () => {
  test('is shown at once when it is already here', async () => {
    const { part, asked } = partFailing(0);
    await part.load();
    mount(part);
    expect(shown()).toBe('the picture');
    expect(asked()).toBe(1);
  });

  test('is asked for again until it arrives', async () => {
    const { part, asked } = partFailing(2);
    const page = mount(part);
    await settle();
    expect(asked()).toBe(1);
    expect(shown()).toBe('nothing yet');
    await page.after(1_000);
    expect(asked()).toBe(2);
    await page.after(1_999);
    expect(asked()).toBe(2);
    await page.after(1);
    expect(shown()).toBe('the picture');
    await page.after(60_000);
    expect(asked()).toBe(3);
  });

  test('is asked for only when somebody wants it, and at once when they hurry', async () => {
    const { part, asked } = partFailing(1);
    const [wanted, setWanted] = createSignal(false);
    const [hurry, setHurry] = createSignal(0);
    mount(part, { wanted, hurry });
    await settle();
    expect(asked()).toBe(0);
    setWanted(true);
    await settle();
    expect(asked()).toBe(1);
    setHurry(1);
    await settle();
    expect(shown()).toBe('the picture');
  });

  test('is forgotten when the page goes away', async () => {
    const { part, asked } = partFailing(9);
    const page = mount(part);
    await settle();
    page.view.unmount();
    await page.after(60_000);
    expect(asked()).toBe(1);
  });

  test('is asked for once where no clock is at hand', async () => {
    const { part, asked } = partFailing(1);
    mount(part, {}, false);
    await settle();
    expect(asked()).toBe(1);
    expect(shown()).toBe('nothing yet');
  });
});
