import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ProgressionPath } from '@pkgs/game-ui-client-ts/progression-path';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import {
  learnNow,
  puzzleGrove,
} from '../src/progression-path/progression-path.example';

afterEach(cleanup);

test('the puzzle path offers the next puzzle', () => {
  let acted = 0;
  let opened = 0;
  const { getByRole, getByTestId } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <ProgressionPath
        {...puzzleGrove({
          onAction: () => {
            acted += 1;
          },
          onOpenList: () => {
            opened += 1;
          },
        })}
      />
    </ThemeProvider>
  ));
  const action = getByTestId('progression-action');
  expect(action.textContent).toContain('Solve puzzles');
  fireEvent.click(getByRole('button', { name: 'Solve puzzles' }));
  expect(acted).toBe(1);
  fireEvent.click(getByRole('button', { name: 'Open the list' }));
  expect(opened).toBe(1);
  const current = getByTestId('progression-node-grove-8');
  expect(current.getAttribute('aria-current')).toBe('step');
  expect(getByTestId('progression-node-grove-1').textContent).toContain('1');
});

test('the lesson path names the next lesson', () => {
  const { getByRole, getByTestId } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <ProgressionPath {...learnNow()} />
    </ThemeProvider>
  ));
  expect(getByRole('button', { name: 'Next lesson' })).toBeTruthy();
  expect(getByRole('heading', { name: 'Learn' })).toBeTruthy();
  const king = getByTestId('progression-node-king');
  expect(king.getAttribute('aria-current')).toBe('step');
  expect(king.textContent).toContain('Next');
  expect(getByTestId('progression-path').getAttribute('data-kind')).toBe(
    'lessons'
  );
});
