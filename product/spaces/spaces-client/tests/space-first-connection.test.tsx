import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SessionStory } from '@product/spaces-client/session-story.example';
import { AVERY } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const CONNECTED = {
  runsRoom: false,
  following: false,
  checking: false,
  hostOffline: false,
  online: true,
  onTakeControl: () => undefined,
};

function openAsGuest(link: Partial<typeof CONNECTED>) {
  const [session, setSession] = createSignal({ ...CONNECTED, ...link });
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SessionStory session={session()} />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return {
    says: () => screen.getByTestId(Handles.spaceHostChoosesGame).textContent,
    becomes(next: Partial<typeof CONNECTED>) {
      setSession({ ...CONNECTED, ...next });
      flush();
    },
  };
}

// regression: first-connection-says-reconnect
test('a guest who has just opened a space is told that it connects, and only later that it reconnects', () => {
  const space = openAsGuest({ checking: true });
  expect(space.says()).toBe('Connecting to the space…');
  expect(screen.queryByText(/reconnect/)).toBeNull();
  space.becomes({});
  expect(space.says()).toBe(`${AVERY.name} is choosing a mode`);
  space.becomes({ checking: true });
  expect(space.says()).toBe('Waiting to reconnect');
});

test('a space whose host is away when it is opened waits for the host to come back', () => {
  const space = openAsGuest({ checking: true });
  space.becomes({ hostOffline: true });
  expect(space.says()).toBe('Waiting to reconnect');
});
