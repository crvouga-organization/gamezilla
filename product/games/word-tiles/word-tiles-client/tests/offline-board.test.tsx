import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { VisitSession } from '@product/space-ui-client/testing';
import { wordTilesGameClient } from '@product/word-tiles-client/word-tiles-game-client';
import { wordTilesGameShared } from '@product/word-tiles-shared/word-tiles-game';
import {
  DEFAULT_LEXICON_KEY,
  loadedLexicon,
  SHORT_LEXICON,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import { fireEvent } from '@solidjs/testing-library';
import { Loading } from 'solid-js';

test('the first Word Tiles word works as soon as the menu finishes loading', async () => {
  await wordTilesGameClient.preloadMenu();
  for (const key of [DEFAULT_LEXICON_KEY, SHORT_LEXICON.key])
    expect(loadedLexicon(key)?.has('CAT')).toBe(true);
  const actions: string[] = [];
  const props = boardArgs(wordTilesGameShared.registration.rules.initial(), {
    interactive: true,
    hand: '11,0,82,98,25,77,69',
    onAction: (action) => actions.push(action),
  });
  function LocalBoard() {
    const { Board } = wordTilesGameClient.presentation.frame.createBoard({
      ...props,
      viewer: 'white',
      seats: [],
    });
    return <Board />;
  }
  const view = renderWithI18n(() => (
    <GamePreferencesDevice>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <VisitSession access="active">
          <TaskContext scope="content" viewport={{ width: 1280, height: 720 }}>
            <Loading fallback="Downloading board">
              <LocalBoard />
            </Loading>
          </TaskContext>
        </VisitSession>
      </IdProvider>
    </GamePreferencesDevice>
  ));
  expect(view.queryByText('Downloading board')).toBeNull();
  const cell = (id: string) =>
    view.getByTestId('game-session-board-cell-' + id);
  fireEvent.click(cell('g8'));
  fireEvent.keyDown(cell('g8'), { key: 'c' });
  fireEvent.keyDown(cell('h8'), { key: 'a' });
  fireEvent.keyDown(cell('i8'), { key: 't' });
  fireEvent.keyDown(cell('j8'), { key: 'Enter' });
  expect(actions).toEqual(['play:g8=11.h8=0.i8=82']);
});
