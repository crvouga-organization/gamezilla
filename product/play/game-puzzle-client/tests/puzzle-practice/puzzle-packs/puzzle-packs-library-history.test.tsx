import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  NavigationSession,
  TaskContext,
} from '@platform/ui-semantic-client/testing';
import {
  COUNTING,
  COUNTING_CLIENT,
  COUNTING_CONTENT,
} from '@product/game-puzzle-client/content-story-counting.example';
import { countingLibrary } from '@product/game-puzzle-client/content-story-editions.example';
import { StoryDevice } from '@product/game-puzzle-client/content-story-game.example';
import { PuzzlePacksExperience } from '@product/game-puzzle-client/puzzle-packs-experience';
import { BUNDLED_OWNER_ID } from '@product/game-puzzle-shared/bundled-content';
import type { ContentSection } from '@product/puzzle-draft-client/content-places';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('Play from empty History changes section and shows the puzzle packs', async () => {
  const { clock, timers } = createHarnessClock();
  const [section, show] = createSignal<ContentSection>('history');
  const { documents, revisions } = countingLibrary();
  const Router = createRouter({
    history: memoryHistory(),
    routes: [
      {
        path: '*',
        component: () => (
          <PuzzlePacksExperience
            gameId={COUNTING}
            title="Counting"
            content={COUNTING_CONTENT}
            client={COUNTING_CLIENT}
            section={section()}
            onOpenPacks={() => show('play')}
            onBack={() => undefined}
          />
        ),
      },
    ],
  });
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="workspace" viewport={{ width: 390, height: 844 }}>
        <StoryDevice
          tables={{
            puzzle_content_documents: () => documents,
            puzzle_content_revisions: () => revisions,
            puzzle_content_publications: (values) =>
              values.includes(BUNDLED_OWNER_ID)
                ? revisions.filter((row) => row.kind === 'pack')
                : [],
          }}
        >
          <SpacesNavProvider>
            <Router>
              {(route) => (
                <NavigationSession history="memory">
                  {route.children}
                </NavigationSession>
              )}
            </Router>
          </SpacesNavProvider>
        </StoryDevice>
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(await screen.findByTestId('content-history-play'));
  flush();
  expect(screen.getByTestId('content-library').getAttribute('data-place')).toBe(
    'packs'
  );
  expect(screen.queryByTestId('content-library-history')).toBeNull();
  expect(screen.getByTestId('content-starter-packs').textContent).toContain(
    'First counts'
  );
});
