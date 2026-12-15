import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import type { TabsProps } from '@pkgs/ui-root-client-ts/tabs';
import type { ChoicePurpose } from '../src/interaction-policy';
import { Topics } from '../src/semantic-section';
import { TaskContext } from './task-context';

type TopicsPurpose = Parameters<typeof Topics<string>>[0]['purpose'];

const TOPICS = [
  { value: 'all', label: 'All' },
  { value: 'waiting', label: 'Action needed', badge: 3 },
  { value: 'archived', label: 'Archived' },
] as const;

function tabRow(purpose: TopicsPurpose, width: number) {
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width, height: 800 }}>
      <Topics
        purpose={purpose}
        label="Show"
        topics={TOPICS}
        current="all"
        choose={() => undefined}
      >
        {(value) => <p>{value}</p>}
      </Topics>
    </TaskContext>
  ));
  try {
    const list = view.getByRole('tablist', { name: 'Show' });
    const tabs = view.getAllByRole('tab');
    return {
      list: list.className,
      chosen: tabs[0]?.className,
      other: tabs[1]?.className,
      choices: view.queryAllByRole('radiogroup').length,
    };
  } finally {
    view.unmount();
  }
}

test.each([390, 1440])(
  'a page directory and the sections of a page share one tab row at width %d',
  (width) => {
    const directory = tabRow('directory', width);
    expect(directory.choices).toBe(0);
    expect(tabRow('sections', width)).toEqual(directory);
  }
);

test('nothing can ask for a second tab look', () => {
  const checked: [
    TopicsPurpose extends 'directory' | 'sections' ? true : false,
    'result-filter' extends ChoicePurpose ? false : true,
    'category-filter' extends ChoicePurpose ? false : true,
    'variant' extends keyof TabsProps ? false : true,
  ] = [true, true, true, true];
  expect(checked.every(Boolean)).toBe(true);
});
