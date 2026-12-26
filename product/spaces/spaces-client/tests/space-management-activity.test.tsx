import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { SpaceManagementView } from '../src/space-management-view';

afterEach(cleanup);

test.each([390, 1440])('People opens space history at %ipx', (width) => {
  const open = mock();
  renderWithI18n(() => (
    <TaskContext viewport={{ width, height: 844 }}>
      <SpaceManagementView
        page={{ area: 'people', tab: 'people' }}
        onNavigate={mock()}
        onClose={mock()}
        onActivity={open}
        spaceName="Friday night"
        people={'Sam'}
      />
    </TaskContext>
  ));
  const activity = screen.getByRole('button', { name: 'See activity' });
  expect(activity.getAttribute('data-testid')).toBe(
    Handles.spaceActivityButton
  );
  fireEvent.click(activity);
  expect(open).toHaveBeenCalledTimes(1);
});

// regression: health-space-activity-moves-when-people-join
test('See activity stays above the people list so a joining guest cannot push it', () => {
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <SpaceManagementView
        page={{ area: 'people', tab: 'people' }}
        onNavigate={mock()}
        onClose={mock()}
        onActivity={mock()}
        spaceName="Friday night"
        people="Sam"
      />
    </TaskContext>
  ));
  const activity = screen.getByTestId(Handles.spaceActivityButton);
  const panel = activity.parentElement;
  expect(panel?.textContent?.indexOf('See activity')).toBeGreaterThanOrEqual(0);
  expect(panel?.textContent?.indexOf('Sam')).toBeGreaterThan(
    panel?.textContent?.indexOf('See activity') ?? -1
  );
});
