import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { DesignSystemProvider } from '@pkgs/design-system-client-ts/testing';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { recordAudioPlayback } from '@pkgs/sounds-shared-ts/recording-audio-playback-port';
import { soundUrlsForEvent } from '@pkgs/sounds-shared-ts/sound-evidence';
import {
  Action,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';

import { Refusal } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { TaskSession } from '@pkgs/ui-semantic-client-ts/testing';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

function LimitedSpaceAction(): JSX.Element {
  const [visible, setVisible] = createSignal(false);
  const start = useOperation({
    operation: async (): Promise<'declined'> => {
      await Promise.resolve();
      setVisible(true);
      return 'declined';
    },
    labels: { idle: 'New space' },
  });
  return (
    <>
      <Action purpose="primary" operation={start} />
      <Refusal
        denial={{
          title: 'Hosting limit reached',
          subject: 'home',
          dataSet: {},
        }}
        visible={visible()}
        onDismiss={() => setVisible(false)}
      />
    </>
  );
}

const WARNING_URLS = new Set(soundUrlsForEvent('ui.warning'));

// regression: hosting-limit-sounds-like-success
test('a refused New space action plays only the hosting limit alert', async () => {
  const audio = recordAudioPlayback(createInMemoryAudioPlaybackPort());
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <DesignSystemProvider
        audio={audio}
        fixedLayout={{ width: 1024, height: 768 }}
      >
        <TaskSession>
          <LimitedSpaceAction />
        </TaskSession>
      </DesignSystemProvider>
    </ClockProvider>
  ));
  flush();
  fireEvent.click(screen.getByRole('button', { name: 'New space' }));
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  flush();
  expect(
    screen.getByRole('dialog', { name: 'Hosting limit reached' })
  ).toBeTruthy();
  const played = audio.playedSources();
  expect(played).toHaveLength(1);
  expect(WARNING_URLS.has(String(played[0]).split('#')[0] ?? '')).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  flush();
  expect(screen.getByRole('button', { name: 'New space' })).toBeTruthy();
});
