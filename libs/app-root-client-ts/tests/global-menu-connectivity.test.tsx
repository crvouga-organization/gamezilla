import { describe, expect, test } from 'bun:test';
import { connectivityMenuAction } from '@libs/app-root-client-ts/app-header-global-menu-view';
import { auditTree, formatFailure } from '@pkgs/a11y-shared-ts/audit';
import { labelInName } from '@pkgs/a11y-shared-ts/name-rules';
import { Options } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { fireEvent, screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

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
