import { beforeAll, describe, expect, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { labelInName } from '@platform/a11y-shared/name-rules';
import { preloadFloatingMenu } from '@platform/design-system-client/testing';
import { Options } from '@platform/ui-semantic-client/semantic-collection';
import { connectivityMenuAction } from '@product/app-root-client/app-header-global-menu-view';
import { fireEvent, screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

// Menus open in the same turn as the press; load their panel first.
beforeAll(preloadFloatingMenu);

const noop = (): void => undefined;

describe('account menu connectivity row', () => {
  test('says its visible label: "Connectivity Online", not just "Online"', () => {
    const row = connectivityMenuAction({
      label: 'Connectivity',
      status: 'online',
      statusLabel: 'Online',
      onClick: noop,
    });
    renderChrome(() => (
      <Options
        scope="account"
        name="Account menu"
        account={{ title: 'Account', portrait: null, identity: 'Me' }}
        actions={[row]}
      />
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(auditTree(document.body, [labelInName]).map(formatFailure)).toEqual(
      []
    );
    expect(
      screen.getByRole('menuitem', { name: 'Connectivity Online' })
    ).toBeTruthy();
  });
});
