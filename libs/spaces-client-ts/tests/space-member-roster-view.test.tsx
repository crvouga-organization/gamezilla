import { afterEach, expect, test } from 'bun:test';
import { SpaceMemberRosterView } from '@libs/spaces-client-ts/space-member-roster-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('SpaceMemberRosterView explains unavailable presence in plain language', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpaceMemberRosterView members={[]} />
    </TaskContext>
  ));
  expect(screen.getByText('Can’t see who’s here')).toBeTruthy();
  expect(screen.getByText('Waiting for the space to reconnect.')).toBeTruthy();
  expect(screen.queryByText('Presence unavailable')).toBeNull();
});
