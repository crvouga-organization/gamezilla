import { afterEach, describe, expect, test } from 'bun:test';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { Identity } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { CurrentValue } from '@pkgs/ui-semantic-client-ts/semantic-status';
import { cleanup } from '@solidjs/testing-library';
import { Show } from 'solid-js';
import { renderUi } from './render';

afterEach(cleanup);

describe('MenuRow and MenuSection reactive slots and value alignment', () => {
  test('omits ghost leading gutter, phantom section footer, and restores chevron for falsy Show slots', () => {
    const { container } = renderUi(
      () => (
        <MenuSection footer={<Show when={false}>{<span>hidden</span>}</Show>}>
          <MenuRow
            title="Username"
            leading={<Show when={false}>{<span>icon</span>}</Show>}
            trailing={<Show when={false}>{<span>trailing</span>}</Show>}
            onClick={() => undefined}
          />
        </MenuSection>
      ),
      { width: 1024 }
    );

    expect(container.querySelector('[data-slot="row-leading"]')).toBeNull();
    expect(container.querySelectorAll('p')).toHaveLength(0);
    expect(container.querySelector('svg')).not.toBeNull();
  });

  test('Identity does not expand across MenuRowValue and CurrentValue aligns start inside its 45% column without -me-1 overhang', () => {
    const { getByText } = renderUi(
      () => (
        <MenuSection>
          <MenuRow
            title="Username"
            value={<Identity purpose="account" name="crvouga" />}
            onClick={() => undefined}
          />
          <MenuRow
            title="Status"
            hideChevron
            value={<CurrentValue value="Connected" />}
          />
        </MenuSection>
      ),
      { width: 1024 }
    );

    const identity = getByText(/crvouga/).closest(
      '[data-component="StackHorizontal"]'
    );
    expect(identity).not.toBeNull();
    expect(identity?.className).not.toContain('flex-1');

    const statusValueText = getByText('Connected');
    expect(statusValueText.className).toContain('text-start');
    const statusValueBox = statusValueText.closest('.box.justify-center');
    expect(statusValueBox?.className).toContain('text-right');
    expect(statusValueBox?.className).not.toContain('-me-1');
  });
});
