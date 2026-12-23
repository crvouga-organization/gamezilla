import { afterEach, expect, test } from 'bun:test';
import { usePuzzleShare } from '@libs/game-puzzle-client-ts/use-puzzle-share';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext, TaskSession } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

function ShareButton(): JSX.Element {
  const share = usePuzzleShare(() => 'puzzle-1');
  return (
    <SampleAction testId="share" run={() => share()?.onShare()}>
      Share puzzle link
    </SampleAction>
  );
}

type Clipboard = {
  readonly writeText: (text: string) => Promise<void>;
};

function mount(clipboard: Clipboard): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <ClipboardProvider value={clipboard}>
          <TaskSession scope="messages">
            <ShareButton />
          </TaskSession>
        </ClipboardProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

test('a copied link says so in a toast; the share control keeps its words', async () => {
  const written: string[] = [];
  mount({
    writeText: (text) =>
      new Promise<void>((resolve) => {
        written.push(text);

        resolve();
      }),
  });
  fireEvent.click(screen.getByTestId('share'));
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toContain(
      'Puzzle link copied'
    )
  );
  expect(written).toHaveLength(1);
  expect(screen.getByTestId('share').textContent).toBe('Share puzzle link');
});

test('a link that could not be copied says so in a toast, whose retry copies again', async () => {
  let calls = 0;
  mount({
    writeText: () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('blocked'))
        : Promise.resolve();
    },
  });
  fireEvent.click(screen.getByTestId('share'));
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toContain(
      "Couldn't copy the link"
    )
  );
  fireEvent.click(screen.getByTestId('toast-retry'));
  await waitFor(() =>
    expect(screen.getByTestId('toast').textContent).toContain(
      'Puzzle link copied'
    )
  );
  expect(calls).toBe(2);
});
