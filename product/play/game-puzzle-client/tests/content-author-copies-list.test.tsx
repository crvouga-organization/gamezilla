import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ContentAuthorCopiesListView } from '@product/puzzle-workspace-client/content-author-copies-list';
import { STORY_COPIES } from '@product/puzzle-workspace-client/content-author-story.example';
import { StoryCountingEditor } from '@product/puzzle-workspace-client/content-story.example';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('copy choices wait for the current save before offering Use copy', () => {
  const [saving, setSaving] = createSignal(true);
  const chosen: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentAuthorCopiesListView
        copies={STORY_COPIES}
        currentId="copy-current"
        disabled={saving()}
        onSelect={(id) => chosen.push(id)}
      />
    </TaskContext>
  ));
  const row = screen.getByTestId('content-use-copy-copy-earlier');
  expect(row).toBeDisabled();
  expect(screen.queryByText('Use copy')).toBeNull();
  expect(screen.getByTestId('content-copies-explanation')).toHaveTextContent(
    'saved before switching copies'
  );
  setSaving(false);
  flush();
  expect(row).toBeEnabled();
  expect(row).toHaveTextContent('Use copy');
  fireEvent.click(row);
  expect(chosen).toEqual(['copy-earlier']);
});

test('what choosing does comes first; each copy says where it was saved, its check and its details', () => {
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
  const explanation = screen.getByTestId('content-copies-explanation');
  expect(explanation.textContent).toContain('Nothing is deleted');
  expect(
    explanation.compareDocumentPosition(
      screen.getByTestId('content-use-copy-a')
    ) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(screen.getByTestId('content-use-copy-a').textContent).toBe(
    'Count to sevenEditing now · Saved on this device · not checked yetEasy · Reach seven.'
  );
  expect(screen.getByTestId('content-use-copy-b').textContent).toBe(
    'Untitled draftSaved on another device · passed its checkUse copy'
  );
  expect(
    screen.getByRole('button', { name: /^Untitled draft.*Use copy$/ })
  ).toBeDefined();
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
