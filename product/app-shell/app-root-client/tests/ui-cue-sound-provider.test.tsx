import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { DesignSystemProvider } from '@platform/design-system-client/testing';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { recordAudioPlayback } from '@platform/sounds-shared/recording-audio-playback-port';
import { soundUrlsForEvent } from '@platform/sounds-shared/sound-evidence';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';

import { Refusal } from '@platform/ui-semantic-client/semantic-surface';
import { TaskSession } from '@platform/ui-semantic-client/testing';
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
