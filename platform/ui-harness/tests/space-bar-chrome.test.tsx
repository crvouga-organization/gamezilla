import { describe, expect, mock, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import {
  SpaceShell,
  type SpaceShellChrome,
} from '@platform/space-ui-client/space-shell';
import { SpaceStageTemplate } from '@platform/space-ui-client/space-stage-template';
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
    testIds: { settings: 'settings', stop: 'stop', leave: 'leave' },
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
describe('on a phone the space’s name is the settings control', () => {
  test.each([320, 390])(
    'at %ipx it names the space and is the settings control',
    (width) => {
      const props = chrome('host');
      const bar = banner(props, width);
      const name = within(bar).getByRole('button', {
        name: 'Friday game night, space settings',
      });
      expect(name.textContent).toContain('Friday game night');
      expect(name.getAttribute('data-testid')).toBe('settings');
      expect(
        within(bar).queryByRole('button', { name: 'Space settings' })
      ).toBeNull();
      fireEvent.click(name);
      expect(
        bar.querySelector('[data-space-row="place"]')?.contains(name)
      ).toBe(true);
    }
  );

  test('a space with nothing to set still says its name', () => {
    const { onSettings: _settings, ...rest } = chrome('guest');
    const bar = banner(rest, 390);
    const place = bar.querySelector('[data-space-row="place"]');
    expect(place?.textContent).toBe('Friday game night');
    expect(
      within(bar).queryByRole('button', { name: /space settings/i })
    ).toBeNull();
  });

  test('on a wide screen the name is the title and Settings is a tool', () => {
    const bar = banner(chrome('host'), 1440);
    expect(bar.querySelector('[data-space-row="place"]')).toBeNull();
    const tools = bar.querySelector('[data-space-row="tools"]');
    if (!(tools instanceof HTMLElement)) throw new Error('no tools row');
    expect(
      within(tools).getByRole('button', { name: 'Space settings' })
    ).toBeTruthy();
  });
});

// regression: space-bar-end-beside-minimize
describe('the way out that affects others is last and set apart', () => {
  test.each([
    { role: 'host', width: 390, end: 'Stop space' },
    { role: 'guest', width: 390, end: 'Leave space' },
    { role: 'host', width: 1440, end: 'Stop space' },
    { role: 'guest', width: 1440, end: 'Leave space' },
  ] as const)(
    '$role at $width ends with $end behind a rule',
    ({ role, width, end }) => {
      const bar = banner(chrome(role), width);
      const buttons = within(bar).getAllByRole('button');
      const last = buttons.at(-1);
      expect(last?.getAttribute('aria-label')).toBe(end);
      const rule = last?.closest(
        '[data-space-row="tools"] > *'
      )?.previousElementSibling;
      expect(rule?.getAttribute('data-space-row')).toBe('divider');
      expect(rule?.getAttribute('aria-hidden')).toBe('true');
      expect(buttons.at(-2)?.getAttribute('aria-label')).toBe('Minimize space');
    }
  );

  test('a host is never offered Leave beside Stop', () => {
    const bar = banner(chrome('host'), 390);
    expect(
      within(bar).queryByRole('button', { name: 'Leave space' })
    ).toBeNull();
    expect(bar.querySelectorAll('[data-space-row="divider"]')).toHaveLength(1);
  });

  test('with no way out there is no stray rule', () => {
    const { onLeave: _leave, ...rest } = chrome('guest');
    const bar = banner(rest, 390);
    expect(bar.querySelector('[data-space-row="divider"]')).toBeNull();
  });
});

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
