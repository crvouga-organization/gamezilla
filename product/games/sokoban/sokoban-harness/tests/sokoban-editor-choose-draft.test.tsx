import { expect, mock, test } from 'bun:test';
import { SokobanEditor } from '@product/sokoban-client/sokoban-editor';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { fireEvent } from '@solidjs/testing-library';

// regression: sokoban-editor-choose-draft
test('an unreadable board opens the saved draft chooser without editing the draft', () => {
  const choose = mock();
  const change = mock();
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider>
        <SokobanEditor
          definition="not a board"
          disabled={false}
          onChooseCopy={choose}
          onChange={change}
        />
      </ThemeProvider>
    </ClockProvider>
  ));
  fireEvent.click(view.getByRole('button', { name: 'Choose a saved copy' }));
  expect(choose).toHaveBeenCalledTimes(1);
  expect(change).not.toHaveBeenCalled();
});
