import { describe, expect, mock, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import {
  SpaceShell,
  type SpaceShellChrome,
} from '@product/space-ui-client/space-shell';
import { SpaceStageTemplate } from '@product/space-ui-client/space-stage-template';
import { fireEvent, within } from '@solidjs/testing-library';
import { renderUi } from './render';

type Role = 'host' | 'guest';

function chrome(role: Role): SpaceShellChrome {
  return {
    spaceName: 'Friday game night',
    onBack: mock(),
    onMembers: mock(),
    onActivity: mock(),
    onSettings: mock(),
    onMinimize: mock(),
    onLeave: mock(),
    ...(role === 'host' ? { onStop: mock() } : {}),
    testIds: { settings: 'settings' },
  };
}

function banner(props: SpaceShellChrome, width: number) {
  const { container } = renderUi(
    () => (
      <SpaceShell {...props}>
        <p>{'Stage'}</p>
      </SpaceShell>
    ),
    { width }
  );
  return within(container).getByRole('banner');
}

// regression: space-bar-name-hidden-on-phone
describe('space bar keeps the name accessible separately from settings', () => {
  test.each([320, 390, 1440])(
    'at %ipx Settings shares the tool row',
    (width) => {
      const props = chrome('host');
      const bar = banner(props, width);
      const settings = within(bar).getByRole('button', {
        name: 'Space settings',
      });
      expect(settings.textContent).not.toContain(props.spaceName);
      expect(settings.getAttribute('data-testid')).toBe('settings');
      expect(settings.closest('[data-space-row="tools"]')).toBeTruthy();
      expect(
        within(bar).getByRole('heading', { name: props.spaceName })
      ).toBeTruthy();
      fireEvent.click(settings);
      expect(props.onSettings).toHaveBeenCalledTimes(1);
    }
  );

  test('a space with nothing to set still has an accessible heading', () => {
    const { onSettings: _settings, ...rest } = chrome('guest');
    const bar = banner(rest, 390);
    expect(
      within(bar).getByRole('heading', { name: rest.spaceName })
    ).toBeTruthy();
    expect(
      within(bar).queryByRole('button', { name: /space settings/i })
    ).toBeNull();
  });
});

// regression: space-bar-end-beside-minimize
test.each([
  { role: 'host', width: 390 },
  { role: 'guest', width: 390 },
  { role: 'host', width: 1440 },
  { role: 'guest', width: 1440 },
] as const)(
  '$role at $width never finds the way out that affects others beside Minimize',
  ({ role, width }) => {
    const bar = banner(chrome(role), width);
    const labels = within(bar)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(labels.at(-1)).toBe('Minimize space');
    expect(labels).not.toContain('Stop space');
    expect(labels).not.toContain('Leave space');
  }
);

describe('People says how many are here', () => {
  test.each([390, 1440])(
    'at %ipx the count is in its name and on its face',
    (width) => {
      const bar = banner({ ...chrome('guest'), presentCount: 3 }, width);
      const people = within(bar).getByRole('button', {
        name: 'People, 3 in this space',
      });
      expect(people.textContent).toContain('3');
      expect(
        auditTree(bar)
          .map(formatFailure)
          .filter((failure) => failure.startsWith('2ee8b8'))
      ).toEqual([]);
    }
  );

  test('a template forwards the count from the space’s chrome', () => {
    const { container } = renderUi(
      () => (
        <SpaceStageTemplate
          {...chrome('host')}
          presentCount={2}
          onPersonAction={mock()}
        >
          <p>{'History'}</p>
        </SpaceStageTemplate>
      ),
      { width: 390 }
    );
    expect(
      within(container).getByRole('button', {
        name: 'People, 2 in this space',
      })
    ).toBeTruthy();
  });
});
