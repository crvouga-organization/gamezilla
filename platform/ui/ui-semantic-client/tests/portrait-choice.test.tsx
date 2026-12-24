import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSignal, flush } from 'solid-js';
import { PortraitAttribute } from '../src/semantic-profile';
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
