import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import { hearStrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { OutdatedNotice } from '@platform/ui-client/action-notice';
import { ReadError } from '@platform/ui-client/error-state';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { ToastProvider } from '@platform/ui-client/toaster';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

const ANSWERED_WITHIN_MS = 1_000;
const TRYING = 'Trying again…';

type Retry = () => Promise<unknown>;

const FAILURES = [
  [
    'nothing could be read',
    (retry: Retry) => <ReadError title="Couldn't load games" retry={retry} />,
  ],
  [
    'the device is offline',
    (retry: Retry) => (
      <ReadError title="Couldn't load games" offline retry={retry} />
    ),
  ],
  [
    'what is shown may be out of date',
    (retry: Retry) => <OutdatedNotice retry={retry} />,
  ],
] as const;

function show(failure: (retry: Retry) => JSX.Element, read: Retry) {
  const harness = createHarnessClock();
  const [isMissing, setMissing] = createSignal(true);
  let reads = 0;
  const retry = (): Promise<unknown> => {
    reads += 1;
    return read();
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
        <ToastProvider>
          <Show when={isMissing()} fallback={<p>{'The games'}</p>}>
            {failure(retry)}
          </Show>
        </ToastProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();
  const button = (): HTMLElement =>
    screen.getByRole('button', { name: /Try again|Trying again/ });
  return {
    reads: () => reads,
    button,
    press: async (): Promise<void> => {
      fireEvent.click(button());
      await waitQuiescence();
      flush();
    },
    pass: async (ms: number): Promise<void> => {
      harness.clock.advance(ms);
      await waitQuiescence();
      flush();
    },
    arrive: (): void => {
      setMissing(false);
      flush();
    },
    said: (): readonly string[] =>
      screen.queryAllByTestId('toast').map(({ textContent }) => textContent),
    close: view.unmount,
  };
}

// regression: trying-again-in-vain-answered-nothing
test.each(FAILURES)(
  'when %s, trying again in vain is answered every time',
  async (_case, failure) => {
    const failed = show(failure, () => Promise.resolve());
    try {
      for (const _press of ['first', 'second']) {
        await failed.press();
        await failed.pass(ANSWERED_WITHIN_MS);
        expect(failed.said()).toHaveLength(1);
        expect(failed.said()[0]).toContain("Still couldn't load");
        await failed.pass(10_000);
        expect(failed.said()).toEqual([]);
      }
      expect(failed.reads()).toBe(2);
    } finally {
      failed.close();
    }
  }
);

test('a read that works takes the failure away and says nothing', async () => {
  const [, failure] = FAILURES[0];
  const failed = show(failure, () => Promise.resolve());
  try {
    await failed.press();
    failed.arrive();
    await failed.pass(ANSWERED_WITHIN_MS);
    expect(failed.said()).toEqual([]);
  } finally {
    failed.close();
  }
});

test('what arrives later takes the message away with the failure', async () => {
  const [, failure] = FAILURES[0];
  const failed = show(failure, () => Promise.resolve());
  try {
    await failed.press();
    await failed.pass(ANSWERED_WITHIN_MS);
    expect(failed.said()).toHaveLength(1);
    failed.arrive();
    expect(failed.said()).toEqual([]);
  } finally {
    failed.close();
  }
});

test('while a read is under way the button says so and asks only once', async () => {
  const [, failure] = FAILURES[0];
  const slow = Promise.withResolvers<unknown>();
  const failed = show(failure, () => slow.promise);
  try {
    await failed.press();
    await failed.pass(ANSWERED_WITHIN_MS);
    expect(failed.button()).toHaveTextContent(TRYING);
    await failed.press();
    expect(failed.reads()).toBe(1);
    expect(failed.said()).toEqual([]);

    slow.resolve('no answer');
    await waitQuiescence();
    await failed.pass(ANSWERED_WITHIN_MS);
    expect(failed.button()).not.toHaveTextContent(TRYING);
    expect(failed.said()).toHaveLength(1);
  } finally {
    failed.close();
  }
});

test('a retry that breaks is answered too and is heard as an error', async () => {
  const [, failure] = FAILURES[0];
  const broken = new Error('the retry broke');
  const heard: unknown[] = [];
  const hearing = hearStrayErrors((error) => heard.push(error));
  const failed = show(failure, () => Promise.reject(broken));
  try {
    await failed.press();
    await failed.pass(ANSWERED_WITHIN_MS);
    expect(failed.said()).toHaveLength(1);
    expect(heard).toEqual([broken]);
  } finally {
    hearing.stop();
    failed.close();
  }
});
