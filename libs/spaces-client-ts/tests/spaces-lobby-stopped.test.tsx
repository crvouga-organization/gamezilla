import { afterEach, beforeAll, expect, test } from 'bun:test';
import {
  preloadSpacesList,
  SpacesLobbyView,
} from '@libs/spaces-client-ts/spaces-lobby-view';
import {
  HOSTED_SPACE,
  STOPPED_SPACES,
} from '@libs/spaces-client-ts/spaces-story.example';
import { StoppedSpacesView } from '@libs/spaces-client-ts/stopped-spaces-section';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { preloadSpaceCards } from '@pkgs/collab-ui-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

beforeAll(() => Promise.all([preloadSpaceCards(), preloadSpacesList()]));
afterEach(cleanup);

function mount(spaces: typeof STOPPED_SPACES, stopped: typeof STOPPED_SPACES) {
  return renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
      <SpacesLobbyView
        status="ready"
        hostedCount={spaces.length}
        spaces={spaces}
        stoppedCount={stopped.length}
        stopped={
          <StoppedSpacesView spaces={stopped} onOpenSpace={() => undefined} />
        }
        onOpenSpace={() => undefined}
      />
    </TaskContext>
  ));
}

test('stopped spaces sit under the Stopped filter tab and open on selection', () => {
  mount([HOSTED_SPACE], STOPPED_SPACES);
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
});

test('with no stopped spaces there is no stopped section or tab', () => {
  mount([HOSTED_SPACE], []);
  expect(screen.queryByTestId(Handles.spacesStopped)).toBeNull();
  expect(screen.queryByRole('tab', { name: /Stopped/ })).toBeNull();
});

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
