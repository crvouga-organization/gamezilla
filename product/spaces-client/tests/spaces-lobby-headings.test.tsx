import { afterEach, beforeAll, expect, test } from 'bun:test';
import { RecommendedSpacesView } from '@product/spaces-client/recommended-spaces-section';
import {
  preloadSpacesList,
  SpacesScreenView,
} from '@product/spaces-client/spaces-screen-view';
import {
  ARCHIVED_SPACES,
  LOBBY_SPACES,
} from '@product/spaces-client/spaces-story.example';
import { StoppedSpacesView } from '@product/spaces-client/stopped-spaces-section';
import { Handles } from '@product/test-ids-shared/handles';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { preloadSpaceCards } from '@platform/collab-ui-client/testing';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

beforeAll(() => Promise.all([preloadSpaceCards(), preloadSpacesList()]));
afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function mount(
  size: { width: number; height: number },
  filtered = false
): HTMLElement {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        scope="content"
        viewport={size}
        destination={router}
        collection={size}
      >
        <SpacesScreenView
          status="ready"
          hostedCount={filtered ? 0 : 2}
          spaces={filtered ? [] : LOBBY_SPACES}
          recommended={
            filtered ? (
              <RecommendedSpacesView
                spaces={[]}
                onJoinSpace={() => undefined}
              />
            ) : undefined
          }
          stoppedCount={filtered ? ARCHIVED_SPACES.length : 0}
          stopped={
            filtered ? (
              <StoppedSpacesView
                spaces={ARCHIVED_SPACES}
                onOpenSpace={() => undefined}
              />
            ) : undefined
          }
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  )).container;
}

// regression: lobby-group-labels-weak
test('the lobby titles its groups as headings on phone and desktop', () => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 1200, height: 884 },
  ]) {
    mount(size);
    const hosting = screen.getByTestId(Handles.spacesHostingCount);
    expect(hosting.tagName).toBe('H2');
    expect(hosting.textContent).toBe('Hosting 2 spaces');
    expect(hosting.className).toContain('textSectionLabel');
    expect(hosting.className).not.toContain('text-text-secondary');
    const shared = screen.getByRole('heading', { name: 'Shared with you' });
    expect(shared.tagName).toBe('H2');
    expect(shared.className).toBe(hosting.className);
    cleanup();
  }
});

// regression: lobby-last-card-under-new-space
test('on a phone New space stands under the list, never over its last card', () => {
  const container = mount({ width: 390, height: 844 });
  const start = screen.getByTestId(Handles.spaceStart);
  const list = present(
    container.querySelector('[data-component="ScreenBodyScrollView"]'),
    'the lobby list'
  );
  const cards = [
    ...container.querySelectorAll('[data-testid^="space-lobby-card"]'),
  ];
  expect(list.contains(present(cards.at(-1), 'the last lobby card'))).toBe(
    true
  );
  expect(list.contains(start)).toBe(false);
  expect(
    list.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    container.querySelector('[data-component="FloatingActionClearance"]')
  ).toBeNull();
});

test('each phone filter owns one scroll area above the same creation footer', () => {
  const container = mount({ width: 320, height: 568 }, true);
  const start = screen.getByTestId(Handles.spaceStart);
  expect(start.closest('[data-component="ScreenFooter"]')).not.toBeNull();
  for (const name of [/Active/, /Discover/, /Stopped/, /Active/]) {
    fireEvent.click(screen.getByRole('tab', { name }));
    const panel = screen.getByRole('tabpanel');
    expect(panel.classList.contains('min-h-0')).toBe(true);
    const lists = container.querySelectorAll(
      '[data-component="ScreenBodyScrollView"]'
    );
    expect(lists).toHaveLength(1);
    const list = present(lists[0], 'filter scroller');
    expect(panel.contains(list)).toBe(true);
    expect(screen.getByTestId(Handles.spaceStart)).toBe(start);
    if (name.test('Stopped')) {
      const last = present(ARCHIVED_SPACES.at(-1), 'last space');
      expect(
        list.contains(screen.getByTestId(Handles.spaceLobbyCard(last.spaceId)))
      ).toBe(true);
      expect(list.textContent).not.toContain('Hosted by you');
    } else {
      expect(
        list
          .querySelector('[data-component="EmptyState"]')
          ?.getAttribute('data-variant')
      ).toBe('fill');
    }
  }
});
