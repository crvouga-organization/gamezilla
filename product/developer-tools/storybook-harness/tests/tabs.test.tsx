import { describe, expect, mock, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import type { TabItem } from '@platform/ui-client/tabs';
import { Tabs } from '@platform/ui-client/tabs';
import { screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { mustQuery, renderUi } from './render';

const ITEMS: readonly TabItem[] = [
  { value: 'games', label: 'Games', badge: 12 },
  { value: 'friends', label: 'Friends' },
  { value: 'saved', label: 'Saved', disabled: true },
  { value: 'about', label: 'About' },
];

function panelText(): string {
  return screen.getByRole('tabpanel').textContent;
}

function registerTabs10Part1(): void {
  test('wires tabs to panels with roles, names and one tab stop', () => {
    renderUi(() => (
      <Tabs aria-label="Profile" items={ITEMS} testId="profile">
        {(value) => `${value} panel`}
      </Tabs>
    ));
    const list = screen.getByRole('tablist', { name: 'Profile' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Games12',
      'Friends',
      'Saved',
      'About',
    ]);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(tabs[2]).toBeDisabled();
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', tabs[0]?.id ?? '');
    expect(tabs[0]).toHaveAttribute('aria-controls', panel.id);
    for (const tab of tabs) {
      const controlled = tab.getAttribute('aria-controls') ?? '';
      expect(document.getElementById(controlled)).not.toBeNull();
    }
    expect(panelText()).toBe('games panel');
    expect(screen.getByTestId('profile-friends').textContent).toBe('Friends');
    // regression: tab-count-reads-as-label
    const count = screen
      .getByTestId('profile-games')
      .querySelector('[data-component="Badge"]');
    expect(count?.textContent).toBe('12');
    expect(auditTree(list).map(formatFailure)).toEqual([]);
  });
}

function registerTabShortcutTest(): void {
  test('browser shortcuts and cancelled keys leave the current tab alone', () => {
    const change = mock(() => undefined);
    renderUi(() => (
      <Tabs aria-label="Profile" items={ITEMS} onValueChange={change}>
        {(value) => value}
      </Tabs>
    ));
    const active = screen.getAllByRole('tab')[0];
    if (!active) throw new Error('Expected a selected tab');
    active.focus();
    for (const shortcut of [
      { key: 'ArrowLeft', altKey: true },
      { key: 'End', ctrlKey: true },
      { key: 'ArrowRight', metaKey: true },
      { key: 'ArrowRight', shiftKey: true },
      { key: 'ArrowRight' },
    ]) {
      const event = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...shortcut,
      });
      if (Object.keys(shortcut).length === 1) event.preventDefault();
      const cancelled = event.defaultPrevented;
      active.dispatchEvent(event);
      flush();
      expect(event.defaultPrevented).toBe(cancelled);
      expect(document.activeElement).toBe(active);
      expect(active).toHaveAttribute('aria-selected', 'true');
    }
    expect(change).not.toHaveBeenCalled();
  });
}

function registerTabs10Part2(): void {
  test('arrow keys, Home and End move and select, skipping disabled tabs', async () => {
    const user = userEvent.setup();
    const onValueChange = mock((_value: string) => undefined);
    renderUi(() => (
      <Tabs aria-label="Profile" items={ITEMS} onValueChange={onValueChange}>
        {(value) => `${value} panel`}
      </Tabs>
    ));
    const tab = (name: string) =>
      screen.getByRole('tab', { name: new RegExp(name) });
    tab('Games').focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tab('Friends'));
    expect(tab('Friends')).toHaveAttribute('aria-selected', 'true');
    expect(panelText()).toBe('friends panel');
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tab('About'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tab('Games'));
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(tab('About'));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(tab('Games'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(tab('About'));
    expect(panelText()).toBe('about panel');
    expect(onValueChange.mock.calls.map(([value]) => value)).toEqual([
      'friends',
      'about',
      'games',
      'about',
      'games',
      'about',
    ]);
  });
}

function registerTabs10Part3(): void {
  test('controlled value wins and follows the owner', async () => {
    const user = userEvent.setup();
    const [value, setValue] = createSignal('friends');
    renderUi(() => (
      <Tabs
        aria-label="Profile"
        items={ITEMS}
        value={value()}
        onValueChange={setValue}
      >
        {(current) => `${current} panel`}
      </Tabs>
    ));
    expect(panelText()).toBe('friends panel');
    setValue('about');
    flush();
    expect(panelText()).toBe('about panel');
    await user.click(screen.getByRole('tab', { name: /Games/ }));
    expect(screen.getByRole('tab', { name: /Games/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(panelText()).toBe('games panel');
  });
}

function registerTabs10Part4(): void {
  test('defaultValue picks the first tab; unselected panels are hidden', () => {
    renderUi(() => (
      <Tabs aria-label="Profile" items={ITEMS} defaultValue="about">
        {(value) => `${value} panel`}
      </Tabs>
    ));
    expect(panelText()).toBe('about panel');
    const panels = document.querySelectorAll('[role="tabpanel"]');
    expect(panels).toHaveLength(ITEMS.length);
    expect(
      Array.from(panels).filter((p) => !p.hasAttribute('hidden'))
    ).toHaveLength(1);
  });
}

function registerTabs10Part5(): void {
  test('tabs share the width on compact layouts and line up on wide ones', () => {
    const { unmount } = renderUi(
      () => (
        <Tabs aria-label="Profile" items={ITEMS}>
          {(value) => value}
        </Tabs>
      ),
      { width: 390 }
    );
    expect(screen.getAllByRole('tab')[0]?.className).toMatch(/\bflex-1\b/);
    expect(mustQuery('[role="tablist"]').className).toMatch(/\bborder-b\b/);
    unmount();
    renderUi(() => (
      <Tabs aria-label="Range" items={ITEMS}>
        {(value) => value}
      </Tabs>
    ));
    expect(mustQuery('[role="tablist"]').className).toMatch(/\bborder-b\b/);
    expect(screen.getAllByRole('tab')[0]?.className).not.toMatch(/\bflex-1\b/);
  });

  test('a tab can carry its own test id', () => {
    renderUi(() => (
      <Tabs
        aria-label="Inbox"
        testId="inbox"
        items={[
          { value: 'all', label: 'All' },
          { value: 'action', label: 'Action needed', testId: 'inbox-waiting' },
        ]}
      >
        {(value) => value}
      </Tabs>
    ));
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute(
      'data-testid',
      'inbox-all'
    );
    expect(screen.getByRole('tab', { name: 'Action needed' })).toHaveAttribute(
      'data-testid',
      'inbox-waiting'
    );
  });
}

describe('Tabs', () => {
  test('changing tab metadata preserves each visited panel and its controls', () => {
    const [items, setItems] = createSignal(ITEMS);
    const [value, setValue] = createSignal('games');
    renderUi(() => (
      <Tabs aria-label="Profile" items={items()} value={value()} keepMounted>
        {(current) => <input aria-label={current} />}
      </Tabs>
    ));
    const games = screen.getByLabelText('games');
    setValue('friends');
    flush();
    const friends = screen.getByLabelText('friends');
    setItems([
      { value: 'friends', label: 'Friends', badge: 3 },
      { value: 'games', label: 'Played', disabled: true },
    ]);
    flush();
    const tab = screen.getByRole('tab', { name: /Friends/ });
    expect(tab.textContent).toBe('Friends3');
    expect(tab.getAttribute('aria-controls')).toBe(
      screen.getByRole('tabpanel').id
    );
    expect(screen.getByRole('tab', { name: 'Played' })).toBeDisabled();
    expect(screen.getByLabelText('games')).toBe(games);
    expect(screen.getByLabelText('friends')).toBe(friends);
  });

  registerTabs10Part1();
  registerTabShortcutTest();
  registerTabs10Part2();
  registerTabs10Part3();
  registerTabs10Part4();
  registerTabs10Part5();
});
