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

test('the closed member picker does not draw avatars for a large directory', async () => {
  const drawn: string[] = [];
  const people = Array.from({ length: 2000 }, (_, i) => ({
    id: String(i),
    name: 'player_' + i,
    searchText: 'player_' + i,
  }));
  const view = renderWithI18n(() => (
    <TaskContext
      scope="task"
      collection={{ width: 360, height: 460 }}
      viewport={{ width: 390, height: 760 }}
    >
      <MemberSearch
        results={people}
        query=""
        change={() => {}}
        select={() => {}}
        state="ready"
        portrait={(person) => {
          drawn.push(person.id);
          return undefined;
        }}
        identify={(id) => 'person-' + id}
        testId="open-people"
        queryId="people-query"
      />
    </TaskContext>
  ));
  flush();
  expect(drawn).toEqual([]);
  view.getByTestId('open-people').click();
  flush();
  await view.findByTestId('person-0');
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.length).toBeLessThan(50);
});
