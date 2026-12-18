import { afterEach, describe, expect, it, mock } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import {
  LearnCourseProgression,
  PuzzlePackProgression,
  PuzzlePacksHomeProgression,
} from '../src/progression-path.example';
import {
  dockPackInProgress,
  puzzlePacksHub,
  quoridorCourseInProgress,
} from '../storybook/progression-path/fixtures';

afterEach(cleanup);

function mount(view: () => JSX.Element) {
  return renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      {view()}
    </ThemeProvider>
  ));
}

describe('progression UI prototypes', () => {
  it('opens the chosen puzzle tile and primary action', () => {
    const onContinue = mock(() => undefined);
    const onSelectPuzzle = mock((_id: string) => undefined);
    const { getByTestId } = mount(() => (
      <PuzzlePackProgression
        {...dockPackInProgress()}
        onContinue={onContinue}
        onSelectPuzzle={onSelectPuzzle}
      />
    ));

    fireEvent.click(getByTestId('pack-tile-5'));
    fireEvent.click(getByTestId('pack-progression-continue'));

    expect(onSelectPuzzle).toHaveBeenCalledWith('dock-5');
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('highlights the active lesson and opens any chosen lesson', () => {
    const onSelectLesson = mock((_id: string) => undefined);
    const { getByTestId } = mount(() => (
      <LearnCourseProgression
        {...quoridorCourseInProgress()}
        onSelectLesson={onSelectLesson}
      />
    ));

    expect(getByTestId('lesson-step-3').getAttribute('aria-current')).toBe(
      'step'
    );
    fireEvent.click(getByTestId('lesson-step-3'));
    fireEvent.click(getByTestId('learn-progression-continue'));

    expect(onSelectLesson).toHaveBeenCalledTimes(2);
    expect(onSelectLesson).toHaveBeenCalledWith('l-3');
  });

  it('opens packs from both the continue card and the pack list', () => {
    const onOpenPack = mock((_id: string) => undefined);
    const { getByTestId } = mount(() => (
      <PuzzlePacksHomeProgression
        {...puzzlePacksHub()}
        onOpenPack={onOpenPack}
      />
    ));

    fireEvent.click(getByTestId('packs-hub-continue'));
    fireEvent.click(getByTestId('pack-row-long-count'));

    expect(onOpenPack).toHaveBeenNthCalledWith(1, 'starter');
    expect(onOpenPack).toHaveBeenNthCalledWith(2, 'long-count');
  });
});
