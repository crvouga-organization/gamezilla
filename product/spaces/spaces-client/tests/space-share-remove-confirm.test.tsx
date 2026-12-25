import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { RemoveSpacePersonStep } from '@product/spaces-client/remove-space-person-step';
import { SharingExample } from '@product/spaces-client/space-management.example';
import type { SpacePerson } from '@product/spaces-client/space-person-view';
import { AVERY, JORDAN } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function SharingAsHost(): JSX.Element {
  const [removing, setRemoving] = createSignal<SpacePerson | null>(null);
  return (
    <>
      <SharingExample
        onClose={() => undefined}
        onShare={() => Promise.resolve()}
        canManage
        peopleStatus="ready"
        people={[AVERY, JORDAN]}
        hostId={AVERY.id}
        viewerId={AVERY.id}
        onRemovePerson={(person) => setRemoving(person)}
      />
      <RemoveSpacePersonStep
        visible={removing() !== null}
        name={removing()?.name ?? ''}
        onClose={() => setRemoving(null)}
        operation={() => Promise.resolve()}
      />
    </>
  );
}

test('Remove asks in a dialog of its own over Share, and Cancel brings the list back', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SharingAsHost />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.click(screen.getByTestId(Handles.spaceRemovePerson(JORDAN.id)));
  flush();

  const confirm = screen.getByRole('dialog', { name: 'Remove person?' });
  expect(within(confirm).getByTestId(Handles.spaceRemoveConfirm)).toBeDefined();
  expect(within(confirm).getByText(JORDAN.name)).toBeDefined();
  expect(screen.getAllByTestId(Handles.spaceMembersClose)).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  flush();
  time.clock.advance(1000);
  flush();
  expect(screen.queryByRole('dialog', { name: 'Remove person?' })).toBeNull();
  expect(
    screen.getByRole('dialog', { name: 'People in this space' })
  ).toBeDefined();
  expect(
    screen.getByTestId(Handles.spaceRemovePerson(JORDAN.id))
  ).toBeDefined();
});
