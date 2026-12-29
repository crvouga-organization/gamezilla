import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { GameBoardTemplate } from '@product/game-ui-client/game-session-layout';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { PuzzleTasks } from '../src/puzzle-tasks';

const page = document.documentElement;
const nothing = (): void => undefined;

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(page, 'clientWidth');
});

// regression: puzzle-commands-redrawn-sideways
test('a phone held sideways draws the short row of puzzle commands at once', () => {
  Object.defineProperty(page, 'clientWidth', {
    configurable: true,
    value: 844,
  });
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 844, height: 390 }}>
      <GameBoardTemplate
        activity="puzzle"
        commandBar={
          <PuzzleTasks
            status="solving"
            hintStage="none"
            canGoForward={false}
            onHint={nothing}
            onSolution={nothing}
            onRetry={nothing}
            onSkip={nothing}
            onNext={nothing}
            navigation={{
              canGoBack: false,
              canGoForward: false,
              onNavigate: nothing,
            }}
            onShare={nothing}
          />
        }
      >
        <div>Board</div>
      </GameBoardTemplate>
    </ThemeProvider>
  ));
  const row = within(screen.getByTestId('puzzle-feed-action-row'));
  expect(row.getAllByRole('button').map((each) => each.textContent)).toEqual([
    'Hint',
    'Skip',
    'More',
  ]);
});
