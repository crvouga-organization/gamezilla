import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

const WIDTHS = [390, 1440] as const;

test.each(WIDTHS)(
  'at %ipx a first game against the computer offers its lesson in the bar',
  (width) => {
    let opened = 0;
    const lesson = {
      onLearn: () => {
        opened += 1;
      },
    };
    mountFrame(() => frameProps(lesson), width, 'vs-bot', true);
    fireEvent.click(screen.getByRole('button', { name: 'How to play' }));
    expect(opened).toBe(1);
    expect(screen.getByTestId('story-board')).toBeVisible();
  }
);

test.each(WIDTHS)('at %ipx a later game offers no lesson', (width) => {
  mountFrame(() => frameProps(), width, 'vs-bot', true);
  expect(screen.queryByRole('button', { name: 'How to play' })).toBeNull();
});
