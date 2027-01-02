import { expect, mock, test } from 'bun:test';
import { AppFrameChromeProvider } from '@platform/ui-client/app-frame-chrome';
import { WifiOffIcon } from '@platform/ui-client/icons';
import { StatusIconSlot } from '@platform/ui-client/status-icon-slot';
import { SpaceShell } from '@product/space-ui-client/space-shell';
import { fireEvent, within } from '@solidjs/testing-library';
import { renderUi } from './render';

function mountBar(width: number, onBack: () => void) {
  return renderUi(
    () => (
      <AppFrameChromeProvider
        globalStatus={
          <StatusIconSlot shown={false} icon={WifiOffIcon} label="Offline" />
        }
        notifications={<button type="button">{'Notifications'}</button>}
      >
        <SpaceShell
          spaceName="Game night"
          title="Pick a game"
          onBack={onBack}
          onMembers={mock()}
          onSettings={mock()}
          onStop={mock()}
          onMinimize={mock()}
        >
          <p>{'Stage'}</p>
        </SpaceShell>
      </AppFrameChromeProvider>
    ),
    { width }
  );
}

function barParts(width: number, onBack: () => void) {
  const { container } = mountBar(width, onBack);
  const bar = within(within(container).getByRole('banner'));
  return {
    back: bar.getByRole('button', { name: 'Back to spaces' }),
    people: bar.getByRole('button', { name: 'People in this space' }),
    notifications: bar.getByRole('button', { name: 'Notifications' }),
    statusSlot: container.querySelector('[data-component="StatusIconSlot"]'),
  };
}

// regression: space-bar-back-button-gap
test.each([1440, 390])(
  'at %ipx wide the back control is a bar button that shows where it goes',
  (width) => {
    const { back } = barParts(width, mock());
    expect(back.getAttribute('data-component')).toBe('Button');
    expect(back.getAttribute('data-variant')).toBe('ghost');
    expect(back.textContent).toContain('Spaces');
    expect(back.querySelector('svg')).not.toBeNull();
  }
);

// regression: space-bar-back-button-gap
test.each([1440, 390])(
  'at %ipx wide the app status slot follows back and never splits the tools',
  (width) => {
    const { back, people, notifications, statusSlot } = barParts(width, mock());
    if (statusSlot === null) throw new Error('the app status slot is missing');
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(back.compareDocumentPosition(statusSlot) & after).toBe(after);
    expect(statusSlot.compareDocumentPosition(notifications) & after).toBe(
      after
    );
    expect(notifications.compareDocumentPosition(people) & after).toBe(after);
  }
);

test('pressing the back control goes back', () => {
  const onBack = mock();
  const { back } = barParts(1440, onBack);
  fireEvent.click(back);
  expect(onBack).toHaveBeenCalledTimes(1);
});
