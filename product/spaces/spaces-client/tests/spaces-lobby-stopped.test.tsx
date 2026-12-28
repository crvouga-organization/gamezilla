import { afterEach, beforeAll, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { preloadSpaceCards } from '@product/collab-ui-client/testing';
import {
  preloadSpacesList,
  SpacesLobbyView,
} from '@product/spaces-client/spaces-lobby-view';
import {
  ARCHIVED_SPACES,
  HOSTED_SPACE,
  STOPPED_SPACES,
} from '@product/spaces-client/spaces-story.example';
import { StoppedSpacesView } from '@product/spaces-client/stopped-spaces-section';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

beforeAll(() => Promise.all([preloadSpaceCards(), preloadSpacesList()]));
afterEach(cleanup);

function mount(
  spaces: typeof STOPPED_SPACES,
  stopped: typeof STOPPED_SPACES,
  options: {
    readonly viewport?: { readonly width: number; readonly height: number };
    readonly onOpenSpace?: (spaceId: string) => void;
    readonly nowMs?: number;
    readonly showStopped?: boolean;
    readonly showDiscover?: boolean;
  } = {}
) {
  const openSpace = options.onOpenSpace ?? (() => undefined);
  const time = createHarnessClock(
    options.nowMs === undefined ? undefined : { startMs: options.nowMs }
  );
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        scope="content"
        viewport={options.viewport ?? { width: 390, height: 800 }}
      >
        <SpacesLobbyView
          status="ready"
          hostedCount={spaces.length}
          spaces={spaces}
          stoppedCount={stopped.length}
          showStopped={options.showStopped}
          showDiscover={options.showDiscover}
          stopped={
            <StoppedSpacesView spaces={stopped} onOpenSpace={openSpace} />
          }
          onOpenSpace={openSpace}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

test('stopped spaces sit under the Stopped filter tab and open on selection', () => {
  const opened: string[] = [];
  mount([HOSTED_SPACE], STOPPED_SPACES, {
    onOpenSpace: (spaceId) => opened.push(spaceId),
  });
  const tab = screen.getByRole('tab', { name: /Stopped/ });
  expect(tab.getAttribute('aria-selected')).toBe('false');
  expect(screen.queryByTestId(Handles.spacesStopped)).toBeNull();
  fireEvent.click(tab);
  expect(tab.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByTestId(Handles.spacesStopped)).not.toBeNull();
  for (const space of STOPPED_SPACES) {
    expect(
      screen.getByTestId(Handles.spaceLobbyCard(space.spaceId))
    ).not.toBeNull();
  }
  const first = STOPPED_SPACES[0];
  if (first === undefined) throw new Error('Expected stopped spaces fixture');
  fireEvent.click(screen.getByTestId(Handles.spaceLobbyCard(first.spaceId)));
  expect(opened).toEqual([first.spaceId]);
});

test('stopped spaces render as a simple flat list instead of a grid on wide screens', () => {
  const nowMs = Date.parse('2026-12-09T06:00:00.000Z');
  const archived = ARCHIVED_SPACES.slice(0, 3).map((space, index) => ({
    ...space,
    title: `Archived space ${String(index + 1)}`,
    startedAt: new Date(nowMs - (index + 1) * 12 * 60_000).toISOString(),
  }));
  const opened: string[] = [];
  const { container } = mount([HOSTED_SPACE], archived, {
    viewport: { width: 1280, height: 800 },
    nowMs,
    onOpenSpace: (spaceId) => opened.push(spaceId),
  });
  fireEvent.click(screen.getByRole('tab', { name: /Stopped/ }));
  const section = screen.getByTestId(Handles.spacesStopped);
  expect(section.querySelector('[data-component="Grid"]')).toBeNull();
  expect(section.querySelector('[data-component="MenuList"]')).not.toBeNull();
  expect(section.querySelectorAll('[data-component="MenuRow"]')).toHaveLength(
    archived.length
  );
  expect(
    section.querySelectorAll('[data-component="MonogramTile"]')
  ).toHaveLength(0);
  expect(section.textContent).not.toContain('Hosted by you');
  expect(section.textContent).not.toContain('Open');
  const first = present(archived[0], 'first archived space');
  const second = present(archived[1], 'second archived space');
  expect(
    screen.getByTestId(Handles.spaceLobbyCard(first.spaceId)).textContent
  ).toContain('Started 12m ago');
  fireEvent.click(screen.getByTestId(Handles.spaceLobbyCard(second.spaceId)));
  expect(opened).toEqual([second.spaceId]);
  expect(container.querySelector('[data-component="Grid"]')).toBeNull();
});

test('with no stopped spaces there is no stopped section or tab', () => {
  mount([HOSTED_SPACE], []);
  expect(screen.queryByTestId(Handles.spacesStopped)).toBeNull();
  expect(screen.queryByRole('tab', { name: /Stopped/ })).toBeNull();
});

test.each([390, 1440])(
  'the empty lobby keeps the opening filter order and replay targets at %i px',
  (width) => {
    mount([], [], {
      viewport: { width, height: 844 },
      showDiscover: true,
      showStopped: true,
    });
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toBe(screen.getByRole('tab', { name: /Active/ }));
    expect(tabs[0]).toBe(screen.getByTestId(Handles.spacesActiveTab));
    expect(tabs[1]).toBe(screen.getByTestId(Handles.spacesDiscoverTab));
    expect(tabs[2]).toBe(screen.getByTestId(Handles.spacesStoppedTab));
    expect(screen.getByRole('status')).toHaveTextContent('No spaces yet');
    fireEvent.click(screen.getByTestId(Handles.spacesDiscoverTab));
    expect(screen.getByRole('tab', { name: 'Discover' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.click(screen.getByTestId(Handles.spacesStoppedTab));
    expect(screen.getByRole('tab', { name: 'Stopped' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('status')).toHaveTextContent('No stopped spaces');
  }
);

test('stopped spaces are offered even when nothing is live', () => {
  mount([], STOPPED_SPACES);
  expect(screen.getByText('No spaces yet')).not.toBeNull();
  expect(screen.getByRole('tab', { name: /Stopped/ })).not.toBeNull();
});

test('Stopped tab omits a count while Active tab keeps its count', () => {
  mount([HOSTED_SPACE], STOPPED_SPACES);
  const stoppedTab = screen.getByRole('tab', { name: /^Stopped$/ });
  expect(stoppedTab.textContent).not.toMatch(/\d/);
  expect(screen.queryByRole('tab', { name: /Stopped.*\d/ })).toBeNull();
  expect(screen.getByRole('tab', { name: /Active.*1/ })).not.toBeNull();
});
