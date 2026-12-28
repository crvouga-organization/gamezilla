import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { PuzzleTasks } from '../src/puzzle-tasks';
import { StepCommand } from '../src/puzzle-tasks/fitted-row';

afterEach(cleanup);

test('the menu uses the full Previous move label for the back step', () => {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <StepCommand
        id="back"
        placement="menu"
        nav={{
          canGoBack: true,
          canGoForward: false,
          onNavigate: () => undefined,
        }}
        done={() => undefined}
      />
    </ThemeProvider>
  ));
  expect(
    screen.getByRole('button', { name: 'Previous move' })
  ).toHaveTextContent('Previous move');
});

// regression: puzzle-action-row-clips-the-hint-label
test('the row of puzzle commands wraps instead of squeezing a label past its button', () => {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <PuzzleTasks
        status="solving"
        hintStage="none"
        canGoForward={false}
        onHint={() => undefined}
        onSolution={() => undefined}
        onRetry={() => undefined}
        onSkip={() => undefined}
        onNext={() => undefined}
      />
    </ThemeProvider>
  ));
  expect(screen.getByTestId('puzzle-feed-action-row').className).toContain(
    'flex-wrap'
  );
  expect(screen.getByTestId('puzzle-feed-action-hint').className).toContain(
    'flex-auto'
  );
  expect(screen.getByTestId('puzzle-feed-action-hint').className).not.toContain(
    'flex-1'
  );
});
