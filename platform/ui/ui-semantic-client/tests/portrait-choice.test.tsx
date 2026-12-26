import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSignal, flush } from 'solid-js';
import { MemberSearch, PortraitAttribute } from '../src/semantic-profile';
import { TaskContext } from './task-context';

test('a closed portrait picker draws only the selected option once per change', () => {
  const [selection, choose] = createSignal('one');
  const drawn: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 390, height: 760 }}>
      <PortraitAttribute
        kind="style"
        selection={selection()}
        values={['one', 'two', 'three']}
        describe={(id) => id}
        identify={(id) => id}
        choose={choose}
        artwork={(id) => {
          drawn.push(id);
          return undefined;
        }}
        testId="portrait-style"
        searchId="find-style"
      />
    </TaskContext>
  ));
  flush();
  expect(drawn).toEqual(['one']);
  choose('two');
  flush();
  expect(drawn).toEqual(['one', 'two']);
});

function renderMemberSearch() {
  const identified: string[] = [];
  const picked: string[] = [];
  const visibility: boolean[] = [];
  const reads: number[] = [];
  const [query, change] = createSignal('');
  const drawn: string[] = [];
  const people = Array.from({ length: 10_000 }, (_, i) => ({
    id: String(i),
    get name() {
      reads.push(i);
      return 'player_' + i;
    },
    searchText: 'player_' + i,
  }));
  const [results, replace] = createSignal(people);
  const view = renderWithI18n(() => (
    <TaskContext
      scope="task"
      collection={{ width: 360, height: 460 }}
      viewport={{ width: 390, height: 760 }}
    >
      <MemberSearch
        results={results()}
        onOpenChange={(open) => visibility.push(open)}
        query={query()}
        change={change}
        select={(person) => picked.push(person.id)}
        state="ready"
        portrait={(person) => {
          drawn.push(person.id);
          return undefined;
        }}
        identify={(id) => {
          identified.push(id);
          return 'person-' + id;
        }}
        testId="open-people"
        queryId="people-query"
      />
    </TaskContext>
  ));
  return {
    view,
    identified,
    reads,
    drawn,
    change,
    replace,
    people,
    picked,
    visibility,
  };
}

test('member search only reads the visible candidates and can pick the last result', async () => {
  const { view, identified, reads, drawn, change, replace, people, picked } =
    renderMemberSearch();
  flush();
  expect(identified).toHaveLength(0);
  expect(drawn).toEqual([]);
  expect(reads).toHaveLength(0);
  view.getByTestId('open-people').click();
  flush();
  await view.findByTestId('person-0');
  expect(reads.length).toBeLessThan(50);
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.length).toBeLessThan(50);
  expect(identified.length).toBeLessThan(50);
  const field = view.getByRole('searchbox');
  expect(document.activeElement).toBe(field);
  const press = (key: string) => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    flush();
  };
  identified.length = 0;
  reads.length = 0;
  replace(people.slice());
  change('player');
  flush();
  expect(identified).toHaveLength(0);
  expect(reads).toHaveLength(0);
  replace([...people].reverse());
  flush();
  expect(view.getByTestId('person-9999').textContent).toBe('player_9999');
  expect(identified.length).toBeLessThan(50);
  expect(reads.length).toBeLessThan(50);
  press('End');
  const listbox = view.getByRole('listbox');
  listbox.dispatchEvent(new Event('scroll'));
  flush();
  expect(field.getAttribute('aria-activedescendant')).toBe(
    view.getByTestId('person-0').id
  );
  press('Enter');
  expect(picked).toEqual(['0']);
  expect(view.getByTestId('open-people').getAttribute('aria-expanded')).toBe(
    'false'
  );
  identified.length = 0;
  replace(people);
  flush();
  expect(identified).toHaveLength(0);
});

test('member search reopens with the latest people after an empty query result', () => {
  const { view, change, replace, people, picked, visibility } =
    renderMemberSearch();
  const trigger = view.getByTestId('open-people');
  change('missing');
  replace([]);
  trigger.click();
  flush();
  const field = view.getByRole('searchbox');
  expect(field.getAttribute('aria-activedescendant')).toBeNull();
  expect(view.getByRole('status').textContent).toContain('No people found');
  change('');
  replace(people);
  flush();
  const first = view.getByTestId('person-0');
  expect(field.getAttribute('aria-activedescendant')).toBe(first.id);
  first.click();
  flush();
  replace(people.slice(1));
  trigger.click();
  flush();
  expect(view.queryByTestId('person-0')).toBeNull();
  view.getByTestId('person-1').click();
  flush();
  expect(picked).toEqual(['0', '1']);
  expect(visibility).toEqual([true, false, true, false]);
});
