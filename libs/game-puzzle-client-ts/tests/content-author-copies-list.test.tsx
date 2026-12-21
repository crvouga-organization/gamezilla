import { afterEach, expect, test } from 'bun:test';
import { ContentAuthorCopiesListView } from '@libs/puzzle-workspace-client-ts/content-author-copies-list';
import { StoryCountingEditor } from '@libs/puzzle-workspace-client-ts/content-story.example';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('each copy says where it was kept, its check and its details', () => {
  const chosen: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentAuthorCopiesListView
        copies={[
          {
            id: 'a',
            title: 'Count to seven',
            difficulty: 'Easy',
            description: 'Reach seven.',
            conflicted: false,
            validation: 'unchecked',
          },
          {
            id: 'b',
            title: '',
            difficulty: '',
            description: '',
            conflicted: true,
            validation: 'valid',
          },
        ]}
        currentId="a"
        disabled={false}
        onSelect={(id) => chosen.push(id)}
      />
    </TaskContext>
  ));
  expect(screen.getByTestId('content-use-copy-a').textContent).toBe(
    'Count to sevenEditing now · Kept on this device · not checked yetEasy · Reach seven.'
  );
  expect(screen.getByTestId('content-use-copy-b').textContent).toBe(
    'Untitled draftKept from another device · passed its checkUse copy'
  );
  fireEvent.click(screen.getByTestId('content-use-copy-b'));
  expect(chosen).toEqual(['b']);
});

test('clearing the counting editor target keeps the track mounted without shifting', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <StoryCountingEditor target="7" />
    </TaskContext>
  ));
  const target = screen.getByLabelText('Target');
  expect(screen.getByTestId('story-counting-board')).toHaveAttribute(
    'aria-label',
    'Count from 0 to 7'
  );
  fireEvent.input(target, { target: { value: '' } });
  expect(screen.getByTestId('story-counting-board')).toHaveAttribute(
    'aria-label',
    'Count from 0 to 7'
  );
  fireEvent.input(target, { target: { value: '9' } });
  expect(screen.getByTestId('story-counting-board')).toHaveAttribute(
    'aria-label',
    'Count from 0 to 9'
  );
});
