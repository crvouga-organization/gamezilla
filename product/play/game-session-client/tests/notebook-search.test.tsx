import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import type { SavedVariation } from '../src/analysis-notebook';
import { createAnalysisLine } from '../src/companion-analysis';
import { NotebookSearch } from '../src/notebook-search';

afterEach(cleanup);

const short = {
  index: 0,
  before: 'start',
  actions: ['step'],
  notes: { 0: 'Protect the café', 1: 'Private fork' },
};
const long = {
  index: 0,
  before: 'start',
  actions: ['step', 'step', 'step', 'step', 'step', 'step', 'jump'],
  notes: { 4: 'Keep the fork' },
};

function mount(lines: readonly SavedVariation[]) {
  const [entries, update] = createSignal(lines);
  const [query, edit] = createSignal('');
  let plays = 0;
  const line = createAnalysisLine(
    {
      viewer: 'white',
      suggest: () => null,
      game: {
        Board: () => null,
        canFlip: false,
        sideLabel: (side) => side,
        endingDescription: (reason) => reason,
      },
      moves: [{ before: 'start', after: 'a', label: 'A' }],
      rules: {
        initial: () => 'start',
        legal: () => ['step', 'jump'],
        play: (_, action) => {
          plays++;
          if (action !== 'step' && action !== 'jump') return null;
          return {
            position: action,
            history: '',
            label: action === 'step' ? 'e4' : 'Nf3',
            turn: 'black',
            winner: null,
            reason: null,
          };
        },
      },
    },
    0,
    () => null
  );
  if (!line) throw new Error('Missing line');
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 320, height: 660 }}>
      <NotebookSearch
        entries={entries()}
        line={line}
        query={query()}
        edit={edit}
      >
        {(entry) => (
          <Narrative purpose="reference" testId="row">
            {entry.actions.length}
          </Narrative>
        )}
      </NotebookSearch>
    </TaskContext>
  ));
  return { update, plays: () => plays };
}

function search(value: string) {
  fireEvent.input(screen.getByLabelText('Search saved lines'), {
    target: { value },
  });
  flush();
}

function rows() {
  return screen.queryAllByTestId('row').map((row) => row.textContent);
}

test('searches full legal previews once, excluding raw actions and stale or illegal lines', () => {
  const { plays } = mount([
    short,
    long,
    { ...long, before: 'old' },
    { ...short, actions: ['jump', 'illegal'] },
  ]);
  expect(plays()).toBe(0);
  search('nf3');
  expect(rows()).toEqual(['7']);
  const first = plays();
  search('  E4    Nf3 ');
  expect(rows()).toEqual(['7']);
  search('e4 · Nf3');
  expect(rows()).toEqual(['7']);
  search('jump');
  expect(rows()).toEqual([]);
  expect(plays()).toBe(first);
});

test('notes at the root, middle and end can filter without appearing in results', () => {
  mount([long, short]);
  expect(
    screen.getByTestId('companion-line-search').getAttribute('data-sensitive')
  ).toBe('true');
  search('THE CAFE\u0301');
  expect(rows()).toEqual(['1']);
  search('fork');
  expect(rows()).toEqual(['7', '1']);
  expect(document.body.textContent).not.toContain('Private fork');
  expect(document.body.textContent).not.toContain('Keep the fork');
  search('café private');
  expect(rows()).toEqual([]);
  search('  ');
  expect(rows()).toEqual(['7', '1']);
});

test('switching to due entries and clearing search never restores an excluded row', () => {
  const { update } = mount([short, long]);
  search('private');
  expect(rows()).toEqual(['1']);
  update([long]);
  flush();
  expect(rows()).toEqual([]);
  expect(screen.getByTestId('companion-line-search-empty').textContent).toBe(
    'No matching saved lines'
  );
  fireEvent.click(screen.getByTestId('companion-line-search-clear'));
  flush();
  expect(rows()).toEqual(['7']);
  expect(screen.queryByTestId('companion-line-search-empty')).toBeNull();
  expect(screen.queryByTestId('companion-line-search-clear')).toBeNull();
});
