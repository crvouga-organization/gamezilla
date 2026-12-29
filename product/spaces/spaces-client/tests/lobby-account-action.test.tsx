import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LobbyAccountActionView } from '@product/spaces-client/lobby-account-action';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('lobby waits for identity, offers sign-in and then username setup exactly until completion', () => {
  const [canUseFriends, setCanUseFriends] = createSignal<boolean | null>(null);
  const [needsName, setNeedsName] = createSignal(true);
  const actions: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
      <LobbyAccountActionView
        canUseFriends={canUseFriends()}
        needsName={needsName()}
        signIn={() => actions.push('login')}
        chooseName={() => actions.push('name')}
      />
    </TaskContext>
  ));
  expect(screen.queryByText('Sign in to save your progress')).toBeNull();
  setCanUseFriends(false);
  flush();
  expect(screen.getByText('Add friends and play across devices.')).toBeTruthy();
  fireEvent.click(screen.getByText('Sign in to save your progress'));
  setCanUseFriends(true);
  flush();
  expect(screen.queryByText('Sign in to save your progress')).toBeNull();
  fireEvent.click(screen.getByText('Complete your profile'));
  expect(actions).toEqual(['login', 'name']);
  setNeedsName(false);
  flush();
  expect(screen.queryByText('Complete your profile')).toBeNull();
});

// regression: health-4043-start-screen-moves-with-the-account-row
test('an empty lobby keeps the same room for the account row whatever the answer is', () => {
  const [canUseFriends, setCanUseFriends] = createSignal<boolean | null>(null);
  const [needsName, setNeedsName] = createSignal(false);
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 757 }}>
      <LobbyAccountActionView
        canUseFriends={canUseFriends()}
        needsName={needsName()}
        keepsRoom
        signIn={() => undefined}
        chooseName={() => undefined}
      />
    </TaskContext>
  ));
  const room = view.container.querySelector('[data-component="MenuList"]');
  const shown = (): string | null =>
    screen.queryByRole('button', { name: /profile|sign in/i })?.dataset[
      'testid'
    ] ?? null;
  const withheld = (): boolean =>
    room?.classList.contains('invisible') === true;
  const expectSameRoom = (): void => {
    flush();
    expect(view.container.querySelector('[data-component="MenuList"]')).toBe(
      room
    );
  };

  expect(room).not.toBeNull();
  expect(withheld()).toBe(true);

  setCanUseFriends(false);
  expectSameRoom();
  expect(withheld()).toBe(false);
  expect(shown()).toBe('lobby-sign-in');

  setCanUseFriends(true);
  expectSameRoom();
  expect(withheld()).toBe(true);

  setNeedsName(true);
  expectSameRoom();
  expect(withheld()).toBe(false);
  expect(shown()).toBe('lobby-complete-profile');
});
