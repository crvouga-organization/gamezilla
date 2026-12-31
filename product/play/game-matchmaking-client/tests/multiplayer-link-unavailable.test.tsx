import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { UnavailableGameLink } from '@product/game-matchmaking-client/multiplayer-link-client';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

// regression: an-outdated-multiplayer-link-was-a-dead-end
test('an outdated multiplayer link leads on to Spaces', async () => {
  const visited: unknown[] = [];
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 844 }}
        destination={{
          push: () => undefined,
          replace: (href) => visited.push(href),
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        <UnavailableGameLink />
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(await screen.findByRole('button', { name: 'Go to Spaces' }));
  expect(visited).toEqual(['/']);
});
