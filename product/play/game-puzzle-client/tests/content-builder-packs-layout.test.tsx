import { afterEach, beforeAll, expect, test } from 'bun:test';
import { labelInName } from '@platform/a11y-shared/name-rules';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { CountingTrack } from '@product/game-board-ui-client/diagrams';
import { PuzzlePackEditorView } from '@product/puzzle-pack-builder-client/puzzle-pack-editor-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  before,
  builder,
  DESKTOP,
  mount,
  PHONE,
  row,
} from './content-builder-fixtures';

// Menus open in the same turn as the press; load their panel first.
beforeAll(prefetchDeferred);

afterEach(cleanup);

// regression: pack-builder-shows-player-progress
test("a pack's puzzles are listed in order, each with its tools and no play controls", () => {
  mount(() => (
    <TaskSession>
      <PuzzlePackEditorView
        readable
        onReturnToLibrary={() => undefined}
        count={2}
        order={
          <>
            {row('a', true, false)}
            {row('b', false, true)}
          </>
        }
        candidates={[]}
        addDisabled={false}
        onAdd={() => undefined}
      />
    </TaskSession>
  ));
  const order = screen.getByTestId('content-pack-order');
  expect(
    order.textContent?.startsWith('Puzzles in this pack1Puzzle aPublished')
  ).toBe(true);
  expect(screen.getByTestId('content-pack-position-b').textContent).toBe('2');
  expect(
    before(
      screen.getByTestId('content-pack-item-a'),
      screen.getByTestId('content-pack-item-b')
    )
  ).toBe(true);
  const first = screen.getByTestId('content-pack-item-a');
  expect(
    first.querySelector('[data-component="MenuRowAction"]')?.textContent
  ).toContain('Puzzle a');
  const menu = first.querySelector('[data-testid="content-pack-menu"]');
  if (!(menu instanceof HTMLElement)) throw new Error('no row menu');
  fireEvent.click(menu);
  expect(screen.getByTestId('content-pack-up').hasAttribute('disabled')).toBe(
    true
  );
  expect(screen.queryByText(/of \d+ solved/)).toBeNull();
  expect(screen.queryByText(/^Continue /)).toBeNull();
});

// regression: pack-builder-row-tools-squeeze-titles
// regression: pack-row-three-controls
test('a pack row opens on a tap anywhere, its status a chip, the rest in one menu', () => {
  let opened = 0;
  mount(
    () => (
      <TaskSession>
        <PuzzlePackEditorView
          readable
          onReturnToLibrary={() => undefined}
          count={2}
          order={
            <>
              {row('a', true, false)}
              {row('b', false, true, () => {
                opened += 1;
              })}
            </>
          }
          candidates={[]}
          addDisabled={false}
          onAdd={() => undefined}
        />
      </TaskSession>
    ),
    PHONE
  );
  const second = screen.getByTestId('content-pack-item-b');
  const buttons = [...second.querySelectorAll('button')];
  expect(buttons.length).toBe(2);
  const [open, menu] = buttons;
  if (open === undefined || menu === undefined) throw new Error('no row');
  expect(open.getAttribute('data-component')).toBe('MenuRowAction');
  expect(open.textContent).toBe('2Puzzle bPublished');
  expect(
    open.querySelector('[data-testid="content-chip-status"]')
  ).not.toBeNull();
  expect(open.contains(menu)).toBe(false);
  expect(menu.getAttribute('data-testid')).toBe('content-pack-menu');
  expect(menu).toBe(
    screen.getByRole('button', { name: 'Move or remove Puzzle b' })
  );
  fireEvent.click(open);
  expect(opened).toBe(1);
  fireEvent.click(menu);
  expect(opened).toBe(1);
  expect(
    screen.getAllByRole('menuitem').map((item) => item.textContent)
  ).toEqual(['Move up', 'Move down', 'Remove from pack']);
  expect(screen.getByTestId('content-pack-down').hasAttribute('disabled')).toBe(
    true
  );
  const order = screen.getByTestId('content-pack-order');
  expect(order.closest('[data-testid="content-pack-editor"]')).not.toBeNull();
  expect(order.parentElement?.className).toContain('grid');
});

test('the board warning follows the editor and leaves the save line in place', () => {
  mount(() =>
    builder({ kind: 'puzzle', place: { screen: 'board' }, playable: false })
  );
  const status = screen
    .getByTestId('content-draft-save-status')
    .closest('[data-component="EditorStageStatus"]');
  expect(status?.textContent).toBe('Board · Saved on this device.');
  expect(
    before(
      screen.getByTestId('editor'),
      screen.getByTestId('content-author-board-unplayable')
    )
  ).toBe(true);
  cleanup();
  mount(() =>
    builder({ kind: 'pack', place: { screen: 'board' }, playable: false })
  );
  expect(screen.queryByTestId('content-author-board-unplayable')).toBeNull();
});

// regression: builder-publish-bar-covers-content
// regression: builder-publish-strip-clips-stage
for (const [size, name] of [
  [PHONE, 'a phone'],
  [DESKTOP, 'a desktop'],
] as const)
  test(`on ${name} nothing is pinned over the board or the publish screen`, () => {
    mount(() => builder({ place: { screen: 'board' } }), size);
    const board = document.querySelector(
      '[data-screen="puzzle-pack-builder-board"]'
    );
    expect(board?.contains(screen.getByTestId('content-author-stage'))).toBe(
      true
    );
    expect(board?.parentElement?.children.length).toBe(1);
    expect(screen.queryByTestId('content-validate')).toBeNull();
    expect(
      document.querySelector('[data-component="ScreenFooter"]')
    ).toBeNull();
    cleanup();
    mount(() => builder({ place: { screen: 'publish' } }), size);
    const scroller = document.querySelector(
      '[data-screen="puzzle-pack-builder-publish"]'
    );
    expect(
      scroller?.contains(screen.getByTestId('content-author-publish'))
    ).toBe(true);
    expect(scroller?.parentElement?.children.length).toBe(1);
    expect(
      document.querySelector('[data-component="ScreenFooter"]')
    ).toBeNull();
    expect(document.querySelector('[data-component="StepFooter"]')).toBeNull();
  });

test('filtering the catalogue keeps the ordered list in place and adds the selected revision', () => {
  const added: string[] = [];
  mount(() => (
    <PuzzlePackEditorView
      readable
      onReturnToLibrary={() => undefined}
      count={1}
      order={<Observation testId="kept-row">First</Observation>}
      candidates={[
        { id: 'river', title: 'River bend', caption: '' },
        { id: 'valley', title: 'Valley', caption: '' },
      ]}
      onAdd={(id) => added.push(id)}
      addDisabled={false}
    />
  ));
  const row = screen.getByTestId('kept-row');
  const search = screen.getByRole('searchbox', {
    name: 'Find a published puzzle',
  });
  fireEvent.input(search, { target: { value: '  RIVER ' } });
  expect(screen.queryByTestId('content-add-puzzle-valley')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Add River bend to the pack' })
  );
  expect(added).toEqual(['river']);
  fireEvent.input(search, { target: { value: 'No such puzzle' } });
  expect(screen.getByText('No matching puzzles.')).toBeDefined();
  expect(screen.getByTestId('kept-row')).toBe(row);
  fireEvent.input(search, { target: { value: '' } });
  expect(screen.getByTestId('content-add-puzzle-valley')).toBeDefined();
});

test('a pack that does not open leads back to a kept copy, or out when there is none', () => {
  let chosen = 0;
  let left = 0;
  const unreadable = (onChooseCopy: (() => void) | undefined) =>
    mount(() => (
      <PuzzlePackEditorView
        readable={false}
        count={0}
        order={null}
        candidates={[]}
        addDisabled={false}
        onAdd={() => undefined}
        onChooseCopy={onChooseCopy}
        onReturnToLibrary={() => {
          left += 1;
        }}
      />
    ));
  unreadable(() => {
    chosen += 1;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Choose a copy' }));
  expect([chosen, left]).toEqual([1, 0]);
  cleanup();
  unreadable(undefined);
  fireEvent.click(screen.getByRole('button', { name: 'Return to puzzles' }));
  expect([chosen, left]).toEqual([1, 1]);
});

test('the add action names the entire visible puzzle title and difficulty', () => {
  const added: string[] = [];
  const [showBoard, setShowBoard] = createSignal(true);
  mount(() => (
    <PuzzlePackEditorView
      readable
      count={0}
      order={null}
      candidates={[
        {
          id: 'revision-13',
          title: 'Thirteen without overshooting',
          caption: 'Medium',
          preview: 'target:13',
        },
      ]}
      renderPreview={
        showBoard()
          ? () => <CountingTrack target={13} testId="candidate-count" />
          : undefined
      }
      onAdd={(id) => added.push(id)}
      addDisabled={false}
      onReturnToLibrary={() => undefined}
    />
  ));
  const add = screen.getByTestId('content-add-puzzle-revision-13');
  expect(add.textContent).toContain('Medium');
  expect(labelInName.applicable(add)).toBe(true);
  expect(labelInName.passes(add)).toBe(true);
  expect(
    screen.getByRole('button', {
      name: 'Add Count to 13 from 0 Thirteen without overshooting Medium to the pack',
    })
  ).toBe(add);
  setShowBoard(false);
  flush();
  expect(screen.queryByTestId('candidate-count')).toBeNull();
  expect(
    screen.getByRole('button', {
      name: 'Add Thirteen without overshooting Medium to the pack',
    })
  ).toBe(add);
  expect(labelInName.passes(add)).toBe(true);
  fireEvent.click(add);
  expect(added).toEqual(['revision-13']);
});
