import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { AppearanceTheme } from '@product/permissions-shared/appearance-themes';
import { SpaceHomeScreenView } from '@product/spaces-client/space-home-screen-view';
import {
  SPACE_SETTINGS_HOME,
  type SpaceManagementPage,
} from '@product/spaces-client/space-management-context';
import { SpaceManagementView } from '@product/spaces-client/space-management-view';
import { SpaceScreenChromeValueProvider } from '@product/spaces-client/space-screen-chrome';
import { STORY_SPACE_CHROME } from '@product/spaces-client/space-screen-chrome-story.example';
import { LAUNCHER_GAMES } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function openThemes(actor: 'host' | 'free host' | 'guest') {
  const time = createHarnessClock();
  const manager = actor !== 'guest';
  const [page, navigate] = createSignal<SpaceManagementPage>(
    SPACE_SETTINGS_HOME[manager ? 'manager' : 'member']
  );
  const [current, setCurrent] = createSignal<AppearanceTheme>(
    actor === 'free host' ? 'default' : 'twilight'
  );
  const save = mock(async (theme: AppearanceTheme) => {
    setCurrent(theme);
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpaceManagementView
          page={page()}
          onNavigate={navigate}
          onClose={mock()}
          spaceName="Friday games"
          canManage={manager}
          people={null}
          themeSettings={{
            current: current(),
            canApply: actor === 'host',
            save: manager ? save : undefined,
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  fireEvent.click(screen.getByRole('tab', { name: 'Theme' }));
  flush();
  return { save, current };
}

function preview(name: string) {
  fireEvent.click(screen.getByRole('radio', { name }));
  flush();
}

test('a preview stays local until the host chooses Apply to space', () => {
  const { save, current } = openThemes('host');
  expect(screen.getByRole('radio', { name: 'Twilight' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  preview('Aurora');
  expect(
    document.querySelector('[data-theme-banner="aurora"]')?.textContent
  ).toBe('Friday games');
  expect(current()).toBe('twilight');
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply to space' }));
  flush();
  expect(save).toHaveBeenCalledWith('aurora');
  expect(current()).toBe('aurora');
});

test('a guest can preview every theme without a write action', () => {
  const { save } = openThemes('guest');
  for (const label of ['Default', 'Twilight', 'Aurora']) {
    preview(label);
    expect(
      screen.queryByRole('button', { name: /Apply to space|Reset to default/ })
    ).toBeNull();
  }
  expect(save).not.toHaveBeenCalled();
});

test('a host who lost access can clear the saved choice while the space already looks default', () => {
  const { save } = openThemes('free host');
  preview('Aurora');
  expect(screen.queryByRole('button', { name: 'Apply to space' })).toBeNull();
  expect(screen.getByText(/don't have access/)).toBeTruthy();
  preview('Default');
  fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
  flush();
  expect(save).toHaveBeenCalledWith('default');
});

test('a guest sees the host theme change and expire without replacing the game picker', () => {
  const [theme, change] = createSignal<AppearanceTheme>('twilight');
  const time = createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpaceScreenChromeValueProvider
          value={{
            ...STORY_SPACE_CHROME,
            runsRoom: false,
            get theme() {
              return theme();
            },
          }}
        >
          <SpaceHomeScreenView
            games={LAUNCHER_GAMES}
            can={{ chooseGame: false, setUpGame: false, managePeople: false }}
            onSelectGame={mock()}
          />
        </SpaceScreenChromeValueProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const launcher = screen.getByRole('region', { name: 'Games' });
  const banner = screen.getByTestId(Handles.spaceHomeTheme('twilight'));
  expect(banner).toHaveAttribute('data-theme-banner', 'twilight');
  expect(banner.textContent).toBe(STORY_SPACE_CHROME.spaceName);
  change('aurora');
  flush();
  expect(screen.queryByTestId(Handles.spaceHomeTheme('twilight'))).toBeNull();
  expect(screen.getByTestId(Handles.spaceHomeTheme('aurora'))).toHaveAttribute(
    'data-theme-banner',
    'aurora'
  );
  change('default');
  flush();
  expect(container.querySelector('[data-theme-banner]')).toBeNull();
  expect(screen.getByRole('region', { name: 'Games' })).toBe(launcher);
});
