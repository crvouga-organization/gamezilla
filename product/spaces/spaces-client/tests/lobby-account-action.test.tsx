import { afterEach, expect, test } from 'bun:test';
import { LobbyAccountActionView } from '@product/spaces-client/lobby-account-action';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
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
