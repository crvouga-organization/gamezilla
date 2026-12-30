import { afterEach, expect, test } from 'bun:test';
import {
  FeedbackRecorder,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import { SettingsScreenView } from '@product/app-root-client/settings-screen-view';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

function mountSettings(
  input: {
    readonly muted?: boolean;
    readonly canViewBilling?: () => boolean;
  } = {}
) {
  const cues: UiCue[] = [];
  renderChrome(() => (
    <FeedbackRecorder record={(cue) => cues.push(cue)}>
      <SettingsScreenView
        connectivity="online"
        offline={false}
        canViewBilling={input.canViewBilling?.() ?? false}
        version="1.0.0"
        bugReportsWaiting={0}
        onReportBug={() => undefined}
        onOfflineChange={() => undefined}
        onNavigate={() => undefined}
      />
    </FeedbackRecorder>
  ));
  if (input.muted) {
    fireEvent.click(screen.getByRole('switch', { name: 'Sound' }));
  }
  return { cues };
}

test('the first Settings render includes the volume control', () => {
  mountSettings();
  expect(screen.getAllByText('Volume').length).toBeGreaterThan(0);
  expect(screen.getByText('100%')).toBeTruthy();
  const slider = screen.getByRole('slider', { name: 'Volume' });
  expect(slider.getAttribute('aria-valuetext')).toBe('100%');
});

test('with sounds off, no volume is offered', () => {
  mountSettings({ muted: true });
  expect(screen.queryByRole('slider', { name: 'Volume' })).toBeNull();
  expect(screen.queryByText('Volume')).toBeNull();
});

test('the kinds of sound wait behind one row that says how many are on', () => {
  mountSettings();
  expect(screen.queryByRole('switch', { name: 'Game music' })).toBeNull();
  const kinds = screen.getByRole('button', { name: /Kinds of sound/ });
  expect(kinds.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText('All on')).toBeTruthy();

  fireEvent.click(kinds);
  flush();

  expect(kinds.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Allow music in games that support it')).toBeTruthy();
  for (const name of [
    'Interface sounds',
    'Gameplay effects',
    'Companion voice',
    'Game music',
  ])
    expect(screen.getByRole('switch', { name })).toBeTruthy();
  fireEvent.click(screen.getByRole('switch', { name: 'Game music' }));
  flush();
  expect(screen.getByText('3 of 4 on')).toBeTruthy();
});

test('moving the volume updates the displayed percent and commits with a cue', async () => {
  const settings = mountSettings();
  const slider = await screen.findByRole('slider', { name: 'Volume' });
  fireEvent.input(slider, { target: { value: '70' } });
  expect(screen.getByText('70%')).toBeTruthy();
  fireEvent.change(slider, { target: { value: '70' } });
  expect(settings.cues).toEqual(['tick', 'commit']);
});

test('Billing can become available without inserting a Settings row', () => {
  const [allowed, setAllowed] = createSignal(false);
  mountSettings({ muted: false, canViewBilling: allowed });
  const billing = screen
    .getByText('Billing')
    .closest<HTMLElement>('[data-billing-available]');
  if (billing === null) throw new Error('Billing slot was not rendered');
  expect(billing.getAttribute('data-billing-available')).toBe('false');
  expect(billing.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByText('Unavailable right now')).toBeTruthy();
  expect(screen.queryByText('Subscription and payments')).toBeNull();

  setAllowed(true);
  flush();

  expect(screen.getByRole('link', { name: /Billing/ })).toBe(billing);
  expect(billing.getAttribute('data-billing-available')).toBe('true');
  expect(billing.getAttribute('aria-disabled')).toBeNull();
  expect(screen.getByText('Subscription and payments')).toBeTruthy();
  expect(screen.queryByText('Unavailable right now')).toBeNull();
});
