import { expect, mock, test } from 'bun:test';
import type { GameSettingsPlace } from '@product/game-menu-client/game-settings';
import { GameSettingsScreenView } from '@product/game-menu-client/game-settings-screen-view';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';

const ROOT: GameSettingsPlace = { screen: 'settings' };
const DEVELOPER: GameSettingsPlace = { screen: 'settings/developer' };

type ViewProps = Parameters<typeof GameSettingsScreenView>[0];

function group(
  rows: ViewProps['rows'],
  onOpen: (place: GameSettingsPlace) => void = () => undefined,
  more: Pick<ViewProps, 'sections' | 'onBack' | 'onReset'> = {}
) {
  return renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <GameSettingsScreenView
        place={ROOT}
        title="Settings"
        subtitle="Developer tools."
        rows={rows}
        onOpen={onOpen}
        sections={more.sections}
        onBack={more.onBack}
        onReset={more.onReset}
      />
    </TaskContext>
  ));
}

test('each row opens the place it names, by its own control', () => {
  const onOpen = mock((_place: GameSettingsPlace) => undefined);
  const view = group(
    [
      {
        key: 'developer',
        title: 'Developer',
        caption: 'Puzzle import tools.',
        testId: 'race-settings-developer',
        opens: DEVELOPER,
      },
    ],
    onOpen
  );
  expect(view.getByText('Settings')).toBeTruthy();
  expect(view.getByText('Puzzle import tools.')).toBeTruthy();
  view.getByTestId('race-settings-developer').click();
  expect(onOpen).toHaveBeenCalledWith(DEVELOPER);
  expect(view.queryByTestId('game-settings-empty')).toBeNull();
  view.unmount();
});

test('a group with nothing the person may change says so, with the way out', () => {
  const onBack = mock(() => undefined);
  const view = group([], undefined, { onBack });
  const empty = view.getByTestId('game-settings-empty');
  expect(empty.textContent).toContain('Nothing to change here');
  view.getByRole('button', { name: 'Go back' }).click();
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(view.queryByTestId('game-settings-reset')).toBeNull();
  view.unmount();
});

test('settings sit on the page under their names, above the rows that lead onward', () => {
  const view = group(
    [
      {
        key: 'developer',
        title: 'Developer',
        testId: 'race-settings-developer',
        opens: DEVELOPER,
      },
    ],
    undefined,
    {
      sections: [
        { key: 'board', title: 'Board', controls: 'Show coordinates' },
        { key: 'moves', title: 'Moves', controls: 'Confirm each move' },
      ],
    }
  );
  const board = view.getByTestId('game-settings-section-board');
  const moves = view.getByTestId('game-settings-section-moves');
  const onward = view.getByTestId('race-settings-developer');
  expect(board.textContent).toContain('Board');
  expect(board.textContent).toContain('Show coordinates');
  expect(moves.textContent).toContain('Confirm each move');
  expect(
    board.compareDocumentPosition(moves) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    moves.compareDocumentPosition(onward) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(view.queryByTestId('game-settings-empty')).toBeNull();
  view.unmount();
});

test('the way back to the defaults follows the settings and runs when pressed', () => {
  const onReset = mock(() => undefined);
  const view = group([], undefined, {
    sections: [{ key: 'board', title: 'Board', controls: 'Show coordinates' }],
    onReset,
  });
  const reset = view.getByTestId('game-settings-reset');
  expect(
    view
      .getByTestId('game-settings-section-board')
      .compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  reset.click();
  expect(onReset).toHaveBeenCalledTimes(1);
  view.unmount();
});
