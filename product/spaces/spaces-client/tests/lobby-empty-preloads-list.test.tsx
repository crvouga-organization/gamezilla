import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { spacesListLoaded } from '@product/spaces-client/spaces-lobby-view';
import { SpacesScreenView } from '@product/spaces-client/spaces-screen-view';
import { LOBBY_SPACES } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

async function waitForList(): Promise<void> {
  for (let turn = 0; turn < 500 && !spacesListLoaded(); turn += 1) {
    await new Promise((done) => setImmediate(done));
    flush();
  }
}

test('an empty lobby loads the space list before the first hosted space appears', async () => {
  const time = createHarnessClock();
  const size = { width: 390, height: 844 };
  const [spaces, setSpaces] = createSignal<typeof LOBBY_SPACES>([]);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <SpacesScreenView
          status="ready"
          hostedCount={spaces().length}
          spaces={spaces()}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));

  expect(screen.getByText('No spaces yet')).toBeTruthy();
  await waitForList();
  expect(spacesListLoaded()).toBe(true);
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();

  const space = present(LOBBY_SPACES[0], 'a space to list');
  setSpaces([space]);
  flush();
  expect(screen.queryByText('Loading your spaces…')).toBeNull();
  expect(screen.getByTestId(Handles.spacesHostingCount).textContent).toBe(
    'Hosting 1 space'
  );
  expect(
    screen.getByTestId(Handles.spaceLobbyCard(space.spaceId))
  ).toBeTruthy();
});
