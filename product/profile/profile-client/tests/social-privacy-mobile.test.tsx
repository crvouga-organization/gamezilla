import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SocialPrivacyScreenView } from '@product/profile-client/social-privacy-screen';
import {
  DEFAULT_SOCIAL_PRIVACY,
  type SocialPrivacySettings,
} from '@product/profile-shared/social-types';

import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const PHONE = { width: 414, height: 714 };

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const STILL = {
  clock: { now: () => Date.parse('2024-01-01T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

function mountSocialPrivacy(
  viewport = PHONE,
  onPatch: (partial: Partial<SocialPrivacySettings>) => Promise<void> = () =>
    Promise.resolve(),
  loading: () => boolean = () => false
): HTMLElement {
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext
        viewport={viewport}
        destination={router}
        collection={viewport}
      >
        <SocialPrivacyScreenView
          loading={loading()}
          settings={DEFAULT_SOCIAL_PRIVACY}
          onPatch={onPatch}
          onOpenAccountPrivacy={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));

  return container;
}

test('privacy controls wait for the saved settings before allowing edits', () => {
  const [loading, setLoading] = createSignal(true);
  const onPatch = mock(() => Promise.resolve());
  mountSocialPrivacy(PHONE, onPatch, loading);
  expect(screen.queryAllByRole('switch')).toHaveLength(0);
  expect(screen.getByText('Loading your privacy settings…')).toBeTruthy();
  setLoading(false);
  flush();
  expect(
    screen.getByRole('link', { name: /^Account privacy/ })
  ).toHaveAttribute('href', '/profile/privacy');
  screen.getByRole('switch', { name: 'Private account' }).click();
  expect(onPatch).toHaveBeenCalledWith({ accountPrivate: true });
});

function textColumnOf(control: Element): Element | null | undefined {
  const row = control.closest('[data-component="MenuRow"]');
  return row?.querySelector('.textRowTitle')?.parentElement;
}

test('switches sit in settings rows whose text column shrinks, so they stay inside the phone viewport', () => {
  const onPatch = mock(() => Promise.resolve());
  mountSocialPrivacy(PHONE, onPatch);
  const toggles = [
    'Private account',
    'Discoverable in search',
    'Appear in friend recommendations',
  ];

  for (const label of toggles) {
    const control = screen.getByRole('switch', { name: label });
    const column = textColumnOf(control);
    expect(column?.textContent).toContain(label);
    expect(column?.classList.contains('min-w-0')).toBe(true);
    expect(column?.classList.contains('flex-1')).toBe(true);
    expect(column?.contains(control)).toBe(false);
  }

  screen.getByRole('switch', { name: 'Private account' }).click();
  expect(onPatch).toHaveBeenCalledWith({ accountPrivate: true });
});

test('each dropdown stacks under its title inside a settings row, as the Appearance row does', () => {
  mountSocialPrivacy(PHONE);
  const selects = [
    'Profile details',
    'Location detail',
    'Activity feed',
    'Friends list',
    'Match history',
    'Stats & leaderboards',
    'Live spaces & online status',
    'Friend requests',
    'Space invites',
  ];

  for (const label of selects) {
    const value = label === 'Location detail' ? 'Hidden' : 'Everyone';
    const trigger = screen.getByRole('button', { name: `${label} ${value}` });
    expect(trigger.getAttribute('aria-label')).toBe(label);
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    const column = textColumnOf(trigger);
    expect(column?.querySelector('.textRowTitle')?.textContent).toBe(label);
    expect(column?.contains(trigger)).toBe(true);
    expect(column?.classList.contains('min-w-0')).toBe(true);
  }
});

test('the page is a settings page: groups are labelled above their rows, never titled inside a card', () => {
  const container = mountSocialPrivacy(PHONE);
  expect(container.querySelector('[data-component="Card"]')).toBeNull();
  const labels = [
    ...container.querySelectorAll(
      'h2.textSectionLabel, h3.textSectionLabel, h4.textSectionLabel'
    ),
  ].map((heading) => heading.textContent);
  expect(labels).toEqual([
    'Your account',
    'What people see',
    'Who can reach you',
    'Your data',
  ]);
});
